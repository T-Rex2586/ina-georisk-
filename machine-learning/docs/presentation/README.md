# Materi Presentasi (9–12 Des 2026)

Folder ini berisi bahan siap pakai untuk demo dan laporan. Sumber angka tetap
`docs/planning/13-retraining-3x.md` dan `artifacts/retrain_backtest/summary.csv`.

| Berkas | Isi | Dipakai untuk |
|---|---|---|
| [`slide-3x-retraining.md`](slide-3x-retraining.md) | tabel 3 fold, job ID, catatan pembicara | slide bukti retraining |
| [`slide-arsitektur-gate.md`](slide-arsitektur-gate.md) | diagram alur + aturan gate | slide arsitektur |
| [`mode-demo.md`](mode-demo.md) | pre-flight, urutan demo, plan B, known issue | hari-H |

## Status persiapan (7 Des 2026)

| Item | Status | Bukti |
|---|---|---|
| Pipeline 6B diuji di `main` | lihat run #3 | GitHub Actions `GeoRisk Daily Pipeline` |
| Serving stabil | ✅ | 38 provinsi, `20261206T054620Z`, latensi 0,13–0,18 s (warm) |
| Backup model + `_serving` | ✅ | `artifacts/backup-20261207/` |
| Slide 3× retraining | ✅ | `slide-3x-retraining.md` |
| Slide arsitektur + gate | ✅ | `slide-arsitektur-gate.md` |
| Mode demo diputuskan | ✅ | manual dispatch (`mode-demo.md`) |
| Jadwal 05:30 terbukti | ⬜ | dicek 8 Des pagi |

## Angka kunci yang sering ditanya

- Champion: `lgbm-province-lean-20261206T054620Z`
- Test PR-AUC 0,9079 · ROC-AUC 0,9474 · Brier 0,0847 · lift 2,55×
- Prevalensi test 35,5% — jangan jual PR-AUC mentah; pakai lift dan top-k.
- Label terakhir: 2026-09-21 (`label_complete_rate` 0,7748)
- Fitur: 35 kolom data, 34 dipakai latih (`hotspot_count` dikecualikan)
