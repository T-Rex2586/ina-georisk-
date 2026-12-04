# 99 — Riwayat Planning (Superseded / Referensi)

**Status:** ARSIP — bukan acuan aktif.
**Tanggal:** 2026-12-04

Dokumen di folder ini adalah versi planning sebelumnya. Semua sudah **digantikan** oleh dokumen aktif di `docs/planning/01`–`06`. Simpan untuk jejak keputusan, bukan untuk dieksekusi.

| File | Isi | Status | Digantikan oleh |
|---|---|---|---|
| `01-data-repair-mcd64a1.md` | Perbaikan data, ekstraksi MCD64A1, label burned area, Gold v2 | SUPERSEDED | `02-data-foundation.md`, `03-gold-and-features.md` |
| `02-rebuild-v2.md` | Rebuild v2, opsi kabupaten/grid, 8 fase | SUPERSEDED | `01`–`05` (grain provinsi) |
| `03-province-dabd-style.md` | Plan provinsi mirip DABD, evaluasi performa DABD | SUPERSEDED | `01`–`05` |
| `04-d0-d2-source.md` | Plan D–D+2 lengkap (sumber dokumen aktif) | REFERENCE | `01`–`05` |

## Yang berubah dari planning lama

| Hal | Lama | Aktif |
|---|---|---|
| Grain | Kabupaten/grid direkomendasikan | **Provinsi** (dikunci) |
| Target | H+1..H+3 / burned area murni | **D–D+2 hotspot+scar tier** |
| Label | MCD64A1 burned area | **Hotspot kuat/sedang + scar** |
| Model | LightGBM saja | **LR + LightGBM + hotspot-only** |
| Evaluasi | PR-AUC + dua tier | **PR-AUC + lift + event-level + spatial holdout** |
| Stack | v2 penuh | **Metodologi DABD di Azure** |

## Aturan

- Jangan mengedit file di folder ini.
- Jika perlu mengubah arah, buat keputusan baru di `../06-decisions.md`.
- Dokumen aktif selalu di `../README.md`.
