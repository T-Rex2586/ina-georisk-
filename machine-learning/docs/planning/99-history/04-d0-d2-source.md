# Plan Model Risiko D–D+2 (Provinsi) — Dari Awal sampai Serving

**Tujuan:** memprediksi probabilitas risiko karhutla **D, D+1, dan D+2** di level provinsi, memakai NASA FIRMS, MCD64A1, Open-Meteo Weather, dan Open-Meteo Air Quality.

**Definisi target:** `label_d0_d2 = 1` bila ada minimal satu hotspot **kuat atau sedang** di provinsi pada hari **D, D+1, atau D+2**.

**Sifat model:** ini **nowcast + forecast 3 hari**, bukan early warning murni, karena hari D ikut dihitung. Versi early warning murni (D+1..D+3) dibuat sebagai pembanding.

---

## Steps

- [ ] 0. Kunci definisi D–D+2, polygon 38 provinsi, dan test policy
- [ ] 1. Bangun Bronze/Silver: FIRMS, MCD64A1 piksel, weather, AQ
- [ ] 2. Bangun label event-level hotspot↔scar dan label provinsi D–D+2
- [ ] 3. Bangun Gold `province_daily` + fitur ML
- [ ] 4. Split temporal + rolling origin + spatial holdout
- [ ] 5. Latih baseline + LR + LightGBM + kalibrasi
- [ ] 6. Evaluasi jujur + ablation + FP audit
- [ ] 7. Serving D–D+2 + monitoring
- [ ] 8. Laporan + limitasi + reproducibility

---

## 1. Definisi dan keputusan awal

### 1.1 Target

| Target | Definisi | Peran |
|---|---|---|
| `label_d0_d2` | Ada hotspot kuat/sedang di provinsi pada D, D+1, atau D+2 | **Target utama** |
| `label_d1_d3` | Ada hotspot kuat/sedang di provinsi pada D+1..D+3 | Pembanding early warning |
| `label_same_day` | Ada hotspot kuat/sedang di provinsi pada D | Pembanding nowcast |

### 1.2 Tier hotspot ↔ scar (kontrak DABD)

| Tier | Gap scar ke tanggal hotspot | Label |
|---|---|---|
| Kuat | 0–3 hari | 1 |
| Sedang | 4–7 hari | 1 |
| Lemah | 8–14 hari | 0 |
| Kandidat | >14 hari atau tidak ada match | 0 |
| Incomplete | coverage scar tidak lengkap | NULL |

Aturan:

- Matching ke piksel MCD64A1 yang memuat lokasi hotspot (exact pixel; tanpa buffer).
- Cek coverage tile-month untuk `D-7 .. D+7`.
- Jika coverage tidak lengkap → `label_status='incomplete'`, bukan 0.
- `label_d0_d2=1` bila ada minimal satu event kuat/sedang di salah satu hari jendela.

### 1.3 Dua varian fitur (penting untuk menghindari leakage)

| Varian | Data yang boleh dipakai | Sifat |
|---|---|---|
| `F_now` | sampai akhir hari D | Nowcast + forecast D–D+2 |
| `F_early` | sampai akhir hari D-1 | Forecast murni D–D+2 |

**Aturan leakage:**

- Untuk `label_d0_d2`, **jangan** pakai `hotspot_kuat`, `hotspot_sedang`, `n_confirmed`, `label_*`, `tier`, `burn_date`, `gap_days` pada hari D sebagai fitur.
- `hotspot_count` total dan FRP hari D masih mengandung sinyal hari D. Jalankan **ablation tanpa fitur hotspot hari D** untuk mengukur seberapa besar model hanya “membaca hari ini”.
- Model utama `F_now` dilaporkan sebagai nowcast; model `F_early` dilaporkan sebagai forecast murni.

### 1.4 Keputusan yang dikunci di awal

| Keputusan | Rekomendasi |
|---|---|
| Grain | Provinsi × tanggal |
| Polygon | 38 provinsi terbaru (GADM/geoBoundaries) |
| Matching | Exact pixel MCD64A1 |
| Confidence FIRMS | ≥50 (uji ≥80) |
| Test policy | Test dibekukan, dievaluasi sekali, dicatat `test_looks` |
| Horizon utama | D–D+2 |
| Budget alert | 5/hari (bisa disesuaikan) |
| Model | LR C=10 + LightGBM 29 fitur |

---

## 2. Arsitektur data

```text
NASA FIRMS ───────────┐
MCD64A1 ─────────────┤
Open-Meteo Weather ───┼─► Bronze ─► Silver ─► Gold ─► ML ─► Serving
Open-Meteo Air Quality┘
```

### Bronze

- `firms/` — CSV/Parquet raw.
- `mcd64a1/` — metadata tile + COG href.
- `openmeteo/weather/` — hourly raw.
- `openmeteo/air_quality/` — hourly raw.

### Silver

| Tabel | Grain | Isi |
|---|---|---|
| `firms_hotspot` | hotspot | lat/lon, FRP, brightness, confidence, satellite, instrument, daynight, acq_ts |
| `mcd64a1_burn_scar` | tile × pixel × date | burn_date, QA, uncertainty, first/last day |
| `mcd64a1_coverage` | tile × month | status granule |
| `hotspot_scar_label` | hotspot event | tier, gap_days, burn_date, match_rank |
| `open_meteo_weather` | province × hour | suhu, RH, hujan, angin, tekanan, VPD |
| `open_meteo_air_quality` | province × hour | PM2.5, PM10, CO, AQI |

### Gold

| Tabel | Grain | Isi |
|---|---|---|
| `province_daily` | province × date | hotspot per tier, FRP, scar kumulatif, weather, AQ |
| `province_daily_labeled` | province × date | label D–D+2, label D+1..D+3, status, audit |
| `ml_province_day` | province × date | fitur siap model + label |

---

## 3. Label D–D+2: cara membangun

### 3.1 Event-level

Untuk setiap hotspot FIRMS:

1. Tentukan piksel MCD64A1 yang memuat lat/lon hotspot.
2. Baca `burn_date`, `QA`, `uncertainty`, `first_day`, `last_day`.
3. Cari scar pada piksel yang sama dalam window `D-7 .. D+7`.
4. Hitung `gap_days = |burn_date - D|`.
5. Assign tier:
   - 0–3 → kuat
   - 4–7 → sedang
   - 8–14 → lemah
   - >14 / tidak ada → kandidat
6. Cek coverage tile-month untuk `D-7 .. D+7`.
   - Tidak lengkap → `incomplete`.
7. Simpan `hotspot_scar_label` (satu baris per event).

### 3.2 Province-day

1. Assign hotspot ke provinsi via polygon.
2. Agregasi per provinsi-hari: jumlah kuat, sedang, lemah, kandidat, FRP, brightness, confidence.
3. `label_d0_d2`:
   - 1 jika ada kuat/sedang di provinsi pada D, D+1, atau D+2.
   - 0 jika tidak ada kuat/sedang dan coverage lengkap.
   - NULL jika coverage tidak lengkap di salah satu hari jendela.
4. `label_d1_d3`: sama, untuk D+1..D+3.
5. `label_same_day`: untuk D saja.

### 3.3 Ekspektasi distribusi

- Positive rate D–D+2 lebih tinggi dari same-day (jendela 3 hari).
- Laporkan per tahun, bulan, provinsi.
- Jangan kaget jika 2023/2026 tinggi dan 2024/2025 rendah.

---

## 4. Fitur `province_daily` (mirip DABD)

### 4.1 Fitur hotspot

`hotspot_count`, `hotspot_kuat`, `hotspot_sedang`, `hotspot_lemah`, `hotspot_kandidat`, `n_night`, `n_satellite`, `n_viirs`, `frp_sum`, `frp_mean`, `frp_max`, `frp_p95`, `brightness_max`, `brightness_mean`, `brightness_diff_max`, `confidence_max`, `confidence_mean`, `hour_of_max_frp`, `hour_sin`, `hour_cos`.

### 4.2 Fitur scar

`scar_pixels_cum`, `scar_area_km2_cum`, `days_since_scar`, `scar_pixels_30d`.

### 4.3 Cuaca & AQ

`temp_max`, `rh_min`, `precip_sum`, `wind_speed_max`, `vpd_max`, `weather_hours`, `weather_complete`, `soil_moisture`, `pm25_mean`, `pm25_max`.

### 4.4 Riwayat & waktu

`hotspot_lag1`, `hotspot_lag3`, `frp_lag1`, `precip_3d`, `precip_7d`, `dry_days_7d`, `month`, `day_of_year`, `province`.

### 4.5 Fitur yang dilarang

`label_*`, `label_status`, `tier`, `burn_date`, `gap_days`, `audit_*`, `hotspot_kuat`/`hotspot_sedang` pada hari D untuk `label_d0_d2`.

### 4.6 VIF

- Jalankan VIF di train.
- Lindungi `hotspot_count` (jangan dibuang).
- Buang pasangan kolinear.
- Bekukan daftar 29 fitur di `experiments/`.

---

## 5. Split dan test policy

### 5.1 Rolling origin

| Fold | Train | Valid | Test |
|---|---|---|---|
| F1 | 2023 | 2024 H1 | 2024 H2 |
| F2 | 2023–2024 | 2025 H1 | 2025 H2 (exclude incomplete) |
| F3 | 2023–2025 | 2026 H1 | **2026 H2 (final test)** |

- Purge 2 hari untuk D–D+2 (karena label tumpang tindih).
- Purge 3 hari untuk D+1..D+3.
- Laporkan mean ± sd antar fold.

### 5.2 Sealed test

- Final test: **2026-07-01 .. 2026-09-30**.
- Dibekukan sebelum modeling.
- Dievaluasi **sekali**; tidak dipakai tuning.
- Catat `test_looks` di registry.
- Jika window ini pernah dilihat untuk task lain, tulis di limitasi.

### 5.3 Spatial holdout

- Leave-one-island-out: Kalimantan, Sumatra, Papua, Maluku, Jawa-Bali-Nusa.
- Latih di pulau lain, uji di pulau holdout.
- Laporkan PR-AUC per fold; bandingkan dengan hotspot-only.

---

## 6. Modeling

### 6.1 Baseline

1. Klimatologi bulanan per provinsi.
2. Hotspot-only (`hotspot_count` D atau D-1).
3. LR C=10 + VIF.
4. LightGBM 29 fitur.

### 6.2 LightGBM

- `num_leaves` 15/31/63.
- `min_child_samples` 20/50.
- `feature_fraction` 0,6/0,8/1,0.
- `learning_rate` 0,03; early stopping 50.
- `lambda_l2` 1,0.
- `scale_pos_weight` tuning; tanpa SMOTE.

### 6.3 Kalibrasi

- Isotonic/Platt pada validation.
- Laporkan reliability curve + ECE.
- Threshold dipilih setelah kalibrasi.

### 6.4 Dua varian

| Varian | Fitur | Target | Klaim |
|---|---|---|---|
| `nowcast_d0_d2` | `F_now` | D–D+2 | Operasional harian |
| `forecast_d0_d2` | `F_early` | D–D+2 | Prediksi murni |
| `forecast_d1_d3` | `F_now` | D+1..D+3 | Early warning |

Model utama untuk dashboard: `nowcast_d0_d2`.
Model untuk klaim early warning: `forecast_d1_d3`.

---

## 7. Evaluasi

### 7.1 Metrik

- PR-AUC, ROC-AUC, Brier, log loss.
- Precision/recall/F1/F2 pada ambang.
- Alert/hari dan FP/hari.
- Kalibrasi (ECE).
- Event-level recall/precision (toleransi 25 km & ±1 hari).
- Per provinsi, bulan, pulau.
- Bootstrap CI.

### 7.2 Ablation wajib

1. `F_now` vs `F_early` → mengukur kontribusi informasi hari D.
2. Dengan/tanpa `hotspot_count` hari D → uji leakage nowcast.
3. Dengan/tanpa `province` → uji memorisasi wilayah.
4. Dengan/tanpa scar → uji nilai MCD64A1.
5. Kuat+sudah vs kuat saja → uji definisi label.
6. Confidence 50 vs 80.

### 7.3 FP audit

Ambil sampel FP test, klasifikasikan:

- Hotspot tapi bukan kebakaran (gas flare/gunung api/industri).
- Near miss (di luar window/radius).
- Model overconfident.
- Threshold terlalu rendah.
- Drift sensor/cuaca.

---

## 8. Serving

### 8.1 Endpoint

| Endpoint | Isi |
|---|---|
| `/predictions/d3` | probabilitas risiko D–D+2 per provinsi |
| `/predictions/same-day` | probabilitas risiko D |
| `/predictions/early` | probabilitas D+1..D+3 |
| `/health` | versi model, tanggal data, stale |

### 8.2 Output

```json
{
  "province": "Kalimantan Tengah",
  "valid_date": "2026-12-04",
  "horizon": "D0-D2",
  "risk_probability": 0.78,
  "risk_tier": "SIAGA",
  "top_drivers": ["hotspot_count", "frp_max", "days_since_scar"],
  "model_version": "lgbm-province-d0d2-20261220",
  "label_rule_version": "hotspot-scar-v1"
}
```

### 8.3 Waktu jalan

- `nowcast_d0_d2`: setelah ingest FIRMS hari D (sore/malam).
- `forecast_d1_d3`: pagi hari D, memakai data sampai D-1.
- Tulis jelas di dashboard: “termasuk hari ini” vs “prakiraan murni”.

### 8.4 Monitoring

- Drift fitur (PSI/KS).
- Volume alert/hari.
- Kalibrasi berkala.
- Precision/recall retrospektif setelah scar tersedia.
- Retrain bulanan/kuartalan.

---

## 9. Timeline dari awal sampai akhir

| Minggu | Fokus | Output |
|---|---|---|
| 1 | Polygon 38 provinsi; Silver FIRMS, MCD64A1, weather, AQ; kontrak label | Silver + label contract |
| 2 | `hotspot_scar_label`, `province_daily`, label D–D+2, audit coverage | Gold + label |
| 3 | Fitur ML, split, LR + LightGBM, VIF, kalibrasi | Model + metrics |
| 4 | Ablation, spatial holdout, serving, laporan | Endpoint + Bab 4 |

Jika waktu 2 minggu: same-day + D–D+2 saja, 29 fitur, LR + LightGBM, tanpa spatial holdout.

---

## 10. Definition of Done

- [ ] Kontrak label D–D+2 disetujui.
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

## 11. Risiko

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Target D–D+2 mengandung hari D | Leakage nowcast | Drop tier hari D; ablation `F_now` vs `F_early` |
| MCD64A1 bolong | Label incomplete | Coverage ±7 hari; NULL, bukan 0 |
| Polygon 38 provinsi salah | Hotspot salah assign | Validasi jumlah & nama; cek titik acak |
| Test pendek/seen | Klaim berlebihan | Rolling origin + catat test_looks |
| Generalisasi spasial lemah | Tidak bisa dipakai wilayah baru | Spatial holdout; laporkan apa adanya |
| Class imbalance | Model bias | scale_pos_weight, kalibrasi, PR-AUC |
| Data drift sensor | Performa turun | Flag sensor, retrain |

---

## 12. Tiga hari pertama

**Hari 1**
- Kunci definisi D–D+2 dan varian `F_now`/`F_early`.
- Siapkan polygon 38 provinsi.
- Tulis `docs/label-contract.md`.

**Hari 2**
- Bersihkan FIRMS (confidence, sensor, daynight).
- Bangun `mcd64a1_burn_scar` + `mcd64a1_coverage`.
- PoC matching satu hotspot ke scar.

**Hari 3**
- Bangun `hotspot_scar_label` satu bulan.
- Agregasi `province_daily`.
- Review distribusi tier dan positive rate D–D+2.

---

## 13. Keputusan yang perlu dijawab

1. Model utama: **`nowcast_d0_d2`** (termasuk hari D) atau **`forecast_d1_d3`** (early warning murni)?
2. Matching scar: **exact pixel** atau toleransi 1 piksel?
3. Polygons 38 provinsi: sudah ada atau perlu unduh?
4. Test final: **2026 H2** atau window lain yang belum pernah dilihat?
5. Budget alert: **5/hari** atau lain?
6. Target waktu: **2 minggu** atau **4 minggu**?
