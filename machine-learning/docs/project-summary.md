# Georisk ML — Ringkasan Proyek

Dokumen ini merangkum apa yang sudah dikerjakan, struktur folder, angka penting,
dan langkah berikutnya (deployment Azure ML yang akan dipraktikkan langsung).

Terakhir diperbarui: 2026-12-06
Branch aktif: `dev` (perubahan 6B; lihat bagian 2A)

---

## 1. Ringkasan

Sistem ML **hybrid** untuk prediksi risiko hotspot kebakaran besok per provinsi:

- Data dan training awal dilakukan **di lokal** (hemat biaya).
- Data dan model disimpan di **Azure Storage** milik akun Rexy.
- Sejak 6B, refresh fitur harian berjalan di **Azure ML** dan retraining otomatis
  digerakkan GitHub Actions dengan **gate kesegaran**.
- Retrain hanya berjalan bila ada **label MCD64A1 baru** dan data lolos gate;
  jika belum ada label baru, retrain dilewati dengan warning dan serving tetap diperbarui.

Target model:

> "Besok, apakah provinsi ini akan punya hotspot dalam radius 50 km?"

---

## 2. Status

| Area | Status |
|---|---|
| Audit repo + Azure | selesai |
| Backfill data 2023–2026 | selesai |
| Silver & gold lokal | selesai |
| Upload ke Azure | selesai (`georisk-ml`) |
| Training LightGBM | selesai |
| Evaluasi + ablation | selesai |
| Backup model | selesai |
| Scoring script + YAML deployment | selesai (Function App live) |
| Azure ML Workspace | **selesai** (`georisk-ml-ws`) |
| Registrasi model + endpoint | selesai (Function App; champion di Blob) |
| Refresh fitur harian | **selesai** (6B) |
| Retraining otomatis | **selesai** (gate + Azure ML; menunggu label baru) |

Tes otomatis: seluruh suite lulus, `ruff` bersih, compile dan YAML valid.
Angka pada bagian 5 adalah snapshot model awal 2026-12-01; model aktif ada di bagian 2A.

---

## 2A. Pembaruan 6B (2026-12-06)

Fitur harian sekarang diperbarui tanpa menunggu training ulang:

- Job `georisk-features` membaca snapshot Bronze dasar + slot harian dari Blob,
  membangun ulang Gold v2 (35 kolom fitur terkunci), memvalidasi, lalu menerbitkan
  `gold_v2/runs/<version>/` dan `gold_v2/_serving/`.
- Gate `scripts/check_freshness.py` memeriksa validasi, `label_complete_rate`,
  kesegaran weather/AQ/FIRMS, capai `requested_end`, jumlah baris, hash, label baru,
  serta stabilitas skema/config.
- Retrain memakai data asset `ml-province-day-local:<version>`; promosi menolak
  kandidat dengan hash data sama dan metrik inferior.
- Bila gate gagal: workflow memberi warning dan melewati retrain; fitur/serving tetap segar.
- Jadwal retrain bulanan lama (`georisk-retrain-monthly`) dinonaktifkan agar tidak
  mempromosikan model redundant sebelum label baru; jalur produksi adalah workflow
  harian bergate (aktif setelah push ke `dev`/`main`).
- Snapshot scar di-seed; label MCD64A1 baru harus di-rebuild (coverage → tiles → scar)
  dari metadata Bronze terbaru lalu di-seed ulang dengan `seed_feature_snapshot.py`
  agar gate melihat label baru.
- Slot `2026-12-03/0600` yang sempat kosong sudah di-backfill.

Status verifikasi 6B:

- Job fitur Azure `20261206T0820Z-6b-manual`: **54.568 baris**, **35 fitur**,
  validasi 15/15, data terakhir **2026-12-06**, label terakhir **2026-09-21**.
- Gate terhadap `state.json`: hanya `new_labels` gagal (sesuai harapan; label
  MCD64A1 belum bertambah).
- Smoke retrain `--no-promote`: metadata data tercatat; metrik identik; champion
  `20261206T054620Z` tidak berubah.
- Model aktif: PR-AUC test **0,9079**, ROC-AUC **0,9474**, Brier **0,0847**,
  lift **2,55×**; PR-AUC validasi **0,6545**. Prevalensi test 35,5%, jadi gunakan
  lift/top-k untuk operasional.

---

## 3. Alur data

```
API publik                       Azure Storage (akun georisk)
---------                        ----------------------------
Open-Meteo Air Quality  ─┐
Open-Meteo Weather      ─┼─►  bronze/  (CSV mentah, 2023–2026)
NASA FIRMS (MODIS)      ─┤         │
MCD64A1 (STAC metadata) ─┘         │  scripts/build_silver.py
                                   ▼
                              silver/  (Parquet per jam, bersih)
                                   │  scripts/build_gold.py
                                   ▼
                              gold/ml_georisk_features
                              (54.340 baris, 34 kolom)
                                   │
                                   ▼
                              training LightGBM (lokal)
                                   │
                                   ▼
                              models/lgbm/<run_id>/
```

Catatan: di lokal, folder `data/processed/` memakai struktur yang sama dengan
`silver/` dan `gold/` di Azure. Upload memakai container terpisah `georisk-ml`
agar tidak mencampuri data Synapse milik Rexy.

---

## 4. Data

| Item | Nilai |
|---|---|
| Provinsi | 38 (satu titik ibu kota per provinsi) |
| Rentang | 2023-01-01 .. 2026-11-30 (1.430 hari) |
| Air quality | 1.304.160 baris |
| Weather | 1.304.160 baris |
| FIRMS | 253.597 hotspot (MODIS_SP + MODIS_NRT) |
| Burned scar | 669 item STAC |
| Gold | 54.340 baris (38 × 1.430), 34 kolom |
| Positif | 11,01% (2023 13,8% · 2024 8,8% · 2025 6,0% · 2026 16,0%) |

### Sumber yang dipakai

| Sumber | Peran |
|---|---|
| Open-Meteo Air Quality | fitur polutan (PM2.5, PM10, CO, NO2, SO2, O3, AQI) |
| Open-Meteo Weather | fitur cuaca (suhu, kelembapan, hujan, angin, tekanan) |
| NASA FIRMS | target hotspot ≤50 km + fitur FRP/brightness |
| MCD64A1 | fitur jumlah tile bekas terbakar (metadata) |
| **MAGMA** | **tidak dipakai** — tidak ada API histori, parser live rusak |

---

## 5. Model awal (snapshot 2026-12-01)

### Split

| Split | Baris | Positif | Rentang |
|---|---|---|---|
| Train | 34.618 | 3.399 (9,8%) | 2023-01-01 .. 2025-06-29 |
| Valid | 6.954 | 559 (8,0%) | 2025-07-01 .. 2025-12-30 |
| Test | 12.654 | 2.022 (16,0%) | 2026-01-01 .. 2026-11-29 |

Purge 1 hari di akhir train dan valid (target memakai data besok).

### Hasil test

| Model | PR-AUC |
|---|---|
| Dummy (prior) | 0,1598 |
| hotspot-only | 0,4193 |
| Logistic Regression | 0,5878 |
| **LightGBM** | **0,6353** |

LightGBM: ROC-AUC **0,8703** · Brier 0,0893 · F1 0,583 (ambang 0,2362) ·
Precision@100 0,94.

Per periode: Jan–Agu (MODIS_SP) PR-AUC 0,542 · Sep–Nov (MODIS_NRT) 0,730.

### Ablation `province`

| Metrik | Penuh | Tanpa province |
|---|---|---|
| PR-AUC | 0,6353 | 0,6135 |
| ROC-AUC | 0,8703 | 0,8523 |

Putusan: sebagian memorisasi provinsi; fitur tetap dipertahankan.

### Fitur (27)

26 numerik + `province`:

```
temp_mean, temp_max, humidity_mean, humidity_min, precip_sum,
wind_speed_mean, wind_speed_max, wind_direction_mean, pressure_mean,
pm2_5_mean, pm2_5_max, pm10_mean, co_mean, us_aqi_max, is_dry_day,
hotspot_count_50km, frp_sum_50km, brightness_max_50km,
mcd_burned_scar_tiles_count, hotspot_lag_1d, hotspot_lag_3d, frp_lag_1d,
dry_days_3d, pm2_5_3d_avg, has_hotspot_today, day_of_year, province
```

Dibuang: `date`, `location`, `mcd_latest_tile_date`, dua kolom target.

### Artifact

```
models/lgbm/20261201T050749Z/
  model.pkl  preprocessor.pkl  feature_list.json  metrics.json  metadata.json
artifacts/training/20261201T050749Z/importance.csv
```

---

## 6. Azure

| Item | Nilai |
|---|---|
| Subscription | Azure for Students (akun Rexy) |
| Resource group | `rg-georisk` |
| Storage | `georisk` (ADLS Gen2) |
| Synapse | `synapse-georisk` — milik Rexy, **tidak diubah** |
| Container baru | `georisk-ml` (data kita) |
| Azure ML Workspace | `georisk-ml-ws` (selesai) |
| Azure ML compute | `georisk-cluster` (min 0) |
| Environment | `georisk-training-env`, `georisk-feature-env` |
| Job fitur | `georisk-features` |
| Pipeline retrain | `georisk-retrain-pipeline` + workflow harian |

Isi `georisk-ml`:

```
georisk-ml/
  upload-manifest.json
  bronze/runs/2023/01/01/0000/   5 file   343,9 MB
  silver/                      182 file    41,1 MB
  gold/                         48 file     4,8 MB
  gold_v2/runs/20261206T0820Z-6b-manual/  parquet + manifest + validasi
  gold_v2/_serving/             latest.parquet, history.parquet, manifest.json
  feature_seed/                 provinces + MCD64A1 snapshot
  models/lgbm/20261201T050749Z/           7 file   0,67 MB
  models/ablation/20261201T052929Z/       7 file   1,05 MB
  models/province-d0d2/20261206T054620Z/  model champion + state.json
```

Semua upload memakai identitas Azure (tanpa key/SAS). Container
`bronze`/`silver`/`gold` milik Rexy tidak disentuh.

---

## 7. Struktur folder repo

```
machine-learning-georisk/
|-- azure/
|   |-- deployment/          env.yml, endpoint.yml, deployment.yml (belum dijalankan)
|   |-- functions/           (kosong, untuk Function App nanti)
|   `-- pipelines/           (kosong, untuk retraining pipeline)
|-- configs/
|   |-- backfill.yaml        38 provinsi, 4 batch, sensor MODIS
|   |-- base.yaml            kontrak dataset & strategi split
|   |-- gold.yaml            radius 50 km, ambang hari kering, lag
|   `-- train.yaml           target, fitur, split, parameter LightGBM
|-- data/
|   |-- raw/                 (kosong; dataset mentah ada di backfill)
|   |-- interim/             (kosong)
|   |-- processed/
|   |   |-- silver/          Parquet per jam (41,1 MB)
|   |   `-- gold/            ml_georisk_features (4,8 MB)
|   `-- backfill/
|       |-- 2023/ ... 2026/  slot per tahun
|       |-- _merged/         slot gabungan 2023–2026 (sumber upload)
|       `-- gate/, uji/      slot uji kecil
|-- docs/
|   |-- phase0-audit.md      audit lengkap + hasil tiap tahap
|   `-- project-summary.md   dokumen ini
|-- models/
|   |-- lgbm/20261201T050749Z/     model utama
|   `-- ablation/20261201T052929Z/ model tanpa province
|-- src/
|   |-- data/
|   |   |-- azure_blob.py    upload + guard subscription
|   |   `-- backfill/
|   |       |-- contracts.py     skema 4 sumber
|   |       |-- openmeteo.py     AQ & weather
|   |       |-- firms.py         availability + hotspot
|   |       |-- burned_scar.py   STAC metadata
|   |       `-- writer.py        layout slot + manifest
|   |-- features/
|   |   |-- silver.py        bronze -> silver (parquet)
|   |   `-- gold.py          silver -> ml_georisk_features
|   |-- training/
|   |   |-- dataset.py       load + split + purge
|   |   |-- preprocess.py    imputasi + encoding
|   |   |-- baseline.py      dummy, hotspot-only, logistic
|   |   |-- evaluate.py      metrik + ambang
|   |   `-- train.py         orkestrasi LightGBM + MLflow
|   |-- deployment/
|   |   `-- score.py         scoring endpoint
|   `-- shared/
|       |-- config.py        .env + guard
|       |-- configs.py       loader YAML + validasi
|       |-- io.py            checksum, JSON atomik
|       |-- http.py          retry HTTP
|       `-- logging.py       redaksi secret
|-- scripts/
|   |-- backfill_bronze.py   unduh -> bronze (per batch)
|   |-- validate_backfill.py validasi slot
|   |-- analyze_signal.py    proxy target
|   |-- merge_slots.py       gabung slot tahunan
|   |-- build_silver.py      bangun silver
|   |-- build_gold.py        bangun gold
|   |-- validate_gold.py     validasi gold + paritas
|   |-- train_model.py       training
|   |-- compare_ablation.py  banding model penuh vs ablation
|   |-- fix_importance.py    perbaiki nama fitur importance
|   |-- upload_datasets.py   upload bronze/silver/gold
|   `-- backup_model.py      backup artifact model
|-- tests/                   123 tes + fixtures
|-- .env                     rahasia lokal (gitignored)
|-- .env.example
|-- .gitignore
|-- pyproject.toml
|-- requirements.txt
|-- requirements-dev.txt
`-- requirements-inference.txt
```

---

## 8. Cara menjalankan

```powershell
# setup
uv venv --python 3.12 .venv
uv pip install -r requirements.txt -r requirements-dev.txt

# data
python -m scripts.backfill_bronze --dry-run --batch 2026
python -m scripts.merge_slots --batches 2023,2024,2025,2026
python -m scripts.build_silver
python -m scripts.build_gold
python -m scripts.validate_gold

# model
python -m scripts.train_model
python -m scripts.compare_ablation --full models/lgbm/<run>/metrics.json --ablated models/ablation/<run>/metrics.json

# skor lokal (lihat tests/test_score.py untuk contoh payload lengkap)
python -m pytest tests/test_score.py -q
```

---

## 9. Konfigurasi & keamanan

- `.env` berisi: subscription, tenant, resource group, storage, FIRMS key.
  Tidak pernah masuk Git.
- Autentikasi Azure: `az login` + `DefaultAzureCredential` (tanpa key/SAS).
- Upload dicek dulu: subscription aktif harus sama dengan `.env`.
- `models/`, `data/`, `artifacts/`, `logs/`, `mlruns/` di-gitignore.

---

## 10. Keputusan penting

| Topik | Keputusan |
|---|---|
| Grain | 38 provinsi (nama provinsi) |
| Rentang fitur | 2023-01-01 .. 2026-12-06 (model aktif s.d. 2026-11-30) |
| Sensor FIRMS | MODIS_SP → MODIS_NRT (satu keluarga) |
| Target | `label_d0_d2` (biner) |
| Label | MCD64A1, terakhir lengkap 2026-09-21 |
| MAGMA | dikeluarkan dari ML |
| Upload Azure | container terpisah `georisk-ml`; fitur di `gold_v2` |
| Synapse Rexy | tidak diubah |

---

## 11. Operasional harian (6B)

Workflow `.github/workflows/ml-pipeline.yml` berjalan setiap hari pukul 12:00 WIB
(05:00 UTC). Jadwal awal 05:30 WIB dipindah karena data FIRMS NRT untuk tanggal
berjalan baru tersedia sekitar pukul 10:00 WIB, sehingga ingest gagal:

1. Ingest slot 06:00 WIB ke Bronze.
2. Transform Bronze → Silver → Gold (Synapse) untuk kompatibilitas dashboard.
3. Azure ML `georisk-features`: rebuild Gold v2 dari snapshot dasar + slot harian,
   validasi, lalu publish versi baru dan `_serving`.
4. Gate `check_freshness`: validasi, kesegaran sumber, capai tanggal, jumlah baris,
   hash, label baru, serta stabilitas skema/config.
5. Gate lolos → data asset → retrain → promosi bila tidak inferior.
   Gate gagal → warning, retrain dilewati; serving tetap memakai fitur terbaru.

Perintah manual:

```powershell
python -m scripts.run_daily_features --end 2026-12-06 --version <versi>
python -m scripts.check_freshness --manifest <manifest.json> `
    --state <state.json> --output <gate.json>
```

Uji retrain tanpa mengubah champion: set `PROMOTE_FLAG=--no-promote`.
Catatan: `score.py` memuat model dari `AZUREML_MODEL_DIR`; `deployment.yml`
mengarahkan `code` ke akar repo agar paket `src` ikut terbawa.

---

## 12. Catatan & keterbatasan

- PR-AUC test model aktif 0,9079 (prevalensi 35,5%) tidak sebanding dengan validasi
  0,6545; gunakan lift 2,55× dan top-k untuk operasional.
- Test 2026 bercampur MODIS_SP dan MODIS_NRT; metrik dilaporkan terpisah.
- Scar MCD64A1 tidak tersedia untuk 2023-09 dan 2025-05/08/09/10 (keterbatasan STAC).
- Provinsi dengan kebakaran langka (Sumbar, Bali, Sumut) sulit diprediksi.
- Label MCD64A1 memiliki latensi; retrain otomatis baru efektif setelah label Oktober 2026 tersedia.
- Jika cuaca/AQ terbaru tidak lengkap untuk semua provinsi, job fitur memotong tanggal
  ke hari lengkap terakhir; publikasi yang membuat tanggal mundur ditolak.
