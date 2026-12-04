# Data Referensi — Polygon Provinsi

**Status:** LOCKED
**Tanggal:** 2026-12-04

## Isi

| File | Keterangan |
|---|---|
| `provinces_raw.geojson` | Unduhan mentah 38 provinsi |
| `provinces.geojson` | Versi bersih: geometri `make_valid`, nama dinormalisasi |
| `provinces.manifest.json` | Sumber, lisensi, checksum |

## Sumber

- Repository: `https://github.com/ardian28/GeoJson-Indonesia-38-Provinsi`
- File: `Provinsi/38 Provinsi Indonesia - Provinsi.json`
- Lisensi repository: MIT
- Data atribusi mengikuti sumber asli repository.

## Validasi

Laporan lengkap: `artifacts/validation/provinces_validation.json`.

| Pemeriksaan | Hasil |
|---|---|
| Jumlah provinsi | 38 |
| Geometri valid | 38/38 |
| Nama cocok dengan Gold | 38/38 |
| `province_id` unik | 38/38 |
| Titik Gold di dalam polygon | 34/38 |
| Titik pesisir di-snap (≤25 km) | 4/38 |

## Kolom `provinces.geojson`

| Kolom | Arti |
|---|---|
| `province` | Nama provinsi (sesuai Gold) |
| `province_code` | Kode provinsi (KODE_PROV) |
| `province_id` | Kunci unik; Papua hasil pemekaran memakai `91-A`..`91-D`, `92-A`..`92-B` |
| `geometry` | Polygon/MultiPolygon, EPSG:4326 |

## Aturan pakai

- Gunakan `province_id` sebagai kunci unik, bukan `province_code`.
- Assign hotspot dengan point-in-polygon; jika di luar polygon, gunakan nearest ≤25 km dan flag `assignment_method=nearest`.
- Jangan mengubah file ini tanpa membuat snapshot baru dan memperbarui laporan validasi.
