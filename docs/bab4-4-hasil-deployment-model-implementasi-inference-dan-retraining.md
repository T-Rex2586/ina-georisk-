# 4.4 Hasil Deployment Model, Implementasi Inference, dan Retraining

Subbab ini melengkapi hasil pada Subbab 4.3. Jika Subbab 4.3 menjawab seberapa baik model bekerja pada data uji, Subbab 4.4 menjawab bagaimana model tersebut benar-benar dijadikan layanan: artefak apa yang disiapkan, bagaimana model dipasang pada Azure Function App, endpoint apa yang dibuka, bagaimana inferensi diuji, dan bagaimana model dirawat melalui retraining.

Implementasi yang dijelaskan di sini adalah implementasi yang berjalan di repository dan Azure, bukan rancangan hipotetis. Model yang aktif pada pengujian 9 Desember 2026 adalah `lgbm-province-lean-20261206T054620Z`, disajikan oleh Function App `georisk-province-func` pada alamat:

```text
https://georisk-province-func.azurewebsites.net
```

Model tersebut memakai 34 fitur, kalibrasi isotonic, dan ambang operasional top-5/top-10. Metrik test-nya sama dengan model lean final pada Subbab 4.3, yaitu PR-AUC 0,9079, ROC-AUC 0,9474, dan Brier 0,0847. Perbedaan pentingnya adalah model ini sudah dibungkus sebagai layanan yang dapat dipanggil oleh dashboard melalui API.

**Tabel 4.25 Peta implementasi deployment, inference, dan retraining**

| Tahap | Implementasi | Berkas atau artefak utama |
|---|---|---|
| Persiapan artefak | Model, preprocessor, kalibrasi, daftar fitur, ambang, metadata, dan metrik disimpan sebagai artefak | `models/province-d0d2/<run_id>/` |
| Bundel serving | Data fitur terbaru dan riwayat provinsi-hari dibekukan menjadi Parquet | `gold_v2/_serving/latest.parquet`, `history.parquet` |
| Deployment | Zip kode Function App dibangun lalu dikirim ke Linux Consumption dengan remote build | `scripts/build_functionapp.py`, `.github/workflows/deploy-function.yml` |
| Inference | Function App memuat model dari Blob, melakukan preprocessing, prediksi, kalibrasi, ranking, dan penentuan tier | `src/deployment/score_province.py` |
| API | Delapan route GET/POST disediakan untuk kesehatan, risiko, riwayat, series, metadata, dan prediksi batch | `azure/functions/function_app.py` |
| Integrasi web | Dashboard memakai BFF `/api/ml/*`; kartu risiko memakai endpoint langsung `/api/risk` | `api/src/functions/mlRisk.js`, `src/services/riskService.js` |
| Retraining | Pipeline harian, freshness gate, training Azure ML, promotion gate, dan pointer model | `.github/workflows/ml-pipeline.yml`, `retrain_lean.py`, `freshness.py`, `promote.py` |

*[Sumber: hasil implementasi, 2026]*

---

## 4.4.1 Persiapan Artefak Model

### a. Dua jenis artefak yang harus dibedakan

Deployment model tidak cukup hanya dengan menyalin `model.pkl`. Ada dua kelompok artefak yang berbeda:

1. **Artefak training**, yaitu hasil lengkap proses pelatihan yang dipakai untuk audit dan reproduksi.
2. **Artefak serving**, yaitu file minimum yang dibutuhkan Function App untuk melakukan inferensi.

Artefak training dapat memuat `predictions_test.parquet` dan file pendukung lain. Artefak yang dipromosikan ke Blob untuk serving hanya memuat file yang benar-benar dibaca Function App. Pemisahan ini penting karena Function App tidak perlu mengunduh data prediksi test sebesar apa pun saat cold start.

**Tabel 4.26 Artefak model final dan fungsinya**

| File | Fungsi | Dipakai Function App? |
|---|---|---|
| `model.pkl` | Model LightGBM yang sudah dilatih | Ya |
| `preprocessor.pkl` | Objek `Preprocessor` untuk menyiapkan matriks fitur | Ya |
| `calibration.pkl` | Model kalibrasi isotonic | Ya |
| `feature_list.json` | Daftar 34 fitur dan kolom kategorikal | Ya |
| `thresholds.json` | Aturan top-5 Siaga dan top-10 Waspada | Ya |
| `metadata.json` | Versi model, waktu training, split, dan metadata data | Ya, untuk `/api/model/meta` |
| `metrics.json` | Metrik validasi dan test | Ya, untuk `/api/model/meta` |
| `predictions_test.parquet` | Prediksi test untuk audit dan analisis | Tidak |

*[Sumber: `models/lgbm_province_lean/lean-20261204/`, `artifacts/backup-20261207/model/`, 2026]*

Ukuran `model.pkl` sekitar 262 KB. Ukuran ini cukup kecil untuk diunduh saat Function App pertama kali memuat model. `preprocessor.pkl` bergantung pada kelas `src.training.preprocess.Preprocessor`; karena itu file `src/training/preprocess.py` wajib ikut di dalam zip Function App. Jika file tersebut tidak ikut, proses unpickle akan gagal walaupun `model.pkl` berhasil diunduh.

### b. Bundel serving

Function App tidak menghitung ulang lag, rolling, atau agregasi provinsi-hari saat menerima request. Perhitungan tersebut sudah dilakukan oleh job fitur. Function App hanya membaca bundel serving yang sudah berisi fitur siap pakai.

**Tabel 4.27 Isi bundel serving Gold v2**

| File | Isi | Karakteristik |
|---|---|---|
| `latest.parquet` | 38 provinsi pada tanggal terakhir | Satu baris per provinsi |
| `history.parquet` | Riwayat provinsi-hari | Dipakai untuk endpoint riwayat dan series |
| `manifest.json` | Metadata bundel | Tanggal terakhir, jumlah baris, jumlah provinsi, jumlah fitur |

*[Sumber: `data/processed/gold_v2/_serving/manifest.json` dan hasil job fitur, 2026]*

Pada snapshot lokal 4 Desember 2026, manifest mencatat 38 baris terbaru, 54.340 baris riwayat, dan 38 provinsi. Job fitur 6 Desember 2026 kemudian menghasilkan 54.568 baris. Pada pengujian live 9 Desember 2026, endpoint sudah menyajikan `valid_date` 2026-12-08 untuk 38 provinsi. Perubahan tanggal serving ini tidak otomatis mengubah model; model tetap menunjuk ke run yang sama sampai ada promosi baru.

Bundel serving memuat fitur, centroid provinsi, dan label. Function App hanya memakai kolom fitur dan identitas provinsi. Label tidak dipakai saat inference, tetapi tetap ada di riwayat untuk keperluan audit dan evaluasi retrospektif.

### c. Pointer, champion, dan state

Model tidak ditulis langsung ke dalam kode Function App. Model disimpan di Blob dan diakses melalui pointer. Ada tiga berkas JSON yang membentuk mekanisme pengelolaan model:

**Tabel 4.28 Berkas pointer dan state model**

| Berkas | Isi | Peran |
|---|---|---|
| `current.json` | `run_id`, `path`, `model_version`, `updated_at` | Menentukan model yang sedang disajikan |
| `champion.json` | Run champion, keputusan, alasan, metrik test | Menyimpan pembanding untuk kandidat berikutnya |
| `state.json` | Data version, tanggal data, tanggal label, jumlah baris, hash, feature count, metrik test | Menjadi pembanding freshness gate |
| `candidate.json` | Kandidat yang ditolak | Catatan audit tanpa mengubah model aktif |

*[Sumber: `artifacts/backup-20261207/current.json`, `champion.json`, `state.json`, 2026]*

Pada snapshot 7 Desember 2026, `current.json` berisi:

```json
{
  "run_id": "20261206T054620Z",
  "path": "models/province-d0d2/20261206T054620Z",
  "model_version": "20261206T054620Z",
  "updated_at": "2026-12-06T05:46:24.265670+00:00"
}
```

`state.json` mencatat data version `20261206T0544Z-47613425174`, `latest_date` 2026-11-30, `latest_label_complete_date` 2026-09-21, 54.340 baris, dan `feature_count` 35. Angka 35 adalah jumlah fitur kandidat pada manifest; model final memakai 34 fitur setelah `hotspot_count` dikeluarkan. Perbedaan ini perlu dijelaskan agar tidak dianggap tidak konsisten.

State tersebut juga mencatat `source: bootstrap-from-active-model`. Artinya, state gate diinisialisasi dari model yang sudah aktif saat mekanisme pointer mulai dipakai. Setelah inisialisasi itu, retraining harian mengikuti gate normal.

### d. Prinsip versi artefak

Artefak mengikuti aturan versi yang ketat:

- Setiap training menghasilkan direktori baru dengan `run_id` berformat `YYYYMMDDTHHMMSSZ`.
- Model version yang ditampilkan ke API adalah `lgbm-province-lean-<run_id>`.
- Data training memakai versi eksplisit `ml-province-day-local:<DATA_VERSION>`, bukan `@latest`.
- Model lama tidak ditimpa; artefak baru ditulis ke path baru.
- Rollback dilakukan dengan mengubah pointer, bukan dengan menimpa model aktif.

Dengan aturan ini, model yang disajikan dapat dilacak kembali ke run training, versi data, hash data, dan metrik test-nya.

---

## 4.4.2 Deployment Model pada Azure Function App

### a. Target deployment

Model disajikan melalui Function App tersendiri yang terpisah dari Function App dashboard. Pemisahan ini disengaja agar proses deployment model tidak mengganggu endpoint dashboard dan agar runtime Python untuk LightGBM tidak bercampur dengan runtime Node.js untuk dashboard.

**Tabel 4.29 Konfigurasi Function App model**

| Item | Nilai |
|---|---|
| Nama Function App | `georisk-province-func` |
| Resource group | `rg-georisk` |
| Lokasi | East Asia |
| Plan | Linux Consumption |
| Runtime | Python 3.12 |
| Fungsi | 8 route layanan |
| Identitas | System-assigned managed identity |
| Izin storage | `Storage Blob Data Reader` pada storage `georisk` |
| Model | `georisk-ml/models/province-d0d2/<run_id>/` |
| Serving | `georisk-ml/gold_v2/_serving/` |
| Zip deployment | `build/functionapp_v2.zip` |

*[Sumber: konfigurasi Azure dan `machine-learning/docs/planning/11-phase4-deployment.md`, 2026]*

Function App lama `georisk-platform-func` yang memakai Flex Consumption tidak dipakai. Pada lingkungan ini, deployment zip/Kudu untuk Flex Consumption ditolak, sehingga jalur yang benar-benar berjalan adalah Linux Consumption. Karena itu, penulisan “Flex Consumption” untuk Function App model tidak tepat.

### b. App settings

Function App membutuhkan beberapa app settings agar dapat menemukan model dan data serving.

**Tabel 4.30 App settings utama Function App**

| Setting | Nilai | Fungsi |
|---|---|---|
| `MODEL_ACCOUNT` | `georisk` | Nama storage account |
| `MODEL_CONTAINERS` | `georisk-ml` | Container artefak model dan serving |
| `MODEL_BASE` | `models/province-d0d2` | Folder dasar model |
| `MODEL_POINTER` | `models/province-d0d2/current.json` | Pointer model aktif |
| `MODEL_PATH` | `models/province-d0d2/lean-20261204` | Fallback jika pointer tidak tersedia |
| `MODEL_REFRESH_SECONDS` | `300` | Interval pemeriksaan pointer |
| `SERVING_PREFIX` | `gold_v2/_serving` | Lokasi `latest.parquet` dan `history.parquet` |
| `SCM_DO_BUILD_DURING_DEPLOYMENT` | `true` | Memaksa dependency dipasang saat deploy |

*[Sumber: `11-phase4-deployment.md` dan `function_app.py`, 2026]*

Ada satu catatan penting: `TOP_K_SIAGA` dan `TOP_K_WASPADA` pernah dicatat sebagai app settings, tetapi nilai top-k yang benar-benar dibaca oleh `score_province.py` berasal dari `thresholds.json`. Jika top-k ingin diubah, sumber yang harus diubah adalah `thresholds.json` dan artefak model, bukan hanya app settings.

### c. Build dan deployment

Deployment dijalankan oleh workflow `.github/workflows/deploy-function.yml`. Workflow ini terpicu ketika ada perubahan pada kode Function App, `src/deployment/**`, `src/training/preprocess.py`, environment Azure ML, atau workflow itu sendiri. Deployment juga dapat dijalankan manual melalui `workflow_dispatch`.

**Tabel 4.31 Tahapan build dan deployment Function App**

| Tahap | Perintah atau aksi | Tujuan |
|---|---|---|
| 1 | Checkout repository | Mengambil kode terbaru |
| 2 | Azure login dengan OIDC | Autentikasi tanpa kredensial statis |
| 3 | Setup Python 3.12 | Menyamakan versi build |
| 4 | Install `pydantic-settings` dan `python-dotenv` | Dependency build |
| 5 | `python -m scripts.build_functionapp` | Membuat zip Function App |
| 6 | `az functionapp deployment source config-zip --build-remote true` | Deploy dan pasang dependency di Azure |
| 7 | Verifikasi `/api/health` hingga 20 percobaan | Memastikan aplikasi hidup |

*[Sumber: `.github/workflows/deploy-function.yml`, 2026]*

Perintah deployment yang dipakai:

```bash
python -m scripts.build_functionapp

az functionapp deployment source config-zip \
  -g rg-georisk \
  -n georisk-province-func \
  --src build/functionapp_v2.zip \
  --build-remote true
```

`--build-remote true` bukan pilihan opsional dalam praktik. Tanpa remote build, deployment dapat terlihat berhasil tetapi dependency Python tidak terpasang, sehingga seluruh route mengembalikan 404. Remote build memaksa Azure memasang `requirements.txt` di lingkungan Function App.

Zip yang dihasilkan hanya berisi kode, bukan model. Pada build terakhir, zip berisi 8 file:

```text
function_app.py
host.json
requirements.txt
src/__init__.py
src/deployment/__init__.py
src/deployment/score_province.py
src/training/__init__.py
src/training/preprocess.py
```

Ukuran zip sekitar 8,9 KB. Model dan data serving tetap berada di Blob. Konsekuensinya, promosi model tidak memerlukan deploy ulang Function App; cukup mengubah pointer `current.json`.

### d. Alur deployment dan pemuatan model

Alur deployment dan pemuatan model dapat diringkas sebagai berikut:

```text
Git push / workflow_dispatch
        |
        v
build_functionapp.py
  -> zip kode + src/deployment + src/training/preprocess
        |
        v
az functionapp deployment source config-zip --build-remote true
        |
        v
Function App cold start
  -> baca current.json dari Blob
  -> unduh model.pkl, preprocessor.pkl, calibration.pkl, feature_list.json,
     thresholds.json, metadata.json, metrics.json
  -> init score_province
        |
        v
GET /api/health berhasil
```

Saat cold start, Function App mengunduh artefak model dari Blob ke direktori sementara. Setelah model dimuat, request berikutnya memakai model di memori. Pointer `current.json` diperiksa ulang setiap 300 detik. Jika `run_id` berubah, model dimuat ulang tanpa restart Function App.

Data serving memiliki cache terpisah selama 600 detik. Dengan demikian, ada dua siklus yang berbeda:

- **Model** berubah hanya saat promotion gate memindahkan `current.json`.
- **Data serving** berubah setiap job fitur memperbarui `latest.parquet` dan `history.parquet`.

Pemisahan ini menjelaskan mengapa pada 9 Desember 2026 endpoint dapat menyajikan data tanggal 2026-12-08 sementara versi model tetap `20261206T054620Z`.

### e. Operasional dan batasan deployment

Beberapa karakteristik operasional yang perlu dicatat:

- Function App memakai Linux Consumption, sehingga instance dapat dingin dan mengalami cold start.
- Pada pengujian warm, `/api/health` merespons sekitar 0,4 detik dan `/api/risk/latest` sekitar 0,7 detik.
- Cold start dapat mencapai 4–5 detik; karena itu timeout frontend diset 20 detik.
- Application Insights dipakai untuk log dan error.
- CORS masih `*` untuk demo; pembatasan ke domain produksi belum dilakukan.
- Linux Consumption akan mencapai end of life pada 2028, sehingga migrasi ke plan yang lebih baru perlu direncanakan.

---

## 4.4.3 Implementasi Endpoint API

### a. Daftar route

Function App mengekspos delapan route. Route GET bersifat anonymous agar dapat dipanggil dashboard tanpa menyimpan function key di browser. Route POST memakai autentikasi function key.

**Tabel 4.32 Delapan route Function App model**

| Method | Route | Auth | Fungsi | Keluaran utama |
|---|---|---|---|---|
| GET | `/api/health` | Anonymous | Status layanan | Status, path model, run_id, pointer |
| GET | `/api/provinces` | Anonymous | Daftar provinsi | 38 provinsi + centroid |
| GET | `/api/risk` | Anonymous | Adapter kartu UI | Skor 0–100, level, confidence, drivers |
| GET | `/api/risk/latest` | Anonymous | Skor terbaru seluruh provinsi | 38 prediksi + rank + tier |
| GET | `/api/risk/history` | Anonymous | Riwayat satu provinsi | Deret probabilitas dan label aktual |
| GET | `/api/series` | Anonymous | Data grafik | Metrik harian provinsi |
| GET | `/api/model/meta` | Anonymous | Metadata model | Versi, waktu training, metrik, fitur |
| POST | `/api/predict` | Function key | Batch inference | Probabilitas, rank, tier, drivers |

*[Sumber: `azure/functions/function_app.py`, 2026]*

### b. Pemuatan model dan data

Saat pertama kali dipanggil, Function App menjalankan `load_model()`. Fungsi ini:

1. Membaca `current.json` dari container `georisk-ml`.
2. Mengambil `path` dan `run_id`.
3. Mengunduh tujuh file model yang dibutuhkan ke direktori sementara.
4. Memanggil `init(model_dir)` pada `score_province.py`.
5. Menyimpan path dan run_id di memori.

Jika `current.json` tidak ada atau gagal dibaca, Function App memakai `MODEL_PATH` sebagai fallback. Fallback ini berguna saat pertama kali deployment, tetapi bukan jalur utama.

Data serving dibaca dari `gold_v2/_serving/latest.parquet` dan `history.parquet`. Keduanya di-cache selama 600 detik. Function App tidak menulis ke Gold dan tidak menghitung ulang fitur; ia hanya membaca snapshot yang sudah dibentuk oleh job fitur.

### c. Alur inference

Alur inference di dalam `score_province.py` adalah:

```text
Dataframe fitur
    -> pilih 34 fitur sesuai feature_list.json
    -> preprocessor.transform_matrix()
    -> model.predict_proba()
    -> kalibrasi isotonic
    -> ranking per tanggal
    -> penentuan tier top-k
    -> top_drivers dari pred_contrib
    -> respons JSON
```

Secara lebih teknis:

1. Payload dinormalisasi menjadi list of records.
2. Kolom yang hilang diperiksa; jika ada fitur yang tidak lengkap, request ditolak dengan `ValueError`.
3. Matriks fitur dibentuk oleh `preprocessor`.
4. LightGBM menghasilkan probabilitas mentah.
5. Kalibrasi isotonic diterapkan pada probabilitas.
6. Jika batch berisi lebih dari satu baris, ranking dihitung per tanggal.
7. Tier ditentukan dari rank dan ambang probabilitas.
8. `top_drivers` dihitung dari kontribusi prediksi LightGBM (`pred_contrib=True`) dan diambil tiga fitur dengan kontribusi absolut terbesar.

`top_drivers` adalah kontribusi lokal untuk prediksi tertentu, bukan feature importance global. Ini penting karena dashboard menampilkan drivers sebagai penjelas skor, bukan sebagai persentase importance model.

### d. Aturan tier dan level UI

Function App membedakan **tier operasional** dan **level UI**. Tier ditentukan oleh top-k; level adalah terjemahan untuk kartu dashboard.

**Tabel 4.33 Aturan tier dan level UI**

| Kondisi | Tier | `risk_flag` | Level UI |
|---|---|---:|---|
| Rank ≤ 5 dan probabilitas ≥ 0,10 | `SIAGA` | 1 | `tinggi` |
| Rank ≤ 10 dan probabilitas ≥ 0,05 | `WASPADA` | 0 | `sedang` |
| Probabilitas ≥ 0,50 | mengikuti tier | 0 atau 1 | `ekstrem` |
| Lainnya | `NORMAL` | 0 | `rendah` |

*[Sumber: `function_app.py` dan `score_province.py`, 2026]*

`risk_flag` tidak berarti “ada kebakaran”. Nilai 1 hanya menandai tier `SIAGA`, sedangkan `WASPADA` tetap 0. Pada musim hujan, semua provinsi dapat berstatus `NORMAL` meskipun ada provinsi dengan rank 1 karena probabilitasnya di bawah 0,05. Kondisi ini bukan bug, melainkan konsekuensi aturan top-k yang memakai ambang minimum.

Satu batas implementasi yang perlu dicatat: tier top-k hanya dihitung ketika payload berisi lebih dari satu baris. Prediksi satu baris mengembalikan `rank: null` dan `tier: NORMAL`. Untuk kartu provinsi, Function App selalu menilai seluruh 38 provinsi terlebih dahulu, sehingga tier tetap dihitung dalam konteks batch.

### e. Kontrak respons

Bentuk respons tidak seragam. Endpoint adapter dan metadata dibungkus `{ "data": ... }`, sedangkan endpoint daftar dan riwayat mengembalikan objek atau array langsung.

Contoh `/api/risk?province=33`:

```json
{
  "data": {
    "province": { "code": "33", "name": "Jawa Tengah" },
    "score": 0.3,
    "level": "rendah",
    "confidence": 0.0026,
    "horizonDays": 3,
    "drivers": [
      { "label": "days_since_scar", "weight": 0.333 },
      { "label": "scar_pixels_30d", "weight": 0.333 },
      { "label": "wind_direction_mean", "weight": 0.333 }
    ],
    "model": {
      "name": "lgbm-province-lean",
      "version": "lgbm-province-lean-20261206T054620Z",
      "trainedAt": null
    }
  },
  "updatedAt": "2026-12-08T00:00:00Z"
}
```

Contoh `/api/risk/latest` (diringkas):

```json
{
  "valid_date": "2026-12-08",
  "horizon": "D0-D2",
  "model_version": "lgbm-province-lean-20261206T054620Z",
  "topk": {
    "siaga": 5,
    "waspada": 10,
    "min_probability_siaga": 0.1,
    "min_probability_waspada": 0.05
  },
  "count": 38,
  "predictions": [
    {
      "province": "Bali",
      "date": "2026-12-08",
      "risk_probability": 0.0026,
      "risk_flag": 0,
      "rank": 1,
      "tier": "NORMAL",
      "top_drivers": ["days_since_scar", "wind_direction_mean", "precip_3d"]
    }
  ]
}
```

Beberapa aturan penting dalam kontrak:

- `score` adalah `risk_probability × 100`; nilai 0,3 berarti 0,3%, bukan 30%.
- `confidence` adalah probabilitas 0–1.
- `drivers[].weight` pada adapter dibagi rata `1 / jumlah driver`; nilainya bukan feature importance.
- `model.trainedAt` pada `/api/risk` selalu `null`; tanggal training diambil dari `/api/model/meta`.
- `days` pada `/api/risk` diterima tetapi horizon tetap 3 hari (`D0-D2`).
- `/api/risk/latest?province=` menerima nama provinsi, bukan kode.
- `/api/risk/history` dan `/api/series` juga menerima nama provinsi.
- `/api/provinces` tidak mengembalikan kode provinsi; kode dipetakan dari data wilayah atau adapter `/api/risk`.

### f. BFF dan API eksternal

Frontend tidak selalu memanggil Function App secara langsung. Ada dua jalur yang benar-benar dipakai:

1. **Kartu risiko pada halaman peta/wilayah** memanggil langsung Function App melalui `fetchRisk()` dan `fetchModelMeta()` di `src/services/riskService.js`.
2. **Panel prediksi pada dashboard** memanggil BFF Static Web App pada `/api/ml/*`, lalu BFF meneruskan ke Function App melalui `api/src/shared/mlClient.js`.

BFF menyediakan route:

```text
GET  /api/ml/risk
GET  /api/ml/risk/latest
GET  /api/ml/risk/history
GET  /api/ml/model/meta
GET  /api/ml/series
POST /api/ml/predict
```

BFF memakai `ML_API_BASE_URL` dan, untuk POST, `ML_FUNCTION_KEY`. Function key tidak boleh ditaruh di frontend. BFF juga menyediakan jalur eksternal `/api/ext/ml/*` dengan token HMAC 12 jam, registration key, dan rate limit; jalur ini tidak dipakai dashboard.

---

## 4.4.4 Pengujian Inference dan Integrasi Frontend

### a. Pengujian unit dan inference lokal

Pengujian inference mencakup dua lapis:

1. **Unit test** untuk memastikan model dapat memuat 38 baris terbaru, menghasilkan probabilitas 0–1, rank 1–38, dan tier yang hanya berasal dari himpunan `SIAGA`, `WASPADA`, `NORMAL`.
2. **Pengujian batch** untuk memastikan endpoint POST dapat menerima payload 34 fitur dan mengembalikan prediksi.

Seluruh suite test pada `machine-learning/tests` lulus, dengan 5 test dilewati. Test `test_score_province.py` memakai artefak model yang tersedia di repository, sedangkan pengujian live memakai pointer model aktif di Blob.

### b. Pengujian endpoint live

Pengujian dilakukan pada 9 Desember 2026 (UTC 8 Desember 2026, 19.09) terhadap endpoint live.

**Tabel 4.34 Hasil pengujian endpoint live**

| Uji | Hasil | Bukti |
|---|---|---|
| `GET /api/health` | 200 | `status: ok`, `model_path: models/province-d0d2/20261206T054620Z`, `model_run_id: 20261206T054620Z` |
| `GET /api/model/meta` | 200 | Versi `lgbm-province-lean-20261206T054620Z`, PR-AUC 0,9079, ROC-AUC 0,9474, Brier 0,0847, 34 fitur |
| `GET /api/risk/latest` | 200 | 38 provinsi, `valid_date: 2026-12-08`, `horizon: D0-D2` |
| `GET /api/risk?province=33` | 200 | Jawa Tengah, `score: 0.3`, `level: rendah`, `confidence: 0.0026` |
| `GET /api/provinces` | 200 | 38 provinsi, centroid tersedia |
| `GET /api/risk/history?province=Riau&days=5` | 200 | 5 titik, 2026-12-04 sampai 2026-12-08 |
| `GET /api/series?province=Riau&metrics=hotspot_count,frp_max,scar_pixels_30d&start=2026-12-01` | 200 | 8 titik, data terakhir 2026-12-08 |
| `POST /api/predict` (3 baris, function key) | 200 | 3 prediksi, model version aktif, rank dan tier dihitung dalam batch |
| BFF `GET /api/ml/risk/latest` | 200 | 38 provinsi, model version aktif |
| BFF `GET /api/ml/risk?province=33` | 200 | Mengembalikan kontrak `{data: ...}` yang sama |
| BFF `GET /api/ml/model/meta` | 200 | Versi dan metrik model aktif |

*[Sumber: pengujian live 9 Desember 2026]*

Pada pengujian ini, seluruh 38 provinsi berstatus `NORMAL` karena probabilitas tertinggi hanya 0,0026. Ini terjadi karena tanggal 8 Desember 2026 berada di musim hujan. Kondisi ini justru menunjukkan aturan ambang bekerja: rank 1 tidak otomatis menjadi `SIAGA` jika probabilitasnya di bawah 0,10.

Waktu respons warm yang terukur:

**Tabel 4.35 Waktu respons warm endpoint**

| Endpoint | Waktu |
|---|---:|
| `/api/health` | sekitar 0,40 detik |
| `/api/risk/latest` | sekitar 0,74 detik |
| BFF `/api/ml/risk/latest` | sekitar 0,73 detik |

Angka ini bukan SLA. Cold start Linux Consumption dapat membuat request pertama lebih lambat, sehingga frontend memakai timeout 20 detik.

### c. Pengujian batch inference

Pengujian `POST /api/predict` dilakukan dengan tiga baris fitur dari bundel serving. Endpoint mengembalikan 200 dan tiga prediksi dengan model version `lgbm-province-lean-20261206T054620Z`. Karena payload berisi tiga baris, ranking dihitung dalam batch tersebut, bukan dalam konteks 38 provinsi.

Hasil ini membuktikan bahwa:

- Function key diterima.
- Payload 34 fitur dapat diproses.
- Preprocessing dan kalibrasi berjalan.
- Ranking dan tier dihitung untuk batch.
- Respons menyertakan `top_drivers`.

Pengujian ini tidak boleh dipakai untuk menilai performa model karena hanya memakai tiga baris dan bukan test set.

### d. Pengujian integrasi frontend dan BFF

Integrasi frontend diuji pada level kontrak HTTP, bukan hanya pada tampilan visual. Hasilnya:

**Tabel 4.36 Hasil pengujian integrasi frontend dan BFF**

| Jalur | Hasil | Catatan |
|---|---|---|
| Langsung ke Function App `/api/risk?province=33` | 200 | Dipakai kartu risiko peta/wilayah |
| Langsung ke Function App `/api/model/meta` | 200 | Dipakai panel model |
| BFF `/api/ml/risk/latest` | 200 | Dipakai panel prediksi dashboard |
| BFF `/api/ml/risk?province=33` | 200 | Meneruskan kontrak adapter |
| BFF `/api/ml/model/meta` | 200 | Meneruskan metadata model |

*[Sumber: pengujian live 9 Desember 2026]*

Beberapa konfigurasi frontend yang harus benar:

- `VITE_SHOW_MLOPS=true`; jika tidak, kartu risiko tidak ditampilkan.
- `VITE_ML_API_BASE_URL=https://georisk-province-func.azurewebsites.net` untuk jalur langsung.
- `ML_API_BASE_URL` pada Static Web App untuk BFF.
- `ML_FUNCTION_KEY` hanya di sisi server/BFF, bukan di bundle frontend.
- `ML_TOKEN_SECRET` dan `ML_REGISTRATION_KEY` hanya untuk API eksternal.

Frontend juga harus memetakan kode provinsi Papua karena data wilayah web masih memakai 34 provinsi, sedangkan model memakai 38 provinsi:

**Tabel 4.37 Peta kode provinsi Papua**

| Nama provinsi | Kode model | Kode data web lama |
|---|---|---|
| Papua | `91-A` | `91` |
| Papua Barat | `92-A` | `92` |
| Papua Pegunungan | `91-B` | belum ada |
| Papua Selatan | `91-C` | belum ada |
| Papua Tengah | `91-D` | belum ada |
| Papua Barat Daya | `92-B` | belum ada |

Jika endpoint gagal, `riskService.js` mengembalikan `null`; komponen wajib menyembunyikan kartu atau menampilkan “belum aktif”. Frontend tidak boleh mengarang angka pengganti. Semua tampilan skor juga harus menyertakan disclaimer bahwa hasil model bukan peringatan resmi BMKG/BPBD.

---

## 4.4.5 Mekanisme Retraining

### a. Pemicu dan orkestrasi

Retraining tidak dijalankan buta setiap hari. Pipeline harian **mencoba** retraining, lalu freshness gate menentukan apakah training benar-benar dijalankan. Workflow utamanya adalah `.github/workflows/ml-pipeline.yml`.

```text
12.00 WIB (05.00 UTC)
        |
        v
GitHub Actions georisk-daily-pipeline
        |
        +-- ingest ke Bronze (Azure ML)
        +-- Bronze -> Silver -> Gold (Synapse)
        +-- bangun Gold v2 + _serving (Azure ML)
        +-- baca latest.json + state.json
        +-- freshness gate
        |      +-- gagal -> retrain dilewati, serving tetap diperbarui
        |      +-- lolos -> data asset versi eksplisit
        |                    +-- train_job.yml di Azure ML
        |                         +-- retrain_lean.py
        |                              +-- promotion gate
        |                                   +-- ditolak -> candidate.json
        |                                   +-- diterima -> current.json
        +-- verifikasi /api/health dan /api/risk/latest
```

Jadwal 12.00 WIB dipilih karena data FIRMS NRT untuk tanggal berjalan biasanya baru tersedia sekitar pukul 10.00 WIB. Jadwal lama 05.30 WIB pernah gagal pada ingest karena data FIRMS belum tersedia.

Workflow memakai `concurrency` group `georisk-daily-pipeline` dengan `cancel-in-progress: false`, sehingga dua run tidak berjalan bersamaan. Autentikasi Azure memakai OIDC. Login diulang sebelum retraining karena assertion OIDC hanya berlaku sekitar lima menit, sedangkan job fitur dapat berjalan lebih lama.

### b. Freshness gate

Freshness gate diimplementasikan di `src/pipelines/freshness.py` dan dipanggil melalui `scripts/check_freshness.py`. Gate membandingkan manifest fitur baru dengan `state.json` model champion.

**Tabel 4.38 Pemeriksaan freshness gate**

| No | Pemeriksaan | Aturan |
|---:|---|---|
| 1 | `validation_passed` | Validasi dataset harus `true` |
| 2 | `rows_positive` | Jumlah baris > 0 |
| 3 | `label_complete_rate` | Minimal 0,75 |
| 4 | `latest_date` | Tanggal terbaru harus ada |
| 5 | `requested_end_reached` | Selisih tanggal maksimal 2 hari |
| 6 | `weather_fresh` | Cuaca maksimal tertinggal 2 hari |
| 7 | `air_quality_fresh` | Kualitas udara maksimal tertinggal 2 hari |
| 8 | `firms_fresh` | FIRMS maksimal tertinggal 3 hari |
| 9 | `scar_available` | Tanggal scar harus tersedia |
| 10 | `new_features` | Tanggal fitur harus lebih baru dari state |
| 11 | `row_count_stable` | Jumlah baris minimal 90% dari run sebelumnya |
| 12 | `new_hash` | SHA-256 data harus berbeda dari data champion |
| 13 | `new_labels` | Tanggal label harus lebih baru dari label champion |
| 14 | `feature_schema_stable` | Jumlah fitur harus sama |
| 15 | `feature_config_stable` | Hash konfigurasi fitur harus sama |

*[Sumber: `src/pipelines/freshness.py`, 2026]*

Jika `state.json` belum ada, gate memasuki mode bootstrap dan menjalankan retrain pertama. Jika gate gagal:

- Data asset baru tidak dibuat.
- Retrain tidak dijalankan.
- Model champion tidak berubah.
- Fitur dan `_serving` tetap diperbarui oleh feature job.
- Workflow mencatat warning, bukan menggagalkan seluruh pipeline.

Kegagalan yang paling sering terjadi adalah `new_labels`, karena MCD64A1 memiliki latensi. Data fitur bisa sudah mencapai November atau Desember, sedangkan label terakhir masih September. Ini kondisi normal, bukan error.

### c. Retraining di Azure ML

Jika gate lolos, workflow:

1. Mengunduh `ml_province_day.parquet` dari `gold_v2/runs/<DATA_VERSION>/`.
2. Membuat data asset `ml-province-day-local:<DATA_VERSION>`.
3. Menjalankan `train_job.yml` dengan data asset versi eksplisit.
4. Menunggu job hingga selesai.
5. Menjalankan promotion gate di dalam job.

Job retraining memakai:

**Tabel 4.39 Komponen job retraining**

| Komponen | Nilai |
|---|---|
| Entrypoint | `src/pipelines/retrain_lean.py` |
| Compute | `georisk-cluster` |
| Environment | `georisk-training-env` |
| Model | LightGBM lean D0–D2 |
| Fitur | 34 |
| Data | `ml-province-day-local:<DATA_VERSION>` |
| Output | model dan artefak per `run_id` |

*[Sumber: `azure/pipelines/train_job.yml`, 2026]*

Di dalam `retrain_lean.py`:

1. Dataset dimuat dan hanya baris `label_complete=True` yang dipakai.
2. Split temporal dijalankan dengan default:
   - Train sampai 31 Desember 2025.
   - Validasi 1 Januari–30 Juni 2026.
   - Test 1 Juli–28 September 2026.
3. Purge dua hari diterapkan di akhir train dan validasi karena label memakai jendela D–D+2.
4. Preprocessor di-fit pada train.
5. LightGBM dilatih dengan hyperparameter tetap:
   - `num_leaves=15`
   - `learning_rate=0.03`
   - `n_estimators=2000`
   - `min_child_samples=20`
   - `feature_fraction=0.8`
   - `lambda_l2=1.0`
   - `scale_pos_weight=1`
   - `random_state=42`
6. Early stopping 50 ronde memakai validasi.
7. Kalibrasi isotonic di-fit pada validasi.
8. Ambang top-5/top-10 dibekukan di `thresholds.json`.
9. Artefak dan `metrics.json` ditulis ke direktori run baru.

Tidak ada tuning hyperparameter ulang, tidak ada SMOTE, dan tidak ada pemilihan fitur ulang saat retraining harian. Tujuannya agar perubahan performa dapat diatribusikan kepada data, bukan kepada perubahan konfigurasi yang tidak tercatat.

### d. Promotion gate

Kandidat tidak langsung menggantikan champion. `promote.py` membandingkan kandidat dengan `champion.json`.

**Tabel 4.40 Ambang promotion gate**

| Syarat | Aturan |
|---|---|
| Champion belum ada | Kandidat pertama langsung dipromosikan |
| PR-AUC kandidat | ≥ PR-AUC champion − 0,005 |
| Brier kandidat | ≤ Brier champion + 0,005 |
| PR-AUC minimum | ≥ 0,5 |
| Data berubah | SHA-256 data kandidat ≠ SHA-256 data champion |

*[Sumber: `src/pipelines/promote.py`, 2026]*

Jika kandidat ditolak:

- `candidate.json` ditulis sebagai catatan.
- `champion.json` dan `current.json` tidak berubah.
- Model lama tetap dipakai.

Jika kandidat diterima:

- Artefak diunggah ke `models/province-d0d2/<run_id>/`.
- `champion.json` diperbarui.
- `current.json` diubah ke run baru.
- `state.json` diperbarui dengan data version, tanggal, hash, feature count, dan metrik test.

Promotion gate bersifat **non-inferiority**, bukan “harus lebih baik”. Kandidat boleh dipromosikan jika performanya tidak turun melewati toleransi, selama data berubah dan PR-AUC masih di atas 0,5.

### e. Pointer, serving, dan rollback

Setelah promosi, Function App tidak perlu di-deploy ulang. Ia membaca `current.json` setiap 300 detik. Jika `run_id` berubah, model baru dimuat.

Rollback dilakukan dengan mengubah `current.json` kembali ke run sebelumnya. Function App akan memuat ulang model dalam waktu paling lama sekitar 300 detik atau setelah restart. Model lama tetap tersimpan di Blob dan tidak ditimpa.

### f. Bukti implementasi retraining

**Tabel 4.41 Bukti implementasi retraining pada 6–9 Desember 2026**

| Item | Nilai |
|---|---|
| Run model aktif | `20261206T054620Z` |
| Model version | `lgbm-province-lean-20261206T054620Z` |
| Waktu training | 2026-12-06 05:46:21 UTC |
| Data version | `20261206T0544Z-47613425174` |
| Tanggal data | 2026-11-30 |
| Tanggal label lengkap | 2026-09-21 |
| Jumlah baris training | 54.340 |
| Feature count di state | 35 fitur kandidat |
| Fitur model | 34 fitur setelah `hotspot_count` dikeluarkan |
| PR-AUC test | 0,9079 |
| ROC-AUC test | 0,9474 |
| Brier test | 0,0847 |
| Serving live | `valid_date` 2026-12-08, 38 provinsi |

*[Sumber: `current.json`, `state.json`, `champion.json`, dan pengujian live, 2026]*

Pada 6 Desember 2026, job fitur pukul 08.20 menghasilkan snapshot 54.568 baris. Gate gagal hanya pada `new_labels` karena label terakhir masih 21 September 2026. Retrain dilewati, tetapi fitur dan `_serving` tetap diperbarui. Model 20261206T054620Z tetap aktif, dan pada 9 Desember 2026 endpoint menyajikan data 2026-12-08. Ini contoh konkret bahwa model dan data serving memiliki siklus yang berbeda.

### g. Batas mekanisme retraining

Beberapa batas perlu ditulis apa adanya:

- **Retrain bergantung pada label baru.** Selama MCD64A1 belum merilis label baru, retrain tidak berjalan meskipun fitur sudah segar.
- **Split produksi masih tetap.** `train_job.yml` tidak mengirim tanggal split baru, sehingga retraining harian memakai split 2023–2025 / 2026 H1 / 2026 H2 yang sama. Rolling-origin tiga fold adalah eksperimen terpisah melalui `backtest_job.yml`, bukan bagian otomatis workflow harian.
- **Promosi otomatis tanpa approval manual.** Kandidat dapat menggantikan champion selama lolos ambang non-inferiority.
- **Belum ada monitoring drift otomatis.** Gate memeriksa kesegaran dan performa test, tetapi belum ada job terpisah yang memantau pergeseran distribusi fitur atau performa retrospektif.
- **Rollback masih manual.** Pointer memudahkan rollback, tetapi belum ada tombol atau otomasi approval.
- **Pipeline retrain bulanan bukan jalur utama.** `retrain_pipeline.yml` tersedia sebagai jalur monitoring/cadangan dan default-nya `--no-promote`; jalur produksi aktif adalah workflow harian bergate.

---

## 4.4.6 Ringkasan Hasil Deployment dan Inference

Implementasi 4.4 menunjukkan bahwa model tidak berhenti pada `metrics.json`. Model dibungkus menjadi artefak serving, dipasang pada Function App Python 3.12 Linux Consumption, diakses melalui pointer di Blob, dan disajikan melalui delapan route. Pada pengujian 9 Desember 2026, endpoint live mengembalikan 38 provinsi, model version `lgbm-province-lean-20261206T054620Z`, dan data serving 2026-12-08. Pengujian unit, batch inference, endpoint live, dan BFF semuanya berhasil.

Retraining dijalankan sebagai proses bergate: pipeline harian menyiapkan data, freshness gate menahan retrain jika data atau label belum layak, Azure ML melatih kandidat dengan data version eksplisit, dan promotion gate membandingkan kandidat dengan champion. Jika gate gagal, model lama tetap melayani prediksi sementara data serving tetap diperbarui. Mekanisme ini membuat perubahan model dapat diaudit, tidak bergantung pada deploy ulang, dan dapat dikembalikan melalui pointer.

Yang perlu ditekankan adalah batasnya: model hanya level provinsi, performa tinggi pada test 2026 H2 tidak otomatis berlaku pada musim rendah, CORS masih demo, monitoring drift belum otomatis, dan split produksi belum bergerak mengikuti waktu. Dengan menuliskan batas ini, hasil deployment dapat dibaca sebagai implementasi yang nyata, bukan klaim produksi yang berlebihan.

---

## Rujukan Implementasi

**Tabel 4.42 Rujukan berkas implementasi**

| Komponen | Berkas |
|---|---|
| Function App | `machine-learning/azure/functions/function_app.py` |
| Inference | `machine-learning/src/deployment/score_province.py` |
| Build zip | `machine-learning/scripts/build_functionapp.py` |
| Bundel serving | `machine-learning/scripts/build_serving_bundle.py` |
| Deployment Function App | `.github/workflows/deploy-function.yml` |
| Pipeline harian | `.github/workflows/ml-pipeline.yml` |
| Retraining | `machine-learning/src/pipelines/retrain_lean.py` |
| Freshness gate | `machine-learning/src/pipelines/freshness.py` |
| Promotion gate | `machine-learning/src/pipelines/promote.py` |
| Job training | `machine-learning/azure/pipelines/train_job.yml` |
| Pipeline retrain cadangan | `machine-learning/azure/pipelines/retrain_pipeline.yml` |
| Backtest rolling-origin | `machine-learning/azure/pipelines/backtest_job.yml` |
| BFF ML | `api/src/functions/mlRisk.js`, `api/src/shared/mlClient.js` |
| Frontend service | `src/services/riskService.js` |
| Handoff endpoint | `docs/handoff-web-ml-api.md` |
| Deployment Function App | `machine-learning/docs/planning/11-phase4-deployment.md` |
