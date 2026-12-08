# 3.4 Pengembangan Model Machine Learning

Subbab ini menjelaskan bagaimana model *machine learning* GeoRisk benar-benar dikerjakan di repository, bukan hanya rancangan konseptual. Implementasi utama berada di folder `machine-learning/`, memakai data Gold v2, model LightGBM, artefak model di Azure Blob, dan retraining terjadwal melalui GitHub Actions serta Azure ML. Alur besarnya adalah:

```text
Data mentah
   │  ingest + Silver/Gold v2
   ▼
ml_province_day.parquet
   │  label D–D+2 + fitur terkunci
   ▼
Training LightGBM
   │  tuning, early stopping, kalibrasi
   ▼
Evaluasi temporal + top-k
   │  artefak model + metrics.json
   ▼
Retraining + freshness gate + promotion gate
   │
   ▼
current.json → Function App → halaman Prediksi
```

Ada dua hal yang perlu dibedakan saat membaca dokumen ini. Pertama, **model v1** adalah eksperimen awal dengan target hotspot besok dan 27 fitur; PR-AUC test-nya 0,6353. Kedua, **model final** adalah model *lean* D–D+2 dengan label MCD64A1 dan 34 fitur; PR-AUC test-nya 0,9079 pada test 2026 H2. Angka kedua model tidak boleh dicampur. Subbab ini memakai model final sebagai acuan implementasi.

**Tabel 3.8 Peta implementasi pengembangan model**

| Tahap | Implementasi | Berkas/artefak utama |
|---|---|---|
| Menentukan target | `label_d0_d2` dari hotspot kuat/sedang D–D+2 yang dicocokkan ke scar MCD64A1 | `src/features/province_daily.py`, `src/features/hotspot_scar_label.py` |
| Membentuk fitur | Agregasi provinsi-hari, lag, rolling, scar, cuaca, kualitas udara | `src/features/ml_province_day.py` |
| Melatih model | LightGBM dengan split temporal, tuning 18 kombinasi, early stopping | `src/training/province_model.py`, `scripts/train_province_model.py` |
| Menjalankan model lean | 34 fitur, tanpa `province` dan `hotspot_count` | `scripts/evaluate_lean_province.py` |
| Retraining produksi | Azure ML command job dengan parameter dan data version eksplisit | `src/pipelines/retrain_lean.py`, `azure/pipelines/train_job.yml` |
| Menjaga kualitas | Freshness gate 15 pemeriksaan dan promotion gate non-inferiority | `src/pipelines/freshness.py`, `src/pipelines/promote.py` |
| Menyajikan model | Pointer `current.json`, Function App membaca ulang setiap 300 detik | `models/province-d0d2/current.json`, `georisk-province-func` |

## 3.4.1 Penentuan Target, Variabel, dan Fitur

### a. Menetapkan pertanyaan prediksi

Target tidak langsung memakai “ada hotspot atau tidak” karena FIRMS dapat menghasilkan titik panas yang bukan kebakaran lahan. Penulis menetapkan target yang lebih konservatif:

**label_d0_d2 = 1** jika di provinsi tersebut ada minimal satu hotspot kuat atau sedang pada hari D, D+1, atau D+2.

Target ini menggabungkan *nowcast* (hari D) dan *forecast* tiga hari. Bukti kebakaran tidak diambil dari FIRMS saja, tetapi dari pasangan hotspot FIRMS dan *burned area* MCD64A1. Dengan demikian, label tidak hanya menjawab “apakah ada titik panas”, tetapi “apakah titik panas tersebut didukung bukti bekas terbakar”.

Grain data adalah `province × date`: satu baris mewakili satu provinsi pada satu tanggal. Cakupan implementasi adalah 38 provinsi. Dataset fitur terbaru pada snapshot 6 Desember 2026 berisi 54.568 baris dan 35 kolom fitur, dengan 34 fitur yang benar-benar dipakai model lean. Label lengkap terakhir pada snapshot tersebut adalah 21 September 2026 karena MCD64A1 memiliki latensi.

### b. Mencocokkan hotspot FIRMS dengan scar MCD64A1

Pencocokan dilakukan di `src/features/hotspot_scar_label.py`. Untuk setiap hotspot FIRMS:

1. Koordinat hotspot dipetakan ke sistem sinusoidal dan ke piksel MCD64A1 yang memuat lokasi tersebut.
2. Pencocokan memakai **piksel yang sama tanpa buffer**.
3. Scar dicari pada jendela `D-7 .. D+7`.
4. `gap_days = |burn_date - tanggal hotspot|` dihitung.
5. Jika ada beberapa scar pada piksel yang sama, dipilih gap terkecil; tie-break memakai `burn_date`, lalu `burn_scar_key` agar hasil deterministik.
6. Coverage tile-month untuk jendela `D-7 .. D+7` diperiksa. Jika coverage tidak lengkap, baris ditandai `incomplete` dan labelnya `NULL`, bukan 0.

Aturan tier yang dipakai adalah:

| Tier | Gap scar ke tanggal hotspot | Kontribusi ke label |
|---|---:|---|
| Kuat | 0–3 hari | Positif |
| Sedang | 4–7 hari | Positif |
| Lemah | 8–14 hari | Tidak dihitung sebagai konfirmasi |
| Kandidat | >14 hari atau tidak ada match | Tidak dihitung sebagai konfirmasi |
| Incomplete | Coverage scar tidak lengkap | `NULL` |

Prinsip yang dipegang adalah **incomplete lebih penting daripada memaksakan 0/1**. Baris dengan label `NULL` tidak dipakai untuk training. Ini mencegah model belajar dari bulan yang sebenarnya tidak memiliki observasi MCD64A1.

### c. Membentuk label provinsi-hari

Setelah tier terbentuk, `src/features/province_daily.py` mengagregasi hotspot per provinsi dan tanggal. Jumlah konfirmasi dihitung sebagai:

```text
n_confirmed(d) = hotspot_kuat(d) + hotspot_sedang(d)
```

Label D–D+2 kemudian dibentuk dengan aturan:

```text
label_d0_d2(t) = 1     jika n_confirmed(t) + n_confirmed(t+1) + n_confirmed(t+2) > 0
                              dan coverage(t..t+2) lengkap
               = 0     jika total n_confirmed = 0
                              dan coverage(t..t+2) lengkap
               = NULL  jika coverage(t..t+2) tidak lengkap
```

Label pembanding juga dibuat untuk audit: `label_same_day` (hanya D), `label_d1_d3` (D+1..D+3), dan `label_status` (`positive`, `negative`, `incomplete`). Pada training, `src/training/province_model.py` memuat dataset lalu menjalankan:

```python
frame = frame[frame["label_complete"]].copy()
```

Dengan filter ini, hanya baris yang labelnya lengkap yang masuk ke train, validasi, dan test.

### d. Menyusun variabel dan fitur

Sumber data dan perannya:

| Sumber | Variabel yang diambil | Peran dalam model |
|---|---|---|
| Open-Meteo Weather | Suhu maksimum/minimum, kelembapan, hujan, kecepatan/arah angin, tekanan | Kondisi cuaca harian |
| Open-Meteo Air Quality | PM2.5, PM10, CO, US AQI | Tekanan polusi dan indikasi asap |
| NASA FIRMS (MODIS) | Jumlah hotspot, FRP, brightness, confidence, satelit, siang/malam, jam | Sinyal panas dan konteks hotspot |
| MCD64A1 | Scar piksel, luas scar, scar kumulatif, scar 30 hari, hari sejak scar | Bukti bekas terbakar dan label |
| MAGMA | Status gunung api | **Tidak dipakai di ML**; hanya untuk dashboard |

MAGMA tidak dimasukkan karena tidak tersedia data historis yang memadai dan parser live-nya tidak stabil. Ini penting agar model tidak mengklaim memakai sumber yang sebenarnya tidak dipakai.

Fitur dibentuk dari agregasi provinsi-hari, lalu ditambah riwayat:

- `hotspot_lag1`, `hotspot_lag3`, dan `frp_lag1` dari hari sebelumnya.
- `precip_3d`, `precip_7d`, dan `dry_days_7d` dari jendela 3 dan 7 hari.
- `scar_pixels`, `scar_area_km2`, `scar_pixels_cum`, `scar_area_km2_cum`, `scar_pixels_30d`, dan `days_since_scar`.
- `hour_sin` dan `hour_cos` untuk mengubah jam menjadi representasi siklik.
- `days_since_scar` memakai nilai 9999 jika tidak ada scar, bukan `NULL`, agar model tetap dapat memakai baris tersebut.

Daftar 34 fitur final yang benar-benar dipakai model lean adalah:

| Kelompok | Fitur | Jumlah |
|---|---|---:|
| Hotspot | `n_night`, `n_satellite`, `frp_mean`, `frp_max`, `frp_p95`, `brightness_mean`, `confidence_max`, `confidence_mean`, `hour_of_max_frp`, `hour_sin`, `hour_cos` | 11 |
| Scar | `scar_pixels`, `scar_area_km2`, `scar_pixels_cum`, `scar_area_km2_cum`, `scar_pixels_30d`, `days_since_scar` | 6 |
| Cuaca | `temp_max`, `temp_min`, `rh_mean`, `precip_sum`, `wind_speed_max`, `wind_direction_mean`, `pressure_mean` | 7 |
| Kualitas udara | `pm25_max`, `pm10_mean`, `co_mean`, `us_aqi_max` | 4 |
| Riwayat | `hotspot_lag1`, `hotspot_lag3`, `frp_lag1`, `precip_3d`, `precip_7d`, `dry_days_7d` | 6 |
| **Total** |  | **34** |

### e. Seleksi fitur, VIF, dan leakage guard

Penulis tidak memasukkan semua kandidat fitur. Prosedur yang dijalankan:

1. Kandidat fitur didefinisikan di `src/features/ml_province_day.py`.
2. VIF dihitung hanya pada data train sampai 31 Desember 2025.
3. Fitur dengan VIF di atas 10 dibuang, kecuali `hotspot_count` yang dilindungi pada tahap seleksi.
4. Daftar final dibekukan di `experiments/lgbm-province-d0d2.yaml` agar pipeline harian tidak mengubah skema secara diam-diam.
5. `province` diuji sebagai kandidat kategorikal, lalu dibuang pada model lean.
6. `hotspot_count` juga dibuang pada model lean karena berpotensi mendominasi dan mendekatkan model pada *nowcast* murni.

Bukti VIF tercatat di konfigurasi eksperimen. Beberapa fitur yang dibuang karena VIF tinggi adalah `pm10_max` (VIF 416,119), `pm25_mean` (51,349), `temp_mean` (34,888), `frp_sum` (16,925), `rh_min` (14,540), `brightness_max` (12,668), dan `active_cells` (10,283). Konfigurasi eksperimen berisi 35 fitur termasuk `hotspot_count`; setelah `hotspot_count` dan `province` dikeluarkan, model lean memakai 34 fitur numerik.

Leakage guard yang diterapkan:

- `label_same_day`, `label_d0_d2`, `label_d1_d3`, `label_status`, dan `label_complete` tidak boleh menjadi fitur.
- `hotspot_kuat`, `hotspot_sedang`, dan `n_confirmed` tidak boleh dipakai untuk memprediksi label D–D+2 karena merupakan komponen label.
- `tier`, `burn_date`, `gap_days`, dan `audit_*` tidak boleh masuk fitur.
- `hotspot_count` diuji melalui ablation; model final tidak memakainya.
- `province` diuji melalui ablation; model final tidak memakainya agar tidak sekadar menghafal provinsi.

Perintah pembentukan dataset dan fitur:

```powershell
python -m scripts.build_scar_province_daily
python -m scripts.build_province_daily --start 2023-01-01 --end 2026-11-30
python -m scripts.build_ml_province_day `
  --feature-config experiments/lgbm-province-d0d2.yaml
```

## 3.4.2 Pemilihan Algoritma dan Metode Pemodelan

### a. Kandidat algoritma dan baseline

Sebelum memilih LightGBM, penulis membandingkan beberapa baseline pada test out-of-time 2026 H2:

| Model | PR-AUC test 2026 H2 | Catatan |
|---|---:|---|
| Klimatologi provinsi-bulan | 0,6581 | Baseline naif berbasis musim |
| Hotspot-only (Logistic Regression) | 0,7914 | Hanya memakai `hotspot_count` |
| Logistic Regression fitur lengkap | 0,8873 | `C=10`, scaling, VIF |
| LightGBM fitur lengkap | 0,8996 | Model nonlinear |
| **LightGBM lean final (34 fitur)** | **0,9079** | Tanpa `province` dan `hotspot_count` |

Nilai baseline dan LightGBM fitur lengkap berasal dari run `20261204T014956Z`; model lean berasal dari artefak `models/lgbm_province_lean/lean-20261204`. Test window yang dipakai sama, yaitu 1 Juli–28 September 2026.

### b. Alasan memilih LightGBM

LightGBM dipilih dengan alasan yang dapat dipertanggungjawabkan:

1. **Cocok untuk data tabular** dengan campuran fitur kontinu, count, dan siklik.
2. **Menangkap interaksi non-linear** antara cuaca, hotspot, scar, dan riwayat kering tanpa rekayasa fitur yang sangat kompleks.
3. **Tidak membutuhkan scaling** sehingga preprocessing lebih sederhana dan risiko kebocoran dari proses scaling lebih kecil.
4. **Efisien** untuk sekitar 54 ribu baris dan 34 fitur; model akhirnya hanya sekitar 262 KB sehingga cocok dimuat oleh Function App.
5. **Deterministik** dengan `random_state=42`, `deterministic=true`, dan `force_col_wise=true`, sehingga hasil training dapat direproduksi.
6. **Mendukung early stopping dan regularisasi** untuk menahan overfitting pada data musiman.

Logistic Regression tetap dipakai sebagai baseline karena interpretable dan kuat pada hubungan linear. LightGBM tidak dipilih karena “model paling rumit”, tetapi karena memberi peningkatan PR-AUC yang konsisten dan masih dapat dioperasikan dengan biaya rendah.

### c. Hyperparameter dan regularisasi

Eksperimen tuning memakai grid 18 kombinasi:

| Parameter | Nilai yang diuji |
|---|---|
| `num_leaves` | 15, 31, 63 |
| `min_child_samples` | 20, 50 |
| `feature_fraction` | 0,6; 0,8; 1,0 |
| `learning_rate` | 0,03 |
| `n_estimators` | 2.000 + early stopping 50 |
| `lambda_l2` | 1,0 |
| `scale_pos_weight` | 1 |
| `random_state` | 42 |

Pemilihan hyperparameter dilakukan pada data validasi dengan metrik utama PR-AUC; jika seri, dipilih Brier yang lebih rendah. Konfigurasi terbaik untuk model final adalah `num_leaves=15`, `min_child_samples=20`, dan `feature_fraction=0,8`.

Penulis tidak memakai SMOTE. Ketidakseimbangan kelas ditangani dengan pemilihan metrik PR-AUC, kalibrasi probabilitas, dan ambang operasional berbasis top-k. `scale_pos_weight` dibiarkan 1 agar probabilitas tidak sengaja digeser sebelum kalibrasi.

### d. Kalibrasi dan ambang operasional

LightGBM menghasilkan skor, tetapi skor tersebut belum tentu terkalibrasi. Penulis membandingkan dua metode kalibrasi pada data validasi:

- **Isotonic regression**, yang fleksibel tetapi dapat terlalu menyesuaikan data validasi.
- **Platt scaling**, yang lebih sederhana dan stabil.

Metode dipilih berdasarkan Brier score pada validasi; isotonic dipakai jika tidak kalah lebih dari 0,002 dari Platt. Model final memakai **isotonic regression**. Kalibrasi hanya di-*fit* pada validasi, tidak pernah pada test.

Ambang keputusan tidak dipilih dari F1 global karena prevalensi berubah antar musim. Penulis memakai **top-k provinsi per hari**:

| Tingkat | Budget alert | Ambang minimum | Tujuan |
|---|---:|---:|---|
| Siaga | 5 provinsi/hari | 0,10 | Prioritas tindakan cepat |
| Waspada | 10 provinsi/hari | 0,05 | Watchlist yang lebih luas |

Pendekatan top-k dipilih karena lebih stabil ketika prevalensi test berubah. Ambang probabilitas tetap disimpan sebagai pengaman agar provinsi dengan probabilitas sangat rendah tidak masuk hanya karena kuota top-k.

### e. Ablation dan pemilihan model lean

Ablation dijalankan untuk memeriksa leakage dan kontribusi fitur:

| Uji | PR-AUC test | Interpretasi |
|---|---:|---|
| Model lengkap | 0,8996 | Acuan awal |
| Tanpa `hotspot_count` | 0,9164 | Tidak terjadi penurunan; fitur ini tidak wajib |
| Tanpa `province` | 0,9216 | Tidak terjadi penurunan; ada indikasi memorisasi wilayah |
| Tanpa scar | 0,8433 | Scar MCD64A1 memberi kontribusi nyata |
| `F_early` (fitur sampai D-1) | 0,9019 | Tidak ada lompatan mencurigakan akibat informasi hari D |

Hasil ini tidak dipakai untuk memilih angka test tertinggi. Model final tetap dibuat **lean**: tanpa `province` dan tanpa `hotspot_count`. Keputusan ini diambil agar model tidak bergantung pada identitas provinsi dan tidak terlalu bergantung pada sinyal hotspot hari D, sekaligus mempertahankan scar yang terbukti berkontribusi. Bukti keputusan tercatat di `metadata.json`:

```json
{
  "model": "lightgbm-lean",
  "excluded_features": ["hotspot_count", "province"],
  "calibration": "isotonic"
}
```

## 3.4.3 Pelatihan dan Validasi Model

### a. Lingkungan dan data training

Training awal dijalankan secara lokal untuk menekan biaya komputasi, lalu retraining dijalankan di Azure ML. Lingkungan utama:

| Komponen | Nilai |
|---|---|
| Python | 3.12 |
| LightGBM | 4.x |
| scikit-learn | 1.x |
| pandas/NumPy | 2.x |
| Dataset | `data/processed/gold_v2/ml_province_day/ml_province_day.parquet` |
| Konfigurasi | `experiments/lgbm-province-d0d2.yaml` |
| Artefak model | `models/lgbm_province_lean/lean-20261204/` |
| Metrik | `metrics.json`, `metadata.json`, `thresholds.json` |

Data yang dipakai adalah snapshot Gold v2. Pada 6 Desember 2026, job fitur menghasilkan 54.568 baris, 35 kolom fitur, dan validasi 15/15. Angka ini lebih baru daripada snapshot model 4 Desember 2026; karena itu dokumen memisahkan “data terbaru” dari “metrik model yang sedang aktif”.

### b. Split temporal dan purge

Split tidak dilakukan secara acak. Data diurutkan berdasarkan provinsi dan tanggal, lalu dibagi secara kronologis:

| Split | Baris | Positif | Rentang | Perlakuan |
|---|---:|---:|---|---|
| Train | 32.171 | 1.134 | 2023-01-01 .. 2025-12-29 | Model belajar |
| Validasi | 6.802 | 162 | 2026-01-01 .. 2026-06-28 | Tuning, early stopping, kalibrasi |
| Test | 3.154 | 1.121 | 2026-07-01 .. 2026-09-28 | Dievaluasi satu kali |

`PURGE_DAYS = 2` diterapkan di akhir train dan validasi karena label memakai jendela D–D+2. Tanpa purge, baris terakhir train dapat memiliki label yang tumpang tindih dengan awal validasi. Test tidak diberi purge di akhir karena test adalah window terakhir yang sudah dibekukan.

Data dengan `label_complete = False` dibuang sebelum split. Ini menjelaskan mengapa jumlah baris train tidak selalu kelipatan 38: ada provinsi-hari yang labelnya tidak lengkap karena coverage MCD64A1.

### c. Prosedur training

Langkah implementasi yang dijalankan:

1. Muat `ml_province_day.parquet`, normalisasi `date`, filter `label_complete`, lalu urutkan `province, date`.
2. Bagi data menjadi train, validasi, dan test dengan fungsi `temporal_split`.
3. Fit preprocessor pada train saja. Untuk LightGBM, imputasi median dipakai; tidak ada scaling. `province` tidak dipakai pada model lean.
4. Jalankan grid tuning 18 kombinasi pada train dan validasi. Setiap model memakai early stopping 50 ronde.
5. Pilih kombinasi dengan PR-AUC validasi terbaik; tie-break Brier.
6. Latih model final dengan parameter terbaik, lalu hitung probabilitas validasi dan test.
7. Fit kalibrasi isotonic pada validasi, terapkan ke validasi dan test.
8. Tentukan ambang top-k dari validasi, lalu bekukan untuk test dan serving.
9. Simpan model, preprocessor, kalibrasi, daftar fitur, ambang, metadata, metrik, importance, dan prediksi test.

Perintah lokal yang mereproduksi eksperimen:

```powershell
python -m scripts.train_province_model `
  --dataset data/processed/gold_v2/ml_province_day/ml_province_day.parquet `
  --config experiments/lgbm-province-d0d2.yaml `
  --model-dir models/lgbm_province `
  --artifact-dir artifacts/phase3

python -m scripts.evaluate_lean_province `
  --dataset data/processed/gold_v2/ml_province_day/ml_province_day.parquet `
  --config experiments/lgbm-province-d0d2.yaml `
  --output artifacts/phase3/lean
```

Perintah pertama menghasilkan tuning, baseline, ablation, dan metrik model lengkap. Perintah kedua melatih model lean 34 fitur dan menulis `metrics.json`, `predictions_test.parquet`, `model.pkl`, `preprocessor.pkl`, `calibration.pkl`, `feature_list.json`, `thresholds.json`, dan `metadata.json` ke `artifacts/phase3/lean`.

### d. Evaluasi performa

Metrik utama adalah PR-AUC karena kelas positif tidak seimbang. Metrik pendukung adalah ROC-AUC, Brier, log loss, ECE, lift, top-k, dan evaluasi per pulau.

**Tabel 3.9 Metrik model lean final**

| Metrik | Validasi | Test |
|---|---:|---:|
| Baris | 6.802 | 3.154 |
| Positif | 162 (2,38%) | 1.121 (35,54%) |
| PR-AUC | 0,6545 | **0,9079** |
| ROC-AUC | 0,9705 | **0,9474** |
| Brier | 0,0123 | 0,0847 |
| Log loss | 0,0457 | 0,3161 |
| ECE | 0,0000 | 0,0271 |
| Lift | — | **2,55×** |

**Tabel 3.10 Metrik operasional test**

| Metrik | Nilai |
|---|---:|
| Top-5 precision | 0,8819 |
| Top-5 recall | 0,3265 |
| Top-10 precision | 0,7843 |
| Top-10 recall | 0,5807 |
| Bootstrap PR-AUC 95% | 0,8895–0,9226 |

**Tabel 3.11 PR-AUC per pulau pada test**

| Pulau | PR-AUC | ROC-AUC |
|---|---:|---:|
| Kalimantan | 0,9846 | 0,9679 |
| Maluku | 0,9649 | 0,9400 |
| Sumatra | 0,9118 | 0,9616 |
| Papua | 0,8873 | 0,9238 |
| Bali-Nusa | 0,7860 | 0,8977 |
| Sulawesi | 0,7412 | 0,8954 |
| Jawa | 0,7407 | 0,9377 |

Cara membaca hasil ini penting. Prevalensi validasi hanya 2,38%, sedangkan test 35,54%. PR-AUC test yang tinggi tidak boleh langsung dibandingkan dengan PR-AUC validasi tanpa memperhatikan prevalensi. Karena itu, penulis memakai **lift 2,55×** dan **top-k** sebagai klaim operasional, bukan hanya PR-AUC mentah. Evaluasi per pulau juga menunjukkan bahwa performa tidak seragam: Kalimantan dan Maluku sangat tinggi, sedangkan Jawa dan Sulawesi lebih rendah.

### e. Artefak dan reproduksibilitas

Setiap run menghasilkan artefak yang lengkap:

```text
models/lgbm_province_lean/lean-20261204/
  model.pkl
  preprocessor.pkl
  calibration.pkl
  feature_list.json
  thresholds.json
  metadata.json
  metrics.json
  predictions_test.parquet
```

`feature_list.json` mencatat 34 fitur dan `categorical: []`. `thresholds.json` mencatat top-5/top-10 dan ambang minimum 0,10/0,05. `metadata.json` mencatat sumber data, konfigurasi, metode kalibrasi, dan fitur yang dikecualikan. Dengan artefak ini, model dapat dimuat ulang tanpa mengulang training dan hasil test dapat diaudit.

## 3.4.4 Mekanisme Retraining dan Pengelolaan Model

### a. Desain retraining di Azure ML

Retraining produksi tidak memakai notebook manual. Implementasinya adalah command job Azure ML:

- Entrypoint: `src/pipelines/retrain_lean.py`.
- Definisi job: `azure/pipelines/train_job.yml`.
- Pipeline: `azure/pipelines/retrain_pipeline.yml`.
- Backtest rolling-origin: `azure/pipelines/backtest_job.yml`.
- Compute: `georisk-cluster` (`Standard_DS3_v2`, min 0/max 1).
- Environment: `georisk-training-env`.
- Data input: data asset `ml-province-day-local:<version>`.

Retraining memakai parameter yang sama dengan model final: 34 fitur, `num_leaves=15`, `min_child_samples=20`, `feature_fraction=0.8`, `learning_rate=0.03`, `n_estimators=2000`, early stopping 50, `lambda_l2=1.0`, `random_state=42`. Tidak ada tuning ulang pada test. Pada jalur produksi harian, data version dikirim eksplisit, bukan `@latest`, agar model yang dihasilkan dapat dilacak ke snapshot data tertentu.

Metadata data yang dicatat saat retraining:

```text
DATA_VERSION
DATA_LATEST_DATE
DATA_LABEL_COMPLETE_DATE
DATA_ROW_COUNT
DATA_SHA256
DATA_CONFIG_SHA256
DATA_FEATURE_COUNT
```

Metadata ini masuk ke `metadata.json` dan `metrics.json`, lalu dipakai oleh promotion gate untuk menolak retrain yang memakai data sama.

### b. Orkestrasi harian dan freshness gate

Jalur produksi adalah workflow harian `.github/workflows/ml-pipeline.yml` dengan cron `0 5 * * *` UTC atau 12.00 WIB. Urutannya:

```text
12.00 WIB
  ├─ ingest data eksternal ke Bronze (Azure ML job)
  ├─ transformasi Bronze → Silver → Gold (Synapse)
  ├─ rebuild Gold v2 + publish _serving (Azure ML job)
  ├─ freshness gate (15 pemeriksaan)
  │    ├─ lolos  → data asset versi eksplisit → retrain → promotion gate → verify
  │    └─ gagal  → retrain dilewati; fitur dan serving tetap diperbarui
  └─ verifikasi /api/health dan /api/risk/latest
```

Jadwal 12.00 WIB dipilih karena FIRMS NRT untuk tanggal berjalan baru tersedia sekitar pukul 10.00 WIB. Jadwal lama 05.30 WIB pernah gagal di ingest karena data FIRMS belum tersedia.

Freshness gate memeriksa 15 hal:

| No | Pemeriksaan | Ambang/perilaku |
|---:|---|---|
| 1 | Validasi dataset | Harus `passed = true` |
| 2 | Jumlah baris | Harus > 0 |
| 3 | `label_complete_rate` | Minimal 0,75 |
| 4 | `latest_date` | Harus ada |
| 5 | `requested_end_reached` | Selisih maksimal 2 hari |
| 6 | Kesegaran weather | Maksimal 2 hari |
| 7 | Kesegaran air quality | Maksimal 2 hari |
| 8 | Kesegaran FIRMS | Maksimal 3 hari |
| 9 | Scar tersedia | Harus ada |
| 10 | Fitur baru | `latest_date` harus lebih baru dari state |
| 11 | Stabilitas jumlah baris | Minimal 90% dari state sebelumnya |
| 12 | Hash data baru | Harus berbeda dari state sebelumnya |
| 13 | Label baru | Harus lebih baru dari label champion |
| 14 | Skema fitur stabil | Jumlah fitur harus sama |
| 15 | Konfigurasi fitur stabil | Hash konfigurasi harus sama |

Jika gate gagal, workflow **tidak** memaksa retraining. Workflow menulis warning dan melewati retrain; fitur serta serving tetap diperbarui. Ini penting karena label MCD64A1 memiliki latensi. Kegagalan `new_labels` adalah kondisi normal ketika belum ada label baru; bukan alasan untuk melatih ulang model dengan data yang sama.

Bukti implementasi 6 Desember 2026: job fitur `20261206T0820Z-6b-manual` menghasilkan 54.568 baris dan validasi 15/15. Gate hanya gagal pada `new_labels` karena label terakhir masih 21 September 2026. Retrain dilewati, tetapi data fitur dan serving tetap diperbarui.

### c. Promotion gate dan pengelolaan champion

Setelah retraining selesai, kandidat tidak langsung menggantikan model produksi. `src/pipelines/promote.py` membandingkan kandidat dengan champion:

| Syarat | Ambang |
|---|---|
| PR-AUC kandidat | ≥ PR-AUC champion − 0,005 |
| Brier kandidat | ≤ Brier champion + 0,005 |
| PR-AUC minimum | ≥ 0,5 |
| Data berubah | SHA-256 data kandidat ≠ SHA-256 data champion |
| Champion belum ada | Kandidat pertama boleh dipromosikan |

Jika lolos, semua artefak diunggah ke `models/province-d0d2/<run_id>/`, lalu:

- `current.json` diubah ke run baru; ini pointer yang dibaca Function App.
- `champion.json` menyimpan metrik dan keputusan promosi.
- `state.json` menyimpan versi data, tanggal terbaru, tanggal label, jumlah baris, hash data, hash konfigurasi, jumlah fitur, dan metrik test.

Jika ditolak, `candidate.json` ditulis sebagai catatan, tetapi `current.json` dan `champion.json` tidak berubah. Dengan cara ini, retraining dapat berjalan setiap hari tanpa risiko menurunkan kualitas model produksi.

### d. Bukti tiga siklus retraining (rolling-origin)

Penulis menjalankan tiga siklus retraining dengan cut-off berbeda di Azure ML. Hyperparameter dan daftar fitur dibekukan; tidak ada tuning pada test.

**Tabel 3.12 Tiga siklus retraining**

| Fold | Training sampai | Validasi | Test out-of-time | PR-AUC | ROC-AUC | Brier | Lift | Top-10 recall |
|---|---|---|---:|---:|---:|---:|---:|---:|
| F1 | 2023-12-31 | 2024 H1 | 2024 H2 | 0,5644 | 0,9338 | 0,0571 | 5,63× | 0,9043 |
| F2 | 2025-06-30 | 2025 H2 | 2026 Q1 | 0,6618 | 0,9585 | 0,0179 | 19,35× | 0,9658 |
| F3 | 2025-12-31 | 2026 H1 | 2026 H2 | **0,9079** | **0,9474** | 0,0847 | 2,55× | 0,5807 |

Catatan penting:

- Fold 1 dan Fold 2 tidak dipromosikan; keduanya adalah bukti retraining, bukan model produksi.
- Fold 3 adalah model final yang dipakai pada pointer `models/province-d0d2/current.json`.
- Prevalensi test berbeda jauh (10,03%, 3,42%, 35,54%), sehingga PR-AUC mentah tidak boleh dibandingkan langsung.
- Fold 2 memiliki lift sangat tinggi karena prevalensi test rendah; ini bukan berarti model dua kali lebih baik dari Fold 1.
- Top-10 recall Fold 1 dan Fold 2 tinggi (0,90–0,97), sedangkan Fold 3 memiliki precision tinggi karena banyaknya positif.

Job Azure ML yang menjadi bukti antara lain `musing_truck_n5m884g254` (Fold 1), `strong_kettle_161mtkjq4z` (Fold 2), dan `zen_answer_9l5c9jsz7n` (Fold 3). Ringkasan metrik juga disimpan di `artifacts/retrain_backtest/summary.json` dan `summary.csv`.

### e. Serving, rollback, dan batas pengelolaan model

Model produksi disajikan oleh Function App `georisk-province-func` (Linux Consumption, Python 3.12). Function App:

1. Membaca pointer `models/province-d0d2/current.json` dari Blob.
2. Memuat `model.pkl`, `preprocessor.pkl`, `calibration.pkl`, dan `thresholds.json`.
3. Memeriksa pointer setiap 300 detik dan memuat ulang model jika `run_id` berubah.
4. Memakai `MODEL_PATH` sebagai fallback jika pointer tidak tersedia.

Rollback dilakukan dengan mengubah `current.json` ke run sebelumnya. Function App akan memuat ulang dalam waktu ≤300 detik atau setelah restart paksa. Model lama harus tetap disimpan; fitur model lama tidak boleh dicampur dengan model baru.

Pengelolaan model yang sudah diterapkan:

| Artefak | Fungsi |
|---|---|
| `models/province-d0d2/<run_id>/` | Model, preprocessor, kalibrasi, fitur, ambang, metadata, metrik |
| `current.json` | Pointer model yang dipakai serving |
| `champion.json` | Metrik dan keputusan champion |
| `state.json` | State data untuk freshness gate |
| `candidate.json` | Catatan kandidat yang ditolak |
| `models/backup-*` | Backup artefak model |
| `ml-province-day-local:<version>` | Data asset versi eksplisit untuk retraining |

Yang belum diterapkan dan perlu ditulis sebagai limitasi:

- Azure ML Model Registry belum dipakai; artefak resmi disimpan di Blob dan dilacak lewat `metadata.json`/`metrics.json`.
- Monitoring drift fitur dan performa retrospektif belum menjadi job otomatis.
- Approval manual sebelum promosi belum ada; promosi masih otomatis setelah gate lolos.
- Schedule bulanan `georisk-retrain-monthly` sudah didefinisikan, tetapi jalur produksi yang aktif adalah workflow harian bergate; schedule bulanan tidak dijadikan jalur utama.
- Label MCD64A1 memiliki latensi dan beberapa bulan kosong, sehingga retrain dapat dilewati sampai label baru tersedia.

### f. Ringkasan implementasi

Secara ringkas, pekerjaan pada subbab 3.4 dilakukan dengan urutan berikut:

1. Menetapkan target `label_d0_d2` dari hotspot kuat/sedang D–D+2 yang dikonfirmasi MCD64A1.
2. Membangun `province_daily` dan `ml_province_day` dengan grain provinsi-hari, aturan coverage, dan label `NULL` untuk data tidak lengkap.
3. Menyusun 34 fitur final dari hotspot, scar, cuaca, kualitas udara, dan riwayat; membuang `province` dan `hotspot_count` pada model lean.
4. Melatih LightGBM dengan split temporal, purge 2 hari, tuning 18 kombinasi, early stopping, dan kalibrasi isotonic.
5. Mengevaluasi model pada test 2026 H2 dengan PR-AUC, ROC-AUC, Brier, lift, top-k, dan evaluasi per pulau.
6. Menjalankan retraining di Azure ML dengan data version eksplisit dan parameter yang dibekukan.
7. Menjaga kualitas dengan freshness gate 15 pemeriksaan dan promotion gate non-inferiority.
8. Menyajikan model melalui pointer `current.json`, Function App, dan mekanisme rollback.

Dengan urutan ini, pengembangan model tidak berhenti pada “model yang akurat di notebook”, tetapi menjadi artefak yang dapat dilatih ulang, dievaluasi, dipromosikan, dan dioperasikan secara terukur.
