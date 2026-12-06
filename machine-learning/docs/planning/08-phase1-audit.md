# 08 — Audit Fase 1 (Silver)

**Status:** SELESAI
**Tanggal:** 2026-12-04
**Lingkup:** T-05 FIRMS, T-06 scar MCD64A1 + coverage, T-07 weather daily, T-08 AQ daily, T-09 tes, T-10 audit.

---

## 1. Ringkasan

| Tabel Silver | Baris | Status |
|---|---:|---|
| `firms_hotspot` | 198.864 | selesai |
| `mcd64a1_burn_scar` | 110.681 | selesai |
| `mcd64a1_coverage` | 816 | selesai |
| `open_meteo_weather_daily` | 54.340 | selesai |
| `open_meteo_air_quality_daily` | 54.340 | selesai |

Tes: **131 passed**, ruff bersih.

---

## 2. T-05 — `firms_hotspot`

Sumber: FIRMS mentah 253.597 baris.

| Pemeriksaan | Hasil |
|---|---|
| Setelah filter confidence ≥50 + FRP>0 | **198.864** |
| Duplikat `hotspot_id` | 0 |
| Provinsi terisi | 38 |
| Assignment `inside` | 188.802 |
| Assignment `nearest` (≤25 km) | 2.609 |
| `unassigned` (>25 km) | 7.453 |
| High confidence (≥80) | 68.338 |

Per tahun:

| Tahun | Baris | High confidence |
|---|---:|---:|
| 2023 | 42.669 | 12.746 |
| 2024 | 20.083 | 5.005 |
| 2025 | 15.455 | 3.503 |
| 2026 | 120.657 | 47.084 |

Sensor: `MODIS_SP` 118.695; `MODIS_NRT` 80.169.

Catatan:

- `unassigned` 7.453 sebagian besar berada di Malaysia, PNG, Timor-Leste, atau laut jauh; bukan hotspot Indonesia.
- Assignment pesisir memakai nearest ≤25 km dan flag `assignment_method`.
- `is_near_volcano` masih `NULL`; daftar gunung api belum tersedia.

---

## 3. T-06 — `mcd64a1_burn_scar`

Sumber: 669 tile-month MCD64A1.

| Pemeriksaan | Hasil |
|---|---|
| Baris sebelum filter bbox | 4.544.288 |
| Baris setelah filter bbox Indonesia | **110.681** |
| Tile | 12 |
| Periode | 36 |
| Rentang tanggal | 2023-02-02 .. 2026-09-30 |
| Duplikat kunci | 0 |
| `qa_valid` | 110.681 (100%) |
| `is_land` | 110.681 (100%) |
| `burn_doy` | 1–366 |
| `burn_date` dalam periode | 100% |

Per tahun:

| Tahun | Piksel scar |
|---|---:|
| 2023 | 33.846 |
| 2024 | 7.759 |
| 2025 | 1.808 |
| 2026 | 67.268 |

Catatan penting:

- Sebelum filter, tabel berisi 4,54 juta piksel karena tile MODIS juga menutupi **Australia, Malaysia, PNG, dan Timor-Leste**.
- Filter bbox Indonesia (94,5–141,1 BT; -11,1–6,1 LS) + padding 0,1° menghasilkan 110.681 piksel.
- `qa` yang dominan: 3 (land+valid) dan 11; `uncertainty` 1–8.
- Tabel ini adalah **piksel scar**, bukan agregat; dipakai untuk exact-pixel matching di Fase 2.

---

## 4. T-06 — `mcd64a1_coverage`

| Status | Jumlah baris |
|---|---:|
| `available` | 669 |
| `missing` | 96 |
| `not_yet_available` | 51 |

Total 816 baris = 48 periode × 17 tile.

Konsisten dengan `mcd64a1_coverage_matrix.csv`: 38 bulan available, 2 partial, 5 missing, 3 latency.

---

## 5. T-07 — `open_meteo_weather_daily`

| Pemeriksaan | Hasil |
|---|---|
| Baris | 54.340 |
| Provinsi | 38 |
| Tanggal | 1.430 |
| `weather_hours` | 24 (100%) |
| `weather_complete` | 100% |

Kolom: `temp_max`, `temp_min`, `temp_mean`, `rh_min`, `rh_mean`, `precip_sum`, `wind_speed_max`, `wind_direction_mean`, `pressure_mean`, `weather_hours`, `weather_complete`.

---

## 6. T-08 — `open_meteo_air_quality_daily`

| Pemeriksaan | Hasil |
|---|---|
| Baris | 54.340 |
| Provinsi | 38 |
| Tanggal | 1.430 |
| `aq_hours` | 24 (100%) |
| `aq_complete` | 100% |

Kolom: `pm25_mean`, `pm25_max`, `pm10_mean`, `pm10_max`, `co_mean`, `us_aqi_max`, `aq_hours`, `aq_complete`.

---

## 7. T-09 — Validasi

Laporan: `artifacts/validation/silver_v2_report.json`.

| Tes | Hasil |
|---|---|
| FIRMS `hotspot_id` unik | lulus |
| FIRMS confidence ≥50 | lulus |
| FIRMS province/unassigned | lulus |
| Scar kunci unik | lulus |
| Scar `burn_doy` 1–366 | lulus |
| Scar tanggal dalam periode | lulus |
| Coverage status valid | lulus |
| Weather kunci unik | lulus |
| Weather hours 1–24 | lulus |
| AQ kunci unik | lulus |
| AQ hours 1–24 | lulus |

---

## 8. Artefak

| Artefak | Path |
|---|---|
| FIRMS Silver | `data/processed/silver_v2/firms_hotspot/` |
| Scar Silver | `data/processed/silver_v2/mcd64a1_burn_scar/` |
| Coverage Silver | `data/processed/silver_v2/mcd64a1_coverage/` |
| Weather daily | `data/processed/silver_v2/open_meteo_weather_daily/` |
| AQ daily | `data/processed/silver_v2/open_meteo_air_quality_daily/` |
| Validasi | `artifacts/validation/silver_v2_report.json` |
| Scripts | `scripts/build_firms_silver.py`, `scripts/build_mcd64a1_scar.py`, `scripts/build_openmeteo_daily.py`, `scripts/validate_silver_v2.py` |
| Tes | `tests/test_silver_v2.py` |

---

## 9. Risiko untuk Fase 2

| Risiko | Dampak | Mitigasi |
|---|---|---|
| 7.453 hotspot unassigned | Kehilangan hotspot perbatasan/laut | Exact pixel matching tetap bisa; provinsi hanya untuk agregasi |
| Scar bbox filter | Scar di luar bbox tidak dipakai | Hotspot juga di bbox yang sama; aman |
| Gap MCD64A1 2023-09/2025-08..10 | Label incomplete | Coverage flag; NULL, bukan 0 |
| Partial 2024-07/2025-07 | Sebagian provinsi incomplete | Flag per tile/provinsi |
| 2026 NRT sangat padat | Distribusi fitur bergeser | Flag sensor + evaluasi terpisah |
| Volcano filter belum ada | Hotspot gunung api lolos | Lengkapi daftar di Fase 2 |
| Timezone UTC | Label bisa bergeser 1 hari | Uji sensitivitas lokal di Fase 2 |

---

## 10. Fase 2 berikutnya

| ID | Task | Output |
|---|---|---|
| T-11 | `hotspot_scar_label` exact pixel + tier | Event-level label |
| T-12 | `province_daily` + label D–D+2 | Gold |
| T-13 | Audit label & distribusi tier | Laporan |
| T-14 | `ml_province_day` + VIF | Fitur siap model |
| T-15 | Tes Gold | `tests/test_gold.py` |

Critical path: **T-11 → T-12 → T-14 → T-17 model → T-21 endpoint**.
