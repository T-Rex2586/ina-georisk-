# Perbaikan Data & ML Georisk dari Awal

**Tujuan:** memperbaiki fondasi data dan task ML agar model memprediksi **kebakaran terkonfirmasi (burned area MCD64A1)**, bukan sekadar hotspot, dengan evaluasi yang jujur dan berorientasi menekan false negative pada event besar.

**Status:** rencana, belum ada eksekusi kode.

**Prinsip:**
1. Label harus punya bukti fisik (MCD64A1), bukan proxy deteksi panas (FIRMS).
2. Tidak ada fitur masa depan; tidak ada kebocoran label.
3. Metrik utama: PR-AUC + lift, event-level recall, kalibrasi. Bukan akurasi, bukan F1 mentah.
4. False negative pada event besar = prioritas tertinggi; false positive dikendalikan lewat anggaran alert dan dua tier.
5. Data yang hilang tidak boleh diisi 0; harus di-exclude atau dilengkapi dari sumber lain.

---

## Steps

- [ ] 1. Selesaikan gap MCD64A1 (bulan dan tile yang hilang)
- [x] 2. Bangun tabel burned area harian dari piksel MCD64A1
- [ ] 3. Bersihkan FIRMS: confidence, sensor, non-fire hotspot
- [ ] 4. Validasi weather/AQ: outlier, timezone, unit spasial
- [ ] 5. Tambahkan fitur statis: land cover, gambut, elevasi, populasi, akses
- [x] 6. Definisikan label H+1..H+3 dan bangun Gold v2
- [x] 7. Latih ulang model + kalibrasi + baseline
- [x] 8. Evaluasi jujur: PR-AUC/lift, event-level, FP audit, ablation (awal)
- [x] 9. Tentukan dua ambang: Siaga dan Waspada
- [ ] 10. Deploy artefak ke Azure + monitoring
- [x] 11. Tulis laporan, limitasi, dan reproducibility (draft)

---

## 0. Konteks & keputusan awal

### 0.1 Temuan audit data (Desember 2026)

| Komponen | Status | Temuan |
|---|---|---|
| Weather | OK | 1.304.160 baris, 38 provinsi, 24 baris/lokasi/hari, 0 null, 0 duplikat |
| Air quality | OK | 1.304.160 baris, 24/jam/hari, 0 null, 0 duplikat |
| FIRMS | Perlu dibersihkan | 253.597 baris, 0 null, 0 duplikat; 21,6% confidence <50; sensor SP→NRT |
| Gold | OK secara struktur | 54.340 baris, 38 provinsi × 1.430 hari, 0 gap, 0 duplikat, target konsisten |
| Scar metadata | Tidak lengkap | 669 item; 7 bulan kosong; 2 bulan parsial |
| Fitur scar | Salah | `mcd_burned_scar_tiles_count` konstan per provinsi = jumlah tile, bukan luas |
| Label | Salah target | Dari hotspot FIRMS, bukan burned area |
| Spasial | Limitasi | Titik ibu kota provinsi, bukan wilayah |

Gap MCD64A1 yang terverifikasi:

| Bulan | Status | Catatan |
|---|---|---|
| 2023-09 | kosong | puncak El Niño |
| 2025-05 | kosong | awal musim |
| 2025-08, 2025-09, 2025-10 | kosong | puncak musim 2025 |
| 2026-10, 2026-11 | belum terbit | latensi produk ±2 bulan |
| 2024-07 | parsial 11/17 tile | hilang h27v08/09/10 (Sumatra), h28v08/09/10 (Kalimantan) |
| 2025-07 | parsial 12/17 tile | hilang h27v08, h29v09, h31v10, h32v08, h32v09 |

### 0.2 Definisi task final

> Diberikan data sampai hari H untuk suatu unit wilayah, prediksi probabilitas terjadinya **kebakaran terkonfirmasi**—piksel dengan `burn_date` MCD64A1—di unit tersebut pada **H+1 sampai H+3**.

| Komponen | V1 (wajib) | V2 (opsional, lebih baik) |
|---|---|---|
| Unit | Provinsi (polygon) | Kabupaten/kota atau grid 0,25° |
| Label | MCD64A1 dalam polygon provinsi | MCD64A1 dalam kabupaten/sel |
| Fitur | 27 fitur lama + scar history + statis minimal | Fitur lengkap + statis + iklim |
| Horizon | H+1..H+3 | H+1..H+3, dekomposisi H+1 |
| Output | Probabilitas + tier per provinsi | Probabilitas + tier per kabupaten/sel |

**Keputusan yang harus dikunci sebelum mulai:**
- Unit V1: provinsi polygon (disarankan) atau tetap 38 titik.
- Ambang label: minimal 1 piksel (±21–25 ha) atau 2 piksel.
- Horizon utama: H+3 (disarankan) atau H+1.
- Anggaran alert Siaga: mis. 10/hari nasional.
- Akses GEE atau Earthdata untuk bulan hilang.

---

## 1. Fase 1 — Perbaikan data

### 1.1 Selesaikan gap MCD64A1

**Output:** coverage matrix per bulan/tile dengan status `available`, `filled`, `missing`.

**Langkah:**
1. Inventaris semua kombinasi bulan × tile (17 tile × 46 bulan).
2. Tandai yang kosong dan parsial (lihat tabel 0.1).
3. Untuk bulan/tile hilang, pilih sumber:
   - **GEE:** `MODIS/061/MCD64A1`, `BurnDate`, filter tanggal, export GeoTIFF 500 m atau agregasi langsung ke unit.
   - **Earthdata/LAADS:** unduh HDF MCD64A1 untuk bulan/tile hilang, proses dengan `pyhdf`/`rasterio`.
   - **Fallback:** FireCCI51 atau produk burned area lain; dokumentasikan perbedaan.
4. Jangan menimpa nilai hilang dengan 0. Tandai `coverage_ok = false`.
5. Simpan manifest: bulan/tile, sumber, tanggal unduh, jumlah piksel valid.

**Kriteria selesai:**
- 2023-09 dan 2025-08/09/10 punya data atau keputusan tertulis untuk exclude.
- Tidak ada unit-hari yang dianggap negatif hanya karena tile tidak tersedia.

### 1.2 Bangun tabel burned area harian

**Output:** `data/processed/gold/ml_burned_area_daily/`

**Skema:**
```text
unit_id | unit_type | date | burn_area_ha | burn_pixel_count | valid_pixel_ratio | source | coverage_ok
```

**Langkah:**
1. Baca `burn_date_href`, `qa_href`, `first_day_href`, `last_day_href`.
2. Decode nilai burn date sesuai dokumentasi produk (0 = unburned; 1–366 = hari; cek nilai fill/QA).
3. Buang piksel dengan QA tidak valid.
4. Hitung luas piksel dari transform (jangan asumsi 25 ha; di sinusoidal ±21,5 ha).
5. Transformasi koordinat piksel ke CRS unit; mask dengan polygon provinsi/kabupaten.
6. Agregasi per unit per tanggal.
7. Deduplikasi piksel yang muncul di lebih dari satu tile (overlap tepi tile).
8. Validasi tanggal: burn date harus jatuh di bulan tile; jika tidak, flag.
9. Simpan partisi tahun/bulan + manifest.

**Kriteria selesai:**
- Tabel mencakup ≥95% unit-hari setelah exclude bulan hilang.
- Total luas terbakar per bulan mengikuti pola musim (naik Jul–Okt).
- Tidak ada nilai negatif; `burn_area_ha` konsisten dengan `burn_pixel_count`.

### 1.3 Bersihkan FIRMS

**Output:** `data/processed/silver/firms_clean/`

**Langkah:**
1. Filter confidence: simpan dua varian, `conf>=50` dan `conf>=80`; bandingkan.
2. Tambah kolom `sensor` (`MODIS_SP`/`MODIS_NRT`) dan `product_version`.
3. Filter hotspot di laut dengan land mask (polygon provinsi atau Natural Earth).
4. Filter hotspot di sekitar gunung api aktif (buffer 3–5 km; data PVMBG/`volcanoes.js`).
5. Filter hotspot industri/gas flare jika ada data OSM/konvensi; minimal tandai.
6. Buang FRP = 0 atau brightness tidak wajar (cek ambang).
7. Simpan `is_high_confidence`, `is_on_land`, `is_near_volcano`.

**Kriteria selesai:**
- Persentase hotspot confidence rendah turun signifikan.
- Jumlah hotspot per bulan tidak lagi didominasi satu sensor.
- Semua hotspot punya flag sensor dan land/volcano.

### 1.4 Validasi weather/AQ

**Output:** laporan kualitas + aturan transformasi.

**Langkah:**
1. Cek nilai ekstrem:
   - Suhu 15,7°C di Papua Pegunungan (plausibel dataran tinggi; pertahankan, beri flag).
   - PM2.5 1.326 µg/m³ di Kalteng Okt 2026 (cek korelasi dengan hotspot; pertahankan atau winsorize).
2. Cek nilai mustahil: kelembapan <0/>100, hujan negatif, angin negatif, tekanan tidak wajar.
3. Log-transform PM2.5/PM10/FRP jika distribusi sangat skewed.
4. **Time zone:** putuskan hari lokal (WIB/WITA/WIT) vs UTC. Jika memakai UTC, dokumentasikan; jika lokal, konversi timestamp sebelum agregasi harian.
5. Untuk V2: tarik ulang weather/AQ di centroid kabupaten/grid, bukan ibu kota provinsi.

**Kriteria selesai:**
- Tidak ada nilai mustahil.
- Aturan timezone tertulis dan diterapkan konsisten pada label + fitur.
- Outlier ekstrem punya flag, bukan diam-diam dibuang.

### 1.5 Tambahkan fitur statis

**Output:** `data/processed/gold/ml_static_features/`

**Fitur minimum:**
| Fitur | Sumber | Resolusi |
|---|---|---|
| Fraksi gambut | KLHK/Global Peatland Database | polygon/raster |
| Fraksi hutan, semak, pertanian, permukiman | ESA WorldCover 2021 / MODIS MCD12Q1 | 10–500 m |
| Elevasi, slope | SRTM 30 m / Copernicus DEM | 30 m |
| Kepadatan penduduk | WorldPop | 100 m |
| Jarak ke jalan, sungai, permukiman | OSM | vektor |
| Luas terbakar tahun sebelumnya | MCD64A1 | 500 m |
| Hari sejak terakhir terbakar | MCD64A1 | 500 m |

**Aturan:**
- Fitur statis tidak boleh berubah per tanggal (kecuali land cover tahunan).
- `burn_area_prev_year` hanya memakai tahun sebelumnya, bukan tahun berjalan.
- `days_since_burn` memakai data yang tersedia di H (perhitungkan latensi MCD64A1 ±2 bulan).

**Kriteria selesai:**
- Setiap unit punya nilai statis; tidak ada null tanpa alasan.
- Tidak ada fitur yang dihitung dari masa depan.

### 1.6 Kontrak data & tes kualitas

**Output:** `tests/test_data_contracts.py`, manifest per tabel.

**Tes minimum:**
- Kunci unik `(unit_id, date)`.
- Tidak ada tanggal bolong (setelah exclude bulan hilang).
- Tidak ada null pada kunci dan label.
- `burn_area_ha >= 0`; `burn_pixel_count >= 0`.
- `coverage_ok` konsisten dengan ketersediaan tile.
- `sensor` hanya berisi nilai yang diizinkan.
- Distribusi label per tahun/bulan masuk akal (tidak 0% atau 100%).

---

## 2. Fase 2 — Label & feature engineering

### 2.1 Definisi label

**Tabel:** `ml_georisk_labels`

```text
unit_id | date | burn_area_d1 | burn_area_d3 | y_d1 | y_d3 | coverage_ok
```

**Aturan:**
- `burn_area_d3 = sum(burn_area_ha, t+1..t+3)`.
- `y_d3 = 1` jika `burn_area_d3 >= ambang` (default 1 piksel ±21,5 ha).
- `y_d1` untuk pembanding horizon pendek.
- Exclude baris jika `coverage_ok = false` di salah satu hari jendela.
- Jangan membuat label H+3 untuk hari yang melewati akhir data.

**Pelaporan:**
- Prevalensi per tahun, bulan, provinsi/kabupaten.
- Bandingkan dengan label hotspot lama; korelasi dan overlap.
- Ekspektasi: prevalensi lebih rendah dari 11%; PR-AUC absolut lebih rendah, tapi lebih jujur.

### 2.2 Feature set Gold v2

**Tabel:** `ml_georisk_features_v2`

| Kelompok | Contoh fitur |
|---|---|
| Cuaca | `temp_max`, `temp_mean`, `rh_min`, `rh_mean`, `vpd_max`, `precip_1d/3d/7d/14d/30d`, `days_since_rain`, `wind_speed_max`, `wind_dir_sin/cos`, `pressure_mean` |
| Kekeringan | `dry_days_7d`, `soil_moisture_0_7`, `soil_moisture_7_28`, `et0`, `kbdi`/`fwi` jika bisa dihitung |
| Hotspot | `hotspot_count`, `frp_sum`, `frp_max`, `conf_high_count`, `hotspot_3x3`, `hotspot_5x5`, `dist_nearest_hotspot`, `hotspot_lag_1/3/7` |
| Statis | fraksi gambut, fraksi hutan/pertanian, elevasi, slope, population, jarak jalan/sungai |
| Riwayat | `burn_area_prev_year`, `days_since_burn`, `burn_area_lag_30d` (dengan lag ketersediaan) |
| Iklim/waktu | `month`, `day_of_year`, `oni`, `dmi`, `is_fire_season` |
| Metadata | `sensor`, `is_high_confidence`, `coverage_ok` |

**Dibuang:**
- `mcd_burned_scar_tiles_count`
- `mcd_latest_tile_date`
- `target_*` dari fitur
- Fitur yang dihitung setelah H

**Kriteria selesai:**
- Tidak ada fitur target-derived.
- Tidak ada fitur dengan missing >20% tanpa imputasi beralasan.
- Feature importance masuk akal (bukan `province`/`unit_id` mendominasi).

---

## 3. Fase 3 — Modeling

### 3.1 Split

**Temporal (utama):**
- Train: 2023-01-01 .. 2024-12-31
- Valid: 2025-01-01 .. 2025-12-31
- Test: 2026-01-01 .. 2026-09-30 (atau sampai label tersedia)
- Purge 4 hari di setiap batas (H+3 + 1).

**Rolling origin (pembanding):**
- Latih 2023–2024 → uji 2025.
- Latih 2023–2025 → uji 2026.
- Laporkan mean ± sd.

**Spatial holdout:**
- Leave-one-island-out: Sumatera, Kalimantan, Sulawesi, Papua, Jawa-Bali-Nusa.
- Tujuannya menguji generalisasi, bukan hanya menghafal provinsi.

### 3.2 Baseline

- Klimatologi bulanan per unit.
- Persistence: hotspot/burn area hari ini.
- Logistic regression.
- Model lama (label hotspot) sebagai referensi, tapi tidak dibandingkan PR-AUC mentah.

### 3.3 Training

- LightGBM binary, `metric=average_precision`, early stopping.
- `scale_pos_weight` tuning; tanpa SMOTE.
- Hyperparameter: Optuna, grouped CV (temporal/spatial).
- Ensemble beberapa seed.
- Kalibrasi isotonic/Platt pada validation.

**Kriteria selesai:**
- Model baru mengalahkan klimatologi dan persistence pada event recall di anggaran alert yang sama.
- Kalibrasi lebih baik dari model lama (Brier/ECE).

---

## 4. Fase 4 — Evaluasi

### 4.1 Metrik

| Metrik | Fungsi |
|---|---|
| PR-AUC / average precision | Ranking kualitas |
| Lift = PR-AUC / prevalensi | Perbandingan lintas prevalensi |
| Event recall/precision | Operasional, toleransi 25 km & ±1 hari |
| Recall event besar (≥100 ha) | Prioritas fatal |
| Precision/recall/F2 pada ambang | Keputusan |
| Alert/hari, FP/hari | Beban operasional |
| Brier, log loss, ECE | Kalibrasi |
| Bootstrap CI | Ketidakpastian |

**Pelaporan per:** horizon (H+1/H+3), musim, pulau, sensor, tahun.

### 4.2 Audit false positive

Ambil sampel FP dari test, klasifikasikan:

| Tipe | Ciri | Tindakan |
|---|---|---|
| Label noise | Hotspot non-karhutla | Filter confidence/volcano/land |
| Near miss | Terbakar di luar radius/waktu | Event-level matching |
| Overconfidence | Probabilitas tinggi tanpa pemicu | Kalibrasi + fitur pemicu |
| Threshold | Alert di luar musim | Ambang per musim |
| Drift | Sensor/perubahan cuaca | Sensor flag + retrain |

### 4.3 Ablation

- Label lama (hotspot) vs label baru (MCD64A1).
- Dengan/tanpa fitur statis.
- Dengan/tanpa `province`/`unit_id`.
- Dengan/tanpa sensor flag.
- Dengan/tanpa riwayat burned area.
- Confidence filter 50 vs 80.

### 4.4 Dua ambang

- **Siaga:** precision target (mis. ≥0,6) atau alert budget (mis. ≤10/hari).
- **Waspada:** recall target (mis. ≥0,85).
- Pilih di validation, bekukan untuk test.
- Jika τ_siaga < τ_waspada, model belum layak; perbaiki fitur/model.

---

## 5. Fase 5 — Deployment

### 5.1 Artefak

```text
models/lgbm/<run_id>/
  model.pkl
  preprocessor.pkl
  calibration.pkl
  feature_list.json
  thresholds.json
  label_definition.json
  metrics.json
  metadata.json
  importance.csv
```

`metadata.json` minimal berisi: run_id, git SHA, rentang data, versi label, prevalensi, tanggal training, nama fitur, ambang.

### 5.2 Endpoint

Output minimal:

```json
{
  "unit_id": "6203",
  "valid_date": "2026-12-04",
  "risk_probability": 0.72,
  "risk_tier": "SIAGA",
  "threshold_version": "v2-2026-12",
  "model_version": "lgbm-20261215",
  "top_drivers": ["days_since_rain", "hotspot_3x3", "peat_fraction"]
}
```

### 5.3 Azure & monitoring

1. Upload artefak ke container `georisk-ml/models/`.
2. Update `score.py` dan test lokal.
3. Deploy endpoint; uji payload.
4. Monitoring:
   - Drift fitur (PSI/KS).
   - Volume alert per hari.
   - Kalibrasi berkala.
   - Precision/recall retrospektif setelah label MCD64A1 tersedia (±2 bulan).
5. Retrain kuartalan atau setelah musim kebakaran; promosikan hanya jika lebih baik di validation.

---

## 6. Timeline

| Minggu | Fokus | Output |
|---|---|---|
| 1 | Gap MCD64A1 + ekstraksi piksel + FIRMS cleaning | Tabel burned area, coverage matrix |
| 2 | Validasi label + fitur statis + Gold v2 | Dataset siap training |
| 3 | Training + kalibrasi + evaluasi + FP audit | Model + laporan evaluasi |
| 4 | Dua ambang + deployment + laporan | Endpoint + Bab 4 |

Jika waktu hanya 2 minggu: kerjakan V1 provinsi, skip fitur statis lengkap, fokus label + evaluasi + deploy.

---

## 7. Definition of Done

- [ ] Coverage label ≥95% unit-hari (setelah exclude bulan hilang).
- [ ] Tidak ada fitur masa depan / target leakage.
- [ ] Prevalensi label dilaporkan per tahun/bulan/unit.
- [ ] Model mengalahkan klimatologi & persistence pada event recall di anggaran alert sama.
- [ ] PR-AUC + lift + event recall + kalibrasi dilaporkan.
- [ ] FP audit dan ablation terdokumentasi.
- [ ] Dua ambang (Siaga/Waspada) terkunci dari validation.
- [ ] Artefak + endpoint berjalan; output tier + top drivers.
- [ ] Reproducible: satu perintah build data, satu training, satu evaluasi.
- [ ] Limitasi ditulis: MCD64A1 underestimasi, latensi, resolusi spasial, sensor shift.

---

## 8. Risiko & mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Bulan MCD64A1 hilang tidak bisa diisi | Label bolong di puncak musim | GEE/LAADS; jika gagal, batasi periode & dokumentasikan |
| MCD64A1 underestimasi | Recall terlihat rendah | Laporkan sebagai limitasi; validasi sampel Sentinel-2 |
| Sensor SP→NRT | Distribusi fitur/label bergeser | Flag sensor; evaluasi terpisah; harmonisasi |
| Spasial titik ibu kota | Model tidak representatif | V1 dokumentasi; V2 kabupaten/grid |
| Waktu terbatas | V2 tidak selesai | Kunci V1 dulu; V2 opsional |
| Data statis sulit diakses | Performa kurang | Mulai dari land cover + elevasi; gambut menyusul |

---

## 9. Keputusan yang perlu dikonfirmasi

1. Unit V1: provinsi polygon atau tetap 38 titik?
2. Ambang label: 1 piksel atau 2 piksel?
3. Horizon utama: H+3 atau H+1?
4. Anggaran alert Siaga per hari: 5, 10, atau 20?
5. Akses GEE/Earthdata: ada atau perlu disiapkan?
6. Target waktu: 2 minggu (V1) atau 4 minggu (V1+V2)?

---

## 10. Progress eksekusi 2026-12-04

Yang sudah dikerjakan:

| Item | Hasil |
|---|---|
| Ekstraksi MCD64A1 | 52.022 baris, coverage 87,3%, 272.638 ha, 1.345 hari terbakar |
| Label H+1/H+3/H+7 | 2,2% / 3,5% / 4,7% positif |
| Validasi label | 91,4% burn day punya hotspot FIRMS ±3 hari; korelasi bulanan 0,947 |
| Gold v2 | 54.340 baris, 45.030 berlabel, positif 3,50% (lama 10,05%) |
| Model test | PR-AUC 0,531, ROC-AUC 0,902, lift 6,5×; logistic 0,533 |
| Dua ambang (budget 3/7 per hari) | Siaga: 2,1 alert/hari, event recall 0,85, FP 0; Waspada: 3,7 alert/hari, event recall 0,90, FP 5 |

Belum selesai:

- Gap MCD64A1 2023-09 dan 2025-05/08/09/10.
- FIRMS confidence filter + sensor flag.
- Fitur statis (land cover, gambut, elevasi, populasi).
- V2 kabupaten/grid.
- Deployment Azure.
- FP audit formal dan ablation.

Laporan: `machine-learning/docs/eksperimen-label-mcd64a1.md`.
