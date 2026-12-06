# Rencana Rebuild Georisk ML v2 (Setelah Arsip 2026-12-04)

**Status:** arsip snapshot `2026-12-04` selesai (25 file, 84,5 MB, checksum valid).
**Tujuan:** membangun pipeline baru yang bersih, reprodusibel, dan menaikkan performa model tanpa mengorbankan kejujuran label.
**Prinsip:** label berbukti (MCD64A1), tanpa leakage, evaluasi operasional (event recall + alert/hari), satu perubahan satu ablation.

---

## Steps

- [ ] 0. Kunci keputusan rebuild (unit, gap, budget, timeline)
- [ ] 1. Siapkan branch, struktur folder v2, dan data contract
- [ ] 2. Lengkapi data: MCD64A1 hilang, FIRMS bersih, weather/AQ, fitur statis
- [ ] 3. Bangun label burned area + Gold v3
- [ ] 4. Latih model v2 + baseline + kalibrasi
- [ ] 5. Evaluasi jujur: PR-AUC/lift, event-level, FP audit, ablation, spatial holdout
- [ ] 6. Tentukan dua ambang operasional (Siaga/Waspada)
- [ ] 7. Deploy artefak ke Azure + monitoring
- [ ] 8. Tulis laporan v2 + limitasi + reproducibility

---

## 0. Status setelah arsip

| Item | Status |
|---|---|
| Arsip lokal | `machine-learning/archive/2026-12-04/` — 25 file, 84,5 MB |
| Checksum | 25 file, 0 mismatch |
| Restore test | `burned_area.zip` berhasil dimuat (52.022 baris) |
| Git | Kode masih uncommitted; snapshot kode ada di `code.zip` |
| Azure | Belum di-upload |

Baseline yang diarsipkan:

| Model | Test PR-AUC | Catatan |
|---|---|---|
| Hotspot-only | 0,438 | Baseline persistence |
| Logistic | 0,533 | Fitur linear |
| LightGBM MCD64A1 | 0,531 | Belum mengalahkan logistic |
| Dua tier | Siaga 2,1 alert/hari, event recall 0,85; Waspada 3,7/hari, event recall 0,90 | Dipilih dari validation dengan budget alert |

Gap yang diwarisi:

- MCD64A1 hilang: 2023-09, 2025-05, 2025-08, 2025-09, 2025-10.
- 2024-07 dan 2025-07 parsial.
- Label masih 50 km dari titik ibu kota.
- Fitur statis belum ada.
- FIRMS belum difilter confidence/sensor.

---

## 1. Keputusan yang harus dikunci

| Keputusan | Opsi | Rekomendasi | Alasan |
|---|---|---|---|
| Unit spasial | 38 titik / kabupaten / grid 0,25° | **Kabupaten/kota** | Sesuai dashboard & spec produk |
| Raw data | Pakai ulang arsip / unduh ulang | **Pakai ulang arsip** | Weather/AQ/FIRMS sudah bersih |
| Gap MCD64A1 | GEE / LAADS / exclude | **GEE dulu, LAADS cadangan** | Menjaga musim kering 2023 & 2025 |
| Ambang label | 1 piksel / 2 piksel | **1 piksel (±21,5 ha)** | Menjaga recall |
| Horizon | H+1 / H+3 | **H+3 utama, H+1 pembanding** | Lead time pencegahan |
| Budget alert | 3/7 atau 5/10 per hari | **3 Siaga / 7 Waspada** | Hasil uji awal masuk akal |
| Fitur statis | Lengkap / minimal | **Minimal dulu**: land cover, gambut, elevasi | Cepat, dampak besar |
| Timeline | 2 minggu / 4–5 minggu | **4–5 minggu** untuk versi penuh | Kualitas & validasi |

Keputusan ini ditulis di `docs/v2/decisions.md` dan tidak diubah tanpa alasan tertulis.

---

## 2. Struktur kerja v2

Branch: `rebuild/v2` (dari arsip/tag kode yang sudah di-commit).

```text
machine-learning/
  configs/v2/
    data.yaml
    labels.yaml
    features.yaml
    train.yaml
  src/
    data/v2/
    features/v2/
    training/v2/
  scripts/v2/
    build_bronze.py
    build_silver.py
    build_labels.py
    build_features.py
    train.py
    evaluate.py
  data/v2/
    bronze/
    silver/
    labels/
    gold/
  models/v2/<run_id>/
  artifacts/v2/
  docs/v2/
```

Aturan:

- Satu perintah per tahap, semuanya idempoten.
- Setiap tabel punya `manifest.json` (baris, rentang tanggal, checksum, sumber).
- Tidak ada data besar di Git; pakai arsip/LFS/Azure.
- Tidak menimpa data v1; v1 tetap di arsip.

---

## 3. Fase kerja

### Fase 1 — Setup & data contract (2–3 hari)

**Aktivitas:**
1. Buat branch `rebuild/v2`.
2. Tulis `docs/v2/data-contract.md`:
   - Grain tiap tabel.
   - Kunci unik.
   - Tipe data & rentang valid.
   - Aturan missing (exclude, bukan 0).
   - Timezone (lokal vs UTC) — putuskan dan konsisten.
3. Tulis kontrak label:
   - `y_d3 = 1` bila burned area H+1..H+3 ≥ 1 piksel.
   - Baris tanpa coverage lengkap = NaN.
4. Siapkan tes kualitas data:
   - Duplikat kunci.
   - Tanggal bolong.
   - Null pada kunci/label.
   - Rentang nilai.
   - Coverage per bulan.
5. Siapkan `manifest` writer + checksum.

**Output:** `docs/v2/data-contract.md`, `tests/v2/test_contracts.py`, skeleton `src/v2`.

**Selesai jika:** kontrak disetujui dan tes kontrak berjalan di data contoh.

### Fase 2 — Kelengkapan data (5–7 hari)

**2.1 MCD64A1**
- Buat coverage matrix 46 bulan × 17 tile.
- Isi 2023-09 dan 2025-05/08/09/10 via GEE (`MODIS/061/MCD64A1`) atau LAADS.
- Jika gagal: exclude terdokumentasi, jangan imputasi 0.
- Validasi: total luas per bulan, pola musim, overlap FIRMS.

**2.2 FIRMS**
- Filter `confidence ≥ 50` (uji juga ≥80).
- Tambah `sensor` (SP/NRT) dan `product_version`.
- Filter laut + buffer gunung api (3–5 km).
- Tandai hotspot industri/gas flare jika data tersedia.
- Simpan dua varian: `firms_conf50`, `firms_conf80`.

**2.3 Weather/AQ**
- Tarik weather harian di centroid kabupaten (Open-Meteo archive).
- Variabel: suhu max/mean, RH min/mean, hujan, angin, tekanan, ET0, soil moisture.
- AQ: opsional; jika berat, pakai level provinsi atau drop.
- Cek outlier, timezone, dan nilai mustahil.

**2.4 Fitur statis**
- Land cover (ESA WorldCover / MODIS MCD12Q1): fraksi hutan, pertanian, permukiman, gambut.
- Gambut (KLHK/Global Peatland Database): fraksi & kedalaman.
- Elevasi/slope (SRTM/Copernicus DEM).
- Populasi (WorldPop).
- Jarak ke jalan/sungai/permukiman (OSM).

**Output:** `data/v2/bronze`, `data/v2/silver`, `data/v2/static`, coverage matrix, validasi.

**Selesai jika:** coverage label ≥95% unit-hari setelah exclude terdokumentasi; tidak ada nilai hilang yang diisi 0 tanpa flag.

### Fase 3 — Label & Gold v3 (3–5 hari)

1. Agregasi burned area per kabupaten/hari.
2. Bangun `y_d1`, `y_d3`, `y_d7`; simpan `burn_area_d3`.
3. Feature engineering:
   - Cuaca & kekeringan (hujan 1/3/7/14/30 hari, dry days, VPD, soil moisture, KBDI/FWI).
   - Hotspot (count, FRP, confidence-weighted, 3×3/5×5, lag 1/3/7, jarak terdekat).
   - Statis (land cover, gambut, elevasi, populasi, akses).
   - Riwayat (burn area tahun sebelumnya, days since burn dengan lag 60 hari).
   - Iklim/waktu (bulan, day_of_year, ONI, DMI).
4. Buang fitur leaky: target, burn area H+1, `mcd_*tiles_count`, dan fitur masa depan.
5. Tulis `manifest` + distribusi label per tahun/bulan/kabupaten.

**Output:** `data/v2/gold/ml_georisk_features_v3`, `data/v2/labels`.

**Selesai jika:** tidak ada fitur masa depan; feature importance tidak didominasi `province`/`unit_id`.

### Fase 4 — Modeling (5–7 hari)

1. Split:
   - Temporal: train 2023–2024, valid 2024 H2, test 2026 (sesuaikan dengan gap).
   - Spatial holdout: leave-one-island-out.
   - Purge 4 hari.
2. Baseline: klimatologi, persistence, logistic, hotspot-only.
3. Model: LightGBM, XGBoost, Random Forest; ensemble jika perlu.
4. Tuning: Optuna, grouped CV.
5. Kalibrasi: isotonic/Platt pada validation.
6. Simpan artefak: model, preprocessor, calibration, feature list, thresholds, metadata.

**Selesai jika:** model baru mengalahkan logistic dan hotspot-only pada PR-AUC **atau** pada event recall di budget alert yang sama.

### Fase 5 — Evaluasi (3–4 hari)

1. Metrik:
   - PR-AUC, lift, ROC-AUC, Brier, log loss.
   - Precision/recall/F2 pada dua ambang.
   - Alert/hari, FP/hari.
   - Event-level recall/precision (toleransi 25 km & ±1 hari).
   - Kalibrasi (reliability, ECE).
2. Audit FP: label noise, near miss, overconfidence, threshold, drift.
3. Ablation:
   - Label lama vs baru.
   - Dengan/tanpa fitur statis.
   - Dengan/tanpa `province`.
   - Confidence 50 vs 80.
   - Dengan/tanpa riwayat burned area.
4. Spatial holdout: performa per pulau.
5. Bootstrap CI.

**Output:** `artifacts/v2/evaluation/`, tabel & grafik untuk Bab 4.

**Selesai jika:** semua klaim performa punya CI dan konteks prevalensi.

### Fase 6 — Dua ambang operasional (1–2 hari)

- Pilih ambang dari validation berbasis **budget alert/hari**, bukan F1.
- Siaga: 3/hari; Waspada: 7/hari (bisa disesuaikan).
- Bekukan ambang untuk test.
- Laporkan konsekuensi: precision, recall, event recall, FP/hari.
- Jika Waspada > Siaga, model belum layak.

**Output:** `thresholds.json` + laporan trade-off.

### Fase 7 — Deployment (3–4 hari)

1. Artefak:
   - `model.pkl`, `preprocessor.pkl`, `calibration.pkl`.
   - `feature_list.json`, `thresholds.json`, `label_definition.json`.
   - `metrics.json`, `metadata.json`, `importance.csv`.
2. API:
   - Input: fitur unit-hari.
   - Output: `unit_id`, `valid_date`, `risk_probability`, `risk_tier`, `top_drivers`, `model_version`, `threshold_version`.
3. Azure:
   - Upload ke `georisk-ml/models/v2/<run_id>/`.
   - Register/deploy endpoint.
4. Monitoring:
   - Drift fitur (PSI/KS).
   - Volume alert/hari.
   - Kalibrasi berkala.
   - Precision/recall retrospektif setelah label MCD64A1 tersedia.
5. Retrain kuartalan atau setelah musim kebakaran.

**Selesai jika:** endpoint mengembalikan tier + drivers; monitoring dasar aktif.

### Fase 8 — Dokumentasi (paralel)

- `docs/v2/data-contract.md`
- `docs/v2/data-audit.md`
- `docs/v2/experiment-report.md`
- `docs/v2/limitations.md`
- Update Bab 4: tabel coverage, label, PR curve, kalibrasi, event-level, ablation, FP audit.

---

## 4. Timeline

| Minggu | Fokus | Milestone |
|---|---|---|
| 1 | Keputusan + data contract + coverage matrix | Contract disetujui |
| 2 | MCD64A1 gap + FIRMS bersih + weather kabupaten | Data lengkap |
| 3 | Fitur statis + Gold v3 | Gold v3 siap |
| 4 | Training + evaluasi + dua ambang | Model v2 |
| 5 | Deployment + laporan | Endpoint + Bab 4 |

Jika hanya 2 minggu: kerjakan **V1.5** — tetap 38 titik/50 km, tambah fitur statis + FIRMS bersih, retrain, evaluasi, deploy. V2 kabupaten ditunda.

---

## 5. Definition of Done

- [ ] Data contract v2 disetujui dan diuji.
- [ ] Coverage label ≥95% unit-hari (setelah exclude).
- [ ] Tidak ada leakage fitur/label.
- [ ] Gold v3 punya manifest + distribusi label.
- [ ] Model mengalahkan logistic & hotspot-only pada PR-AUC atau event recall.
- [ ] Dua ambang terkunci dari validation.
- [ ] Event recall ≥0.80 pada budget alert yang disepakati.
- [ ] Kalibrasi ECE <0.05.
- [ ] FP audit + ablation terdokumentasi.
- [ ] Endpoint mengembalikan tier + top drivers.
- [ ] Reproducible: satu perintah per tahap.
- [ ] Limitasi ditulis (MCD64A1, gap, sensor, spasial).

---

## 6. Risiko & mitigasi

| Risiko | Dampak | Mitigasi |
|---|---|---|
| Gap MCD64A1 tidak bisa diisi | Musim kering hilang | GEE/LAADS; jika gagal, batasi periode & dokumentasikan |
| Data statis sulit diakses | Performa kurang | Mulai land cover + elevasi; gambut menyusul |
| Rate limit Open-Meteo | Pull weather lambat | Batch, jeda, cache |
| Model tidak mengalahkan logistic | Klaim performa lemah | Fokus fitur fisik, bukan ganti model |
| Waktu mepet | V2 tidak selesai | Kunci V1.5 dulu |
| Sensor SP→NRT | Distribusi bergeser | Flag sensor, evaluasi terpisah |
| Prevalensi antar-tahun berubah | Ambang tidak transfer | Budget alert + kalibrasi per musim |

---

## 7. Tiga hari pertama (konkret)

**Hari 1**
- Konfirmasi 4 keputusan: unit, gap, budget, timeline.
- Buat branch `rebuild/v2`.
- Tulis kerangka `docs/v2/data-contract.md`.

**Hari 2**
- Buat coverage matrix MCD64A1 per bulan/tile.
- Cek akses GEE/Earthdata; unduh satu bulan hilang sebagai PoC.
- Tentukan sumber fitur statis (land cover, gambut, elevasi).

**Hari 3**
- Review data contract.
- PoC agregasi satu layer statis ke satu kabupaten.
- Mulai pull weather kabupaten (batch kecil).

---

## 8. Pertanyaan yang perlu dijawab

1. Unit v2: **kabupaten/kota** (rekomendasi) atau grid 0,25°?
2. Akses GEE/Earthdata: sudah ada atau perlu alternatif?
3. Timeline: 2 minggu (V1.5) atau 4–5 minggu (v2 penuh)?
4. Budget alert: tetap 3 Siaga / 7 Waspada, atau 5/10?
5. Arsip Azure: upload sekarang atau nanti?
6. Apakah kode v2 mau dimulai di branch baru dari commit saat ini?
