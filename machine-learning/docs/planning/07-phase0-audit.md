# 07 — Audit Fase 0

**Status:** SELESAI
**Tanggal:** 2026-12-04
**Lingkup:** T-01 keputusan, T-02 polygon 38 provinsi, T-03 coverage matrix MCD64A1, T-04 audit.

---

## 1. Keputusan yang dikunci

Kedelapan keputusan terbuka sudah dikunci di `06-decisions.md`:

| ID | Keputusan |
|---|---|
| O-001 | Matching scar: **exact pixel** |
| O-002 | Confidence FIRMS: **≥50** |
| O-003 | Budget alert: **5 Siaga / 10 Waspada per hari** |
| O-004 | Test final: **2026 H2 (2026-07-01..2026-09-30)** |
| O-005 | Stack: **metodologi DABD di Azure** |
| O-006 | Timeline: **4 minggu** |
| O-007 | `hotspot_count` hari D: **dipakai + ablation** |
| O-008 | Label: **kuat+sedang** |

---

## 2. Polygon 38 provinsi

**Sumber:** `ardian28/GeoJson-Indonesia-38-Provinsi` (MIT), file `Provinsi/38 Provinsi Indonesia - Provinsi.json`.

**Artefak:**

| File | Isi |
|---|---|
| `data/reference/provinces_raw.geojson` | Unduhan mentah |
| `data/reference/provinces.geojson` | Versi bersih (make_valid, nama dinormalisasi) |
| `data/reference/provinces.manifest.json` | Sumber, lisensi, checksum |
| `artifacts/validation/provinces_validation.json` | Laporan validasi |

**Hasil validasi:**

| Pemeriksaan | Hasil |
|---|---|
| Jumlah fitur | **38** |
| Geometri valid setelah `make_valid` | **38/38** |
| Nama provinsi cocok dengan Gold | **38/38** |
| `province_id` unik | **38/38** |
| Titik Gold di dalam polygon | **34/38** |
| Titik pesisir di-snap ke polygon terdekat | **4/38** |

Titik yang di-snap:

| Lokasi | Jarak | Metode |
|---|---:|---|
| Aceh | 2,471 km | nearest |
| Jawa Timur | 2,483 km | nearest |
| Papua Barat | 2,684 km | nearest |
| Sulawesi Selatan | 1,803 km | nearest |

Catatan:

- `KODE_PROV` 91 dan 92 dipakai bersama oleh provinsi Papua hasil pemekaran. Karena itu **`province_id`** (`91-A`..`91-D`, `92-A`..`92-B`) dipakai sebagai kunci unik.
- Nama `Daerah Istimewa Yogyakarta` dinormalisasi menjadi `DI Yogyakarta` agar cocok dengan Gold.
- Titik pesisir di-snap karena polygon administratif tidak selalu mencakup garis pantai/kota pelabuhan. Untuk assign hotspot, aturan yang sama dipakai dengan batas maksimum 25 km dan flag `assignment_method`.

---

## 3. Coverage MCD64A1

**Artefak:**

| File | Isi |
|---|---|
| `artifacts/validation/mcd64a1_coverage_matrix.csv` | Matriks 45 bulan × 17 tile |
| `artifacts/validation/mcd64a1_coverage_summary.json` | Ringkasan |

**Ringkasan:**

| Status | Jumlah |
|---|---:|
| Available (17/17 tile) | **38 bulan** |
| Partial | **2 bulan** |
| Missing | **5 bulan** |
| Not yet available (latensi) | 3 bulan (2026-10..12) |
| Coverage rate | **87,45%** |

Bulan missing:

- 2023-09
- 2025-05
- 2025-08
- 2025-09
- 2025-10

Bulan partial:

| Bulan | Tile tersedia | Tile hilang |
|---|---:|---|
| 2024-07 | 11/17 | h27v08, h27v09, h27v10, h28v08, h28v09, h28v10 |
| 2025-07 | 12/17 | h27v08, h29v09, h31v10, h32v08, h32v09 |

Implikasi:

1. Label di bulan missing harus **incomplete**, bukan 0.
2. Label di bulan partial hanya valid untuk provinsi yang tidak bergantung pada tile hilang; provinsi lain menjadi incomplete.
3. 2026-10..12 di luar periode studi saat ini; jangan dipakai untuk test.
4. Gap ini konsisten dengan coverage burned area 87,3% yang sudah dihitung sebelumnya.

---

## 4. Artifacts Fase 0

| Artefak | Status |
|---|---|
| `docs/planning/06-decisions.md` (O-001..O-008 LOCKED) | selesai |
| `data/reference/provinces.geojson` | selesai |
| `data/reference/provinces.manifest.json` | selesai |
| `artifacts/validation/provinces_validation.json` | selesai |
| `artifacts/validation/mcd64a1_coverage_matrix.csv` | selesai |
| `artifacts/validation/mcd64a1_coverage_summary.json` | selesai |
| `scripts/prepare_provinces.py` | selesai |
| `scripts/build_mcd64a1_coverage.py` | selesai |

---

## 5. Acceptance criteria

- [x] O-001..O-008 dikunci.
- [x] Polygon 38 provinsi tersedia, valid, dan cocok nama.
- [x] Coverage matrix MCD64A1 tersedia.
- [x] Gap dan implikasinya terdokumentasi.
- [x] Audit Fase 0 ditulis.

---

## 6. Langkah berikutnya (Fase 1)

| ID | Task | Output | Depends |
|---|---|---|---|
| T-05 | Bersihkan FIRMS | `firms_hotspot` | polygon |
| T-06 | Bangun `mcd64a1_burn_scar` + `coverage` | Silver scar | coverage matrix |
| T-07 | Agregasi weather/AQ harian provinsi | `open_meteo_*` | polygon |
| T-08 | Tes kualitas Silver | `tests/test_silver.py` | T-05..T-07 |

Critical path: **T-05 + T-06 → T-09 matching → T-10 province_daily → T-12 fitur → T-16 model → T-21 endpoint**.

---

## 7. Risiko yang masih terbuka

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Gap 2023-09 & 2025-08/09/10 | Label incomplete di puncak musim | GEE/LAADS; jika gagal, exclude terdokumentasi |
| Partial 2024-07/2025-07 | Sebagian provinsi incomplete | Flag per provinsi/tile |
| Titik pesisir | Assign hotspot bisa bias | Nearest ≤25 km + flag |
| Kode provinsi Papua duplikat | Join salah | Pakai `province_id`, bukan `KODE_PROV` |
| Geometri hasil make_valid | Perubahan batas kecil | Dokumentasikan; validasi ulang saat assign |
