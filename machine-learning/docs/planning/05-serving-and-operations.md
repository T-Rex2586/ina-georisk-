# 05 — Serving, Operasional, Timeline, dan DoD

**Status:** LOCKED
**Tanggal:** 2026-12-04
**Model utama:** `nowcast_d0_d2`
**Model pembanding:** `forecast_d1_d3`

---

## 1. Endpoint

| Endpoint | Horizon | Waktu jalan | Isi |
|---|---|---|---|
| `/predictions/d3` | D–D+2 | Setelah ingest FIRMS hari D | Risiko 3 hari termasuk hari ini |
| `/predictions/same-day` | D | Setelah ingest FIRMS hari D | Risiko hari ini |
| `/predictions/early` | D+1..D+3 | Pagi hari D (data D-1) | Early warning murni |
| `/health` | — | Kapan saja | Versi model, tanggal data, stale |

---

## 2. Output

```json
{
  "province": "Kalimantan Tengah",
  "valid_date": "2026-12-04",
  "horizon": "D0-D2",
  "risk_probability": 0.78,
  "risk_tier": "SIAGA",
  "top_drivers": ["hotspot_count", "frp_max", "days_since_scar"],
  "model_version": "lgbm-province-d0d2-20261220",
  "label_rule_version": "hotspot-scar-v1",
  "data_freshness": "2026-12-04T10:00:00Z"
}
```

Aturan:

- `risk_tier`: `SIAGA` / `WASPADA` / `NORMAL`.
- `top_drivers`: 3–5 fitur dari SHAP/permutation importance.
- `horizon` harus eksplisit: `D0-D2`, `D0`, `D1-D3`.
- Dashboard harus menulis “termasuk hari ini” untuk D0-D2.

---

## 3. Azure

| Komponen | Isi |
|---|---|
| Storage | `georisk-ml/models/province-d0d2/<run_id>/` |
| Serving | Azure Function App / managed online endpoint |
| Registry | MLflow atau Azure ML registry |
| Data | ADLS Gen2, container `georisk-ml` |
| Monitoring | Application Insights + log |

Langkah:

1. Upload artefak ke storage.
2. Daftarkan model + environment.
3. Deploy endpoint; uji payload.
4. Aktifkan logging + alert.
5. Dokumentasikan cara rollback.

---

## 4. Monitoring

| Metrik | Frekuensi | Aksi |
|---|---|---|
| Drift fitur (PSI/KS) | Harian | Retrain jika > ambang |
| Volume alert/hari | Harian | Investigasi lonjakan |
| Kalibrasi | Bulanan | Recalibrate |
| Precision/recall retrospektif | Setelah scar tersedia | Evaluasi |
| Error rate endpoint | Real-time | Alert |
| Data freshness | Harian | Tandai stale |

Ambang awal:

- PSI > 0,2 → warning.
- Alert/hari > 2× baseline → investigasi.
- ECE > 0,05 → recalibrate.

---

## 5. Retrain

- **Bulanan** tanggal 10 pukul 02.00 WIB setelah scar bulan sebelumnya tersedia.
- **Setelah musim kebakaran** (Nov–Des) untuk evaluasi tahunan.
- Implementasi: Azure ML pipeline `georisk-retrain-pipeline`, schedule
  `georisk-retrain-monthly` (lihat `12-phase5-automated-retraining.md`).
- Promosi non-inferiority (D-026):
  - PR-AUC kandidat ≥ champion − 0,005,
  - Brier kandidat ≤ champion + 0,005,
  - PR-AUC kandidat ≥ 0,5.
- Model baru ditulis ke `models/province-d0d2/<run_id>/`; `current.json` menjadi
  pointer serving dan `champion.json` menyimpan metrik champion.
- Simpan versi lama untuk rollback; Function App memuat ulang pointer ≤300 detik.

---

## 6. Timeline 4 minggu

| Minggu | Fokus | Output |
|---|---|---|
| 1 | Polygon 38 provinsi; Silver FIRMS, MCD64A1, weather, AQ; kontrak label | Silver + label contract |
| 2 | `hotspot_scar_label`, `province_daily`, label D–D+2, audit coverage | Gold + label |
| 3 | Fitur ML, split, LR + LightGBM, VIF, kalibrasi | Model + metrics |
| 4 | Ablation, spatial holdout, serving, laporan | Endpoint + Bab 4 |

Jika 2 minggu: same-day + D–D+2, 29 fitur, LR + LightGBM, tanpa spatial holdout.

---

## 7. Definition of Done

- [ ] Kontrak label D–D+2 disetujui dan diuji.
- [ ] Coverage label ≥95% provinsi-hari (setelah incomplete dibuang).
- [ ] Distribusi tier kuat/sedang/lemah/kandidat dilaporkan.
- [ ] `province_daily` rekonsiliasi dengan FIRMS + scar.
- [ ] Tidak ada fitur masa depan / tier hari D untuk label D–D+2.
- [ ] LR + LightGBM + hotspot-only dibandingkan.
- [ ] Rolling origin + spatial holdout dilaporkan.
- [ ] Test 2026 H2 dibekukan dan dievaluasi sekali.
- [ ] Kalibrasi + Brier dilaporkan.
- [ ] Endpoint D–D+2 aktif.
- [ ] Limitasi ditulis: nowcast, test pendek, gap scar, generalisasi.

---

## 8. Risiko dan mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Target D–D+2 mengandung hari D | Leakage nowcast | Drop tier hari D; ablation `F_now` vs `F_early` |
| MCD64A1 bolong | Label incomplete | Coverage ±7 hari; NULL, bukan 0 |
| Polygon 38 provinsi salah | Hotspot salah assign | Validasi jumlah/nama; cek titik acak |
| Test pendek/seen | Klaim berlebihan | Rolling origin + catat `test_looks` |
| Generalisasi spasial lemah | Tidak bisa dipakai wilayah baru | Spatial holdout; laporkan apa adanya |
| Class imbalance | Model bias | `scale_pos_weight`, kalibrasi, PR-AUC |
| Drift sensor | Performa turun | Flag sensor, retrain |

---

## 9. Rollback

- Simpan model versi sebelumnya.
- Jika endpoint error >1% atau kalibrasi memburuk, kembalikan versi sebelumnya.
- Rollback serving: ubah `models/province-d0d2/current.json` ke run lama;
  Function App memuat ulang ≤300 detik.
- Catat insiden di `docs/planning/06-decisions.md`.

---

## 10. Dokumentasi yang menyertai rilis

- `docs/planning/` (dokumen ini).
- `docs/experiments/` (metrics + config beku).
- `docs/data-contract.md`.
- `docs/label-contract.md`.
- `docs/limitations.md`.
- `artifacts/validation/` (checksum + laporan).
