# 04 — Modeling dan Evaluasi

**Status:** LOCKED
**Tanggal:** 2026-12-04
**Target utama:** `label_d0_d2`
**Grain:** provinsi × tanggal

---

## 1. Split

### 1.1 Rolling origin

| Fold | Train | Valid | Test |
|---|---|---|---|
| F1 | 2023 | 2024 H1 | 2024 H2 |
| F2 | 2023–2024 | 2025 H1 | 2025 H2 (exclude incomplete) |
| F3 | 2023–2025 | 2026 H1 | **2026 H2 (final test)** |

- Purge 2 hari untuk D–D+2.
- Purge 3 hari untuk D+1..D+3.
- Laporkan mean ± sd antar fold.

### 1.2 Final test

- Window: **2026-07-01 .. 2026-09-30**.
- Dibekukan sebelum modeling.
- Dievaluasi sekali; tidak dipakai tuning.
- Catat `test_looks` di registry.
- Jika window pernah dilihat untuk task lain, tulis di limitasi.

### 1.3 Spatial holdout

- Leave-one-island-out: Kalimantan, Sumatra, Papua, Maluku, Jawa-Bali-Nusa.
- Latih di pulau lain, uji di pulau holdout.
- Bandingkan model penuh vs hotspot-only.
- Laporkan per fold; jangan agregasi tanpa menampilkan variasi.

---

## 2. Baseline

1. **Klimatologi bulanan** per provinsi.
2. **Hotspot-only**: `hotspot_count` hari D (atau D-1 untuk `F_early`).
3. **LR C=10 + VIF**.
4. **LightGBM 29 fitur**.

Baseline wajib dijalankan sebelum model final. Jika model tidak mengalahkan hotspot-only, klaim performa harus direvisi.

---

## 3. Model

### 3.1 Logistic Regression

- `C=10`.
- Scaling + one-hot `province`.
- VIF protected.
- Interpretable coefficients; laporkan koefisien provinsi.

### 3.2 LightGBM

| Parameter | Nilai |
|---|---|
| `num_leaves` | 15/31/63 (grid) |
| `min_child_samples` | 20/50 |
| `feature_fraction` | 0,6/0,8/1,0 |
| `learning_rate` | 0,03 |
| `n_estimators` | 2000 + early stopping 50 |
| `lambda_l2` | 1,0 |
| `scale_pos_weight` | tuning |
| `random_state` | 42 |

Tanpa SMOTE. Imbalance ditangani lewat `scale_pos_weight` + kalibrasi.

### 3.3 Kalibrasi

- Isotonic/Platt pada validation.
- Laporkan reliability curve + ECE.
- Threshold dipilih setelah kalibrasi.
- Jangan mengkalibrasi pada test.

### 3.4 Varian model

| Varian | Fitur | Target | Klaim |
|---|---|---|---|
| `nowcast_d0_d2` | `F_now` | D–D+2 | Operasional harian |
| `forecast_d0_d2` | `F_early` | D–D+2 | Prediksi murni |
| `forecast_d1_d3` | `F_now` | D+1..D+3 | Early warning |

Model utama dashboard: `nowcast_d0_d2`.
Model untuk klaim early warning: `forecast_d1_d3`.

---

## 4. Metrik

### 4.1 Metrik utama

| Metrik | Fungsi |
|---|---|
| PR-AUC | Ranking kualitas |
| Lift = PR-AUC / prevalensi | Perbandingan lintas prevalensi |
| ROC-AUC | Pembanding stabil |
| Brier | Kalibrasi |
| Log loss | Kalibrasi |
| ECE | Kalibrasi |

### 4.2 Metrik operasional

| Metrik | Fungsi |
|---|---|
| Precision/recall/F1/F2 pada ambang | Keputusan |
| Alert/hari | Beban operasional |
| FP/hari | Beban operasional |
| Event recall | Kejadian yang tertangkap |
| Event precision | Alarm yang benar |

### 4.3 Event-level

- Event = deret hotspot kuat/sedang di provinsi yang berdekatan hari.
- Prediksi dianggap hit jika ada alert dalam **25 km** dan **±1 hari** dari event.
- Laporkan event recall/precision, bukan hanya cell/day.

---

## 5. Threshold

- Pilih ambang dari validation berbasis **budget alert/hari**, bukan F1.
- Default: **5 alert/hari** nasional untuk Siaga; **10/hari** untuk Waspada.
- Bekukan ambang untuk test.
- Laporkan konsekuensi: precision, recall, event recall, FP/hari.
- Jika Waspada > Siaga, model belum layak.

---

## 6. Ablation wajib

| Ablation | Tujuan |
|---|---|
| `F_now` vs `F_early` | Mengukur kontribusi informasi hari D |
| Dengan/tanpa `hotspot_count` D | Uji leakage nowcast |
| Dengan/tanpa `province` | Uji memorisasi wilayah |
| Dengan/tanpa scar | Uji nilai MCD64A1 |
| Kuat+sedang vs kuat saja | Uji definisi label |
| Confidence 50 vs 80 | Uji kualitas FIRMS |
| LR vs LightGBM | Uji nilai non-linearitas |

---

## 7. FP audit

Ambil sampel FP test, klasifikasikan:

| Tipe | Ciri | Tindakan |
|---|---|---|
| Label noise | Hotspot non-karhutla | Filter confidence/volcano/land |
| Near miss | Di luar window/radius | Event-level matching |
| Overconfidence | Probabilitas tinggi tanpa pemicu | Kalibrasi + fitur pemicu |
| Threshold | Alert di luar musim | Ambang per musim |
| Drift | Sensor/cuaca berubah | Flag sensor + retrain |

---

## 8. Artefak

```text
models/lgbm/<run_id>/
  model.pkl
  preprocessor.pkl
  calibration.pkl
  feature_list.json
  thresholds.json
  label_definition.json
  metrics.json
  metadata.json
  importance.csv
```

Metadata minimal:

- `run_id`, `git_sha`, rentang data, versi label, prevalensi.
- `feature_hash`, `label_rule_version`, `test_looks`.
- Parameter, ambang, tanggal training.

---

## 9. Kriteria promosi

- ΔPR-AUC valid ≥ +0,01 vs LR.
- CI 95% bawah > 0.
- Lebih baik di ≥3 dari 5 tanggal valid.
- Brier tidak memburuk >0,01.
- Spatial holdout dilaporkan, bukan disembunyikan.
- Tidak ada leakage yang belum diuji.

---

## 10. Yang tidak boleh dilakukan

- Jangan memilih fitur/threshold setelah melihat test.
- Jangan mengevaluasi test lebih dari sekali.
- Jangan mengklaim generalisasi spasial tanpa leave-one-island-out.
- Jangan membandingkan PR-AUC lintas prevalensi tanpa lift.
- Jangan menyembunyikan hasil spatial holdout yang lebih rendah.
