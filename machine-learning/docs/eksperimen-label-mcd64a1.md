# Eksperimen Label MCD64A1 — Hasil Awal

**Tanggal:** 2026-12-04
**Tujuan:** mengganti label hotspot FIRMS dengan **burned area MCD64A1** yang punya bukti fisik, lalu mengevaluasi model secara jujur.

---

## 1. Ekstraksi burned area

Sumber: `burn_date` COG MCD64A1 500 m dari Microsoft Planetary Computer.

| Item | Nilai |
|---|---|
| Baris | 52.022 (38 lokasi × 1.369 hari) |
| Coverage | 87,3% |
| Hari terbakar | 1.345 lokasi-hari |
| Piksel terbakar | 12.701 |
| Luas terbakar | 272.638 ha |
| Luas dengan uncertainty ≤2 hari | 152.622 ha |
| Radius | 50 km dari titik provinsi |

Coverage per tahun:

| Tahun | Coverage |
|---|---|
| 2023 | 91,8% |
| 2024 | 96,7% |
| 2025 | 63,8% |
| 2026 (Jan–Sep) | 100% |

Bulan yang hilang: **2023-09, 2025-05, 2025-08, 2025-09, 2025-10**.
Sebagian 2024-07 dan 2025-07 juga parsial (tile Sumatra/Kalimantan tidak tersedia).

Luas terbakar per tahun:

| Tahun | Luas (ha) | Hari terbakar |
|---|---|---|
| 2023 | 90.586 | 405 |
| 2024 | 12.987 | 169 |
| 2025 | 2.147 | 43 |
| 2026 (Jan–Sep) | 166.919 | 728 |

Pola ini konsisten dengan tahun El Niño 2023 dan musim kering 2026.

---

## 2. Label

`y_dN = 1` bila total luas terbakar pada H+1..H+N ≥ 1 piksel (±21,47 ha).
Baris dengan coverage tidak lengkap diberi NaN, bukan 0.

| Label | Positif |
|---|---|
| `y_d1` | 2,2% |
| `y_d3` | 3,5% |
| `y_d7` | 4,7% |

Gold v2: 54.340 baris, 45.030 berlabel, positif **3,50%** (label hotspot lama pada subset yang sama: 10,05%).

---

## 3. Validasi label

| Pemeriksaan | Hasil |
|---|---|
| Hari MCD64A1 yang punya hotspot FIRMS ±3 hari | **91,4%** |
| Hari hotspot FIRMS yang punya burned area ±3 hari | 22,8% |
| Korelasi bulanan luas terbakar vs jumlah hotspot | **0,947** |

Interpretasi: hampir semua burn scar punya hotspot pendukung, tetapi tidak semua hotspot menjadi burned area. Ini bukti bahwa label baru lebih selektif dan tidak sekadar menyalin sinyal hotspot.

Perbandingan label lama vs baru:

| | Jumlah |
|---|---|
| Keduanya positif | 896 |
| Hanya label lama (hotspot) | 3.628 |
| Hanya label baru (burned) | 678 |
| Keduanya negatif | 39.828 |

---

## 4. Model

Split (purge 4 hari):

| Split | Baris | Positif | Prevalensi | Rentang |
|---|---|---|---|---|
| Train | 19.418 | 502 | 2,58% | 2023-01-01..2024-06-26 |
| Valid | 6.390 | 183 | 2,86% | 2024-07-01..2024-12-27 |
| Test | 10.260 | 839 | 8,18% | 2026-01-01..2026-09-27 |

2025 tidak dipakai untuk validasi karena MCD64A1 bolong di puncak musim.

### Hasil test

| Model | PR-AUC |
|---|---|
| Dummy (prior) | 0,0818 |
| Hotspot-only | 0,4378 |
| Logistic Regression | **0,5331** |
| LightGBM | 0,5309 |

LightGBM: ROC-AUC **0,9024**, Brier 0,0529, lift PR-AUC **6,5×** prevalensi.

**Catatan jujur:** LightGBM **tidak** mengalahkan logistic regression pada PR-AUC. Ini berbeda dari model lama yang menang +0,047. Artinya, dengan fitur yang ada sekarang, hubungannya sebagian besar linear; kompleksitas LightGBM belum memberi nilai tambah. Ini bukan kegagalan, tapi petunjuk bahwa **fitur statis** (land cover, gambut, elevasi) perlu ditambahkan.

### Fitur teratas

`day_of_year`, `province`, `frp_sum_50km`, `frp_lag_1d`, `hotspot_lag_3d`, `pressure_mean`, `humidity_min`, `wind_direction_mean`, `pm2_5_3d_avg`, `days_since_burn`.

`province` dan `day_of_year` masih dominan → model masih banyak mengandalkan identitas wilayah dan musim. Ini harus dikurangi dengan fitur fisik.

---

## 5. Dua tingkat alert

Ambang dipilih dari **anggaran alert pada validation**: Siaga 3/hari, Waspada 7/hari.

| Tier | Ambang | Precision | Recall | F2 | Alert/hari | Event recall | Event precision | False alarm days |
|---|---|---|---|---|---|---|---|---|
| Siaga | 0,173 | 0,712 | 0,479 | 0,513 | 2,09 | **0,850** | **1,000** | 0 |
| Waspada | 0,042 | 0,487 | 0,579 | 0,558 | 3,69 | **0,901** | **0,995** | 5 |

Interpretasi:

- **Siaga**: sekitar 2 alert/hari, 71% benar, menangkap 85% event, **nol false alarm day**. Cocok untuk aksi cepat.
- **Waspada**: sekitar 4 alert/hari, 49% benar, menangkap 90% event, hanya 5 false alarm day. Cocok untuk watchlist.
- Recall hari-level memang 48–58%, tetapi **event-level recall 85–90%** karena event kebakaran biasanya berlangsung beberapa hari dan model menangkap sebagian harinya.

---

## 6. Limitasi

1. **2025 bolong** di Mei dan Agustus–Oktober (puncak musim), sehingga tidak bisa dipakai validasi.
2. **2023-09 hilang**; 2024-07 dan 2025-07 parsial.
3. Label masih **50 km dari titik ibu kota**, bukan polygon provinsi/grid.
4. **MCD64A1 underestimasi** burned area (literatur: 38–48% deteksi; ~50% lebih rendah dari Sentinel-2 untuk 2019).
5. **Sensor shift** MODIS SP→NRT pada Sep 2026; test 2026 bercampur dua produk.
6. **FIRMS belum difilter** confidence-nya di fitur lama; 21,6% hotspot confidence <50.
7. **Belum ada fitur statis** (land cover, gambut, elevasi, populasi).
8. Test 2026 adalah tahun ekstrem; performa bisa berbeda di tahun normal.

---

## 7. Langkah berikutnya

1. **Lengkapi bulan hilang** lewat GEE/LAADS, terutama 2023-09 dan 2025-08/09/10.
2. **Tambah fitur statis**: fraksi gambut, land cover, elevasi, jarak jalan, populasi.
3. **Bersihkan FIRMS**: confidence ≥50/≥80, flag sensor, filter gunung api/laut.
4. **Tambah fitur iklim/kekeringan**: soil moisture, VPD, KBDI/FWI, ONI/DMI.
5. **Ulangi modeling**; target: LightGBM mengalahkan logistic dan hotspot-only.
6. **V2 spasial**: kabupaten/grid 0,25°, bukan titik ibu kota.
7. **Deploy** artefak dengan dua ambang dan definisi label yang eksplisit.

---

## 8. Reproduksi

```powershell
.venv\Scripts\python.exe -m scripts.build_burned_area
.venv\Scripts\python.exe -m scripts.build_labels
.venv\Scripts\python.exe -m scripts.validate_burned_area
.venv\Scripts\python.exe -m scripts.build_gold_v2
.venv\Scripts\python.exe -m scripts.train_model --config configs/train_v2.yaml --gold data/processed/gold/ml_georisk_features_v2
.venv\Scripts\python.exe -m scripts.evaluate_two_tier --run-dir models/lgbm/<run_id>
```

Artefak:

- `data/processed/gold/ml_burned_area_daily/`
- `data/processed/gold/ml_georisk_labels/`
- `data/processed/gold/ml_georisk_features_v2/`
- `models/lgbm/20261203T174555Z/`
- `artifacts/evaluation/20261203T174555Z/two_tier.json`
- `artifacts/validation/burned_area_report.json`
