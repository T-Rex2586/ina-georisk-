# 03 — Gold `province_daily` dan Fitur ML

**Status:** LOCKED
**Tanggal:** 2026-12-04
**Grain:** `province × date`

---

## 1. `province_daily`

Satu baris per provinsi per hari. Sumber: Silver FIRMS, MCD64A1, weather, AQ.

### 1.1 Kolom hotspot

| Kolom | Arti |
|---|---|
| `hotspot_count` | Total hotspot |
| `hotspot_kuat` | Hotspot tier kuat |
| `hotspot_sedang` | Hotspot tier sedang |
| `hotspot_lemah` | Hotspot tier lemah |
| `hotspot_kandidat` | Hotspot tier kandidat |
| `n_confirmed` | `kuat + sedang` |
| `n_night` | Hotspot malam |
| `n_satellite` | Jumlah satelit berbeda |
| `n_viirs` | Jumlah hotspot VIIRS |
| `frp_sum` | Total FRP |
| `frp_mean` | Rata-rata FRP |
| `frp_max` | FRP maksimum |
| `frp_p95` | Persentil 95 FRP |
| `brightness_max` | Brightness maksimum |
| `brightness_mean` | Rata-rata brightness |
| `brightness_diff_max` | Maksimum selisih brightness |
| `confidence_max` | Confidence maksimum |
| `confidence_mean` | Rata-rata confidence |
| `hour_of_max_frp` | Jam hotspot FRP tertinggi |
| `hour_sin`, `hour_cos` | Encoding siklus jam |

### 1.2 Kolom scar

| Kolom | Arti |
|---|---|
| `scar_pixels_cum` | Jumlah piksel scar kumulatif |
| `scar_area_km2_cum` | Luas scar kumulatif |
| `scar_pixels_30d` | Scar 30 hari terakhir |
| `days_since_scar` | Hari sejak scar terakhir |

### 1.3 Kolom cuaca

`temp_max`, `rh_min`, `precip_sum`, `wind_speed_max`, `vpd_max`, `weather_hours`, `weather_complete`, `soil_moisture_0_7`, `soil_moisture_7_28`, `et0`.

### 1.4 Kolom AQ

`pm25_mean`, `pm25_max`, `pm10_mean`, `co_mean`, `us_aqi_max`.

### 1.5 Kolom label & audit

`label_same_day`, `label_d0_d2`, `label_d1_d3`, `label_status`, `label_complete`, `n_strong`, `n_medium`, `n_weak`, `n_candidate`, `n_no_scar`, `n_outside_window`, `audit_tier_max`.

---

## 2. `ml_province_day`

Tabel fitur siap model. Grain `province × date`.

### 2.1 Fitur kandidat (39)

| Kelompok | Fitur |
|---|---|
| Hotspot | `hotspot_count`, `n_confirmed`, `n_night`, `n_satellite`, `n_viirs`, `frp_sum`, `frp_mean`, `frp_max`, `frp_p95`, `brightness_max`, `brightness_mean`, `brightness_diff_max`, `confidence_max`, `confidence_mean`, `hour_of_max_frp`, `hour_sin`, `hour_cos` |
| Scar | `scar_pixels_cum`, `scar_area_km2_cum`, `scar_pixels_30d`, `days_since_scar` |
| Cuaca | `temp_max`, `rh_min`, `precip_sum`, `wind_speed_max`, `vpd_max`, `weather_hours`, `soil_moisture_0_7`, `soil_moisture_7_28` |
| AQ | `pm25_mean`, `pm25_max` |
| Riwayat | `hotspot_lag1`, `hotspot_lag3`, `frp_lag1`, `precip_3d`, `precip_7d`, `dry_days_7d` |
| Waktu | `month`, `day_of_year`, `province` |

### 2.2 Fitur yang dilarang

- `label_same_day`, `label_d0_d2`, `label_d1_d3`, `label_status`, `label_complete`.
- `hotspot_kuat`, `hotspot_sedang` pada hari D untuk target D–D+2.
- `tier`, `burn_date`, `gap_days`, `audit_*`.
- `n_no_scar`, `n_outside_window`, `audit_tier_max`.

### 2.3 Leakage guard

| Aturan | Alasan |
|---|---|
| Cutoff fitur `F_now` = akhir D | Model berjalan setelah ingest FIRMS D |
| Cutoff fitur `F_early` = akhir D-1 | Prediksi murni |
| Drop tier hari D | Langsung menentukan label D |
| Ablation tanpa `hotspot_count` D | Mengukur kontribusi nowcast |
| Purge 2 hari | Label D–D+2 tumpang tindih |

---

## 3. VIF dan seleksi fitur

- Jalankan VIF pada train.
- **Lindungi `hotspot_count`**: jangan dibuang meskipun kolinear.
- Buang pasangan fitur dengan VIF tinggi dan korelasi >0,9.
- Daftar final dibekukan di `experiments/lgbm-province-d0d2.yaml`.
- Jumlah final diharapkan 29 fitur (mengikuti DABD).
- Jika daftar bergeser, training harus gagal dengan pesan jelas.

---

## 4. Transformasi

- Tidak ada scaling untuk LightGBM.
- LR memakai scaling + one-hot untuk `province`.
- Imputasi median hanya dari train.
- `province` kategorikal native untuk LightGBM.
- Log1p untuk FRP/PM2.5 jika distribusi sangat skewed (uji).
- Jangan mengubah transformasi setelah test dilihat.

---

## 5. Manifest fitur

`ml_province_day/manifest.json`:

```json
{
  "rows": 54340,
  "provinces": 38,
  "date_range": {"start": "2023-01-01", "end": "2026-09-30"},
  "feature_count": 29,
  "label_positive_rate_d0_d2": 0.18,
  "label_incomplete_rate": 0.05,
  "feature_hash": "sha256:...",
  "label_rule_version": "hotspot-scar-v1",
  "feature_version": "province-d0d2-v1"
}
```

---

## 6. Pertanyaan yang harus dijawab sebelum build

1. Apakah `hotspot_count` hari D dipakai di model utama? Default: ya, dengan ablation.
2. Apakah `province` dipakai? Default: ya, dengan ablation tanpa province.
3. Apakah `n_confirmed` masuk fitur? **Tidak** (leakage).
4. Apakah scar kumulatif dihitung dari seluruh periode atau per tahun? Default: per tahun + kumulatif.
5. Apakah AQ dipakai? Default: ya, `pm25_mean` dan `pm25_max`.

---

## 7. Yang tidak boleh dilakukan

- Jangan memakai `hotspot_kuat`/`hotspot_sedang` hari D untuk label D–D+2.
- Jangan memakai label/audit sebagai fitur.
- Jangan mengimputasi label incomplete dengan 0.
- Jangan menambah fitur setelah test dilihat tanpa ablation.
