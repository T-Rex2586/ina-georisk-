# Fase 0 — Audit Repository & Azure

Tanggal audit: 2026-12-01. Metode: inspeksi read-only (git, filesystem, Azure CLI,
ARM REST, Synapse dev endpoint). Tidak ada resource Azure yang dibuat, diubah, atau dihapus.

## 1. Kondisi repository

| Item | Fakta |
|---|---|
| Path | `E:\machine-learning-georisk` |
| Git | branch `main`, remote `rrrambatsigma/machinr-learning-georisk` |
| Isi awal | hanya `README.md` (18 byte) |
| Kode ML | tidak ada |
| Integrasi Azure | tidak ada |

Repository dibangun dari nol. Struktur mengikuti referensi di instruksi proyek,
tanpa memaksakan folder yang belum dipakai.

## 2. Azure yang terverifikasi

Akun: `theodosiusmahardika9@gmail.com` (akun Rexy), subscription **Azure for Students**,
tenant `544b9070-...`. Role: **Owner** pada subscription + **Storage Blob Data Contributor**
pada storage `georisk`.

| Resource | Detail |
|---|---|
| `rg-georisk` | resource group proyek |
| `georisk` | StorageV2 / ADLS Gen2, HNS aktif, TLS 1.2, public access mati, indonesiacentral |
| `synapse-georisk` | Synapse workspace, eastasia |
| `sparkgeorisk` | Spark pool Small, 3-10 node, auto-pause 15 menit |
| Container | `bronze`, `silver`, `gold`, `synapse` |

Belum ada: **Azure ML Workspace**, Function App, Data Factory, compute AML.
Provider `Microsoft.MachineLearningServices` dan `Microsoft.Web` masih `NotRegistered`.

### ETL yang ditemukan

- Notebook `bronze_to_silver` (parameter `run_slot`) — membaca `latest_*` satu slot,
  `unionByName` + dedup, menulis ulang silver.
- Notebook `silver_to_gold` — membaca seluruh silver, membangun 8 tabel gold.
- Pipeline `pl_bronze_to_silver_to_gold` — Notebook1 lalu Notebook2.

## 3. Kondisi data

| Container | Isi |
|---|---|
| `bronze` | 7 slot (23-30 Nov 2026), 134 file, 4,55 MB |
| `silver` | 18 Parquet: air_quality, weather, firms, magma, mcd_burned_scar |
| `gold` | 14 Parquet: 7 tabel analitik/dashboard + `ml_karhutla_features` |

`ml_karhutla_features` saat ini: **70 baris** (10 kota x 7 hari), target
`target_fire_risk_next_day` seluruhnya 0, 10 null.

Bronze menyimpan **snapshot**, bukan deret waktu: folder `history/` berisi salinan
berulang dalam slot yang sama. Tidak ada data sebelum 23 Nov 2026.

## 4. Masalah teknis

1. **Target tanpa sinyal** — 7 hari di musim hujan, tanpa hotspot. Tidak layak training.
2. **Kode tidak sinkron** — repo `E:\implementasi-ci-cd` (branch `dev`) memakai 38 titik dan
   kolom `city`/`valid_time_utc`; data di Azure memakai 10 kota dan kolom
   `location`/`timestamp_utc`. Commit yang tercatat di manifest tidak ada di clone lokal.
   Acuan skema = data live + notebook, bukan repo.
3. **Parser MAGMA rusak** — `volcano_name` berisi kalimat deskripsi, `province` berisi indeks.
   Tabel gold gunung api tidak valid. Tidak dipakai fitur ML.
4. **MCD64A1 metadata saja** — hanya STAC item, bukan piksel burned area.
5. **Timezone** — timestamp label `_utc`, disimpan apa adanya dari API dengan `timezone=UTC`.
   Perlu dijaga konsisten saat backfill.
6. **Koordinat grid berbeda** — air quality dan weather memakai grid model berbeda;
   koordinat request disimpan di `configs/backfill.yaml` dan diverifikasi di Sesi 2.

## 5. Keputusan

| Keputusan | Nilai |
|---|---|
| Strategi data | backfill histori ke bronze, rebuild silver/gold (Opsi C) |
| Rentang | 2026-01-01 .. 2026-11-30 (334 hari) |
| Slot | `2026/01/01/0000` (sintetis, terpisah dari slot harian) |
| Kota | tetap 10 kota (konsisten dengan pipeline live) |
| Burned scar | metadata STAC saja; tanpa Earthdata token |
| Secret | hanya `FIRMS_MAP_KEY`, disimpan di `.env` |
| Target ML | belum ditetapkan; diputuskan setelah Fase 2 |

## 6. Risiko

| Risiko | Mitigasi | Status |
|---|---|---|
| FIRMS NRT tidak mencakup Jan-Nov | preflight `data_availability`, fallback sumber `*_SP` | terbuka |
| Open-Meteo membatasi rentang | chunk per bulan, retry | terbuka |
| Silver ditulis ulang total | backup container sebelum rebuild | rencana |
| Label tetap nol | perluas ke 38 provinsi / turunkan radius | rencana |
| Biaya Spark | 2 job, < $5, perlu persetujuan | rencana |

## 7. Gate Fase 0

- [x] Struktur repo & environment lokal
- [x] Konfigurasi tanpa secret hardcoded
- [x] Audit Azure terdokumentasi
- [ ] Dataset ML punya cukup riwayat & label positif (Sesi 3-4)

## 8. Temuan Sesi 2 (toolkit backfill)

Preflight FIRMS (2026-12-01) mengubah desain:

| Sensor | Rentang tersedia |
|---|---|
| MODIS_SP | 2000-11-01 .. 2026-08-31 |
| VIIRS_SNPP_SP | 2012-01-20 .. 2026-08-31 |
| VIIRS_NOAA20_SP | 2018-04-01 .. 2026-08-31 |
| MODIS_NRT | 2026-09-01 .. 2026-11-30 |
| VIIRS_SNPP_NRT | 2026-09-01 .. 2026-11-02 |
| VIIRS_NOAA20_NRT | 2026-09-01 .. 2026-11-30 |
| **VIIRS_NOAA21_NRT** | **2024-01-17 .. 2026-11-30** |

Satu sensor tidak cukup untuk Jan-Nov 2026 kecuali VIIRS NOAA-21 NRT. Karena itu
backfill memakai **segmen multi-sensor** dengan prioritas konfigurasi, dan pada
rentang penuh otomatis memilih VIIRS NOAA-21 NRT saja.

Konsekuensi yang dicatat:
- 8 hari existing (23-30 Nov) memakai baris MODIS_NRT dari pipeline live, sedangkan
  backfill memakai VIIRS. Selisih cakupan ini kecil (8 dari 334 hari) tetapi harus
  diingat saat menafsirkan `hotspot_count_50km`.
- Kolom VIIRS bernama `bright_ti4`; parser memetakannya ke `brightness`.
- `confidence` VIIRS bersifat kategorikal (n/l/h) sehingga nullable.

Gate Sesi 2 terverifikasi:

| Uji | Hasil |
|---|---|
| `pytest` | 65 lulus |
| `ruff check` / `format --check` | bersih |
| preflight AQ | 24 baris |
| dry-run AQ + weather 4 hari | 960 baris masing-masing, 10 kota |
| dry-run FIRMS 5 hari | 178 baris, 1 sensor, 0 duplikat |
| dry-run scar September | 17 item, sama dengan bronze existing |
| secret scan | key hanya di `.env` |

## 9. Hasil Sesi 3 — dry-run penuh 2026-01-01 .. 2026-11-30

Slot: `data/backfill/2026/01/01/0000` (lokal, belum diunggah). Ukuran 184 MB.

| Sumber | Baris | Null | Duplikat | Catatan |
|---|---|---|---|---|
| air_quality | 80.160 | 0 | 0 | 10 kota x 24 jam x 334 hari |
| weather | 80.160 | 0 | 0 | arsip ERA5 + forecast untuk 12–30 Nov |
| firms | 697.249 | 0 (lat/lon/tanggal) | 0 | VIIRS NOAA-21 NRT, 334 hari |
| mcd_burned_scar | 153 | - | 0 | 17 tile/bulan, Jan–Sep |

Validator: **34 pass, 1 warn, 0 fail**. Peringatan hanya cakupan bulan scar (9/11),
karena produk MCD64A1 terbit dengan jeda ±2 bulan sehingga Oktober–November belum ada.

### Sinyal target (proxy radius 50 km)

| Kota | Hotspot ≤50 km | Hari ada hotspot | % hari |
|---|---|---|---|
| Banjarmasin | 7.532 | 138 | 41,3% |
| Jakarta | 553 | 189 | 56,6% |
| Makassar | 962 | 150 | 44,9% |
| Manado | 1.070 | 124 | 37,1% |
| Palangka Raya | 26.497 | 132 | 39,5% |
| Palembang | 6.942 | 170 | 50,9% |
| Pekanbaru | 530 | 160 | 47,9% |
| Pontianak | 6.130 | 161 | 48,2% |
| Surabaya | 969 | 181 | 54,2% |
| Yogyakarta | 591 | 196 | 58,7% |

Total **47,9% city-days** punya ≥1 hotspot dalam 50 km, dengan puncak musim
Agustus–Oktober (140k–229k hotspot/bulan). Ini jauh di atas ambang 5% dan
menunjukkan target akan punya cukup contoh positif.

### Catatan teknis yang ditemukan

- **Weather archive cutoff**: ERA5T tidak tersedia setelah ±11 Nov 2026 (respons 200
  berisi teks error). Data 12–30 Nov diambil dari endpoint forecast (`past_days`),
  yang juga dipakai pipeline live.
- **FIRMS**: VIIRS NOAA-21 NRT menutup 2024-01-17 .. sekarang sehingga dipakai untuk
  seluruh 334 hari; kolom `bright_ti4` dipetakan ke `brightness`.
- **MCD64A1**: item Oktober–November belum terbit; bukan kegagalan pipeline.
- Slot berukuran 184 MB karena setiap `latest_*` disalin ke `history/` sesuai
  konvensi bronze.

## 10. Pembaruan keputusan (desain final)

Setelah audit, keputusan berubah dari 10 kota menjadi **38 provinsi**, dan rentang
dari 11 bulan menjadi **2023-01-01 .. 2026-11-30** (1.430 hari).

| Aspek | Sebelum | Final |
|---|---|---|
| Grain | 10 kota | **38 provinsi** (titik ibu kota) |
| Nama entitas | nama kota | **nama provinsi** |
| Rentang | 2026-01..2026-11 | **2023-01..2026-11** |
| Sensor FIRMS | dipilih otomatis (VIIRS) | **dikunci MODIS** (SP lalu NRT) |
| `history/` | diduplikasi | **dimatikan** untuk slot besar |
| Eksekusi | satu kali | **per batch tahun** |

Alasan sensor dikunci: VIIRS NOAA-21 tidak ada sebelum 2024, sehingga seri
2023–2026 akan berganti produk di tengah. MODIS_SP mencakup seluruh periode
sampai 2026-08-31, lalu MODIS_NRT untuk Sep–Nov 2026.

Data 10 kota pada slot `2026/01/01/0000` versi lama (857.722 baris) **telah
ditimpa** oleh batch 38 provinsi di Tahap 1; sampel auditnya hanya tersimpan di
folder sementara.

## 11. Hasil Tahap 1 — pilot 2026 (38 provinsi)

Slot `data/backfill/2026/01/01/0000`, ukuran **89,5 MB** (tanpa `history/`).

| Sumber | Baris | Null | Catatan |
|---|---|---|---|
| air_quality | 304.608 | 0 | 38 provinsi × 24 jam × 334 hari |
| weather | 304.608 | 0 | arsip ERA5 + forecast 12–30 Nov |
| firms | 149.484 | 0 | MODIS_SP 49.149 + MODIS_NRT 100.335, 334 hari |
| mcd_burned_scar | 153 | – | 17 tile/bulan, Jan–Sep |

Validator: **34 pass, 1 warn, 0 fail** (warn: scar Okt–Nov belum terbit).

Sinyal target (radius 50 km, proxy `hotspot_count_50km`):

| Bulan | Hari positif | Laju |
|---|---|---|
| Jan–Jun | 42–101 | 3,6–8,9% |
| Jul | 228 | 19,4% |
| Agu | 419 | 35,6% |
| Sep | 440 | 38,6% |
| Okt | 363 | 30,8% |
| Nov | 146 | 12,8% |

Total **15,8%** provinsi-hari positif (2.006 / 12.692). Provinsi tertinggi:
Sulawesi Tenggara 53,9%, Papua Selatan 42,8%, Maluku Utara 34,1%. Terendah:
Sumatera Barat 0%, Bali 0,6%, Aceh 2,4%.

Keputusan: **MODIS dipertahankan** (lolos ambang 10%), tidak perlu beralih ke VIIRS.

Catatan: slot 2026 dibangun ulang dengan 38 provinsi; file `history/` dari uji
10 kota sebelumnya dihapus agar tidak ikut terunggah.

## 12. Hasil Tahap 3–5 — backfill 2023, 2024, 2025 (terpisah)

| Tahun | Hari | AQ/weather | FIRMS | Scar | Slot | Validator | Positif |
|---|---|---|---|---|---|---|---|
| 2023 | 365 | 332.880 | 57.000 | 187 (11 bln) | 86,9 MB | 35/0/0 | **13,39%** |
| 2024 | 366 | 333.792 | 27.156 | 198 (12 bln) | 84,2 MB | 35/0/0 | **8,60%** |
| 2025 | 365 | 332.880 | 20.027 | 131 (8 bln) | 83,3 MB | 34/1/0 | **5,88%** |
| 2026 | 334 | 304.608 | 149.484 | 153 (9 bln) | 89,5 MB | 34/1/0 | **15,81%** |
| **Total** | **1.430** | **1.304.160** | **253.667** | **669** | **343,9 MB** | | **10,81%** |

Laju positif gabungan 5.874 / 54.340 = **10,81%**. Tahun 2024 dan 2025 di bawah
10% karena aktivitas kebakaran lebih rendah, bukan karena kegagalan pipeline;
keduanya tetap memberi contoh negatif yang penting.

### Temuan penting: diskontinuitas MODIS SP vs NRT

| Segmen | Hari | Hotspot | Rata-rata/hari |
|---|---|---|---|
| MODIS_SP (2023–Agu 2026) | ±1.309 | ±153.000 | ±117 |
| MODIS_NRT (Sep–Nov 2026) | 91 | 100.335 | **±1.103** |

NRT mendeteksi jauh lebih padat daripada SP. Karena itu 2026 terlihat lebih
"berapi" daripada 2023 (El Niño). Target biner (ada/tidak hotspot) tidak terlalu
terpengaruh, tetapi fitur hitungan dan lag akan melonjak di Sep–Nov 2026.

Tindakan yang disarankan saat evaluasi (Tahap 7/9):
- evaluasi metrik **terpisah** untuk periode SP dan NRT;
- pertimbangkan test hanya Jan–Agu 2026 bila shift terlalu besar;
- dokumentasikan bahwa deployment ke depan memakai NRT.

### Celah scar (bukan bug)

STAC tidak menyediakan tile bulanan untuk: 2023-09, 2025-05, 2025-08, 2025-09,
2025-10. Dicek langsung ke API dan hasilnya memang 0 item. Fitur
`mcd_burned_scar_tiles_count` bernilai 0 pada bulan-bulan itu.

### Celah operasional

Dua kali air quality kena HTTP 429 (rate limit Open-Meteo) setelah beberapa
tahun diunduh berurutan. Diulang dengan `--sources air_quality --merge`. Perlu
jeda antar batch bila mengulang proses serupa.

## 13. Slot gabungan 2023–2026 (siap upload)

Empat slot tahunan digabung lokal dengan `scripts/merge_slots.py` menjadi satu
slot `2023/01/01/0000` di `data/backfill/_merged/`, tanpa unduh ulang.

| Sumber | Baris | Ukuran | Duplikat dibuang |
|---|---|---|---|
| air_quality | 1.304.160 | 158,5 MB | 0 |
| weather | 1.304.160 | 159,9 MB | 0 |
| firms | 253.597 | 24,9 MB | 70 |
| mcd_burned_scar | 669 | 0,7 MB | 0 |
| **Total** | **2.862.586** | **343,9 MB** | 70 |

70 duplikat FIRMS berasal dari jendela 5-harian di batas tahun (mis. file 2023
memuat 1–2 Januari 2024, yang juga ada di file 2024). Dedup memilih baris dari
tahun yang lebih baru, sehingga tidak ada tanggal ganda.

Validator: **34 pass, 1 warn, 0 fail** (scar 40/47 bulan; Oktober–November 2026
dan beberapa bulan 2023/2025 belum terbit).

Sinyal target: 5.874 / 54.340 = **10,81%**; per tahun 13,39% / 8,60% / 5,88% / 15,81%.

Batas ukuran validator dinaikkan dari 300 MB ke 400 MB karena slot gabungan
memang lebih besar; tujuannya tetap mendeteksi file tak terduga.

## 14. Hasil olah lokal — silver & gold

Dijalankan dengan `scripts/build_silver.py` dan `scripts/build_gold.py`
(pandas, tanpa Spark).

| Lapisan | Isi | Ukuran |
|---|---|---|
| silver | air_quality 1.304.160, weather 1.304.160, firms 253.597, scar 669 | 41,1 MB, 181 parquet |
| gold | `ml_georisk_features`, 54.340 baris, 34 kolom | 4,8 MB, 47 parquet |

Gold: 38 provinsi x 1.430 hari, 0 duplikat, 0 null fitur, 38 target null
(hari terakhir per provinsi).

Laju positif: **11,01%** (2023 13,77%; 2024 8,75%; 2025 6,01%; 2026 15,98%).
Sedikit di atas proxy 10,81% karena gold memakai koordinat grid AQ (sesuai
notebook), bukan koordinat request.

Validator gold: **11 pass, 1 warn, 0 fail**. Peringatan hanya pada uji paritas:

| Uji | Hasil |
|---|---|
| skema 34 kolom | pass |
| 54.340 baris | pass |
| 0 duplikat | pass |
| integritas target D+1 | pass |
| kesinambungan tanggal | pass |
| paritas vs gold Azure 7 hari | warn |

Paritas numerik tidak bisa sama persis: gold Azure untuk 23-30 Nov 2026 dibuat
dari snapshot pipeline live (endpoint forecast), sedangkan backfill memakai arsip
yang nilainya sudah direvisi. Contoh: PM2.5 Jakarta 87,1 vs 46,8. Struktur,
target, dan agregasi tetap tervalidasi lewat uji internal.

Catatan desain: gold memakai `latitude/longitude` dari respons AQ (grid), bukan
koordinat permintaan. Ini mengikuti notebook Synapse dan membuat perhitungan
hotspot 50 km konsisten dengan platform.

## 15. Upload ke Azure — container terpisah

Container baru **`georisk-ml`** di storage `georisk`. Container `bronze`, `silver`,
`gold`, dan tabel milik Rexy **tidak disentuh**; Synapse tidak dijalankan.

```
georisk-ml/
  bronze/runs/2023/01/01/0000/   5 file   343,9 MB
  silver/                      182 file    41,1 MB
  gold/                         48 file     4,8 MB
  upload-manifest.json           1 file
```

| Verifikasi | Hasil |
|---|---|
| File nyata | 236 (235 data + manifest) |
| Total ukuran | 389,9 MB |
| Manifest sha256 bronze & gold | cocok |
| Sampel Parquet gold | valid (magic `PAR1`) |
| Penanda folder HNS | 265 entri 0 byte (normal di ADLS Gen2) |

Upload pertama sempat gagal karena koneksi terputus pada file 158 MB; diulang
dengan blok 8 MB dan retry per file. Satu file sudah terunggah lalu dilewati.

Biaya: hanya storage (±$0,01/bulan), tanpa compute.

## 16. Training LightGBM lokal

Dijalankan dengan `scripts/train_model.py` pada gold lokal.

| Split | Baris | Positif | Rentang |
|---|---|---|---|
| Train | 34.618 | 3.399 (9,8%) | 2023-01-01 .. 2025-06-29 |
| Valid | 6.954 | 559 (8,0%) | 2025-07-01 .. 2025-12-30 |
| Test | 12.654 | 2.022 (16,0%) | 2026-01-01 .. 2026-11-29 |

Parameter terbaik: `num_leaves 31`, `min_child_samples 20`, `feature_fraction 0.8`,
`learning_rate 0.03`, `best_iteration 191`. Ambang dari valid: **0,2362**.

| Model | PR-AUC test |
|---|---|
| Dummy (prior) | 0,1598 |
| hotspot-only | 0,4193 |
| Logistic Regression | 0,5878 |
| **LightGBM** | **0,6353** |

LightGBM: ROC-AUC test **0,8703**, Brier 0,0893, log loss 0,2962.
Pada ambang 0,2362: precision 0,534, recall 0,643, F1 0,583. Precision@100 = 0,94.

Per periode: Jan–Agu (SP) PR-AUC 0,542 · Sep–Nov (NRT) 0,730.
Per bulan terbaik: Agustus 0,745, September 0,765, Oktober 0,732; terendah
Februari 0,161 karena hanya 43 positif.

Catatan: PR-AUC valid (0,342) lebih rendah dari test (0,635) karena prevalensi
berbeda (8% vs 16%). Perbandingan hanya sah dalam split yang sama.

Artifact: `models/lgbm/20261201T050749Z/` (model, preprocessor, feature list,
metrics, metadata) + `artifacts/training/20261201T050749Z/importance.csv`.
MLflow: 1 run di eksperimen `georisk-local`.

## 17. Ablation `province` dan backup model

Nama fitur pada `importance.csv` diperbaiki (sebelumnya `Column_26`). Urutan
gain: `province`, `frp_lag_1d`, `day_of_year`, `precip_sum`, `humidity_min`.

Model dilatih ulang tanpa `province`, split dan ambang sama:

| Metrik | Penuh | Tanpa province | Selisih |
|---|---|---|---|
| PR-AUC test | 0,6353 | 0,6135 | −0,0218 |
| ROC-AUC test | 0,8703 | 0,8523 | −0,0180 |
| F1 test | 0,5834 | 0,5594 | −0,0240 |
| Precision@100 | 0,9400 | 0,8800 | −0,0600 |

Putusan: **sebagian memorisasi provinsi**. Model tidak sepenuhnya bergantung
pada identitas wilayah (PR-AUC hanya turun 0,022), tetapi `province` tetap
menambah nilai — kemungkinan sebagai proksi iklim/geografi.

Artifact model penuh dibackup ke `georisk-ml/models/lgbm/20261201T050749Z/`
(6 file + `backup-manifest.json`, sha256 terverifikasi).

## 18. MAGMA dikeluarkan dari ML

MAGMA tidak dipakai sebagai fitur model, dengan alasan:

1. API hanya menyediakan status terkini — tidak bisa backfill 2023–2026.
2. Parser pipeline live rusak: `volcano_name` berisi kalimat deskripsi,
   `province` berisi indeks (`"0"`, `"2"`).
3. Tabel gold gunung api milik Rexy karena itu tidak valid.

Perannya hanya sebagai konteks dashboard di platform Rexy. Jika kelak ingin
dipakai: perlu snapshot harian sejak sekarang dan perbaikan parser.
