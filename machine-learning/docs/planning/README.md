# Planning Georisk ML — LOCKED

**Status:** LOCKED
**Versi:** 1.0
**Tanggal lock:** 2026-12-04
**Berlaku untuk:** `machine-learning/`
**Sumber data tetap:** NASA FIRMS, MCD64A1, Open-Meteo Weather, Open-Meteo Air Quality.
**Grain tetap:** Provinsi (38 provinsi).
**Fase 0:** SELESAI 2026-12-04 — lihat [`07-phase0-audit.md`](07-phase0-audit.md).
**Fase 1:** SELESAI 2026-12-04 — lihat [`08-phase1-audit.md`](08-phase1-audit.md).
**Fase 2:** SELESAI 2026-12-04 — lihat [`09-phase2-label-audit.md`](09-phase2-label-audit.md).
**Fase 3:** SELESAI 2026-12-04 — lihat [`10-phase3-model-audit.md`](10-phase3-model-audit.md).
**Fase 4:** SELESAI 2026-12-04 — lihat [`11-phase4-deployment.md`](11-phase4-deployment.md).
**Fase 5:** SELESAI (model retraining otomatis; data refresh belum) 2026-12-04 — lihat [`12-phase5-automated-retraining.md`](12-phase5-automated-retraining.md).
**Bukti 3x retraining:** SELESAI 2026-12-04 — lihat [`13-retraining-3x.md`](13-retraining-3x.md).
**Fase 6:** SEBAGIAN DIEKSEKUSI 2026-12-04 (ingest + Synapse + retrain eksplisit; feature refresh & CI/CD run belum) — lihat [`14-phase6-end-to-end-scheduling.md`](14-phase6-end-to-end-scheduling.md).

---

## Ringkasan keputusan yang dikunci

| ID | Keputusan | Status |
|---|---|---|
| D-001 | Sumber data tetap 4: FIRMS, MCD64A1, Open-Meteo Weather, Open-Meteo AQ | LOCKED |
| D-002 | Grain analisis dan serving: provinsi | LOCKED |
| D-003 | Target utama: `label_d0_d2` — hotspot kuat/sedang pada D..D+2 | LOCKED |
| D-004 | Label tier hotspot ↔ scar: kuat 0–3, sedang 4–7, lemah 8–14, kandidat >14 | LOCKED |
| D-005 | Label hanya 1 untuk kuat/sedang; incomplete = NULL, bukan 0 | LOCKED |
| D-006 | Model utama `nowcast_d0_d2`; pembanding `forecast_d1_d3` | LOCKED |
| D-007 | Split temporal + rolling origin + spatial holdout | LOCKED |
| D-008 | Test final 2026 H2, dibekukan, dievaluasi sekali | LOCKED (default) |
| D-009 | Baseline LR C=10 + LightGBM + VIF | LOCKED |
| D-010 | Evaluasi: PR-AUC, lift, Brier, kalibrasi, event-level | LOCKED |
| D-011 | Serving via Azure Function App / managed endpoint | LOCKED |
| D-012 | Arsip `archive/2026-12-04` frozen; tidak diubah | LOCKED |

Keputusan yang masih terbuka dan default sementaranya ada di [`06-decisions.md`](06-decisions.md).

---

## Peta dokumen

| Dokumen | Isi |
|---|---|
| [`00-context-and-archive.md`](00-context-and-archive.md) | Kondisi awal, hasil audit, arsip, baseline, gap |
| [`01-task-and-label-contract.md`](01-task-and-label-contract.md) | Definisi task D–D+2 dan kontrak label tier |
| [`02-data-foundation.md`](02-data-foundation.md) | Bronze/Silver, FIRMS, MCD64A1, weather/AQ, polygon |
| [`03-gold-and-features.md`](03-gold-and-features.md) | `province_daily`, fitur, leakage guard, VIF |
| [`04-modeling-and-evaluation.md`](04-modeling-and-evaluation.md) | Split, baseline, model, kalibrasi, metrik, ablation |
| [`05-serving-and-operations.md`](05-serving-and-operations.md) | Endpoint, Azure, monitoring, timeline, DoD, risiko |
| [`06-decisions.md`](06-decisions.md) | Decision log + change control |
| [`07-phase0-audit.md`](07-phase0-audit.md) | Audit Fase 0: keputusan, polygon, coverage MCD64A1 |
| [`08-phase1-audit.md`](08-phase1-audit.md) | Audit Fase 1: FIRMS, scar, coverage, weather/AQ |
| [`09-phase2-label-audit.md`](09-phase2-label-audit.md) | Audit Fase 2: label event, province_daily, fitur |
| [`10-phase3-model-audit.md`](10-phase3-model-audit.md) | Audit Fase 3: split, baseline, model, top-k, spatial |
| [`11-phase4-deployment.md`](11-phase4-deployment.md) | Deployment Function App, endpoint, web |
| [`12-phase5-automated-retraining.md`](12-phase5-automated-retraining.md) | Azure ML retraining otomatis, promosi, pointer, schedule |
| [`13-retraining-3x.md`](13-retraining-3x.md) | Bukti 3 siklus retraining rolling-origin |
| [`14-phase6-end-to-end-scheduling.md`](14-phase6-end-to-end-scheduling.md) | Rencana terkunci scheduling ingestion → ML |
| [`99-history/`](99-history/) | Planning sebelumnya (superseded, referensi) |

---

## Aturan perubahan

1. Dokumen di folder ini berstatus **LOCKED**. Perubahan harus lewat decision log baru (`D-xxx` atau `O-xxx`) dan versi baru.
2. Test window tidak boleh diubah setelah dievaluasi; catat `test_looks`.
3. Jangan menambah fitur setelah test dilihat tanpa alasan tertulis dan ablation.
4. Setiap perubahan data/model harus punya manifest + checksum.
5. Planning lama di `99-history/` tidak boleh dijadikan acuan aktif.

---

## Cara membaca

1. Mulai dari `00-context-and-archive.md` untuk memahami kondisi dan arsip.
2. Baca `01-task-and-label-contract.md` untuk definisi target.
3. Ikuti `02` → `03` → `04` → `05` sebagai urutan eksekusi.
4. Catat setiap keputusan baru di `06-decisions.md`.
