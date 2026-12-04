# 00 — Konteks, Audit, dan Arsip

**Status:** LOCKED
**Tanggal:** 2026-12-04

---

## 1. Kondisi awal

Proyek memiliki pipeline data 2023–2026 untuk 38 provinsi:

| Komponen | Isi |
|---|---|
| Weather | 1.304.160 baris, 38 provinsi, 24 jam/hari, 0 null, 0 duplikat |
| Air quality | 1.304.160 baris, 24 jam/hari, 0 null, 0 duplikat |
| FIRMS | 253.597 hotspot, 0 null, 0 duplikat |
| Gold v1 | 54.340 baris, 38 provinsi × 1.430 hari |
| MCD64A1 | 669 metadata tile-month; piksel burned area sudah diekstrak |
| Model awal | LightGBM label hotspot, test PR-AUC 0,635 |

---

## 2. Temuan audit

### 2.1 Yang sudah benar

- Weather dan air quality lengkap secara struktur.
- FIRMS lengkap dan unik.
- Gold v1 konsisten: target = hotspot besok, lag = hotspot kemarin, 0 mismatch.
- Tidak ada tanggal bolong per provinsi.

### 2.2 Yang belum benar

| Temuan | Dampak |
|---|---|
| Label lama dari hotspot, bukan bukti burned area | Hotspot bisa gas flare/gunung api/industri |
| `mcd_burned_scar_tiles_count` konstan per provinsi | Itu jumlah tile, bukan luas terbakar |
| 21,6% hotspot confidence <50 | Label dan fitur mengandung noise |
| Sensor MODIS SP → NRT pada Sep 2026 | Distribusi hotspot melonjak |
| Label masih titik ibu kota + radius 50 km | Bukan wilayah provinsi |
| Belum ada fitur statis | Model bergantung pada `province` dan musim |

### 2.3 Gap MCD64A1

| Bulan | Status |
|---|---|
| 2023-09 | kosong |
| 2025-05 | kosong |
| 2025-08, 2025-09, 2025-10 | kosong |
| 2026-10, 2026-11 | belum terbit (latensi) |
| 2024-07, 2025-07 | parsial (tile Sumatra/Kalimantan tidak lengkap) |

Keputusan: gap **tidak diisi 0**. Baris yang coverage-nya tidak lengkap menjadi `incomplete`/NULL.

---

## 3. Arsip 2026-12-04

Lokasi: `machine-learning/archive/2026-12-04/`

| Layer | Zip | Ukuran |
|---|---|---:|
| Bronze/raw | `zips/bronze.zip` | 46,5 MB |
| Silver | `zips/silver.zip` | 32,2 MB |
| Gold v1 | `zips/gold_v1.zip` | 3,1 MB |
| Burned area MCD64A1 | `zips/burned_area.zip` | <0,1 MB |
| Label H+1/H+3/H+7 | `zips/labels.zip` | <0,1 MB |
| Gold v2 | `zips/gold_v2.zip` | 1,8 MB |
| Model hotspot | `zips/model_hotspot.zip` | 0,3 MB |
| Model MCD64A1 | `zips/model_mcd64a1.zip` | 0,2 MB |
| Evaluasi dua tier | `zips/eval_two_tier.zip` | 0,1 MB |
| Kode | `zips/code.zip` | 0,2 MB |

Total: 25 file, 84,5 MB, checksum valid (0 mismatch).

Arsip ini **frozen**. Jangan menimpa; buat snapshot baru jika perlu.

---

## 4. Baseline yang diarsipkan

| Model | Test PR-AUC | Catatan |
|---|---|---|
| Hotspot-only | 0,438 | Baseline persistence |
| Logistic | 0,533 | Fitur linear |
| LightGBM MCD64A1 | 0,531 | Belum mengalahkan logistic |
| Dua tier | Siaga 2,1 alert/hari, event recall 0,85; Waspada 3,7/hari, event recall 0,90 | Budget alert |

Model MCD64A1 memakai label **burned area H+1..H+3** (3,5% positif), bukan label hotspot lama (11%). Angka tidak dibandingkan mentah.

---

## 5. Pelajaran dari eksperimen awal

1. **Label yang lebih jujur menurunkan PR-AUC absolut**, tetapi menaikkan kepercayaan.
2. **LightGBM tidak otomatis mengalahkan logistic**; fitur fisik lebih penting daripada kompleksitas model.
3. **Event-level recall** lebih relevan daripada cell/day recall.
4. **Prevalensi berubah antar tahun**, sehingga ambang harus berbasis budget alert, bukan F1.
5. **Label hotspot + scar tier** (pendekatan DABD) adalah kompromi yang lebih kaya daripada burned area murni.

---

## 6. Mengapa rebuild

- Menyatukan label, fitur, dan evaluasi dalam satu kontrak.
- Memakai bukti MCD64A1 untuk menilai hotspot.
- Menghindari leakage dan klaim performa berlebihan.
- Menyiapkan model D–D+2 level provinsi yang bisa di-serve.
