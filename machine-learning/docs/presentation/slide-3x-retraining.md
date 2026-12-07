# Slide — Bukti 3× Retraining

**Judul:** Tiga siklus retraining, tiga cut-off berbeda
**Satu kalimat:** Model dilatih ulang tiga kali dengan periode uji yang belum pernah
dilihat model, tanpa mengubah fitur maupun hyperparameter.

## Tabel untuk slide

| Fold | Latih s.d. | Validasi | Uji (out-of-time) | PR-AUC | Lift | Top-10 recall |
|---|---|---|---|---|---|---|
| 1 | 2023-12-31 | 2024 H1 | 2024-07-01 – 2024-09-30 | 0,5644 | 5,63× | 0,9043 |
| 2 | 2025-06-30 | 2025 H2 | 2026-01-01 – 2026-03-31 | 0,6618 | 19,35× | 0,9658 |
| 3 | 2025-12-31 | 2026 H1 | 2026-07-01 – 2026-09-28 | 0,9079 | 2,55× | 0,5807 |

Prevalensi uji berbeda (10,0% · 3,4% · 35,5%), jadi PR-AUC mentah tidak boleh
dibandingkan langsung. Lift dan top-k recall yang dipakai untuk membaca performa.

## Catatan pembicara (30 detik)

1. "Tiga fold, tiga cut-off. Model dan hyperparameter sama; yang berubah hanya
   periode latih dan uji."
2. "Uji selalu di depan cut-off, jadi tidak ada kebocoran data. Fold 1 dan 2
   tidak dipromosikan — bukti, bukan model produksi."
3. "Kalibrasi stabil (ECE < 0,03 di semua fold). Model produksi adalah Fold 3,
   yang juga champion saat ini."

## Bukti yang bisa ditunjukkan

| Fold | Job Azure ML | Experiment |
|---|---|---|
| 1 | `musing_truck_n5m884g254` | `georisk-retrain-backtest` |
| 2 | `strong_kettle_161mtkjq4z` | `georisk-retrain-backtest` |
| 3 | `zen_answer_9l5c9jsz7n` | `georisk-retrain-backtest` |

Screenshot: buka **Azure ML Studio → Jobs → experiment `georisk-retrain-backtest`**,
ambil tiga baris `georisk-backtest-fold1/2/3`.

Sumber angka: `artifacts/retrain_backtest/summary.csv`,
`docs/planning/13-retraining-3x.md`.

## Jika ditanya "kenapa cuma tiga?"

> "Tiga adalah jumlah minimum yang diminta. Sistem tidak retrain tiap hari tanpa
> alasan: retrain hanya berjalan bila ada label baru. Saat ini label MCD64A1
> terakhir 2026-09-21, jadi gate menolak retrain otomatis — itu sengaja, supaya
> model tidak berubah tanpa data baru."
