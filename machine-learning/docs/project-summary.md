# Georisk ML — Ringkasan Proyek

Dokumen ini merangkum apa yang sudah dikerjakan, struktur folder, angka penting,
dan langkah berikutnya (deployment Azure ML yang akan dipraktikkan langsung).

Terakhir diperbarui: 2026-12-01
Commit terakhir: `f872136` (branch `main`)

---

## 1. Ringkasan

Sistem ML **hybrid** untuk prediksi risiko hotspot kebakaran besok per provinsi:

- Data dan training dilakukan **di lokal** (hemat biaya).
- Data dan model disimpan di **Azure Storage** milik akun Rexy.
- Retraining otomatis nanti memakai **Azure ML Pipeline** (belum dibuat).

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
| Scoring script + YAML deployment | selesai (belum dijalankan) |
| Azure ML Workspace | **belum dibuat** |
| Registrasi model + endpoint | belum |
| Retraining otomatis | belum |

Tes otomatis: **123 passed**, `ruff` bersih.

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

## 5. Model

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
| Azure ML Workspace | **belum ada** |

Isi `georisk-ml`:

```
georisk-ml/
  upload-manifest.json
  bronze/runs/2023/01/01/0000/   5 file   343,9 MB
  silver/                      182 file    41,1 MB
  gold/                         48 file     4,8 MB
  models/lgbm/20261201T050749Z/           7 file   0,67 MB
  models/ablation/20261201T052929Z/       7 file   1,05 MB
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
| Rentang | 2023-01-01 .. 2026-11-30 |
| Sensor FIRMS | MODIS_SP → MODIS_NRT (satu keluarga) |
| Target | `target_fire_risk_next_day` (biner) |
| Label | dari FIRMS, bukan MCD64A1 |
| MAGMA | dikeluarkan dari ML |
| Upload Azure | container terpisah `georisk-ml` |
| Synapse Rexy | tidak diubah |

---

## 11. Langkah berikutnya (Azure ML manual)

Checklist saat praktik langsung di Azure:

1. **Tentukan region workspace** (mis. `indonesiacentral` atau `eastasia`).
2. **Buat workspace** `georisk-ml-ws` di `rg-georisk` (butuh persetujuan biaya dasar).
3. **Registrasi model** dari `models/lgbm/20261201T050749Z/` sebagai custom model
   `georisk-model` versi 1.
4. **Buat environment** dari `azure/deployment/env.yml`
   (`georisk-inference-env`).
5. **Buat endpoint** `georisk-endpoint` dari `azure/deployment/endpoint.yml`.
6. **Buat deployment** `blue` dari `azure/deployment/deployment.yml`
   (instance `Standard_DS3_v2`, 1 instance — **berbayar saat menyala**).
7. **Uji** dengan payload 27 fitur:
   ```json
   {"data": [{"temp_mean": 30.0, "humidity_min": 40.0, "hotspot_count_50km": 5, "...": 0}]}
   ```
   Respons: `risk_probability` dan `risk_flag` (ambang 0,2362).
8. **Hapus endpoint** setelah demo agar tidak terus menagih.

Catatan: `score.py` memuat model dari `AZUREML_MODEL_DIR`; `deployment.yml`
mengarahkan `code` ke akar repo agar paket `src` ikut terbawa.

---

## 12. Catatan & keterbatasan

- PR-AUC valid (0,342) berbeda dari test (0,635) karena prevalensi 8% vs 16%.
- Test 2026 bercampur MODIS_SP dan MODIS_NRT; metrik dilaporkan terpisah.
- Scar MCD64A1 tidak tersedia untuk 2023-09 dan 2025-05/08/09/10 (keterbatasan STAC).
- Provinsi dengan kebakaran langka (Sumbar, Bali, Sumut) sulit diprediksi.
- Margin LightGBM di atas Logistic Regression +0,047 PR-AUC.
