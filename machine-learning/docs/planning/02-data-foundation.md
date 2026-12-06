# 02 — Fondasi Data

**Status:** LOCKED
**Tanggal:** 2026-12-04
**Sumber tetap:** NASA FIRMS, MCD64A1, Open-Meteo Weather, Open-Meteo Air Quality.

---

## 1. Peran sumber

| Sumber | Peran | Frekuensi |
|---|---|---|
| NASA FIRMS | Kandidat hotspot, fitur deteksi | Harian |
| MCD64A1 | Bukti scar, tier label, fitur scar | Bulanan (latensi ±2 bulan) |
| Open-Meteo Weather | Fitur cuaca/kekeringan | Harian |
| Open-Meteo Air Quality | Fitur kualitas udara | Harian |

---

## 2. Bronze

Lokasi acuan: `data/backfill/_merged/2023/01/01/0000/`

| Folder | File | Isi |
|---|---|---|
| `firms/` | `latest_hotspots.csv` | hotspot mentah |
| `mcd_burned_scar/` | `latest_burned_scar.csv` | metadata tile + href COG |
| `weather/` | `latest_weather.csv` | weather hourly |
| `air_quality/` | `latest_air_quality.csv` | AQ hourly |

Arsip Bronze: `archive/2026-12-04/zips/bronze.zip`.

Aturan: Bronze tidak diubah; semua pembersihan di Silver.

---

## 3. Silver

### 3.1 `firms_hotspot`

Grain: satu baris per hotspot.

Kolom minimal:

```text
hotspot_id, latitude, longitude, acq_date, acq_time, acq_ts_utc,
brightness, brightness_secondary, frp, confidence, confidence_norm,
satellite, instrument, daynight, sensor, scan, track, province
```

Pembersihan:

1. Filter `confidence >= 50` (varian `>=80` untuk uji sensitivitas).
2. Buang FRP = 0 atau brightness tidak wajar.
3. Filter hotspot di laut (land mask).
4. Filter buffer gunung api aktif 3–5 km.
5. Tandai `is_volcano`, `is_land`, `is_high_confidence`.
6. Assign provinsi via polygon.
7. Simpan `sensor` (`MODIS_SP`/`MODIS_NRT`) dan `product_version`.

### 3.2 `mcd64a1_burn_scar`

Grain: `tile × pixel_row × pixel_col × burn_date`.

Kolom minimal:

```text
tile, pixel_row, pixel_col, x, y, burn_date, burn_doy,
qa, uncertainty, first_day, last_day, period, source_file
```

Sumber: COG `Burn_Date`, `QA`, `Uncertainty`, `First_Day`, `Last_Day` dari Planetary Computer.

Aturan:

- Burn Date 0 = unburned; -1 = missing; -2 = water.
- Hanya Burn Date 1–366 yang menjadi scar.
- QA bit-field: simpan nilai mentah + flag valid.
- Uncertainty dalam hari; jangan dijadikan filter biner tanpa keputusan.
- First/Last Day untuk cek observation coverage.

### 3.3 `mcd64a1_coverage`

Grain: `tile × period` (bulan).

Kolom:

```text
tile, period, granule_available, granule_id, ingested_at
```

Dipakai untuk menentukan `incomplete`, bukan untuk mengisi 0.

### 3.4 `hotspot_scar_label`

Grain: satu baris per hotspot event.

Kolom:

```text
event_id, hotspot_id, date, province, tile, pixel_row, pixel_col,
burn_date, gap_days, tier, qa, uncertainty, first_day, last_day,
match_rank, tie_count, label_complete, label_reason
```

Aturan:

- Exact pixel.
- Window ±7 hari.
- Tier kuat/sedang/lemah/kandidat.
- `label_complete=false` jika coverage/QA tidak cukup.

### 3.5 `open_meteo_weather`

Grain: `province × hour` (Silver), lalu `province × date` (Gold).

Kolom:

```text
province, timestamp_utc, temperature_2m, relative_humidity_2m,
precipitation, wind_speed_10m, wind_direction_10m, surface_pressure,
et0_fao, soil_moisture_0_to_7cm, soil_moisture_7_to_28cm
```

### 3.6 `open_meteo_air_quality`

Grain: `province × hour`.

Kolom:

```text
province, timestamp_utc, pm2_5, pm10, carbon_monoxide,
nitrogen_dioxide, sulphur_dioxide, ozone, us_aqi
```

---

## 4. Polygon provinsi

Kebutuhan: **38 provinsi terbaru**.

Sumber yang disarankan:

1. GADM level 1 terbaru.
2. geoBoundaries ADM1 (cek jumlah; versi lama 34).
3. Dataset `idn-area` / Kemendagri terbaru.

Validasi:

- Jumlah fitur = 38.
- Nama provinsi cocok dengan daftar di Gold.
- Tidak ada polygon kosong/duplikat.
- Titik provinsi berada di dalam polygon.

Jika polygon 38 belum tersedia, V1 boleh memakai nearest centroid, tetapi **wajib ditandai sementara** dan tidak dipakai untuk klaim final.

---

## 5. Data quality tests

Tes minimum:

- [ ] Kunci unik `(province, date)`.
- [ ] Tidak ada tanggal bolong per provinsi.
- [ ] Tidak ada null pada kunci dan label.
- [ ] `hotspot_count = kuat + sedang + lemah + kandidat`.
- [ ] `n_confirmed = kuat + sedang`.
- [ ] `label_d0_d2` konsisten dengan `n_confirmed` D..D+2.
- [ ] `label_status='incomplete'` ⇔ `label IS NULL`.
- [ ] Coverage tile-month cocok dengan daftar granule.
- [ ] Tidak ada hotspot di luar polygon provinsi.
- [ ] Distribusi tier masuk akal (kuat+sedang tidak 100%).

---

## 6. Manifest

Setiap tabel Silver/Gold punya `manifest.json`:

```json
{
  "table": "province_daily",
  "rows": 54340,
  "provinces": 38,
  "date_range": {"start": "2023-01-01", "end": "2026-09-30"},
  "coverage_rate": 0.95,
  "label_positive_rate": 0.18,
  "source_versions": {"firms": "...", "mcd64a1": "...", "weather": "..."},
  "checksum": "sha256:...",
  "created_at": "..."
}
```

---

## 7. Urutan build

```powershell
# 1. validasi Bronze
python -m scripts.validate_backfill --slot 2023/01/01/0000

# 2. bangun Silver FIRMS
python -m scripts.build_silver

# 3. ekstrak burned area MCD64A1 (sudah ada)
python -m scripts.build_burned_area

# 4. bangun label hotspot-scar (baru)
python -m scripts.build_hotspot_scar_label

# 5. bangun province_daily (baru)
python -m scripts.build_province_daily

# 6. validasi Gold
python -m scripts.validate_province_daily
```

Nama skrip final menyesuaikan implementasi; yang penting urutannya.

---

## 8. Yang tidak boleh dilakukan

- Jangan mengisi bulan MCD64A1 yang hilang dengan 0.
- Jangan memakai hotspot confidence rendah tanpa flag.
- Jangan mencampur MODIS SP dan NRT tanpa kolom `sensor`.
- Jangan memakai centroid provinsi sebagai pengganti polygon untuk klaim final.
- Jangan menimpa arsip `2026-12-04`.
