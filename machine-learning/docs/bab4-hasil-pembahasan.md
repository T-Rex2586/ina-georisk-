# BAB 4 — HASIL DAN PEMBAHASAN

Bab ini menyajikan hasil pengembangan sistem *hybrid machine learning* untuk prediksi
risiko kebakaran lahan (karhutla) per provinsi, mulai dari pembentukan dataset,
pelatihan model LightGBM, evaluasi performa, hingga analisis prediksi risiko.

Seluruh hasil pada bab ini berasal dari eksperimen yang benar-benar dijalankan pada
repository `machine-learning-georisk`, dengan data 2023-01-01 sampai 2026-11-30.

---

## 4.1 Hasil Pengembangan dan Evaluasi Hybrid Model Machine Learning

### 4.1.1 Arsitektur yang diimplementasikan

Sistem dibangun dengan pendekatan *hybrid*: pengolahan data dan pelatihan model
dilakukan pada komputer lokal, sedangkan penyimpanan, penyajian model, dan
(retraining berikutnya) dilakukan di Microsoft Azure.

| Fase | Lingkungan | Implementasi | Status |
|---|---|---|---|
| A | Lokal | backfill data, silver, gold, training LightGBM, evaluasi | selesai |
| B | Azure | penyimpanan data & model, Function App sebagai REST API | selesai |
| C | Azure | retraining otomatis (Azure ML Pipeline + trigger) | belum |

Alasan pemilihan arsitektur: biaya komputasi training di Azure dapat ditekan menjadi
nol, sementara Azure tetap dipakai untuk penyimpanan dan penyajian yang dapat diakses
web dashboard.

### 4.1.2 Lingkungan pengembangan

| Komponen | Versi / nilai |
|---|---|
| Python | 3.12.6 |
| LightGBM | 4.7.0 |
| scikit-learn | 1.9.1 |
| pandas | 2.3.3 |
| NumPy | 2.5.5 |
| MLflow | 3.18.0 |
| Penyimpanan lokal | 343,9 MB (bronze), 41,1 MB (silver), 4,8 MB (gold) |
| Penyimpanan Azure | container `georisk-ml`, 389,9 MB data + 1,7 MB model |

### 4.1.3 Alur data

```
Open-Meteo Air Quality ─┐
Open-Meteo Weather     ─┼─► bronze (CSV mentah, 2.862.586 baris)
NASA FIRMS (MODIS)     ─┤        │
MCD64A1 (STAC)         ─┘        ▼
                              silver (Parquet per jam)
                                   ▼
                              gold/ml_georisk_features (54.340 baris × 34 kolom)
                                   ▼
                              training LightGBM (lokal)
                                   ▼
                              Function App /api/* (Azure)
```

Konsistensi dijamin karena transformasi bronze → silver → gold memakai satu
implementasi Python (`src/features/silver.py`, `src/features/gold.py`) yang sama
untuk eksperimen lokal dan (nanti) retraining di Azure.

---

## 4.2 Hasil Pembentukan Dataset dan Distribusi Target

### 4.2.1 Sumber data dan volume

| Sumber | Variabel | Baris |
|---|---|---|
| Open-Meteo Air Quality | PM2.5, PM10, CO, NO2, SO2, O3, AQI | 1.304.160 |
| Open-Meteo Weather | suhu, kelembapan, hujan, angin, tekanan | 1.304.160 |
| NASA FIRMS (MODIS) | titik panas, FRP, brightness | 253.597 |
| MCD64A1 (STAC) | metadata tile bekas terbakar | 669 |
| **Total** | | **2.862.586** |

Sebaran per tahun:

| Tahun | Hari | Air quality/weather | FIRMS | Scar |
|---|---|---|---|---|
| 2023 | 365 | 332.880 | 57.000 | 187 |
| 2024 | 366 | 333.792 | 27.156 | 198 |
| 2025 | 365 | 332.880 | 20.027 | 131 |
| 2026 | 334 | 304.608 | 149.484 | 153 |

Catatan: lonjakan FIRMS 2026 disebabkan peralihan produk MODIS_SP ke MODIS_NRT
pada September 2026, yang memiliki sensitivitas deteksi lebih tinggi.

### 4.2.2 Pembentukan silver dan gold

| Lapisan | Hasil |
|---|---|
| Silver | Parquet per jam, 4 sumber, partisi tahun/bulan, 41,1 MB |
| Gold | `ml_georisk_features`, **54.340 baris**, 34 kolom, 4,8 MB |

Gold memiliki grain `(location, date)`: satu baris mewakili satu provinsi pada satu
hari. Terdapat 38 provinsi × 1.430 hari = 54.340 baris.

Validasi dataset:

| Pemeriksaan | Hasil |
|---|---|
| Kelengkapan 34 kolom | lulus |
| Jumlah baris | 54.340 |
| Duplikat `(location, date)` | 0 |
| Null pada fitur | 0 |
| Integritas target D+1 | lulus |
| Kesinambungan tanggal | 0 lompatan |
| Target kosong | 38 (hari terakhir per provinsi) |

### 4.2.3 Distribusi target

Target `target_fire_risk_next_day` bernilai 1 apabila pada hari berikutnya terdapat
minimal satu hotspot dalam radius 50 km dari titik provinsi.

| Tahun | Baris berlabel | Positif | Proporsi |
|---|---|---|---|
| 2023 | 13.870 | 1.910 | 13,77% |
| 2024 | 13.908 | 1.217 | 8,75% |
| 2025 | 13.870 | 834 | 6,01% |
| 2026 | 12.654 | 2.022 | 15,98% |
| **Total** | **54.302** | **5.983** | **11,02%** |

Distribusi bulanan (seluruh tahun) menunjukkan pola musiman yang jelas:

| Bulan | Positif | Proporsi |
|---|---|---|
| Januari | 184 | 3,90% |
| Februari | 181 | 4,22% |
| Maret | 296 | 6,28% |
| April | 299 | 6,56% |
| Mei | 322 | 6,83% |
| Juni | 360 | 7,89% |
| Juli | 675 | 14,33% |
| Agustus | 980 | 20,80% |
| September | 1.096 | **24,04%** |
| Oktober | 974 | 20,67% |
| November | 438 | 9,69% |
| Desember | 178 | 5,04% |

Puncak risiko terjadi pada Agustus–Oktober, sesuai musim kemarau di Indonesia.

Sebaran antarprovinsi sangat tidak merata:

| Provinsi | Positif | Proporsi |
|---|---|---|
| Sulawesi Tenggara | 622 | 43,53% |
| Maluku Utara | 349 | 24,42% |
| DI Yogyakarta | 318 | 22,25% |
| Papua Selatan | 284 | 19,87% |
| Jawa Barat | 267 | 18,68% |
| Kalimantan Selatan | 266 | 18,61% |

Provinsi dengan kejadian paling jarang:

| Provinsi | Positif | Proporsi |
|---|---|---|
| Bali | 12 | 0,84% |
| Sumatera Barat | 28 | 1,96% |
| Papua Barat | 29 | 2,03% |
| Sulawesi Tengah | 35 | 2,45% |
| Kepulauan Riau | 41 | 2,87% |

### 4.2.4 Ketidakseimbangan kelas

Dengan 11,02% positif, dataset tergolong tidak seimbang. Konsekuensinya:

1. Akurasi tidak layak dijadikan metrik utama (model "selalu aman" sudah 89% akurat).
2. Metrik utama yang dipakai adalah **PR-AUC**, dilengkapi ROC-AUC dan F1.
3. Ambang keputusan tidak boleh 0,5; harus ditentukan dari data validasi.

---

## 4.3 Hasil Pelatihan Model LightGBM

### 4.3.1 Pembagian data

Pembagian dilakukan berdasarkan waktu (bukan acak) untuk mencegah kebocoran.

| Split | Baris | Positif | Rentang |
|---|---|---|---|
| Train | 34.618 | 3.399 (9,82%) | 2023-01-01 .. 2025-06-29 |
| Validasi | 6.954 | 559 (8,04%) | 2025-07-01 .. 2025-12-30 |
| Test | 12.654 | 2.022 (15,98%) | 2026-01-01 .. 2026-11-29 |

*Purge* satu hari diterapkan di akhir train dan validasi karena target menggunakan
data hari berikutnya. Total 76 baris dibuang pada batas split, dan 38 baris hari
terakhir tanpa target tidak dipakai.

### 4.3.2 Fitur yang digunakan

Model menggunakan **27 fitur**: 26 numerik dan satu kategorikal.

| Kelompok | Fitur |
|---|---|
| Cuaca | `temp_mean`, `temp_max`, `humidity_mean`, `humidity_min`, `precip_sum`, `wind_speed_mean`, `wind_speed_max`, `wind_direction_mean`, `pressure_mean` |
| Kualitas udara | `pm2_5_mean`, `pm2_5_max`, `pm10_mean`, `co_mean`, `us_aqi_max` |
| Hotspot | `hotspot_count_50km`, `frp_sum_50km`, `brightness_max_50km`, `hotspot_lag_1d`, `hotspot_lag_3d`, `frp_lag_1d` |
| Kekeringan | `is_dry_day`, `dry_days_3d`, `pm2_5_3d_avg`, `has_hotspot_today` |
| Burned scar | `mcd_burned_scar_tiles_count` |
| Waktu | `day_of_year` |
| Wilayah | `province` |

Kolom yang dibuang: `date`, `location`, `mcd_latest_tile_date`, dan dua kolom target.

### 4.3.3 Praproses

- Imputasi median, di-*fit* hanya pada data train.
- `province` diubah menjadi kode ordinal; kategori baru dipetakan ke 0.
- Tanpa penskalaan untuk LightGBM (hanya baseline Logistic Regression yang diskalakan).

### 4.3.4 Penyetelan hyperparameter

Pencarian dilakukan pada data validasi dengan metrik PR-AUC (seri diputus Brier).
Grid: `num_leaves` {15, 31, 63} × `min_child_samples` {20, 50} ×
`feature_fraction` {0,6; 0,8; 1,0} = 18 kombinasi.

Konfigurasi terbaik:

| Parameter | Nilai |
|---|---|
| `num_leaves` | 31 |
| `min_child_samples` | 20 |
| `feature_fraction` | 0,8 |
| `learning_rate` | 0,03 |
| `n_estimators` | 2.000 (early stopping) |
| Iterasi terbaik | 191 |
| `lambda_l2` | 1,0 |
| `random_state` | 42 |

### 4.3.5 Pelatihan akhir

Model dilatih pada data train dengan *early stopping* 50 ronde pada validasi,
kemudian dievaluasi satu kali pada data test. Ambang keputusan ditentukan dari
validasi (maksimum F1) sebesar **0,2362**, lalu dibekukan untuk test dan serving.

---

## 4.4 Hasil Evaluasi Performa Model

### 4.4.1 Perbandingan dengan baseline

| Model | PR-AUC test |
|---|---|
| Dummy (prior) | 0,1598 |
| Hotspot-only (`hotspot_count_50km`) | 0,4193 |
| Logistic Regression (27 fitur) | 0,5878 |
| **LightGBM (27 fitur)** | **0,6353** |

LightGBM mengungguli seluruh baseline. Namun margin terhadap Logistic Regression
hanya +0,047, yang menunjukkan sebagian besar sinyal sudah tertangkap hubungan
linear; LightGBM menambah nilai melalui interaksi dan pola musiman.

### 4.4.2 Metrik pada validasi dan test

| Metrik | Validasi | Test |
|---|---|---|
| PR-AUC | 0,3419 | **0,6353** |
| ROC-AUC | 0,8268 | **0,8703** |
| Brier | 0,0640 | 0,0893 |
| Log loss | 0,2277 | 0,2962 |

PR-AUC validasi lebih rendah daripada test karena prevalensi berbeda (8,04% vs
15,98%). PR-AUC sangat dipengaruhi prevalensi, sehingga perbandingan hanya sah
dalam split yang sama. ROC-AUC lebih stabil (0,827 vs 0,870).

### 4.4.3 Confusion matrix dan ambang

Pada ambang 0,2362 (data test):

| | Prediksi berisiko | Prediksi aman |
|---|---|---|
| **Aktual berisiko** | 1.300 (TP) | 722 (FN) |
| **Aktual aman** | 1.135 (FP) | 9.497 (TN) |

| Metrik | Nilai |
|---|---|
| Precision | 0,534 |
| Recall | 0,643 |
| F1 | 0,583 |
| Precision@100 | 0,94 |

Interpretasi: dari 100 peringatan yang dikeluarkan, sekitar 53 benar; dari 100
kejadian nyata, sekitar 64 berhasil ditangkap.

### 4.4.4 Kalibrasi

| Rata-rata prediksi | Frekuensi aktual |
|---|---|
| 0,040 | 0,036 |
| 0,138 | 0,156 |
| 0,331 | 0,413 |
| 0,619 | 0,633 |
| 0,901 | 0,929 |

Model cenderung sedikit *under-confident* pada probabilitas tinggi, bukan
*over-confident*. Ini aman untuk dipakai sebagai skor risiko.

### 4.4.5 Evaluasi per produk FIRMS

| Periode | PR-AUC | ROC-AUC | Proporsi positif |
|---|---|---|---|
| Jan–Agu 2026 (MODIS_SP) | 0,542 | 0,855 | 13% |
| Sep–Nov 2026 (MODIS_NRT) | 0,730 | 0,862 | 36% |

Perbedaan terutama disebabkan sensitivitas produk deteksi, bukan perubahan
kemampuan model.

### 4.4.6 Evaluasi per bulan (test 2026)

| Bulan | Positif | PR-AUC |
|---|---|---|
| Januari | 48 | 0,308 |
| Februari | 43 | 0,161 |
| Maret | 97 | 0,292 |
| April | 76 | 0,408 |
| Mei | 67 | 0,192 |
| Juni | 102 | 0,294 |
| Juli | 236 | 0,535 |
| Agustus | 421 | 0,745 |
| September | 443 | 0,765 |
| Oktober | 347 | 0,732 |
| November | 142 | 0,579 |

Kinerja terbaik pada Agustus–Oktober karena banyak contoh positif; terendah pada
Februari karena hanya 43 positif.

### 4.4.7 Ablation `province`

| Metrik | Model penuh | Tanpa `province` |
|---|---|---|
| PR-AUC test | 0,6353 | 0,6135 |
| ROC-AUC test | 0,8703 | 0,8523 |
| F1 test | 0,5834 | 0,5594 |
| Precision@100 | 0,9400 | 0,8800 |

Penurunan PR-AUC sebesar 0,022 menunjukkan **sebagian memorisasi provinsi**:
model tidak sepenuhnya bergantung pada identitas wilayah, tetapi `province` tetap
memberi informasi (kemungkinan sebagai proksi iklim/geografi).

### 4.4.8 Kontribusi fitur

| Peringkat | Fitur | Gain |
|---|---|---|
| 1 | `province` | 26.908 |
| 2 | `frp_lag_1d` | 20.907 |
| 3 | `day_of_year` | 9.606 |
| 4 | `precip_sum` | 8.679 |
| 5 | `humidity_min` | 8.047 |
| 6 | `hotspot_lag_1d` | 5.939 |
| 7 | `wind_direction_mean` | 3.527 |
| 8 | `pressure_mean` | 3.319 |
| 9 | `humidity_mean` | 3.308 |
| 10 | `temp_max` | 3.115 |

Fitur persistensi (`frp_lag_1d`, `hotspot_lag_1d`) dan musim (`day_of_year`) sangat
menentukan, sesuai sifat kebakaran yang berulang di lokasi yang sama.

---

## 4.5 Analisis Prediksi Risiko Karhutla

### 4.5.1 Interpretasi keluaran model

Model menghasilkan probabilitas 0–1 untuk kejadian "besok ada hotspot ≤50 km".
Keputusan biner diambil dengan ambang 0,2362.

Contoh keluaran endpoint:

```json
{"predictions": [{"risk_probability": 0.2998, "risk_flag": 1}],
 "threshold": 0.2362, "count": 1}
```

Artinya: peluang 29,98% provinsi tersebut memiliki hotspot besok, sehingga
dikategorikan berisiko.

### 4.5.2 Prediksi operasional terbaru

Pada data terakhir (2026-11-30), sistem menilai 38 provinsi dan menandai 3 provinsi
berisiko:

| Provinsi | Probabilitas | Status |
|---|---|---|
| Papua Selatan | 0,611 | Berisiko |
| Sulawesi Tenggara | 0,602 | Berisiko |
| Kalimantan Timur | 0,252 | Berisiko |
| Kalimantan Selatan | 0,202 | Aman |
| Maluku Utara | 0,178 | Aman |

Provinsi dengan risiko terendah, misalnya Bali, berada di kisaran 0,01.

### 4.5.3 Pola musiman dan wilayah

1. Risiko meningkat tajam mulai Juli dan memuncak September (24,04% positif).
2. Provinsi di Kalimantan, Sumatera bagian tengah, Sulawesi Tenggara, dan Papua
   selatan konsisten berisiko lebih tinggi.
3. Provinsi dengan curah hujan tinggi dan sedikit hotspot historis (Bali,
   Sumatera Barat) hampir selalu diprediksi aman — model kekurangan contoh positif.

### 4.5.4 Implikasi operasional

- Model dapat dipakai sebagai **skrining awal** untuk memprioritaskan patroli,
  bukan sebagai kepastian kejadian.
- Dengan recall 64%, sekitar sepertiga kejadian masih terlewat; ambang dapat
  diturunkan bila biaya kejadian terlewat lebih besar daripada biaya patroli.
- Precision@100 = 0,94 menunjukkan 100 provinsi-hari teratas memang sangat padat
  kejadian, cocok untuk daftar prioritas harian.

### 4.5.5 Keterbatasan

1. Target hanya level provinsi (satu titik ibu kota), bukan lokasi titik api.
2. Data berasal dari API publik, bukan pengamatan stasiun lokal.
3. Produk MODIS berganti SP → NRT pada September 2026; perlu evaluasi terpisah.
4. Scar MCD64A1 tidak tersedia untuk beberapa bulan (2023-09; 2025-05/08/09/10).
5. Cold start Function App 4–7 detik pada request pertama.
6. MAGMA tidak dipakai karena tidak ada histori dan parser live rusak.

---

## 4.6 Pembahasan

### 4.6.1 Mengapa PR-AUC test lebih tinggi daripada validasi

Test 2026 memiliki prevalensi positif 15,98%, sedangkan validasi 2025-H2 hanya
8,04%. PR-AUC secara matematis bergantung pada prevalensi, sehingga kenaikan
tersebut bukan berarti model "lebih pintar" di test. ROC-AUC yang lebih stabil
(0,827 → 0,870) menunjukkan peningkatan kemampuan yang wajar.

### 4.6.2 Mengapa margin atas Logistic Regression kecil

Sebagian besar hubungan antara cuaca, kualitas udara, dan hotspot bersifat monoton
dan sudah tertangkap model linear. LightGBM menambah nilai pada interaksi
non-linear (misalnya kombinasi hari kering, angin, dan lag FRP), tetapi tidak
mengubah struktur sinyal secara drastis. Ini konsisten dengan literatur bahwa
untuk data tabular berukuran sedang, peningkatan model kompleks sering marginal.

### 4.6.3 Mengapa `province` dominan

`province` menangkap perbedaan iklim, tutupan lahan, dan praktik pembakaran yang
tidak tersedia sebagai fitur eksplisit. Ablation menunjukkan penurunan 0,022
PR-AUC, artinya informasi wilayah nyata tetapi tidak mutlak. Untuk penggunaan
lintas wilayah baru, fitur ini berisiko (model harus diuji pada provinsi yang tidak
dilihat saat training).

### 4.6.4 Efisiensi biaya arsitektur hybrid

Training 54.340 baris hanya memerlukan waktu beberapa detik hingga beberapa menit
di laptop, tanpa biaya komputasi cloud. Azure dipakai untuk penyimpanan
(±$0,01/bulan) dan Function App yang hanya menagih saat dipanggil. Ini memenuhi
prinsip proyek: model pertama dilatih on-premises, lalu disajikan dari cloud.

### 4.6.5 Kesiapan untuk retraining (FASE C)

Karena praproses dan feature engineering berada dalam satu implementasi Python
(`src/features/`), pipeline yang sama dapat dijalankan di Azure ML Compute Cluster
tanpa menduplikasi logika. Data historis sudah tersimpan di `georisk-ml`, sehingga
retraining hanya perlu membaca data terbaru, melatih ulang, membandingkan dengan
model produksi, lalu mempromosikan bila lebih baik.

---

## 4.7 Ringkasan Bab

1. Dataset berhasil dibentuk: 2.862.586 baris mentah menjadi 54.340 baris fitur
   harian untuk 38 provinsi, dengan proporsi target 11,02%.
2. LightGBM mencapai PR-AUC 0,6353 dan ROC-AUC 0,8703, mengungguli seluruh baseline.
3. Ambang 0,2362 menghasilkan precision 0,534 dan recall 0,643; Precision@100 0,94.
4. Pola musiman dan wilayah konsisten dengan karakteristik karhutla di Indonesia.
5. Sistem hybrid berhasil diimplementasikan: training lokal, penyimpanan Azure,
   dan serving melalui Function App.
6. Keterbatasan utama: granularitas provinsi, ketergantungan pada API publik,
   dan peralihan produk FIRMS.
