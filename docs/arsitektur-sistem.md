# Arsitektur Sistem GeoRisk

Dokumen ini menjadi sumber acuan tunggal untuk arsitektur GeoRisk. Isinya hanya
komponen dan alur yang **sudah diimplementasikan** di repositori, bukan rencana
masa depan. Diagram utama tersedia dalam format Draw.io dan PNG:

- `docs/assets/bab4/arsitektur-sistem.drawio` — halaman 1 arsitektur sistem,
  halaman 2 MLOps dan freshness gate.
- `docs/assets/bab4/arsitektur-sistem.png` — gambar untuk Bab 4.1.
- `docs/assets/bab4/mlops-freshness-gate.png` — gambar pendukung MLOps.

Diagram dihasilkan dari satu definisi layout di
`docs/architecture_diagram.py`, sehingga versi Draw.io dan PNG selalu berasal
dari node dan edge yang sama.

## 1. Ringkasan

GeoRisk adalah sistem pemantauan lingkungan dan prediksi risiko karhutla yang
menggabungkan empat sumber data publik, Medallion Architecture pada Azure,
API web, aplikasi React, notifikasi Telegram, dan pipeline MLOps harian.
Sistem berjalan dalam dua jalur data yang terpisah:

1. **Jalur dashboard dan web** — Gold platform (8 dataset) dibaca oleh Azure
   Functions Node 20; sebagian route dashboard memakai Synapse serverless SQL.
2. **Jalur prediksi ML** — Gold v2 di container `georisk-ml` dibangun oleh
   Azure ML feature job, dipakai untuk retrain LightGBM, lalu disajikan oleh
   Function App Python `georisk-province-func` melalui BFF `/api/ml/*`.

Pemisahan ini penting: `composite_risk_score` pada dashboard adalah skor
berbasis aturan dari Gold platform, sedangkan `risk_probability` adalah
keluaran model ML. Keduanya tidak boleh disamakan.

## 2. Prinsip implementasi

- **Bronze tidak diubah.** Seluruh pembersihan dan deduplikasi dilakukan di
  Silver. Gold hanya berisi data siap saji.
- **Data mentah dan data turunan dipisahkan tegas.** Peramban tidak pernah
  membaca storage secara langsung; kredensial tetap di sisi server.
- **Dua Gold, dua tujuan.** Gold platform untuk dashboard dan web; Gold v2
  untuk fitur dan model ML.
- **Batch harian, bukan streaming.** Jadwal produksi berjalan sekali sehari
  pada 12.00 WIB; tidak ada Azure Data Factory maupun Event Hub.
- **Serving model memakai pointer.** Function App membaca `current.json` dan
  memuat ulang model tanpa deploy ulang.
- **Otomasi dapat diaudit.** Setiap batch memiliki manifest, versi data, job
  ID, dan hasil gate.
- **Gagal gate bukan gagal pipeline.** Retrain dilewati, tetapi fitur dan
  serving tetap diperbarui.

## 3. Komponen

| Lapisan | Komponen | Peran |
| --- | --- | --- |
| Sumber data | NASA FIRMS | hotspot, FRP, brightness, confidence |
| Sumber data | Open-Meteo Air Quality | PM2.5, PM10, CO, NO2, SO2, O3, US AQI |
| Sumber data | Open-Meteo Weather | suhu, kelembapan, hujan, angin, tekanan |
| Sumber data | MCD64A1 Burned Area | label D0–D2 dan fitur scar |
| Sumber data | MAGMA / PVMBG | status gunung api untuk dashboard; bukan fitur ML |
| Orkestrasi | GitHub Actions `ml-pipeline.yml` | pipeline harian dan CI/CD |
| Orkestrasi | Azure ML workspace `georisk-ml-ws` | job ingest, fitur, retrain, data asset |
| Orkestrasi | Logic Apps `georisk-fallback`, `georisk-warmup` | pemicu cadangan dan anti cold start |
| Ingesti | Azure ML `ingest_job.yml` | menarik data harian ke Bronze |
| Lakehouse | ADLS Gen2 `georisk` | container `bronze`, `silver`, `gold`, `synapse` |
| Transformasi | Synapse pipeline `pl_bronze_to_silver_to_gold` | Spark Bronze → Silver → Gold |
| Transformasi | Spark pool `sparkgeorisk` | eksekusi notebook PySpark |
| Serving web | Azure Functions Node 20 | 10 endpoint Gold + 3 route dashboard + BFF + API eksternal |
| Serving SQL | Synapse serverless `synapse-georisk-ondemand` | database `tcba_dashboard`, view `OPENROWSET` |
| Serving ML | Function App `georisk-province-func` | 8 route layanan, Python 3.12, Linux Consumption |
| Aplikasi | Azure Static Web Apps `Website-GeoRisk` | frontend React + Vite + Leaflet + Chart.js |
| Penyimpanan ML | container `georisk-ml` | snapshot, `feature_seed`, `gold_v2`, `models` |
| Notifikasi | Timer Function App + Telegram | alert tiap 3 jam dan digest 07.00 WIB |

## 4. Alur end-to-end

### 4.1 Batch harian

1. **12.00 WIB (05.00 UTC)** GitHub Actions menjalankan
   `.github/workflows/ml-pipeline.yml` dengan cron `0 5 * * *` atau
   `workflow_dispatch`.
2. **Ingest** — Azure ML menjalankan `ingest_job.yml`. Data FIRMS, Open-Meteo
   Air Quality, Open-Meteo Weather, dan MCD64A1 ditulis ke Bronze. Snapshot
   MAGMA dipertahankan untuk dashboard.
3. **Transformasi** — workflow memicu Synapse pipeline
   `pl_bronze_to_silver_to_gold`. Spark membersihkan Bronze menjadi Silver,
   lalu membangun delapan dataset Gold platform.
4. **Feature build** — Azure ML job `georisk-features` membaca Bronze dan
   `feature_seed`, membangun Gold v2 `ml_province_day`, memvalidasi, lalu
   menerbitkan `gold_v2/_serving`.
5. **Freshness gate** — `check_freshness.py` menjalankan 15 pemeriksaan.
   Gate membandingkan state champion dengan data baru: jumlah baris, tanggal
   terakhir, kesegaran cuaca/AQ/FIRMS, ketersediaan scar, hash data, label
   baru, dan stabilitas skema/konfigurasi.
6. **Retrain** — jika gate lolos, data asset versi eksplisit dipakai untuk
   `train_job.yml`. Model LightGBM lean D0–D2 dilatih dan dikalibrasi.
7. **Promotion** — kandidat dipromosikan hanya jika tidak inferior terhadap
   champion dan hash datanya berbeda. Pointer `current.json` diubah.
8. **Verifikasi** — workflow memanggil `/api/health` dan
   `/api/risk/latest` pada Function App ML.
9. Jika gate gagal, retrain dilewati dan warning dicatat; fitur serta serving
   tetap diperbarui. Ini adalah kondisi normal ketika label MCD64A1 belum
   bertambah.

### 4.2 Serving web

- Functions membaca Parquet Gold melalui SAS read-only dan `hyparquet`, dengan
  cache 600 detik.
- Tiga route dashboard (`/api/dashboard`, `/api/meta`, `/api/health`)
  menggunakan Synapse serverless melalui `mssql`; `/api/dashboard` secara
  default membaca Gold Parquet dan dapat diarahkan ke Synapse dengan
  `DASHBOARD_SOURCE=synapse`.
- Frontend memanggil jalur relatif `/api` pada domain Static Web Apps.
  Managed functions menangani permintaan tersebut tanpa CORS.
- Kartu risiko memanggil BFF `/api/ml/*`, yang meneruskan permintaan ke
  Function App Python.

### 4.3 Serving ML

- Function App `georisk-province-func` memuat model dari
  `models/province-d0d2/<run_id>/` dan pointer `current.json`.
- Pointer diperiksa setiap 300 detik; `latest.parquet` dan `history.parquet`
  di-cache 600 detik.
- Delapan route: `/api/health`, `/api/provinces`, `/api/risk`,
  `/api/risk/latest`, `/api/risk/history`, `/api/series`, `/api/model/meta`,
  dan `POST /api/predict`.
- `POST /api/predict` memerlukan function key dan tidak dipanggil langsung
  oleh peramban.
- CORS `*` masih dipakai untuk demo; belum dibatasi ke domain produksi.

## 5. Endpoint

### 5.1 Gold platform

`/api/hotspots`, `/api/air-quality`, `/api/weather`, `/api/wind`,
`/api/volcanoes`, `/api/province-risk`, `/api/national-kpi`,
`/api/volcano-summary`, `/api/hotspot-grid`, `/api/ml-features`.

### 5.2 Dashboard dan kesehatan

`/api/dashboard`, `/api/meta`, `/api/health`.

### 5.3 BFF ML dan API eksternal

- BFF: `/api/ml/risk`, `/api/ml/risk/latest`, `/api/ml/risk/history`,
  `/api/ml/model/meta`, `/api/ml/series`, `/api/ml/predict`.
- Eksternal: `/api/ext/register`, `/api/ext/ml/series`,
  `/api/ext/ml/predict`.
- Timer: `telegramAlerts` (tiap 3 jam; digest 07.00 WIB).

Amplop respons API web memakai `data`, `updatedAt`, `source`, `dataset`,
`isFallback`, dan `count`.

## 6. Jadwal operasional

| Waktu | Aktivitas | Mekanisme |
| --- | --- | --- |
| 12.00 WIB | Pipeline harian ingest → transform → fitur → gate → retrain → verify | GitHub Actions `ml-pipeline.yml` |
| 12.10 WIB | Pemicu cadangan jika pipeline utama belum berjalan | Logic App `georisk-fallback` |
| Setiap 10 menit | Warm-up Function App ML | Logic App `georisk-warmup` |
| Setiap 3 jam | Pemeriksaan alert Telegram | Timer Function App |
| 07.00 WIB | Digest harian Telegram | Timer Function App |

## 7. Data dan model

- **Bronze** — CSV/JSON mentah per slot, `bronze/runs/YYYY/MM/DD/HH00/`,
  dengan `manifest.json`.
- **Silver** — Parquet bersih, deduplikasi `row_number()`, penulisan
  `_staging_` lalu swap.
- **Gold platform** — delapan dataset: tiga dashboard, empat analytics, satu
  `ml_karhutla_features`.
- **Gold v2** — `gold_v2/runs/<versi>/ml_province_day.parquet`,
  `gold_v2/_serving/latest.parquet`, `history.parquet`, dan `manifest.json`.
- **Model** — LightGBM lean D0–D2, 34 fitur dilatih dari 35 kandidat,
  kalibrasi isotonic, ambang operasional top-5/top-10 per hari.
- **Label** — `label_d0_d2` bernilai 1 jika ada hotspot kuat/sedang pada
  D, D+1, atau D+2; 0 jika tidak ada dan coverage MCD64A1 lengkap; NULL jika
  coverage tidak lengkap.

## 8. Keamanan

- GitHub Actions memakai OIDC `georisk-github-actions`; tidak ada kredensial
  statis di repositori.
- Functions web memakai SAS read-only pada container Gold.
- Synapse SQL memakai principal `georisk_api` dengan `db_datareader`.
- Function App ML memakai managed identity `Storage Blob Data Reader`.
- Secret ditempatkan di application settings atau `local.settings.json`;
  `.env` diabaikan.
- Token API eksternal berlaku 12 jam, ditandatangani HMAC, dan tidak pernah
  dimasukkan ke variabel `VITE_*`.
- Static Web Apps memakai SWA authentication dan role kustom; mode demo
  (`VITE_AUTH_MODE=demo`) hanya untuk demonstrasi, bukan produksi.

## 9. Batasan yang perlu ditulis apa adanya

- Tidak ada Azure Data Factory. Orkestrasi memakai GitHub Actions, Azure ML
  jobs, dan Synapse pipeline.
- Tidak ada Managed Online Endpoint. Serving ML memakai Function App.
- Tidak ada dataset “Gold prediksi”. Prediksi dihitung saat permintaan.
- MAGMA bukan sumber fitur ML karena tidak memiliki histori dan parser live
  bermasalah; MAGMA hanya untuk dashboard.
- Gold platform dan Gold v2 adalah dua dataset berbeda.
- CORS `*` dan mode autentikasi demo adalah batasan demo, bukan konfigurasi
  produksi.
- Gate gagal pada `new_labels` adalah kondisi normal, bukan kegagalan
  pipeline.

## 10. Rujukan implementasi

- `.github/workflows/ml-pipeline.yml`
- `machine-learning/azure/pipelines/ingest_job.yml`
- `machine-learning/azure/pipelines/features_job.yml`
- `machine-learning/azure/pipelines/train_job.yml`
- `machine-learning/azure/functions/function_app.py`
- `api/src/shared/gold.js`
- `api/src/shared/dashboard.js`
- `api/src/routes/dashboard.js`
- `machine-learning/docs/project-summary.md`
- `machine-learning/docs/planning/14-phase6-end-to-end-scheduling.md`
- `machine-learning/docs/presentation/slide-arsitektur-gate.md`
