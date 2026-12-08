# 4.3 Hasil Pengembangan dan Evaluasi Model Machine Learning

Subbab ini menyajikan hasil pengembangan dan evaluasi model *machine learning* GeoRisk sebagaimana benar-benar dijalankan di repository. Jika Subbab 3.4 menjelaskan prosedur dan keputusan implementasi, subbab ini menjawab pertanyaan hasil: dataset seperti apa yang terbentuk, bagaimana model dilatih, seberapa baik performanya, dan bagaimana keluaran model dapat dibaca sebagai prediksi risiko karhutla.

Ada dua model yang perlu dibedakan sejak awal. **Model v1** adalah eksperimen awal dengan target hotspot hari berikutnya dan 27 fitur; PR-AUC test-nya 0,6353. **Model final** adalah model *lean* D–D+2 dengan label MCD64A1 dan 34 fitur; PR-AUC test-nya 0,9079. Subbab ini memakai model final sebagai acuan. Angka model v1 hanya ditampilkan pada Tabel 4.5 sebagai pembeda dan tidak dicampur ke dalam tabel evaluasi final.

**Tabel 4.5 Dua model yang perlu dibedakan**

| Aspek | Model v1 | Model final (*lean* D–D+2) |
|---|---|---|
| Target | hotspot pada hari berikutnya | `label_d0_d2`, yaitu hotspot kuat/sedang pada D, D+1, atau D+2 yang dikonfirmasi MCD64A1 |
| Jumlah fitur | 27 | 34 |
| Periode test | Januari–November 2026 | 1 Juli–21 September 2026 |
| PR-AUC test | 0,6353 | **0,9079** |
| Status | eksperimen awal | model aktif yang disajikan Function App |

*[Sumber: hasil implementasi, 2026]*

Angka model final pada subbab ini dihitung dari snapshot data dan artefak yang konsisten, yaitu `data/processed/gold_v2/ml_province_day/ml_province_day.parquet`, `artifacts/phase3/lean/metrics.json`, `artifacts/phase3/lean/predictions_test.parquet`, `artifacts/phase3/lean/metadata.json`, `models/lgbm_province/20261204T014956Z/metrics.json`, dan `artifacts/retrain_backtest/summary.json`. Angka model v1 pada Tabel 4.5 berasal dari artefak model v1 dan hanya dipakai sebagai pembanding. Pembulatan dilakukan sampai empat angka desimal.

> **Catatan versi data.** Model aktif dilatih dari snapshot 4 Desember 2026 yang berisi **54.340 baris**. Job fitur 6 Desember 2026 menghasilkan snapshot yang lebih baru dengan **54.568 baris**, tetapi angka pada subbab ini tetap memakai snapshot 54.340 agar konsisten dengan `metrics.json` model aktif. Snapshot yang lebih baru tidak mengubah metrik model yang sedang disajikan.

---

## 4.3.1 Hasil Pembentukan Dataset dan Distribusi Target

### a. Dataset yang terbentuk

Dataset final berbentuk tabel provinsi-hari dengan satu baris untuk satu provinsi pada satu tanggal. Grain ini dipilih karena unit keputusan operasional yang tersedia adalah provinsi, bukan titik api individual. Setiap baris memuat 35 fitur kandidat, empat kolom label pembanding, status kelengkapan label, serta identitas provinsi dan tanggal. Model final memakai 34 fitur setelah `hotspot_count` dikeluarkan; `province` juga tidak dipakai sebagai fitur.

**Tabel 4.6 Ringkasan dataset final yang dipakai model**

| Item | Nilai |
|---|---:|
| Grain | provinsi × tanggal |
| Jumlah provinsi | 38 |
| Rentang tanggal fitur | 1 Januari 2023–30 November 2026 |
| Jumlah hari | 1.430 |
| Jumlah baris | **54.340** |
| Jumlah fitur kandidat | 35 |
| Jumlah fitur yang dilatih | **34** |
| Baris dengan label lengkap | **42.279 (77,80%)** |
| Baris dengan label tidak lengkap | 12.061 (22,20%) |
| Tanggal label lengkap terakhir | 21 September 2026 |
| Baris positif | **2.422** |
| Prevalensi pada baris berlabel | **5,73%** |
| Prevalensi pada seluruh baris | 4,46% |
| Duplikat `(province, date)` | 0 |
| Null pada 34 fitur | 0 |

*[Sumber: `ml_province_day.parquet`, 2026]*

Angka 54.340 berasal dari 38 provinsi × 1.430 hari. Namun tidak semua baris dapat dipakai untuk training. Sebanyak 12.061 baris memiliki label `NULL` karena *coverage* MCD64A1 pada jendela D–D+2 tidak lengkap. Baris tersebut tidak diisi dengan angka 0, melainkan dibuang dari training, validasi, dan test. Keputusan ini penting karena nilai 0 berarti “tidak ada kebakaran”, sedangkan `NULL` berarti “tidak ada bukti yang cukup untuk menentukan ada atau tidak ada kebakaran”. Mencampur keduanya akan membuat model belajar dari ketiadaan observasi.

Konsekuensinya, jumlah baris yang benar-benar berlabel adalah 42.279 baris. Tanggal label lengkap terakhir adalah 21 September 2026, lebih lambat dari tanggal fitur terakhir 30 November 2026. Selisih ini berasal dari latensi produk *burned area* MCD64A1: fitur cuaca, kualitas udara, dan hotspot dapat diperbarui harian, sedangkan konfirmasi scar baru tersedia beberapa waktu kemudian. Karena itu, test final efektif berakhir pada 21 September 2026, bukan 28 September 2026.

Kelengkapan label juga tidak merata antar tahun. Tahun 2024 memiliki kelengkapan tertinggi (93,92%), sedangkan 2025 hanya 52,84%. Pada 2025, hanya 20 dari 7.329 baris berlabel yang positif. Angka ini perlu dibaca bersama ketidaklengkapan label dan pola musim, bukan semata-mata sebagai bukti bahwa risiko karhutla pada 2025 benar-benar mendekati nol.

### b. Definisi target dan proses pelabelan

Target yang dipakai adalah `label_d0_d2`, yaitu label biner yang menyatakan apakah terdapat minimal satu hotspot kuat atau sedang pada hari D, D+1, atau D+2 yang terkonfirmasi oleh scar MCD64A1. Secara ringkas:

```text
label_d0_d2(t) = 1     jika n_confirmed(t) + n_confirmed(t+1) + n_confirmed(t+2) > 0
                         dan coverage(t..t+2) lengkap
               = 0     jika total n_confirmed = 0
                         dan coverage(t..t+2) lengkap
               = NULL  jika coverage(t..t+2) tidak lengkap
```

Hotspot dikatakan kuat jika selisih tanggal scar dengan tanggal hotspot 0–3 hari, dan sedang jika 4–7 hari. Hotspot dengan gap 8–14 hari masuk tier lemah dan tidak dihitung sebagai konfirmasi positif. Pencocokan dilakukan pada piksel MCD64A1 yang sama tanpa buffer, dengan jendela pencarian scar D−7 sampai D+7. Jika satu hotspot memiliki beberapa kandidat scar, dipilih gap terkecil dengan *tie-break* yang deterministik.

Dengan aturan ini, target tidak sekadar menjawab “apakah ada titik panas”, tetapi “apakah titik panas tersebut didukung bukti bekas terbakar”. Pendekatan ini lebih konservatif dan lebih dekat dengan definisi kebakaran lahan, meskipun tetap memiliki batas karena label berada pada level provinsi dan bergantung pada kualitas produk satelit.

### c. Distribusi target menurut tahun

**Tabel 4.7 Distribusi target menurut tahun**

| Tahun | Baris fitur | Baris berlabel | Positif | Prevalensi | Kelengkapan label |
|---|---:|---:|---:|---:|---:|
| 2023 | 13.870 | 11.856 | 679 | 5,73% | 85,48% |
| 2024 | 13.908 | 13.062 | 435 | 3,33% | 93,92% |
| 2025 | 13.870 | 7.329 | 20 | 0,27% | 52,84% |
| 2026 | 12.692 | 10.032 | 1.288 | 12,84% | 79,04% |
| **Total** | **54.340** | **42.279** | **2.422** | **5,73%** | **77,80%** |

*[Sumber: `ml_province_day.parquet`, 2026]*

Tabel 4.7 menunjukkan bahwa prevalensi target sangat berubah antar tahun. Tahun 2024 dan 2025 memiliki prevalensi rendah, sedangkan 2026 jauh lebih tinggi. Perubahan ini tidak dapat langsung diatribusikan kepada perubahan risiko alamiah saja karena kelengkapan label, pola musim, dan cakupan produk satelit juga berubah. Oleh sebab itu, evaluasi model tidak boleh hanya memakai satu angka prevalensi gabungan; evaluasi harus dipisahkan menurut periode, terutama pada test 2026 H2 yang jatuh pada puncak musim kemarau.

### d. Distribusi target menurut bulan

**Tabel 4.8 Distribusi target menurut bulan pada seluruh tahun berlabel**

| Bulan | Baris berlabel | Positif | Prevalensi |
|---|---:|---:|---:|
| Januari | 4.446 | 29 | 0,65% |
| Februari | 4.294 | 46 | 1,07% |
| Maret | 4.712 | 90 | 1,91% |
| April | 4.218 | 41 | 0,97% |
| Mei | 3.534 | 29 | 0,82% |
| Juni | 3.943 | 98 | 2,49% |
| Juli | 3.350 | 303 | 9,04% |
| Agustus | 3.066 | 760 | 24,79% |
| September | 1.938 | 579 | **29,88%** |
| Oktober | 2.090 | 340 | 16,27% |
| November | 3.154 | 104 | 3,30% |
| Desember | 3.534 | 3 | 0,08% |

*[Sumber: `ml_province_day.parquet`, 2026]*

Pola pada Tabel 4.8 sangat musiman. Prevalensi meningkat tajam mulai Juli, memuncak pada September (29,88%), dan menurun kembali pada Oktober–November. Desember hampir tidak memiliki positif (0,08%). Pola ini konsisten dengan musim kemarau dan praktik pembakaran lahan di beberapa wilayah Indonesia, tetapi juga dipengaruhi oleh ketersediaan observasi dan cakupan label pada bulan-bulan tertentu. Karena itu, test yang berada pada Juli–September 2026 memang memiliki prevalensi jauh lebih tinggi daripada validasi Januari–Juni 2026.

### e. Distribusi target menurut pulau

**Tabel 4.9 Distribusi target menurut pulau**

| Pulau | Baris berlabel | Positif | Prevalensi |
|---|---:|---:|---:|
| Kalimantan | 5.542 | 669 | **12,07%** |
| Bali–Nusa | 3.363 | 324 | 9,63% |
| Maluku | 2.304 | 171 | 7,42% |
| Sumatra | 10.926 | 616 | 5,64% |
| Papua | 6.819 | 326 | 4,78% |
| Sulawesi | 6.788 | 190 | 2,80% |
| Jawa | 6.537 | 126 | 1,93% |

*[Sumber: `ml_province_day.parquet`, 2026]*

Kalimantan memiliki prevalensi tertinggi, diikuti Bali–Nusa dan Maluku. Jawa memiliki prevalensi terendah. Namun angka ini adalah prevalensi historis pada baris berlabel, bukan prevalensi pada test. Pada test 2026 H2, komposisi positif berubah karena periode tersebut berada di puncak musim kemarau dan dipengaruhi oleh produk FIRMS yang dipakai.

### f. Provinsi dengan prevalensi tertinggi

**Tabel 4.10 Provinsi dengan prevalensi target tertinggi**

| Provinsi | Baris berlabel | Positif | Prevalensi |
|---|---:|---:|---:|
| Nusa Tenggara Timur | 1.121 | 216 | **19,27%** |
| Papua Selatan | 1.121 | 204 | 18,20% |
| Kalimantan Barat | 1.074 | 185 | 17,23% |
| Riau | 1.074 | 174 | 16,20% |
| Kalimantan Tengah | 1.074 | 168 | 15,64% |
| Sumatera Selatan | 1.105 | 148 | 13,39% |
| Kalimantan Timur | 1.121 | 147 | 13,11% |
| Kalimantan Selatan | 1.121 | 137 | 12,22% |

*[Sumber: `ml_province_day.parquet`, 2026]*

Sebaliknya, enam provinsi tidak memiliki satu pun baris positif pada data berlabel: Bengkulu, Banten, DKI Jakarta, DI Yogyakarta, Papua, dan Sulawesi Barat. Provinsi dengan prevalensi sangat rendah, seperti Bali yang hanya memiliki 6 positif (0,54%), juga tetap dimasukkan ke dataset, tetapi model tidak memiliki cukup contoh positif untuk belajar pola lokal yang stabil. Karena itu, evaluasi per provinsi untuk provinsi tanpa positif tidak dapat menghasilkan PR-AUC; evaluasi yang lebih bermakna dilakukan pada level pulau atau agregat nasional.

### g. Pembagian data temporal

Pembagian data dilakukan berdasarkan waktu, bukan acak. Tujuannya agar model tidak belajar dari masa depan. *Purge* dua hari diterapkan di akhir train dan validasi karena label memakai jendela D–D+2. Dengan begitu, baris terakhir train tidak memiliki label yang tumpang tindih dengan awal validasi.

**Tabel 4.11 Pembagian data train, validasi, dan test**

| Split | Baris | Positif | Prevalensi | Rentang efektif | Perlakuan |
|---|---:|---:|---:|---|---|
| Train | 32.171 | 1.134 | 3,52% | 8 Januari 2023–29 Desember 2025 | training |
| Validasi | 6.802 | 162 | 2,38% | 1 Januari–28 Juni 2026 | tuning, *early stopping*, kalibrasi |
| Test | 3.154 | 1.121 | **35,54%** | 1 Juli–21 September 2026 | evaluasi akhir |

*[Sumber: `metrics.json` dan `ml_province_day.parquet`, 2026]*

Test memiliki 3.154 baris, bukan 38 × 90 = 3.420 baris, karena label lengkap berhenti pada 21 September 2026. Dengan demikian test efektif mencakup 83 hari. Prevalensi test 35,54% jauh lebih tinggi daripada validasi 2,38%. Perbedaan ini bukan kesalahan split, melainkan konsekuensi dari periode test yang berada pada puncak musim kemarau dan penggunaan produk FIRMS yang lebih sensitif pada September 2026.

---

## 4.3.2 Hasil Pelatihan Model LightGBM

### a. Konfigurasi model final

Model final adalah LightGBM biner dengan 34 fitur. Model dilatih pada data train, menggunakan validasi untuk *early stopping* dan pemilihan hyperparameter, lalu dievaluasi pada test. Kalibrasi isotonic di-*fit* hanya pada validasi dan diterapkan ke test. Tidak ada penskalaan fitur karena LightGBM tidak membutuhkannya, dan tidak ada SMOTE karena ketidakseimbangan ditangani melalui pemilihan metrik, kalibrasi, dan ambang operasional.

**Tabel 4.12 Konfigurasi training model final**

| Komponen | Nilai |
|---|---|
| Algoritma | LightGBM `LGBMClassifier` |
| Objective | `binary` |
| Metrik training | `average_precision` |
| Jumlah fitur | 34 |
| `num_leaves` | 15 |
| `learning_rate` | 0,03 |
| `n_estimators` | 2.000 |
| `min_child_samples` | 20 |
| `feature_fraction` | 0,8 |
| `lambda_l2` | 1,0 |
| `scale_pos_weight` | 1 |
| `random_state` | 42 |
| `deterministic` | `true` |
| `force_col_wise` | `true` |
| *Early stopping* | 50 ronde |
| Iterasi terbaik model final | **145** |
| Kalibrasi | **isotonic regression** |
| Ambang operasional | top-5/hari Siaga; top-10/hari Waspada |
| Ukuran model | 262.372 byte (sekitar 256 KB) |

*[Sumber: `metrics.json`, `metadata.json`, dan `model.pkl`, 2026]*

Pemilihan hyperparameter dilakukan pada 18 kombinasi grid: `num_leaves` {15, 31, 63} × `min_child_samples` {20, 50} × `feature_fraction` {0,6; 0,8; 1,0}. Konfigurasi terbaik menurut PR-AUC validasi adalah `num_leaves=15`, `min_child_samples=20`, dan `feature_fraction=0,8`. Model final lean berhenti pada iterasi 145, lebih cepat daripada beberapa kandidat lain karena *early stopping*.

### b. Fitur yang dipakai

Model final memakai 34 fitur dari lima kelompok. Fitur `province` dan `hotspot_count` tidak dipakai. `province` dikeluarkan agar model tidak sekadar menghafal identitas wilayah, sedangkan `hotspot_count` dikeluarkan karena model lean tidak ingin bergantung pada sinyal hotspot hari D yang sangat dekat dengan *nowcast*.

**Tabel 4.13 Kelompok fitur final**

| Kelompok | Fitur | Jumlah |
|---|---|---:|
| Hotspot | `n_night`, `n_satellite`, `frp_mean`, `frp_max`, `frp_p95`, `brightness_mean`, `confidence_max`, `confidence_mean`, `hour_of_max_frp`, `hour_sin`, `hour_cos` | 11 |
| Scar | `scar_pixels`, `scar_area_km2`, `scar_pixels_cum`, `scar_area_km2_cum`, `scar_pixels_30d`, `days_since_scar` | 6 |
| Cuaca | `temp_max`, `temp_min`, `rh_mean`, `precip_sum`, `wind_speed_max`, `wind_direction_mean`, `pressure_mean` | 7 |
| Kualitas udara | `pm25_max`, `pm10_mean`, `co_mean`, `us_aqi_max` | 4 |
| Riwayat | `hotspot_lag1`, `hotspot_lag3`, `frp_lag1`, `precip_3d`, `precip_7d`, `dry_days_7d` | 6 |
| **Total** |  | **34** |

*[Sumber: `feature_list.json` dan `metadata.json`, 2026]*

Fitur riwayat memakai nilai hari sebelumnya atau jendela 3–7 hari. `days_since_scar` memakai nilai 9999 jika tidak ada scar, bukan `NULL`, agar baris tersebut tetap dapat dipakai. Kolom label, `label_complete`, `hotspot_kuat`, `hotspot_sedang`, `n_confirmed`, `tier`, `burn_date`, `gap_days`, dan kolom audit tidak pernah masuk sebagai fitur.

### c. Perbandingan dengan baseline

Model final dibandingkan dengan beberapa baseline pada test yang sama, yaitu 1 Juli–21 September 2026. Baseline klimatologi memakai rata-rata historis provinsi-bulan. Baseline *hotspot-only* hanya memakai `hotspot_count`. Logistic Regression memakai fitur lengkap dengan scaling, sedangkan LightGBM penuh memakai seluruh kandidat fitur termasuk `province` dan `hotspot_count`.

**Tabel 4.14 Perbandingan model pada test 2026 H2**

| Model | PR-AUC test | ROC-AUC test | Catatan |
|---|---:|---:|---|
| Klimatologi provinsi-bulan | 0,6581 | 0,7708 | baseline naif berbasis musim |
| Hotspot-only | 0,7914 | 0,8506 | hanya `hotspot_count` |
| Logistic Regression | 0,8873 | 0,9093 | fitur lengkap, scaling |
| LightGBM penuh | 0,8996 | 0,9456 | seluruh kandidat fitur |
| **LightGBM lean final** | **0,9079** | **0,9474** | 34 fitur, tanpa `province` dan `hotspot_count` |

*[Sumber: `metrics.json` dan `models/lgbm_province/20261204T014956Z/metrics.json`, 2026]*

LightGBM lean mengungguli Logistic Regression sebesar +0,0206 PR-AUC dan mengungguli LightGBM penuh sebesar +0,0083. Selisih terhadap Logistic Regression tidak besar, yang menunjukkan bahwa sebagian besar sinyal sudah tertangkap oleh hubungan yang relatif sederhana. Keunggulan LightGBM terutama berasal dari interaksi non-linear antara kondisi kering, hotspot, scar, dan riwayat. Baseline *hotspot-only* yang mencapai 0,7914 juga menunjukkan bahwa persistensi hotspot sangat kuat; model yang lebih kompleks memberi nilai tambah, tetapi tidak mengubah struktur sinyal secara drastis.

### d. Ablation dan alasan memilih model lean

**Tabel 4.15 Hasil ablation pada test**

| Uji | PR-AUC test | Interpretasi |
|---|---:|---|
| LightGBM penuh | 0,8996 | acuan awal |
| Tanpa `hotspot_count` | 0,9164 | tidak terjadi penurunan berarti |
| Tanpa `province` | 0,9216 | ada indikasi memorisasi wilayah |
| Tanpa scar | 0,8433 | scar memberi kontribusi nyata |
| `F_early` (fitur sampai D−1) | 0,9019 | tidak ada lompatan mencurigakan akibat fitur hari D |
| **Lean final** (tanpa `province` dan `hotspot_count`) | **0,9079** | model yang dipakai |

*[Sumber: `models/lgbm_province/20261204T014956Z/metrics.json`, 2026]*

Model lean tidak dipilih karena memiliki angka test tertinggi. Justru dua ablation tunggal, yaitu tanpa `province` dan tanpa `hotspot_count`, memiliki PR-AUC test sedikit lebih tinggi. Model lean dipilih karena alasan robustness: tidak bergantung pada identitas provinsi, tidak bergantung pada sinyal hotspot hari D, dan tetap mempertahankan scar yang terbukti berkontribusi. Dengan kata lain, keputusan ini adalah kompromi antara performa, interpretabilitas, dan risiko ketergantungan pada fitur yang mudah berubah.

### e. Kontribusi fitur

**Tabel 4.16 Kontribusi kelompok fitur terhadap gain model**

| Kelompok | Gain total | Proporsi gain |
|---|---:|---:|
| Scar | 100.105,25 | **81,26%** |
| Hotspot | 10.598,80 | 8,60% |
| Cuaca | 5.501,99 | 4,47% |
| Riwayat | 4.995,47 | 4,06% |
| Kualitas udara | 1.984,20 | 1,61% |
| **Total** | **123.185,71** | **100%** |

*[Sumber: perhitungan gain dari `model.pkl`, 2026]*

**Tabel 4.17 Sepuluh fitur dengan gain tertinggi**

| Peringkat | Fitur | Gain | Proporsi gain |
|---:|---|---:|---:|
| 1 | `days_since_scar` | 43.301,30 | 35,15% |
| 2 | `scar_pixels` | 35.065,14 | 28,47% |
| 3 | `scar_pixels_30d` | 19.400,11 | 15,75% |
| 4 | `frp_max` | 3.617,77 | 2,94% |
| 5 | `n_satellite` | 2.280,16 | 1,85% |
| 6 | `precip_7d` | 2.055,19 | 1,67% |
| 7 | `frp_p95` | 1.840,66 | 1,49% |
| 8 | `scar_pixels_cum` | 1.329,49 | 1,08% |
| 9 | `n_night` | 1.289,26 | 1,05% |
| 10 | `precip_3d` | 1.016,66 | 0,83% |

*[Sumber: perhitungan gain dari `model.pkl`, 2026]*

Tiga fitur scar teratas menyumbang sekitar 79,37% gain, dan seluruh kelompok scar menyumbang 81,26%. Setelah itu, model memakai `frp_max`, `n_satellite`, `precip_7d`, `frp_p95`, dan `precip_3d`. Dominasi scar perlu dibaca sebagai temuan sekaligus peringatan. Di satu sisi, scar adalah bukti historis kebakaran yang relevan. Di sisi lain, karena scar juga dipakai dalam pembentukan label dan produk MCD64A1 memiliki latensi, dominasi ini menimbulkan risiko informasi masa depan yang dibahas pada Subbab 4.3.4.

---

## 4.3.3 Hasil Evaluasi Performa Model

### a. Metrik utama pada validasi dan test

PR-AUC dipilih sebagai metrik utama karena kelas positif tidak seimbang. ROC-AUC dilaporkan sebagai pembanding, sedangkan Brier dan log loss mengukur kualitas probabilitas. ECE mengukur kesalahan kalibrasi, dan lift mengukur seberapa jauh PR-AUC berada di atas prevalensi dasar.

**Tabel 4.18 Metrik model final pada validasi dan test**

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
| Bootstrap PR-AUC 95% | — | **0,8895–0,9226** |

*[Sumber: `artifacts/phase3/lean/metrics.json`, 2026]*

PR-AUC test 0,9079 tidak boleh dibandingkan langsung dengan PR-AUC validasi 0,6545 tanpa memperhatikan prevalensi. Pada data dengan prevalensi 35,54%, model tanpa kemampuan apa pun sudah memiliki PR-AUC sekitar 0,3554. Lift 2,55× menunjukkan bahwa model masih berada jauh di atas garis dasar tersebut. Sebaliknya, prevalensi validasi hanya 2,38%, sehingga PR-AUC 0,6545 pada validasi sebenarnya juga jauh di atas garis dasar 0,0238. Perbedaan angka mentah antara validasi dan test terutama mencerminkan perbedaan komposisi periode, bukan lompatan kemampuan model yang sebesar angka mentahnya.

ROC-AUC lebih stabil, yaitu 0,9705 pada validasi dan 0,9474 pada test. Brier dan log loss test lebih tinggi karena prevalensi test jauh lebih tinggi dan probabilitas mendekati 1 lebih sering muncul. ECE test 0,0271 berarti rata-rata selisih antara probabilitas prediksi dan frekuensi aktual sekitar 2,7 poin persentase, yang tergolong baik untuk model operasional.

### b. Evaluasi top-k operasional

Ambang probabilitas global tidak stabil ketika prevalensi berubah antar musim. Karena itu, sistem memakai *top-k provinsi per hari*. Setiap hari, model memberi skor ke 38 provinsi, lalu mengambil 5 provinsi teratas untuk Siaga dan 10 provinsi teratas untuk Waspada. Ambang probabilitas minimum tetap dipakai sebagai pengaman agar provinsi dengan skor sangat rendah tidak masuk hanya karena kuota.

**Tabel 4.19 Kinerja top-k pada test 2026 H2**

| Budget | Alert/hari | Total alert | TP | FP | Precision | Recall | F2 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Top-1 | 1 | 83 | 80 | 3 | 0,9639 | 0,0714 | 0,0876 |
| Top-3 | 3 | 249 | 233 | 16 | 0,9357 | 0,2079 | 0,2461 |
| Top-5 (Siaga) | 5 | 415 | 366 | 49 | **0,8819** | **0,3265** | 0,3735 |
| Top-10 (Waspada) | 10 | 830 | 651 | 179 | **0,7843** | **0,5807** | 0,6125 |
| Top-15 | 15 | 1.245 | 860 | 385 | 0,6908 | 0,7672 | 0,7506 |
| Top-20 | 20 | 1.660 | 1.009 | 651 | 0,6078 | 0,9001 | 0,8211 |

*[Sumber: `predictions_test.parquet`, 2026]*

Tabel 4.19 memperlihatkan *trade-off* yang jelas. Top-5 menghasilkan 415 peringatan selama 83 hari; 366 di antaranya benar-benar positif, sehingga precision 88,19%. Namun top-5 hanya menangkap 32,65% dari seluruh province-day positif, sehingga 755 positif tidak masuk daftar. Top-10 menangkap 58,07% positif dengan precision 78,43%, tetapi jumlah alert meningkat menjadi 830. Top-20 menangkap 90,01% positif, tetapi mengirim 1.660 alert, atau 20 provinsi setiap hari; angka ini terlalu luas untuk tindakan lapangan harian.

Dengan top-10, confusion matrix test adalah TP = 651, FP = 179, FN = 470, dan TN = 1.854. Artinya, dari 830 province-day yang masuk daftar Waspada, 651 benar dan 179 salah; dari 1.121 positif aktual, 470 tidak masuk daftar. Top-5 dan top-10 karena itu harus dibaca sebagai **daftar prioritas**, bukan alat deteksi lengkap. Jika tujuan operasional adalah menangkap lebih banyak kejadian, biaya alert harus dinaikkan secara eksplisit; jika tujuan adalah menjaga kualitas alert, top-5 lebih tepat.

Pada ambang skor sangat tinggi, yaitu kuantil 80% dari skor test (0,875), evaluasi level kejadian menghasilkan *event recall* 0,7431, *event precision* 0,9831, dan 12 hari alarm palsu. Definisi ini lebih longgar karena prediksi dianggap benar jika berada dalam ±1 hari dari kejadian aktual. Hasil tersebut menunjukkan bahwa skor yang sangat tinggi sangat presisi, tetapi cakupannya terbatas pada sebagian kejadian.

### c. Kalibrasi probabilitas

Kalibrasi isotonic di-*fit* pada validasi dan diterapkan ke test. Tabel berikut mengelompokkan prediksi test ke dalam enam rentang skor.

**Tabel 4.20 Kalibrasi probabilitas pada test**

| Rentang skor | Jumlah baris | Rata-rata prediksi | Frekuensi aktual | Selisih |
|---|---:|---:|---:|---:|
| 0–5% | 1.367 | 0,0061 | 0,0234 | −0,0173 |
| 5–25% | 436 | 0,1347 | 0,1743 | −0,0396 |
| 25–50% | 273 | 0,3695 | 0,3883 | −0,0188 |
| 50–75% | 328 | 0,6503 | 0,5915 | +0,0588 |
| 75–90% | 199 | 0,8505 | 0,8744 | −0,0239 |
| 90–100% | 551 | 1,0000 | 0,9782 | +0,0218 |

*[Sumber: `predictions_test.parquet`, 2026]*

Kalibrasi tergolong baik. Pada rentang 90–100%, rata-rata prediksi 1,0000 dan frekuensi aktual 0,9782, sehingga model sedikit *over-confident* sekitar 2,18 poin persentase. Pada rentang 0–5%, model *under-confident*: rata-rata prediksi 0,0061, sedangkan frekuensi aktual 0,0234. Selisih terbesar ada pada rentang 50–75%, yaitu +0,0588. Meskipun demikian, ECE 0,0271 menunjukkan bahwa secara agregat kesalahan kalibrasi masih kecil. Kalibrasi ini penting karena keluaran model dipakai sebagai probabilitas risiko, bukan hanya peringkat.

### d. Evaluasi per pulau

**Tabel 4.21 Kinerja model per pulau pada test**

| Pulau | Baris | Positif | Prevalensi | PR-AUC | ROC-AUC | Lift |
|---|---:|---:|---:|---:|---:|---:|
| Kalimantan | 415 | 299 | 72,05% | **0,9846** | 0,9679 | 1,37× |
| Maluku | 166 | 109 | 65,66% | 0,9649 | 0,9400 | 1,47× |
| Sumatra | 830 | 259 | 31,20% | 0,9118 | 0,9616 | 2,92× |
| Papua | 498 | 199 | 39,96% | 0,8873 | 0,9238 | 2,22× |
| Bali–Nusa | 249 | 67 | 26,91% | 0,7860 | 0,8977 | 2,92× |
| Sulawesi | 498 | 142 | 28,51% | 0,7412 | 0,8954 | 2,60× |
| Jawa | 498 | 46 | 9,24% | 0,7407 | 0,9377 | **8,02×** |

*[Sumber: `metrics.json`, 2026]*

Tabel 4.21 menunjukkan pentingnya membaca PR-AUC bersama prevalensi. Kalimantan memiliki PR-AUC tertinggi (0,9846), tetapi prevalensinya juga sangat tinggi (72,05%), sehingga lift-nya hanya 1,37×. Sebaliknya, Jawa memiliki PR-AUC lebih rendah (0,7407), tetapi prevalensinya hanya 9,24%, sehingga lift-nya mencapai 8,02×. Dengan kata lain, model lebih “berguna” di Jawa dalam arti mengangkat sinyal di atas garis dasar, meskipun angka PR-AUC mentahnya lebih rendah. Sulawesi dan Bali–Nusa juga menunjukkan PR-AUC sedang dengan lift sekitar 2,6–2,9×.

### e. Evaluasi per bulan dan peralihan produk FIRMS

**Tabel 4.22 Kinerja model per bulan pada test**

| Periode | Produk | Baris | Positif | Prevalensi | PR-AUC | ROC-AUC | Lift |
|---|---|---|---:|---:|---:|---:|---:|
| Juli 2026 | MODIS_SP | 1.178 | 189 | 16,04% | 0,7330 | 0,9092 | 4,57× |
| Agustus 2026 | MODIS_SP | 1.178 | 509 | 43,21% | 0,9181 | 0,9356 | 2,12× |
| 1–21 September 2026 | MODIS_NRT | 798 | 423 | 53,01% | **0,9437** | 0,9576 | 1,78× |

*[Sumber: `predictions_test.parquet`, 2026]*

PR-AUC meningkat dari Juli ke September, tetapi lift justru menurun karena prevalensi naik jauh lebih cepat. Kenaikan performa pada September tidak boleh diatribusikan hanya kepada peralihan produk MODIS_SP ke MODIS_NRT, karena periode tersebut juga memiliki prevalensi positif 53,01%, jauh lebih tinggi daripada Juli (16,04%). Peralihan produk dapat mengubah sensitivitas deteksi hotspot dan komposisi label, sehingga evaluasi per produk tetap perlu dilaporkan terpisah.

### f. Bukti retraining tiga siklus

Model final tidak hanya diuji pada satu potongan waktu. Tiga siklus *rolling-origin* dijalankan di Azure ML dengan hyperparameter dan daftar fitur yang dibekukan. Setiap fold memakai data train, validasi, dan test yang bergeser kronologis.

**Tabel 4.23 Hasil tiga siklus retraining**

| Fold | Train sampai | Validasi | Test out-of-time | Baris test | Positif | Prevalensi | PR-AUC | ROC-AUC | Brier | Lift | Top-10 precision | Top-10 recall |
|---|---|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| F1 | 31 Desember 2023 | 2024 H1 | 2024 H2 | 2.812 | 282 | 10,03% | 0,5644 | 0,9338 | 0,0571 | 5,63× | 0,2772 | 0,9043 |
| F2 | 30 Juni 2025 | 2025 H2 | 2026 Q1 | 3.420 | 117 | 3,42% | 0,6618 | 0,9585 | 0,0179 | 19,35× | 0,1256 | 0,9658 |
| F3 | 31 Desember 2025 | 2026 H1 | 2026 H2 | 3.154 | 1.121 | 35,54% | **0,9079** | **0,9474** | 0,0847 | 2,55× | **0,7843** | 0,5807 |

*[Sumber: `artifacts/retrain_backtest/summary.json`, 2026]*

F1 dan F2 tidak dipromosikan; keduanya adalah bukti bahwa mekanisme retraining berjalan, bukan model produksi. F3 adalah model final yang dipakai pada pointer `current.json`. Tabel 4.23 menunjukkan bahwa angka PR-AUC mentah sangat dipengaruhi prevalensi: F2 memiliki lift 19,35× karena prevalensinya hanya 3,42%, sedangkan F3 memiliki lift 2,55× karena prevalensinya 35,54%. F1 dan F2 juga memiliki recall top-10 yang tinggi (0,90–0,97) tetapi precision rendah, sedangkan F3 memiliki precision tinggi (0,7843) dengan recall lebih rendah (0,5807). Perbandingan ini menegaskan bahwa satu angka PR-AUC tidak cukup untuk menyimpulkan kualitas model lintas periode.

---

## 4.3.4 Analisis Prediksi Risiko Karhutla

### a. Pola musiman dan hubungan prediksi–kejadian

Pada test 2026 H2, rata-rata prediksi nasional harian memiliki korelasi 0,9629 dengan proporsi provinsi yang benar-benar positif pada hari yang sama. Korelasi ini dihitung dari 83 hari test dan menunjukkan bahwa model tidak hanya mengurutkan provinsi, tetapi juga mengikuti dinamika musiman agregat. Hari-hari dengan jumlah provinsi positif tertinggi, misalnya 5–6 September dan 13 September 2026, juga mendapat rata-rata prediksi nasional yang tinggi.

Pola ini konsisten dengan Tabel 4.8 dan Tabel 4.22. Risiko meningkat pada Juli–September, memuncak pada September, lalu menurun pada Oktober–November. Namun perlu ditegaskan bahwa korelasi 0,9629 adalah korelasi pada periode test yang prevalensinya tinggi. Pada bulan dengan prevalensi sangat rendah, variasi prediksi lebih kecil dan korelasi dapat berbeda. Model tidak boleh dipakai untuk mengklaim bahwa “90% prediksi benar” sepanjang tahun, karena PR-AUC dan prevalensi berubah musim.

### b. Pola spasial dan provinsi dengan skor tertinggi

**Tabel 4.24 Provinsi dengan proporsi positif tertinggi pada test**

| Provinsi | Baris test | Positif | Proporsi positif | Rata-rata prediksi |
|---|---:|---:|---:|---:|
| Papua Selatan | 83 | 80 | 96,39% | 0,9424 |
| Kalimantan Barat | 83 | 77 | 92,77% | 0,8729 |
| Kalimantan Tengah | 83 | 73 | 87,95% | 0,8436 |
| Kalimantan Selatan | 83 | 70 | 84,34% | 0,8062 |
| Maluku | 83 | 68 | 81,93% | 0,7580 |
| Sumatera Selatan | 83 | 67 | 80,72% | 0,8026 |
| Lampung | 83 | 57 | 68,67% | 0,6475 |
| Kalimantan Timur | 83 | 50 | 60,24% | 0,6101 |

*[Sumber: `predictions_test.parquet`, 2026]*

Provinsi dengan proporsi positif tinggi juga menerima skor rata-rata tinggi. Papua Selatan memiliki 80 dari 83 hari positif dan rata-rata prediksi 0,9424; Kalimantan Barat 77 hari positif dengan rata-rata 0,8729. Namun hubungan ini tidak sempurna. Nusa Tenggara Timur memiliki 47 positif (56,63%) tetapi rata-rata prediksi 0,6626, sedangkan Riau memiliki 43 positif (51,81%) tetapi rata-rata prediksi hanya 0,4070. Keduanya menunjukkan bahwa skor absolut tidak identik dengan proporsi historis, dan peringkat provinsi dapat berubah tergantung kondisi harian.

Sebaliknya, sembilan provinsi tidak memiliki positif selama test: Bali, Banten, Bengkulu, DKI Jakarta, DI Yogyakarta, Papua, Sulawesi Barat, Sumatera Barat, dan Sumatera Utara. Model memberi rata-rata skor sangat rendah pada sebagian besar provinsi tersebut, yaitu sekitar 0,0018–0,0427. Untuk provinsi dengan hanya satu kelas, PR-AUC tidak dapat dihitung; evaluasi yang bermakna adalah apakah model menempatkan provinsi tersebut di peringkat bawah. Pada kasus ini, hasilnya sesuai: provinsi tanpa positif tidak mendominasi top-5 atau top-10.

### c. Trade-off alert dan implikasi operasional

Hasil top-k menunjukkan tiga pilihan kebijakan yang berbeda:

1. **Top-5 (Siaga)** menghasilkan 5 provinsi per hari dengan precision 88,19%. Ini cocok untuk kapasitas tindak lanjut terbatas, tetapi hanya menangkap 32,65% positive province-day.
2. **Top-10 (Waspada)** menghasilkan 10 provinsi per hari dengan precision 78,43% dan recall 58,07%. Ini cocok untuk *watchlist* yang lebih luas.
3. **Top-20** menangkap 90,01% positif, tetapi mengirim 20 alert per hari. Ini hanya masuk akal jika kapasitas verifikasi lapangan mencukupi, karena hampir separuh provinsi masuk daftar setiap hari.

Model sebaiknya diposisikan sebagai **skrining awal untuk memprioritaskan patroli dan verifikasi**, bukan sebagai kepastian kejadian. Precision top-5 yang tinggi berarti daftar Siaga relatif bersih, tetapi recall yang rendah berarti banyak kejadian tetap tidak masuk daftar. Pengguna perlu memahami dua angka ini bersama-sama; precision saja dapat menyesatkan jika cakupan diabaikan, dan recall saja dapat menyesatkan jika jumlah alert tidak dihitung.

### d. Mengapa performa berbeda antar wilayah

Perbedaan performa antar pulau dapat dijelaskan oleh tiga hal. Pertama, prevalensi dasar berbeda jauh. Kalimantan dan Maluku memiliki proporsi positif test di atas 65%, sehingga PR-AUC tinggi sebagian berasal dari tingginya prevalensi. Kedua, jumlah contoh positif berbeda. Jawa hanya memiliki 46 positif dari 498 baris test, sehingga PR-AUC lebih sensitif terhadap kesalahan pada sedikit contoh. Ketiga, karakteristik kebakaran berbeda: Kalimantan memiliki scar dan hotspot yang lebih persisten, sedangkan Jawa dan Sulawesi memiliki rezim kebakaran yang lebih sporadis.

Karena itu, evaluasi per pulau lebih informatif daripada satu metrik nasional. Jawa memiliki PR-AUC 0,7407, lebih rendah dari Kalimantan, tetapi lift 8,02× menunjukkan bahwa model masih jauh lebih baik daripada garis dasar di wilayah dengan prevalensi rendah. Kalimantan memiliki PR-AUC 0,9846, tetapi lift 1,37× menunjukkan bahwa sebagian dari angka tinggi tersebut berasal dari prevalensi yang memang tinggi.

### e. Dominasi scar dan risiko informasi masa depan

Temuan paling menonjol pada Tabel 4.16 dan Tabel 4.17 adalah dominasi fitur scar. Tiga fitur scar teratas menyumbang sekitar 79,37% gain, dan seluruh kelompok scar menyumbang 81,26%. Ini masuk akal karena scar adalah bukti historis kebakaran, tetapi juga menimbulkan risiko yang harus dinyatakan terbuka.

Fitur scar dihitung dari `burn_date` MCD64A1 dan diselaraskan ke tanggal. MCD64A1 memiliki latensi, dan produk yang sama juga dipakai untuk membentuk label. Pada evaluasi historis, snapshot scar sudah lengkap, sehingga fitur scar dapat memuat informasi yang belum tentu tersedia pada saat prediksi *real-time*. Uji `F_early`, yang menggeser seluruh fitur ke D−1, menghasilkan PR-AUC 0,9019, tidak jauh berbeda dari model penuh. Hasil ini menunjukkan bahwa model tidak sepenuhnya bergantung pada fitur hari D, tetapi belum menghilangkan seluruh risiko *point-in-time*. Audit waktu ketersediaan scar, yaitu memastikan hanya scar yang benar-benar sudah terbit sebelum waktu prediksi yang dipakai, tetap diperlukan.

Dengan demikian, angka PR-AUC 0,9079 harus dibaca sebagai performa pada **snapshot scar yang lengkap**, bukan sebagai jaminan bahwa performa *real-time* akan sama. Klaim operasional yang lebih aman adalah: model mampu mengangkat provinsi berisiko di atas garis dasar pada periode evaluasi, dengan lift 2,55×, dan memiliki precision top-5 88,19%; angka ini perlu divalidasi ulang ketika scar terbaru belum tersedia.

### f. Keterbatasan hasil

Beberapa keterbatasan yang perlu disampaikan bersama hasil:

1. **Granularitas provinsi.** Model memprediksi risiko pada level provinsi, bukan lokasi titik api. Provinsi besar seperti Kalimantan dan Papua memiliki variasi internal yang tidak tertangkap.
2. **Latensi dan celah MCD64A1.** Label lengkap berhenti pada 21 September 2026, dan 22,20% baris tidak berlabel. Retraining otomatis dapat tertunda sampai label baru tersedia.
3. **Perubahan produk FIRMS.** Test mencakup peralihan MODIS_SP ke MODIS_NRT pada September 2026. Perubahan sensitivitas deteksi dapat memengaruhi komposisi positif dan metrik.
4. **Dominasi scar dan risiko *point-in-time*.** Seperti dijelaskan di atas, fitur scar perlu diaudit agar tidak memakai informasi yang belum tersedia saat prediksi.
5. **Prevalensi test tinggi.** Test 2026 H2 memiliki prevalensi 35,54%, jauh di atas validasi 2,38%. PR-AUC test tidak boleh dibandingkan langsung dengan PR-AUC validasi atau dengan musim lain.
6. **Tidak ada monitoring drift otomatis.** Model saat ini dipromosikan melalui gate, tetapi belum memiliki job monitoring drift fitur dan performa retrospektif yang berjalan otomatis.
7. **Belum ada model registry penuh.** Artefak disimpan di Blob dan dilacak melalui `metadata.json`, `metrics.json`, serta pointer `current.json`; Azure ML Model Registry belum dipakai sebagai sistem resmi.
8. **MAGMA tidak dipakai di ML.** Status gunung api hanya untuk dashboard, bukan fitur model. Hal ini penting agar naskah tidak mengklaim sumber data yang tidak dipakai.

### g. Ringkasan hasil

1. Dataset final berisi 54.340 baris provinsi-hari untuk 38 provinsi, dengan 42.279 baris berlabel, 2.422 positif, dan prevalensi 5,73% pada baris berlabel.
2. Ketidaklengkapan label sebesar 22,20% berasal dari coverage MCD64A1; baris tersebut dibuang, bukan diisi 0.
3. Model final adalah LightGBM lean dengan 34 fitur, tanpa `province` dan `hotspot_count`, kalibrasi isotonic, dan ambang top-5/top-10 per hari.
4. Pada test 1 Juli–21 September 2026, model mencapai PR-AUC 0,9079, ROC-AUC 0,9474, Brier 0,0847, ECE 0,0271, dan lift 2,55×; bootstrap PR-AUC 95% adalah 0,8895–0,9226.
5. Top-5 menghasilkan precision 0,8819 dan recall 0,3265; top-10 menghasilkan precision 0,7843 dan recall 0,5807. Top-10 menangkap 651 dari 1.121 positif dengan 179 false positive.
6. Performa tidak seragam antar wilayah. Kalimantan dan Maluku memiliki PR-AUC tertinggi, tetapi lift tertinggi ada di Jawa karena prevalensinya rendah.
7. Model menangkap pola musiman dan spasial dengan baik, tetapi angka PR-AUC tinggi perlu dibaca bersama prevalensi, latensi label, peralihan produk FIRMS, dan dominasi fitur scar.
8. Secara operasional, model paling tepat dipakai sebagai daftar prioritas dan skrining awal, bukan sebagai bukti pasti terjadinya kebakaran.
