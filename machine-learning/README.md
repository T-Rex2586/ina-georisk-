# georisk-ml

Hybrid machine learning pipeline untuk prediksi risiko kebakaran lahan (karhutla) di Indonesia.
Model pertama dilatih **di lokal**, lalu artefak dan serving dijalankan di **Microsoft Azure**.
Refresh fitur harian dan retraining otomatis berjalan di Azure ML, dengan **gate kesegaran**:
fitur tetap diperbarui setiap hari, tetapi retrain hanya dijalankan bila ada label MCD64A1
baru dan data lolos validasi.

> Prinsip biaya: training awal tidak memakai compute Azure. Azure dipakai untuk deployment,
> penyimpanan artefak, refresh fitur, dan retraining otomatis (compute cluster min 0).

## Arsitektur

| Fase | Lokasi | Isi |
|---|---|---|
| A | Lokal | unduh dataset, validasi, EDA, preprocessing, training, evaluasi, pilih model |
| B | Azure | registrasi model, inference environment, scoring script, managed online endpoint |
| C | Azure | refresh fitur harian + gate kesegaran + retraining otomatis: GitHub Actions -> Azure ML command job -> `gold_v2` -> data asset -> retrain -> champion |

Data platform (bronze -> silver -> gold) sudah berjalan di Azure Synapse dan **tidak diubah**
oleh repo ini. Notebook dan pipeline-nya tetap menjadi tanggung jawab platform data.

## Sumber data

| Layer | Lokasi di `georisk-ml` | Isi |
|---|---|---|
| Bronze | `bronze/runs/2023/01/01/0000/` | 4 CSV mentah 2023–2026 (343,9 MB) |
| Silver | `silver/` | Parquet per jam, 38 provinsi (41,1 MB) |
| Gold (lama) | `gold/ml_georisk_features/` | 54.340 baris × 34 kolom |
| Gold v2 | `gold_v2/runs/<version>/` | `ml_province_day.parquet` 54.568 baris s.d. 2026-12-06, 35 fitur |
| Serving | `gold_v2/_serving/` | `latest.parquet`, `history.parquet`, `manifest.json` untuk API |
| Model | `models/province-d0d2/<run_id>/` | artifact LightGBM + manifest + `state.json` |

Dataset ML: `ml_georisk_features`, grain `(location, date)`, 38 provinsi, 2023–2026.
Container `bronze`/`silver`/`gold` utama dan Synapse milik pemilik akun tidak diubah.

## Dokumentasi

| Dokumen | Isi |
|---|---|
| `docs/bab4-hasil-pembahasan.md` | Bab 4 hasil dan pembahasan (siap laporan) |
| `docs/rangkuman-func-app.md` | rangkuman kronologis sampai Function App |
| `docs/laporan-proyek.md` | laporan lengkap seluruh fase |
| `docs/phase0-audit.md` | audit dan hasil tiap tahap |
| `docs/project-summary.md` | ringkasan proyek |
| `docs/handoff-frontend.md` | panduan untuk tim frontend |
| `docs/planning/` | **Planning locked**: task D–D+2, data, label, model, serving |

## Struktur repo

```
configs/            base.yaml, backfill.yaml
data/               raw/interim (gitignored), backfill & processed (tracked)
src/
  shared/           config.py, configs.py, logging.py, io.py
  data/             download & backfill
  features/         preprocessing & feature engineering bersama
  training/         train & evaluate
  deployment/       register model & scoring script
azure/              pipelines, functions, deployment (Fase 7-8)
scripts/            utilitas CLI
tests/              pytest
docs/               audit & dokumentasi
models/             artefak model (tracked)
artifacts/          metrik & metadata eksperimen (tracked)
logs/               log eksperimen (tracked)
mlruns/             metadata MLflow (tracked)
build/              hasil build Function App (tracked)
```

## Data & artefak di repo

Dataset, model, dan artefak eksperimen ikut di-commit agar repo bisa
direproduksi. Dua file gabungan yang lebih besar dari 100 MB disimpan dengan
**Git LFS**:

- `data/backfill/_merged/2023/01/01/0000/air_quality/latest_air_quality.csv`
- `data/backfill/_merged/2023/01/01/0000/weather/latest_weather.csv`

Clone repo dengan Git LFS terpasang:

```powershell
git lfs install
git clone https://github.com/rrrambatsigma/machine-learning-georisk.git
```

Kalau folder `_merged` perlu dibuat ulang dari data per tahun:

```powershell
python -m scripts.merge_slots --batches 2023,2024,2025,2026
```

## Setup

```powershell
uv venv --python 3.12 .venv
uv pip install -r requirements.txt -r requirements-dev.txt
Copy-Item .env.example .env
# isi FIRMS_MAP_KEY dan identifier Azure di .env (jangan di-commit)
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m ruff check .
```

Autentikasi Azure memakai identitas login CLI:

```powershell
az login --tenant <tenant-id>
az account set -s "<subscription>"
```

Tidak ada access key, connection string, atau SAS token di repo.

## Status

Rencana bertahap (lihat dokumentasi di `docs/`):

| Tahap | Isi | Status |
|---|---|---|
| 0 | Konfigurasi 38 provinsi, 4 batch tahunan, sensor MODIS, config training | **selesai** |
| 1 | Backfill pilot 2026 (334 hari) + validasi + sinyal target | **selesai** |
| 2 | Upload + rebuild 2026 (Azure, berbayar) | **selesai** (Bronze + Gold v2 harian) |
| 3–5 | Tambah 2025, 2024, 2023 | **selesai** |
| 6 | Unduh gold + validasi + cek leakage | selesai (Gold v2 + validasi 15 cek) |
| 7 | EDA + split temporal | selesai (split + ringkasan per bulan) |
| 8 | Baseline | selesai |
| 9 | LightGBM | selesai (test PR-AUC 0,9079 · ROC-AUC 0,9474) |
| 10 | Evaluasi + artifact + laporan | selesai |
| 11 | Serving Function App | selesai (6 endpoint) |
| 12 | Refresh fitur + gate + retrain otomatis | selesai (6B; retrain menunggu label baru) |

Model aktif: `models/province-d0d2/20261206T054620Z/` (LightGBM, 34 fitur dilatih,
35 kolom data; `hotspot_count` dan `province` dikecualikan dari model).
Metrik test: PR-AUC **0,9079**, ROC-AUC **0,9474**, Brier **0,0847**, lift **2,55×**.
Prevalensi test 35,5%, jadi gunakan lift/top-k untuk operasional, bukan PR-AUC mentah.
Metrik validasi: PR-AUC 0,6545. Baseline test lama: Dummy 0,160 · hotspot-only 0,419 ·
Logistic 0,588. Ablation tanpa `province` tetap dipertahankan sebagai catatan.
MAGMA tidak dipakai di ML (tidak ada histori + parser live rusak).

Deployment: `src/deployment/score.py` + `azure/deployment/{env,endpoint,deployment}.yml`;
Function App `georisk-province-func` sudah live. Azure ML Workspace `georisk-ml-ws`,
compute cluster `georisk-cluster`, environment training/feature, dan job retraining sudah dibuat.

Konfigurasi aktif: 38 provinsi, fitur 2023-01-01 .. 2026-12-06, target `label_d0_d2`,
sensor FIRMS dikunci ke MODIS, label dari MCD64A1 (terakhir lengkap 2026-09-21).

Hasil Tahap 1 (2026): 758.853 baris — AQ 304.608, weather 304.608, firms 149.484,
scar 153. Validator 34 pass / 1 warn / 0 fail. Laju positif provinsi-hari
**15,8%** (2.006 dari 12.692), puncak Agustus–Oktober 31–39%.

Hasil Tahap 3–5 (2023, 2024, 2025): total 1.430 hari, 1.304.160 baris per sumber,
FIRMS 253.667, scar 669, ukuran 343,9 MB. Laju positif per tahun: 13,4% / 8,6% /
5,9% / 15,8% (2026) — gabungan **10,8%**. Bronze sudah diunggah ke Azure; slot harian
baru masuk ke container `bronze` dan diolah ulang menjadi `gold_v2`.

Slot gabungan siap upload: `data/backfill/_merged/2023/01/01/0000/`
(2.862.586 baris, 343,9 MB, `run_slot` = `2023/01/01/0000`).

Olah lokal (silver & gold) selesai:

| Lapisan | Hasil |
|---|---|
| silver | `data/processed/silver/` — 41,1 MB, 181 parquet |
| gold | `data/processed/gold/ml_georisk_features/` — 54.340 baris, 4,8 MB |
| validasi gold | 11 pass, 1 warn, 0 fail |

Status: split temporal, baseline, training LightGBM, evaluasi, dan serving sudah selesai.

Upload ke Azure selesai: container **`georisk-ml`** (terpisah dari milik Rexy),
berisi `bronze/`, `silver/`, `gold/` + `upload-manifest.json` — 235 file, 389,9 MB.
Container dan tabel Rexy tidak diubah; Synapse tidak dijalankan.

## Refresh fitur harian & gate retraining (6B)

Alur produksi ada di `.github/workflows/ml-pipeline.yml`:

1. Ingest slot harian ke Bronze.
2. Job `georisk-features` (`azure/pipelines/features_job.yml`) mengunduh snapshot
   Bronze dasar + slot baru dari Blob, membangun ulang Gold v2 dengan daftar fitur
   **terkunci** dari `experiments/lgbm-province-d0d2.yaml`, memvalidasi, lalu
   menerbitkan `gold_v2/runs/<version>/` dan `gold_v2/_serving/`.
3. `scripts/check_freshness.py` menjalankan gate: validasi, kelengkapan label,
   kesegaran weather/AQ/FIRMS, capai `requested_end`, stabilitas jumlah baris,
   hash data, label baru, serta stabilitas skema/config.
4. Bila gate lolos, workflow membuat data asset `ml-province-day-local:<version>`
   dan menjalankan retrain dengan versi data eksplisit. Bila gate gagal (misalnya
   belum ada label MCD64A1 baru), retrain **dilewati dengan warning**; fitur dan
   serving tetap diperbarui.
5. Jadwal retrain bulanan lama (`georisk-retrain-monthly`) dinonaktifkan agar tidak
   mempromosikan model redundant sebelum label baru. Jalur produksi adalah workflow
   harian bergate di atas; aktif setelah perubahan di-push ke `dev`/`main`.
6. Label MCD64A1 **tidak** ikut diperbarui job fitur harian (snapshot scar di-seed).
   Saat label baru tersedia: rebuild snapshot scar dari metadata Bronze terbaru
   (coverage → tiles → scar), lalu
   `python -m scripts.seed_feature_snapshot --confirm --overwrite`.
   Gate akan mendeteksi `latest_label_complete_date` baru dan mengizinkan retrain.

Perintah lokal:

```powershell
python -m scripts.run_daily_features --end 2026-12-06 --version <versi> `
    --work-dir "$env:TEMP\georisk-features"
python -m scripts.check_freshness --manifest <manifest.json> `
    --state <state.json> --output <gate.json>
```

Seed referensi scar/provinsi ada di `feature_seed/` dan diunggah dengan
`scripts/seed_feature_snapshot.py`. Job fitur memakai environment
`georisk-feature-env` (Python 3.12 + geopandas). Untuk uji retrain tanpa mengubah
champion, set `PROMOTE_FLAG=--no-promote`; promosi normal menolak kandidat dengan
hash data yang sama dengan champion.

## Backfill

```powershell
python -m scripts.backfill_bronze --preflight --batch 2026
python -m scripts.backfill_bronze --dry-run --batch 2026
python -m scripts.validate_backfill --slot 2026/01/01/0000
python -m scripts.backfill_bronze --upload --confirm   # hanya setelah review
```

Batch tersedia: `2026` (334 hari), `2025` (365), `2024` (366), `2023` (365).
Slot besar tidak menduplikasi `history/` (`history_copy: false`).

Catatan sensor: MODIS_SP dipakai sampai 2026-08-31, lalu MODIS_NRT, agar
instrumen tidak berganti di tengah seri 2023–2026.


