# 13 — Bukti 3 Siklus Retraining (Rolling-Origin)

**Status:** SELESAI
**Tanggal:** 2026-12-04
**Tujuan:** memenuhi syarat minimal 3x retraining dan menyiapkan bukti untuk presentasi 9–12 Desember 2026.

---

## 1. Ringkasan

Tiga siklus retraining dijalankan di Azure ML dengan **cut-off berbeda**,
menggunakan model lean yang sama, hyperparameter yang sama, dan test
out-of-time. Tidak ada tuning hyperparameter pada test.

| Fold | Job Azure ML | Training s.d. | Validasi | Test out-of-time |
|---|---|---|---|---|
| Fold 1 | `musing_truck_n5m884g254` | 2023-12-31 | 2024-01-01 – 2024-06-30 | 2024-07-01 – 2024-09-30 |
| Fold 2 | `strong_kettle_161mtkjq4z` | 2025-06-30 | 2025-07-01 – 2025-12-31 | 2026-01-01 – 2026-03-31 |
| Fold 3 | `zen_answer_9l5c9jsz7n` | 2025-12-31 | 2026-01-01 – 2026-06-30 | 2026-07-01 – 2026-09-28 |

Fold 1 dan Fold 2 **tidak dipromosikan**. Fold 3 adalah model production yang
sudah aktif; backtest ini hanya bukti retraining, bukan promosi model baru.

---

## 2. Hasil

| Fold | Test rows | Positif | Prevalence | PR-AUC | ROC-AUC | Brier | ECE | Lift | Top-5 P/R | Top-10 P/R |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|
| Fold 1 | 2.812 | 282 | 10,03% | 0,5644 | 0,9338 | 0,0571 | 0,0208 | **5,63×** | 0,3848 / 0,6277 | 0,2772 / **0,9043** |
| Fold 2 | 3.420 | 117 | 3,42% | 0,6618 | 0,9585 | 0,0179 | 0,0153 | **19,35×** | 0,2444 / **0,9402** | 0,1256 / **0,9658** |
| Fold 3 | 3.154 | 1.121 | 35,54% | **0,9079** | 0,9474 | 0,0847 | 0,0271 | **2,55×** | **0,8819** / 0,3265 | **0,7843** / 0,5807 |

### Cara membaca

- **Jangan membandingkan PR-AUC mentah saja.** Prevalence test berbeda jauh
  (3,4%–35,5%), sehingga PR-AUC ikut terpengaruh.
- **Lift** menunjukkan seberapa jauh model di atas baseline acak pada test itu:
  Fold 1 5,63×; Fold 2 19,35×; Fold 3 2,55×.
- **Top-10 recall** konsisten tinggi di Fold 1 dan Fold 2 (0,90–0,97), artinya
  sebagian besar event tertangkap dalam 10 alert/hari. Fold 3 punya precision
  tinggi karena prevalence tinggi.
- **ECE** semua fold < 0,03; kalibrasi masih wajar.
- Model final untuk serving tetap Fold 3 / model aktif di pointer
  `models/province-d0d2/current.json` (`20261204T060854Z`).

---

## 3. Catatan kualitas data

1. **2025 H2 tidak layak untuk test utama.** MCD64A1 hilang pada 2025-05,
   2025-08, 2025-09, 2025-10; test 2025 H2 hanya punya 374 baris lengkap dan
   8 positif. Karena itu Fold 1 memakai test **2024 H2** yang jauh lebih
   lengkap (2.812 baris, 282 positif).
2. **Fold 2 validasi 2025 H2 parsial.** Hanya baris berlabel lengkap yang
   dipakai (2.350 baris, 10 positif); test 2026 Q1 bersih (3.420 baris,
   117 positif).
3. **Fold 3 adalah test final yang dikunci** (2026-07-01..2026-09-28), dengan
   1.121 positif.
4. Gap scar tetap menjadi limitasi; ini alasan tambahan untuk tidak mengklaim
   performa dari test yang hampir seluruhnya NULL.

---

## 4. Integritas eksperimen

- Hyperparameter lean **tetap** untuk ketiga fold; tidak ada tuning pada test.
- Test window tidak diubah setelah melihat hasil.
- Fold 1/2 tidak dipromosikan; pointer production tidak berubah karena backtest.
- Fold 3 memakai split yang sudah dikunci di planning.
- Semua job berjalan di Azure ML, bukan hanya lokal.

---

## 5. Artefak

| Artefak | Lokasi |
|---|---|
| Ringkasan JSON | `artifacts/retrain_backtest/summary.json` |
| Ringkasan CSV | `artifacts/retrain_backtest/summary.csv` |
| Metrics Fold 1 | `artifacts/retrain_backtest/fold1/metrics.json` |
| Metrics Fold 2 | `artifacts/retrain_backtest/fold2/metrics.json` |
| Metrics Fold 3 | `artifacts/retrain_backtest/fold3/metrics.json` |
| Job definition | `azure/pipelines/backtest_job.yml` |

Metrics asli juga tersimpan di output job Azure ML masing-masing.

---

## 6. Reproduksi

```powershell
# Fold 1
az ml job create -f azure/pipelines/backtest_job.yml `
  -g rg-georisk -w georisk-ml-ws `
  --set display_name=georisk-backtest-fold1 `
        inputs.train_end=2023-12-31 `
        inputs.valid_start=2024-01-01 `
        inputs.valid_end=2024-06-30 `
        inputs.test_start=2024-07-01 `
        inputs.test_end=2024-09-30

# Fold 2
az ml job create -f azure/pipelines/backtest_job.yml `
  -g rg-georisk -w georisk-ml-ws `
  --set display_name=georisk-backtest-fold2 `
        inputs.train_end=2025-06-30 `
        inputs.valid_start=2025-07-01 `
        inputs.valid_end=2025-12-31 `
        inputs.test_start=2026-01-01 `
        inputs.test_end=2026-03-31

# Fold 3
az ml job create -f azure/pipelines/backtest_job.yml `
  -g rg-georisk -w georisk-ml-ws `
  --set display_name=georisk-backtest-fold3 `
        inputs.train_end=2025-12-31 `
        inputs.valid_start=2026-01-01 `
        inputs.valid_end=2026-06-30 `
        inputs.test_start=2026-07-01 `
        inputs.test_end=2026-09-28
```

---

## 7. Rencana presentasi

Slide yang disarankan:

1. **Masalah & data**: provinsi, FIRMS, MCD64A1, weather/AQ, gap scar.
2. **Arsitektur**: Azure ML pipeline → Blob pointer → Function App.
3. **3 siklus retraining**: tabel fold + job ID.
4. **Hasil**: lift/top-k, bukan hanya PR-AUC; jelaskan prevalence.
5. **Retraining otomatis**: schedule bulanan, promosi non-inferior, pointer.
6. **Limitasi**: data refresh belum otomatis; MCD64A1 gap; test prevalence.

Kalimat kunci:

> “Tiga siklus retraining dilakukan dengan cut-off berbeda dan test
> out-of-time. Hasilnya menunjukkan model tetap stabil secara kalibrasi dan
> top-k recall, meskipun prevalence test berubah. Model final adalah Fold 3,
> dan retraining bulanan otomatis tetap berjalan.”

---

## 8. Status

| Item | Status |
|---|---|
| 3 job retraining Azure ML | ✅ |
| Tiga split berbeda + test out-of-time | ✅ |
| Metrics per fold | ✅ |
| Artefak ringkasan | ✅ |
| Tidak mempromosikan fold historis | ✅ |
| Dokumen presentasi | ✅ |
| Data refresh otomatis | ❌ belum (lihat `12-phase5-automated-retraining.md`) |
