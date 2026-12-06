# Plan ML Provinsi Mirip DABD — Karhutla

**Tujuan:** membangun pipeline ML risiko karhutla level **provinsi** dengan metodologi `karhutla-data-platform` (DABD), memakai sumber data yang sama: NASA FIRMS, MCD64A1, Open-Meteo Air Quality, Open-Meteo Weather.

**Prinsip:** label berlapis (hotspot + bukti scar), kontrak data eksplisit, split temporal + spatial holdout, evaluasi jujur, dan serving same-day + 3 hari.

---

## Steps

- [ ] 0. Kunci keputusan + siapkan polygon 38 provinsi
- [ ] 1. Bangun Silver: FIRMS bersih, MCD64A1 piksel, weather/AQ harian
- [ ] 2. Bangun label event-level hotspot↔scar + Gold `province_daily`
- [ ] 3. Bangun fitur ML + dataset same-day & D+1..D+3
- [ ] 4. Latih baseline LR + LightGBM (VIF, kalibrasi)
- [ ] 5. Evaluasi temporal + spatial holdout + event-level
- [ ] 6. Serving same-day & 3-day (Function App)
- [ ] 7. Laporan + evidence + limitasi

---

## 1. Jawaban dulu: performa DABD lumayan bagus nggak?

**Lumayan bagus untuk temporal, tapi belum layak diklaim sebagai model general.**

| Model (DABD) | PR-AUC valid | PR-AUC test | ROC-AUC test | Brier |
|---|---:|---:|---:|---:|
| Hotspot-only | — | 0,418 | — | — |
| LR 29 fitur | 0,683 | 0,631 | 0,904 | 0,087 |
| LightGBM 29 fitur (same-day) | **0,768** | **0,716** | **0,926** | **0,067** |
| LightGBM 3-hari (D..D+2) | **0,861** | **0,815** | **0,985** | **0,045** |

Yang bagus:

- LightGBM konsisten menang atas LR dan hotspot-only.
- Brier membaik, bukan cuma PR-AUC.
- Ada kontrak label, split, VIF, MLflow, dan audit.

Caveat yang harus ikut ditulis:

1. **Test pendek dan sudah “seen”**: same-day hanya 19–23 Sep 2026; 3-hari hanya 24–28 Sep (5 tanggal).
2. **Data hanya September**; belum melewati musim penuh.
3. **3-hari D..D+2 masih mencakup hari D**, jadi bukan early warning murni.
4. **Spatial holdout lemah**: model penuh PR-AUC 0,491, kalah dari hotspot-only 0,552. Artinya belum generalisasi ke provinsi/wilayah baru.
5. **Fitur lokasi dominan**: `province`, `center_lat`, `center_lon`; model menghafal prior wilayah.

Kesimpulan: **0,716 / 0,815 itu bagus untuk protokol internal dan temporal, tapi jangan diklaim sebagai performa early warning lintas wilayah.** Di level provinsi, angkanya juga akan berbeda—jangan janjikan 0,8.

---

## 2. Yang diadopsi dari DABD vs yang diubah

### Diadopsi

| DABD | Dipakai di proyek ini |
|---|---|
| Medallion Bronze → Silver → Gold | Ya |
| Label event-level hotspot ↔ scar | Ya |
| Tier kuat/sedang/lemah/kandidat | Ya |
| `province_daily` sebagai Gold mart | Ya |
| Split temporal + purge + test policy | Ya |
| Spatial holdout per pulau | Ya |
| VIF + LR baseline + LightGBM | Ya |
| MLflow + config beku | Ya |
| Data contract + audit + evidence | Ya |

### Diubah / tidak perlu

| DABD | Proyek ini |
|---|---|
| Grid 0,25° | **Provinsi** (sesuai permintaan) |
| dbt + DuckDB | SQL/Python di Azure Synapse |
| Prefect | GitHub Actions / Synapse pipeline |
| Feast | Tidak perlu untuk grain provinsi |
| Iceberg | ADLS Gen2 Parquet/Delta |
| FastAPI + Postgres | Azure Function App |
| Near-stream Redpanda | Batch harian cukup |

Prinsipnya: **metodologi DABD, eksekusi tetap di stack Azure yang sudah ada.**

---

## 3. Definisi task

### 3.1 Dua output

| Output | Definisi | Kegunaan |
|---|---|---|
| **Same-day** | Ada hotspot kuat/sedang di provinsi pada hari D | Deteksi/prioritas hari ini |
| **Forecast D+1..D+3** | Ada hotspot kuat/sedang di provinsi pada D+1 sampai D+3 | Early warning |

Catatan: DABD memakai D..D+2 untuk model 3 hari. Di proyek ini saya sarankan **D+1..D+3** agar benar-benar prediksi, dan tetap laporkan D..D+2 sebagai pembanding.

### 3.2 Label tier (kontrak DABD)

Setiap hotspot FIRMS dicocokkan ke piksel MCD64A1 pada lokasi yang sama:

| Tier | Jarak scar ke tanggal hotspot | Label |
|---|---|---|
| Kuat | 0–3 hari | **1** |
| Sedang | 4–7 hari | **1** |
| Lemah | 8–14 hari | 0 |
| Kandidat | >14 hari atau tidak ada match | 0 |
| Incomplete | coverage scar tidak lengkap | **NULL** |

Aturan:

- Matching **exact pixel** (tanpa buffer) atau toleransi 1 piksel; pilih satu dan dokumentasikan.
- Cek coverage tile-month untuk `D-7 .. D+7`; jika tidak lengkap → `NULL`, bukan 0.
- `label = 1` jika minimal satu hotspot kuat/sedang di provinsi-hari.
- `label_status`: positive / negative / incomplete.
- Baris `incomplete` tidak masuk training.

### 3.3 Agregasi provinsi

- Assign setiap hotspot ke provinsi memakai polygon 38 provinsi.
- `province_daily` = agregasi semua hotspot + scar + weather + AQ per provinsi-hari.
- Grain: `province × date`; sekitar 38 × 1.430 = 54.340 baris.

---

## 4. Arsitektur data

```text
NASA FIRMS ─────────┐
MCD64A1 ───────────┤
Open-Meteo Weather ─┼─► Bronze (raw)
Open-Meteo AQ ─────┘        │
                            ▼
                         Silver
   firms_hotspot, mcd64a1_burn_scar, mcd64a1_coverage,
   open_meteo_weather, open_meteo_air_quality,
   hotspot_scar_label (event-level)
                            │
                            ▼
                         Gold
   province_daily (fitur + label + audit)
   ml_province_day (fitur siap model)
```

### Silver minimal

| Tabel | Grain | Isi |
|---|---|---|
| `firms_hotspot` | hotspot | lat/lon, FRP, brightness, confidence, satellite, instrument, daynight, acq_ts |
| `mcd64a1_burn_scar` | tile × pixel × date | burn_date, QA, uncertainty, first/last day |
| `mcd64a1_coverage` | tile × month | status granule |
| `hotspot_scar_label` | hotspot event | tier, gap_days, burn_date, match_rank |
| `open_meteo_weather` | province × hour | suhu, RH, hujan, angin, tekanan, VPD |
| `open_meteo_air_quality` | province × hour | PM2.5, PM10, CO, AQI |

### Gold `province_daily`

Mirror kolom DABD:

- Hotspot: `hotspot_count`, `hotspot_kuat`, `hotspot_sedang`, `hotspot_lemah`, `hotspot_kandidat`, `active_cells`/`active_districts`, `frp_sum`, `frp_mean`, `frp_max`, `frp_p95`, `brightness_max/mean`, `confidence_max/mean`, `hour_of_max_frp`, `hour_sin_mean`, `hour_cos_mean`.
- Scar: `scar_pixels_cum`, `scar_area_km2_cum`, `days_since_scar`.
- Cuaca: `temp_max`, `rh_min`, `precip_sum`, `wind_speed_max`, `vpd_max`, `weather_hours`, `weather_complete`.
- AQ: `pm25_mean`, `pm25_max`.
- Label: `label_same_day`, `label_d3`, `label_status`, `label_complete`.
- Audit: `n_strong`, `n_medium`, `n_weak`, `n_candidate`, `n_no_scar`, `n_outside_window`, `audit_tier_max`.

---

## 5. Fitur ML (province-level, 29–39 kandidat)

| Kelompok | Fitur |
|---|---|
| Hotspot | `n_hotspot`, `n_strong`, `n_medium`, `n_weak`, `n_candidate`, `n_night`, `n_satellite`, `n_viirs`, `frp_max`, `frp_mean`, `frp_p95`, `brightness_max`, `brightness_mean`, `brightness_diff_max`, `confidence_max`, `confidence_mean`, `hour_of_max_frp`, `hour_sin`, `hour_cos` |
| Scar | `scar_pixels_cum`, `scar_area_km2_cum`, `days_since_scar`, `scar_pixels_30d` |
| Cuaca | `temp_max`, `rh_min`, `precip_sum`, `wind_speed_max`, `vpd_max`, `weather_hours`, `soil_moisture` |
| AQ | `pm25_mean`, `pm25_max` |
| Riwayat | `n_hotspot_lag1/3`, `frp_lag1`, `precip_3d/7d`, `dry_days_7d` |
| Waktu/lokasi | `province`, `month`, `day_of_year` |

Dibuang: `label*`, `label_status`, `tier`, `burn_date`, `gap_days`, `audit_*`.

Aturan DABD:

- VIF dijalankan di train; lindungi `n_hotspot` (jangan dibuang).
- Daftar fitur final dibekukan di `experiments/`.
- Jangan menambah fitur setelah test dilihat.

---

## 6. Split & evaluasi

### Temporal

- Train/valid/test berurutan; purge 2 hari untuk same-day, 4 hari untuk D+3.
- Test window **belum pernah dilihat**; catat `test_looks` di registry.
- Minimal test 2–3 bulan, bukan 5 hari.

### Spatial holdout

- Leave-one-island-out: Kalimantan, Sumatra, Papua, Maluku, Jawa-Bali-Nusa.
- Laporkan PR-AUC per fold; jangan klaim generalisasi jika kalah dari hotspot-only.

### Metrik

- PR-AUC, ROC-AUC, Brier, log loss.
- Precision/recall/F1 pada ambang valid.
- Precision@K dan alert/hari.
- Kalibrasi (reliability, ECE).
- Event-level recall/precision (toleransi 25 km & ±1 hari).
- Per provinsi, per bulan, per pulau.

### Baseline

- Klimatologi bulanan.
- Hotspot-only (`n_hotspot`).
- LR C=10 + VIF.
- LightGBM 29 fitur.

### Kriteria promosi

- ΔPR-AUC valid ≥ +0,01 vs LR.
- CI 95% bawah > 0.
- Lebih baik di ≥3 dari 5 tanggal valid.
- Brier tidak memburuk >0,01.
- Spatial holdout dilaporkan, bukan disembunyikan.

---

## 7. Serving

| Endpoint | Isi |
|---|---|
| `/predictions/same-day` | probabilitas + tier + top drivers per provinsi hari ini |
| `/predictions/d3` | probabilitas risiko D+1..D+3 per provinsi |
| `/health` | versi model, tanggal data, status stale |

Output minimal:

```json
{
  "province": "Kalimantan Tengah",
  "valid_date": "2026-12-04",
  "risk_probability": 0.72,
  "risk_tier": "SIAGA",
  "horizon": "D+1..D+3",
  "top_drivers": ["n_hotspot", "frp_max", "days_since_scar"],
  "model_version": "lgbm-province-20261220",
  "label_rule_version": "hotspot-scar-v1"
}
```

Deployment tetap di Azure: artefak ke `georisk-ml`, Function App / managed endpoint.

---

## 8. Timeline

| Minggu | Fokus | Output |
|---|---|---|
| 1 | Polygon 38 provinsi, Silver FIRMS + MCD64A1 + weather/AQ | Silver lengkap |
| 2 | Label hotspot↔scar, `province_daily`, audit coverage | Gold + label |
| 3 | Fitur ML, split, LR + LightGBM, VIF, kalibrasi | Model + metrics |
| 4 | Spatial holdout, dua horizon, serving, laporan | Endpoint + Bab 4 |

Jika waktu 2 minggu: kerjakan **same-day saja** dulu, fitur DABD 29, LR + LightGBM, evaluasi temporal; forecast D+3 menyusul.

---

## 9. Definition of Done

- [ ] Kontrak label hotspot↔scar disetujui dan diuji.
- [ ] Coverage label ≥95% provinsi-hari (setelah incomplete dibuang).
- [ ] `province_daily` rekonsiliasi dengan FIRMS dan scar.
- [ ] Tidak ada leakage (`label_*`, tier, burn date, gap days).
- [ ] LR + LightGBM + hotspot-only dibandingkan.
- [ ] Split temporal + spatial holdout dilaporkan.
- [ ] Test window belum dilihat; registry mencatat `test_looks`.
- [ ] Kalibrasi + Brier dilaporkan.
- [ ] Endpoint same-day dan D+3 aktif.
- [ ] Limitasi ditulis: test pendek, data September, generalisasi spasial.

---

## 10. Risiko

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Polygon 38 provinsi tidak tersedia | Hotspot salah assign | Unduh GADM/geoBoundaries terbaru; validasi jumlah |
| MCD64A1 bolong | Label incomplete | Coverage check ±7 hari; NULL, bukan 0 |
| Test window pendek | Angka tidak stabil | Minimal 2–3 bulan; bootstrap CI |
| Generalisasi spasial lemah | Klaim berlebihan | Spatial holdout; laporkan apa adanya |
| Fitur lokasi dominan | Menghafal provinsi | Ablation tanpa `province`; fitur fisik |
| Data hanya September | Tidak mewakili musim | Backfill 2023–2026 yang sudah ada |
| Overfitting tuning | Angka valid naik, test jatuh | Bekukan config; test sekali lihat |

---

## 11. Tiga hari pertama

**Hari 1**
- Kunci: level provinsi, label tier DABD, horizon same-day + D+1..D+3.
- Siapkan polygon 38 provinsi.
- Tulis `docs/label-contract.md`.

**Hari 2**
- Bangun `firms_hotspot` bersih (confidence, sensor, daynight).
- Bangun `mcd64a1_burn_scar` piksel + `mcd64a1_coverage`.
- PoC matching satu hotspot ke scar.

**Hari 3**
- Bangun `hotspot_scar_label` untuk satu bulan.
- Agregasi ke `province_daily`.
- Review distribusi tier (kuat/sedang/lemah/kandidat).

---

## 12. Keputusan yang perlu dijawab

1. **Stack**: cukup metodologi DABD di Azure, atau mau benar-benar pakai dbt/Prefect/Feast?
2. **Horizon**: same-day + D+1..D+3 (rekomendasi), atau ikut DABD D..D+2?
3. **Matching**: exact pixel atau toleransi 1 piksel?
4. **Polygon provinsi**: sudah punya 38 provinsi terbaru, atau perlu unduh?
5. **Test window**: bulan apa yang mau dikunci sebagai test dan belum pernah dilihat?
6. **Target waktu**: 2 minggu (same-day) atau 4 minggu (same-day + D+3)?
