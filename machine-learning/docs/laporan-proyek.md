# Laporan Proyek GeoRisk — Hybrid Machine Learning Pipeline

**Proyek:** Prediksi risiko hotspot kebakaran lahan per provinsi
**Arsitektur:** Hybrid — data & training lokal, serving & penyimpanan di Azure
**Tanggal laporan:** 2026-12-06 (pembaruan 6B)

---

## 1. Ringkasan eksekutif

Sistem ini memprediksi **risiko hotspot besok** (radius 50 km dari ibu kota provinsi)
berdasarkan kondisi hari ini: cuaca, kualitas udara, jumlah hotspot, dan lag 1–3 hari.

| Aspek | Hasil |
|---|---|
| Data fitur | 2023-01-01 .. 2026-12-06, 38 provinsi, 54.568 baris |
| Label | MCD64A1, terakhir lengkap 2026-09-21 |
| Model aktif | `20261206T054620Z`, LightGBM, 34 fitur dilatih (35 kolom data) |
| PR-AUC test | **0,9079** (prevalensi 35,5%; lift 2,55×) |
| ROC-AUC test | **0,9474** |
| PR-AUC validasi | 0,6545 |
| Baseline terbaik (snapshot awal) | Logistic Regression 0,5878 |
| Serving | Azure Function App, 6 endpoint HTTP; data terbaru 2026-12-06 |
| Biaya compute training awal | **Rp0** (lokal) |
| Refresh + retraining | Azure ML, compute cluster min 0, digerakkan GitHub Actions |

Prinsip biaya yang dipegang: model pertama dilatih **on-premises**; Azure dipakai untuk
penyimpanan, serving, refresh fitur harian, dan retraining otomatis dengan gate kesegaran.

---

## 2. Arsitektur

```
FASE A — LOKAL
  API publik (Open-Meteo, NASA FIRMS, MCD64A1)
        │  scripts/backfill_bronze.py
        ▼
  bronze (CSV mentah, 2023–2026)
        │  scripts/build_silver.py
        ▼
  silver (Parquet per jam, bersih)
        │  scripts/build_gold.py
        ▼
  gold/ml_georisk_features (54.340 baris)
        │  scripts/train_model.py
        ▼
  model LightGBM + artifact

FASE B — AZURE
  georisk-ml (container): bronze / silver / gold / models
        │
        ▼
  Azure Function App → REST API → web dashboard FE

FASE C — OTOMATIS (6B)
  GitHub Actions harian
        │
        ├─► Azure ML georisk-features: Gold v2 dari Bronze + slot harian
        │        └─► validasi + publish gold_v2/_serving
        ├─► gate kesegaran (validasi, sumber, label baru, skema, hash)
        └─► jika lolos: data asset → retrain → promosi/rollback
              jika gagal: warning, retrain dilewati, serving tetap segar
```

---

## 2A. Pembaruan 6B — refresh fitur & gate retraining

- **Refresh fitur harian:** job `georisk-features` membaca snapshot Bronze dasar +
  slot harian dari Blob, membangun ulang Gold v2 dengan daftar fitur terkunci,
  memvalidasi, lalu menerbitkan `gold_v2/runs/<version>/` dan `gold_v2/_serving/`.
- **Gate kesegaran:** validasi, `label_complete_rate`, kesegaran weather/AQ/FIRMS,
  capai `requested_end`, jumlah baris, hash data, label baru, stabilitas skema/config.
- **Kebijakan retrain:** gate gagal → warning + retrain dilewati (bukan gagal merah);
  fitur/serving tetap diperbarui. Gate lolos → data asset versi eksplisit → retrain.
- **Promosi:** kandidat dengan hash data sama atau metrik inferior tidak dipromosikan.
- **Jadwal bulanan lama:** `georisk-retrain-monthly` dinonaktifkan agar tidak
  mempromosikan model redundant sebelum label baru; jalur produksi adalah workflow
  harian bergate (aktif setelah push ke `dev`/`main`).
- **Label MCD64A1:** snapshot scar di-seed dan tidak diperbarui job fitur harian.
  Saat label baru tersedia, rebuild coverage → tiles → scar dari metadata Bronze
  terbaru, lalu jalankan `seed_feature_snapshot --confirm --overwrite`; gate baru
  akan melihat `latest_label_complete_date` yang lebih baru.
- **Verifikasi 2026-12-06:** job fitur `20261206T0820Z-6b-manual` menghasilkan
  54.568 baris, 35 fitur, validasi 15/15, data terakhir 2026-12-06, label terakhir
  2026-09-21. Gate hanya gagal di `new_labels` (belum ada label MCD64A1 baru).
  Smoke retrain `--no-promote` mencatat metadata data dan tidak mengubah champion.
- **Model aktif:** `20261206T054620Z` — PR-AUC test 0,9079, ROC-AUC 0,9474,
  Brier 0,0847, lift 2,55×; PR-AUC validasi 0,6545. Prevalensi test 35,5%,
  sehingga lift/top-k yang dipakai untuk operasional.
- Angka pada bagian 4–5 adalah snapshot model awal 2026-12-01; model aktif dan
  status operasional ada di bagian ini.

---

## 3. FASE 0 — Audit

### Yang diperiksa
- Repository awal: **kosong** (hanya `README.md` 18 byte).
- Akun Azure Rexy: subscription Azure for Students, resource group `rg-georisk`.
- Storage `georisk` (ADLS Gen2): container `bronze`, `silver`, `gold`, `synapse`.
- Synapse `synapse-georisk` + notebook `bronze_to_silver` dan `silver_to_gold`.
- Data lama: 7 hari (23–30 Nov 2026), 10 kota, target nol semua.

### Temuan penting
1. Dataset ML lama hanya 70 baris dan target selalu 0 → tidak layak training.
2. Tidak ada Azure ML Workspace saat audit.
3. Kode di `E:\implementasi-ci-cd` berbeda versi dengan yang menghasilkan data Azure.
4. Parser MAGMA rusak (`volcano_name` berisi deskripsi, `province` berisi indeks).
5. MCD64A1 hanya metadata STAC (bukan piksel).

### Keputusan
- Grain: **38 provinsi** (nama provinsi, satu titik ibu kota).
- Rentang: **2023-01-01 .. 2026-11-30**.
- Sensor FIRMS dikunci **MODIS** (SP lalu NRT).
- MAGMA dikeluarkan dari ML.
- Upload ke container terpisah agar tidak mengganggu Synapse Rexy.

---

## 4. FASE A — Data & training lokal

### 4.1 Backfill

| Sumber | Peran | Baris |
|---|---|---|
| Open-Meteo Air Quality | fitur polutan | 1.304.160 |
| Open-Meteo Weather | fitur cuaca | 1.304.160 |
| NASA FIRMS (MODIS) | target + fitur hotspot | 253.597 |
| MCD64A1 (STAC) | fitur tile bekas terbakar | 669 |
| **Total** | | **2.862.586** |

- 4 slot tahunan digabung menjadi satu slot `2023/01/01/0000`.
- 70 duplikat FIRMS di batas tahun dibuang saat merge.
- Ukuran slot: **343,9 MB**.

### 4.2 Silver dan gold

| Lapisan | Isi | Ukuran |
|---|---|---|
| silver | 4 sumber, Parquet per jam, partisi tahun/bulan | 41,1 MB |
| gold | `ml_georisk_features`, 54.340 baris × 34 kolom | 4,8 MB |

Validasi gold:

| Cek | Hasil |
|---|---|
| Skema 34 kolom | lulus |
| 54.340 baris (38 × 1.430) | lulus |
| Duplikat `(location, date)` | 0 |
| Integritas target D+1 | lulus |
| Null fitur | 0 |
| Laju positif | 11,01% |

### 4.3 Training

| Split | Baris | Positif | Rentang |
|---|---|---|---|
| Train | 34.618 | 3.399 (9,8%) | 2023-01-01 .. 2025-06-29 |
| Valid | 6.954 | 559 (8,0%) | 2025-07-01 .. 2025-12-30 |
| Test | 12.654 | 2.022 (16,0%) | 2026-01-01 .. 2026-11-29 |

Purge 1 hari di akhir train dan valid (target memakai data besok).

Parameter terbaik: `num_leaves 31`, `min_child_samples 20`, `feature_fraction 0.8`,
`learning_rate 0.03`, 191 iterasi. Ambang keputusan **0,2362** (dari validasi, maksimum F1).

### 4.4 Metrik

| Model | PR-AUC test |
|---|---|
| Dummy (prior) | 0,1598 |
| hotspot-only | 0,4193 |
| Logistic Regression | 0,5878 |
| **LightGBM** | **0,6353** |

LightGBM: ROC-AUC 0,8703 · Brier 0,0893 · log loss 0,2962 ·
precision 0,534 · recall 0,643 · F1 0,583 · Precision@100 0,94.

Per periode: Jan–Agu (MODIS_SP) PR-AUC 0,542 · Sep–Nov (MODIS_NRT) 0,730.

### 4.5 Ablation `province`

| Metrik | Penuh | Tanpa province |
|---|---|---|
| PR-AUC | 0,6353 | 0,6135 |
| ROC-AUC | 0,8703 | 0,8523 |

Kesimpulan: sebagian memorisasi provinsi; fitur tetap dipakai.

### 4.6 Artifact

```
models/lgbm/20261201T050749Z/
  model.pkl  preprocessor.pkl  feature_list.json  metrics.json  metadata.json
artifacts/training/20261201T050749Z/importance.csv
mlruns/ (eksperimen georisk-local)
```

Fitur (27): 26 numerik + `province`.
Dibuang: `date`, `location`, `mcd_latest_tile_date`, dua kolom target.

---

## 5. FASE B — Azure

### 5.1 Container `georisk-ml`

| Folder | Isi | Ukuran |
|---|---|---|
| `bronze/runs/2023/01/01/0000/` | 4 CSV + manifest | 343,9 MB |
| `silver/` | 182 Parquet | 41,1 MB |
| `gold/` | 48 Parquet + manifest | 4,8 MB |
| `gold/_serving/` | `history.parquet`, `latest.parquet` | 1,9 MB |
| `models/lgbm/20261201T050749Z/` | 7 file | 0,67 MB |
| `models/ablation/20261201T052929Z/` | 7 file | 1,05 MB |
| `upload-manifest.json` | daftar file + sha256 | – |

Container `bronze`, `silver`, `gold`, dan tabel Synapse milik Rexy **tidak diubah**.

### 5.2 Azure Function App

| Item | Nilai |
|---|---|
| Nama | `georisk-platform-func` |
| Runtime | Python 3.12, model v2 |
| Hosting | Flex Consumption, Linux |
| Region | East Asia |
| Identitas | System Assigned Managed Identity |
| Role storage | Storage Blob Data Reader |
| App settings | `MODEL_ACCOUNT=georisk`, `MODEL_CONTAINERS=georisk-ml`, `MODEL_PATH` default |

#### Masalah yang diperbaiki

Deployment ZIP dilaporkan sukses, tetapi `az functionapp function list` kosong.
Log App Insights:

```
File "/home/site/wwwroot/function_app.py", line 12
    from src.deployment.score import init, run
ModuleNotFoundError: No module named 'src'
→ 0 functions loaded
→ Worker failed to index functions
```

Penyebab: worker Flex tidak memasukkan `/home/site/wwwroot` ke `sys.path`.

Perbaikan di `azure/functions/function_app.py`:

```python
APP_ROOT = Path(__file__).resolve().parent
if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))
```

Setelah deploy ulang: `1 functions loaded`, route `api/predict` ter-mapping,
invoke 200.

### 5.3 Endpoint serving

| Method | Path | Auth | Fungsi |
|---|---|---|---|
| GET | `/api/health` | anonymous | status service |
| GET | `/api/provinces` | anonymous | 38 provinsi + koordinat |
| GET | `/api/risk/latest` | anonymous | risiko terbaru |
| GET | `/api/risk/history` | anonymous | skor harian |
| GET | `/api/series` | anonymous | data grafik |
| POST | `/api/predict` | function key | prediksi dari 27 fitur |

Base URL:
```
https://georisk-platform-func-buawepejc2cqaehj.eastasia-01.azurewebsites.net
```

CORS aktif: `https://portal.azure.com`, `http://localhost:3000`, `http://localhost:5173`.

### 5.4 Hasil uji langsung

`GET /api/risk/latest` → 38 provinsi, `as_of 2026-11-30`.

Provinsi berisiko (flag 1):

| Provinsi | Probabilitas |
|---|---|
| Papua Selatan | 0,611 |
| Sulawesi Tenggara | 0,602 |
| Kalimantan Timur | 0,252 |

Latensi: request dingin 4–7 detik, hangat < 0,5 detik.

### 5.5 Azure ML Workspace

`georisk-ml-ws` sudah dibuat dan **dipakai** untuk job fitur (`georisk-features`),
retraining (`georisk-retrain-pipeline`), environment training/feature, dan compute
cluster `georisk-cluster` (min 0). Serving tetap memakai Function App karena lebih
murah dan tidak perlu instance yang selalu menyala. Champion model disimpan di
Blob `models/province-d0d2/<run_id>/` beserta `state.json`.

---

## 6. API untuk frontend

### `GET /api/provinces`
```json
[{"province": "Aceh", "latitude": 5.6, "longitude": 95.3}]
```

### `GET /api/risk/latest`
```json
{"as_of": "2026-11-30", "threshold": 0.2362, "count": 38,
 "items": [{"province": "Papua Selatan", "risk_probability": 0.6109, "risk_flag": 1}]}
```

### `GET /api/risk/history?province=Riau&start=2026-11-01&end=2026-11-30`
```json
{"province": "Riau",
 "points": [{"date": "2026-11-30", "risk_probability": 0.1046,
             "risk_flag": 0, "actual_next_day": null}]}
```

### `GET /api/series?province=Riau&metrics=pm2_5_mean,us_aqi_max`
```json
{"province": "Riau", "metrics": ["pm2_5_mean", "us_aqi_max"],
 "points": [{"date": "2026-11-30", "pm2_5_mean": 6.5, "us_aqi_max": 55}]}
```

Aturan untuk FE:
- Nama provinsi harus persis dari `/api/provinces`.
- `risk_probability` 0–1; `risk_flag` = 1 bila ≥ 0,2362.
- Prediksi untuk **besok**; `as_of` adalah tanggal data terakhir.
- Jangan memakai `POST /api/predict` dari browser (butuh key).

---

## 7. Struktur repository

```
machine-learning-georisk/
|-- azure/
|   |-- deployment/        env.yml, endpoint.yml, deployment.yml
|   `-- functions/         function_app.py, host.json, requirements.txt
|-- configs/               backfill.yaml, gold.yaml, train.yaml, base.yaml
|-- data/
|   |-- backfill/          slot tahunan + _merged
|   `-- processed/         silver/, gold/
|-- docs/
|   |-- phase0-audit.md    audit + hasil tiap tahap
|   |-- project-summary.md ringkasan proyek
|   `-- laporan-proyek.md  dokumen ini
|-- models/                lgbm/, ablation/
|-- scripts/               backfill, build, validate, train, upload, backup
|-- src/
|   |-- data/              azure_blob.py + backfill/
|   |-- features/          silver.py, gold.py
|   |-- training/          dataset, preprocess, baseline, evaluate, train
|   |-- deployment/        score.py
|   `-- shared/            config, configs, io, http, logging
|-- tests/                 123 tes
|-- requirements*.txt
`-- README.md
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

# training
python -m scripts.train_model
python -m scripts.compare_ablation `
  --full models/lgbm/<run>/metrics.json `
  --ablated models/ablation/<run>/metrics.json

# uji lokal score.py
python -m pytest tests/test_score.py -q
```

Tes: seluruh suite `pytest` lulus; `ruff`, compile, dan YAML valid.

---

## 9. Keputusan penting

| Topik | Keputusan | Alasan |
|---|---|---|
| Grain | 38 provinsi | konsisten, cukup data |
| Rentang | 2023–2026 | mencakup El Niño & 4 musim |
| Sensor | MODIS SP→NRT | satu keluarga produk |
| Target | `label_d0_d2` (biner) | pertanyaan operasional ya/tidak |
| Keputusan | top-k Siaga/Waspada + probabilitas minimum | model lean provinsi |
| MAGMA | dikeluarkan | tidak ada histori, parser rusak |
| Serving | Function App | lebih murah dari AML endpoint |
| Container | `georisk-ml` terpisah | tidak mengganggu Synapse Rexy |
| Upload data | bronze+silver+gold | cadangan + sumber retraining |

---

## 10. Keterbatasan

1. Data sumber adalah API publik (Open-Meteo, FIRMS) — bukan sensor lokal.
2. Target hanya level provinsi, bukan lokasi titik api.
3. Produk MODIS berganti dari SP ke NRT pada Sep 2026; metrik dilaporkan terpisah.
4. Scar MCD64A1 tidak tersedia untuk 2023-09 dan 2025-05/08/09/10.
5. Provinsi dengan kebakaran langka (Sumbar, Bali, Sumut) sulit diprediksi.
6. Cold start Function App 4–7 detik.
7. Label MCD64A1 memiliki latensi; retrain otomatis baru efektif setelah label
   Oktober 2026 tersedia.
8. Jika cuaca/AQ terbaru tidak lengkap untuk semua provinsi, job fitur memotong
   tanggal ke hari lengkap terakhir; publikasi yang membuat tanggal mundur ditolak.

---

## 11. Rencana selanjutnya

| Prioritas | Item |
|---|---|
| 1 | Frontend dashboard (Dhea & Aulia) memakai endpoint yang sudah ada |
| 2 | Halaman `/api/docs` + endpoint ranking/KPI (opsional) |
| 3 | Registrasi model ke `georisk-ml-ws` (opsional untuk laporan) |
| 4 | Pantau label MCD64A1 Oktober 2026; retrain otomatis aktif setelah gate lolos |
| 5 | Review champion pasca-retrain + rollback bila metrik turun |
| 6 | Dokumentasi operasional 6B dan monitoring kegagalan job |

---

## 12. Status Git

| Commit | Isi |
|---|---|
| `8c8d6b4` | first commit |
| `bf47957` | pipeline ML hybrid + backfill 2023–2026 |
| `f872136` | ablation, backup model, scoring script |

Catatan: perubahan 6B (refresh fitur, gate, workflow harian, dan dokumen ini)
ada di branch `dev` dan belum di-commit saat pembaruan ini ditulis.

---

## 13. Checklist akhir

- [x] Audit repo & Azure
- [x] Backfill 2023–2026 (38 provinsi)
- [x] Silver & gold lokal
- [x] Upload bronze/silver/gold ke `georisk-ml`
- [x] Training LightGBM + evaluasi + baseline
- [x] Ablation `province`
- [x] Backup model ke Azure
- [x] `score.py` + environment inference
- [x] Function App live + 6 endpoint
- [x] CORS untuk React lokal
- [x] Dokumentasi handoff frontend
- [ ] Frontend dashboard
- [x] Azure ML Workspace + compute cluster + environment
- [x] Refresh fitur harian Gold v2 + gate kesegaran
- [x] Retraining otomatis + promosi/rollback (6B; menunggu label baru)
- [x] Dokumentasi 6B
