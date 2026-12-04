# 09 — Audit Fase 2 (Label & Gold)

**Status:** SELESAI
**Tanggal:** 2026-12-04
**Lingkup:** T-11 tiles + label event, T-12 scar province daily, T-13 province_daily + label D–D+2, T-14 audit, T-15 fitur ML + VIF, T-16 validasi.

---

## 1. Ringkasan

| Tabel | Baris | Keterangan |
|---|---:|---|
| `mcd64a1_tiles` | 17 | parameter grid tile |
| `hotspot_scar_label` | 198.864 | satu baris per hotspot |
| `scar_province_daily` | 54.340 | scar harian per provinsi |
| `province_daily` | 54.340 | Gold + label D–D+2 |
| `ml_province_day` | 54.340 | 35 fitur final |

Validasi Gold: **semua check lulus** (`artifacts/validation/gold_v2_report.json`).

---

## 2. Label event-level

| Tier | Jumlah |
|---|---:|
| Kuat | 10.567 |
| Sedang | 4.708 |
| Lemah | 3.245 |
| Kandidat | 180.344 |
| **Total** | **198.864** |

- Kuat+sedang: **15.275** (7,7% dari hotspot).
- `label_complete`: 121.474 (61,1%).
- `label_reason`: `no_scar_match` 100.575; `incomplete` 77.390; `matched` 13.057; `scar_outside_window` 7.842.

### Incomplete per tahun

| Tahun | Complete rate |
|---|---:|
| 2023 | 58,7% |
| 2024 | 92,6% |
| 2025 | 26,8% |
| 2026 | 61,1% |

Penyebab utama: gap MCD64A1 2023-09, 2025-05/08/09/10, dan partial 2024-07/2025-07. Ini konsisten dengan coverage matrix.

### Contoh matching

| Provinsi | Tanggal | Tile | Row | Col | Burn date | Gap | Tier |
|---|---|---|---:|---:|---|---:|---|
| Riau | 2023-03-18 | h28v08 | 2067 | 577 | 2023-03-19 | 1 | kuat |
| Riau | 2023-03-28 | h28v08 | 2278 | 806 | 2023-03-25 | 3 | kuat |
| Kalimantan Barat | 2023-04-12 | h28v08 | 1931 | 2256 | 2023-04-14 | 2 | kuat |
| Riau | 2023-03-28 | h28v08 | 2067 | 574 | 2023-03-22 | 6 | sedang |
| Riau | 2023-04-22 | h28v08 | 2025 | 387 | 2023-04-26 | 4 | sedang |
| NTT | 2023-05-10 | h29v09 | 2245 | 1922 | 2023-05-15 | 5 | sedang |

---

## 3. `province_daily`

| Status | Jumlah |
|---|---:|
| Negative | 39.857 |
| Incomplete | 12.061 |
| Positive | 2.422 |
| **Total** | **54.340** |

| Label | Positif | Rate |
|---|---:|---:|
| `label_same_day` | 1.441 | 3,38% |
| `label_d0_d2` | 2.422 | 5,73% |
| `label_d1_d3` | 2.422 | 5,73% |

- Coverage complete: **78,43%**.
- 540 province-day incomplete memiliki confirmed event; strict rule membuatnya incomplete.
- Tidak ada gap yang diisi 0.

### Per tahun (label D–D+2)

| Tahun | Positif | Rate | Coverage |
|---|---:|---:|---:|
| 2023 | 679 | 5,7% | 86,0% |
| 2024 | 435 | 3,3% | 94,2% |
| 2025 | 20 | 0,3% | 53,9% |
| 2026 | 1.288 | 12,8% | 79,6% |

2025 rendah karena gap scar dan aktivitas kebakaran rendah. 2026 tinggi karena musim kering.

### Provinsi dengan positif D–D+2 terbanyak

| Provinsi | Positif | Confirmed events |
|---|---:|---:|
| Nusa Tenggara Timur | 216 | 253 |
| Papua Selatan | 204 | 1.206 |
| Kalimantan Barat | 185 | 1.669 |
| Riau | 174 | 465 |
| Kalimantan Tengah | 168 | 4.659 |
| Sumatera Selatan | 148 | 2.690 |
| Kalimantan Timur | 147 | 853 |
| Kalimantan Selatan | 137 | 889 |
| Maluku | 130 | 658 |
| Lampung | 108 | 175 |

---

## 4. `scar_province_daily`

| Item | Nilai |
|---|---:|
| Baris | 54.340 |
| Scar assigned | 107.577 piksel |
| Inside polygon | 103.587 |
| Nearest ≤25 km | 3.990 |
| Unassigned | 0 |
| Total luas | 23.092 km² |
| Hari dengan scar | 5.095 |

Provinsi dengan scar terbesar: Kalimantan Tengah (4.932 km²), Papua Selatan (4.312 km²), Sumatera Selatan (3.281 km²), Kalimantan Barat (1.869 km²), Kalimantan Selatan (1.493 km²).

---

## 5. `ml_province_day`

- Baris: 54.340.
- Fitur final: **35** (VIF <10).
- Target: `label_d0_d2`.
- Null pada fitur: 0 setelah imputasi median train.
- Null pada label: 12.061 (incomplete).

### Fitur yang dibuang VIF

| Fitur | VIF |
|---|---:|
| `pm10_max` | 416,1 |
| `pm25_mean` | 51,3 |
| `temp_mean` | 34,9 |
| `frp_sum` | 16,9 |
| `rh_min` | 14,5 |
| `brightness_max` | 12,7 |
| `active_cells` | 10,3 |

Catatan: target 29 fitur tidak dipaksakan karena max VIF sudah <10 pada 35 fitur. Ini deviasi dari planning dan dicatat di audit; jika ingin 29, perlu keputusan baru.

### Keterbatasan fitur

- `brightness_secondary` tidak tersedia di raw FIRMS → `brightness_diff_max` tidak dibuat.
- `n_viirs` = 0 karena data hanya MODIS.
- `active_cells` dihitung dengan bin 0,25°.

---

## 6. Validasi

Laporan: `artifacts/validation/gold_v2_report.json`.

| Check | Hasil |
|---|---|
| Label event unik | lulus |
| Tier valid | lulus |
| Tier ↔ gap konsisten | lulus |
| Alasan label valid | lulus |
| Province key unik | lulus |
| Jumlah hotspot = tier total | lulus |
| `n_confirmed` = kuat+sedang | lulus |
| Incomplete ↔ label NULL | lulus |
| Positive ↔ confirmed D..D+2 | lulus |
| Tidak ada null weather/AQ/scar | lulus |
| ML key unik | lulus |
| Tidak ada fitur terlarang | lulus |
| Jumlah fitur sesuai config | lulus |
| Tidak ada null fitur | lulus |

---

## 7. Artefak

| Artefak | Path |
|---|---|
| Tiles | `data/processed/silver_v2/mcd64a1_tiles/` |
| Label event | `data/processed/silver_v2/hotspot_scar_label/` |
| Scar province daily | `data/processed/silver_v2/scar_province_daily/` |
| Province daily | `data/processed/gold_v2/province_daily/` |
| ML feature | `data/processed/gold_v2/ml_province_day/` |
| Config beku | `experiments/lgbm-province-d0d2.yaml` |
| Validasi | `artifacts/validation/gold_v2_report.json` |

---

## 8. Risiko untuk Fase 3

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Positive rate 5,7% | Class imbalance | PR-AUC, scale_pos_weight, kalibrasi |
| 2025 hanya 20 positif | Validasi 2025 lemah | Pakai validasi 2026 H1 / rolling origin |
| Incomplete 22% | Data training berkurang | Jangan imputasi label; laporkan |
| 35 fitur vs 29 | Perbedaan dengan DABD | Ablation; bisa dipangkas |
| `hotspot_count` hari D | Nowcast leakage | Ablation tanpa fitur hari D |
| NRT 2026 padat | Drift sensor | Flag sensor, evaluasi terpisah |
| Generalisasi spasial | Belum diuji | Spatial holdout di Fase 3 |

---

## 9. Fase 3 berikutnya

| ID | Task | Output |
|---|---|---|
| T-17 | Split rolling origin + spatial holdout | split manifest |
| T-18 | Baseline klimatologi, hotspot-only, LR | metrics |
| T-19 | LightGBM + tuning + kalibrasi | model |
| T-20 | Evaluasi temporal + event-level | laporan |
| T-21 | Ablation + FP audit | laporan |
| T-22 | Spatial holdout | laporan |
| T-23 | Dua ambang operasional | thresholds |
| T-24 | Deploy endpoint | Function App |

Critical path: **T-17 → T-19 → T-20 → T-24**.
