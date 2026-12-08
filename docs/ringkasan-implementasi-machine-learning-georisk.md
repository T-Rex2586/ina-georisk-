# Ringkasan Implementasi Machine Learning GeoRisk

## Dari Goal sampai Retraining

**Untuk:** mahasiswa Sains Data yang mempresentasikan bagian machine learning GeoRisk  
**Tanggal snapshot:** 9 Desember 2026  
**Fokus:** implementasi ML yang benar-benar berjalan di repository dan Azure  
**Dokumen pendukung:** `docs/bab3-4-pengembangan-model-machine-learning.md`, `docs/bab4-3-hasil-pengembangan-evaluasi-model-machine-learning.md`, `docs/bab4-4-hasil-deployment-model-implementasi-inference-dan-retraining.md`, `docs/arsitektur-sistem.md`

---

## 0. Cara Membaca Dokumen Ini

Dokumen ini bukan naskah bab baru. Dokumen ini adalah **handbook belajar dan bahan presentasi**. Isinya merangkum implementasi ML dari awal sampai akhir:

1. masalah dan goal,
2. data dan label,
3. fitur dan dataset,
4. training dan evaluasi,
5. deployment dan inference,
6. retraining dan gate,
7. batasan dan cara menjawab pertanyaan.

Ada beberapa angka yang harus dibedakan sejak awal. Jangan mencampurnya saat presentasi.

| Hal yang sering tertukar | Angka yang benar | Keterangan |
|---|---|---|
| Model v1 vs model final | v1 PR-AUC **0,6353**; final PR-AUC **0,9079** | v1 adalah eksperimen awal; final adalah model lean D0–D2 |
| Jumlah fitur | **35 kandidat**, **34 fitur model** | `hotspot_count` dikeluarkan; `province` bukan fitur |
| Snapshot metrik | **54.340 baris** | Snapshot 4 Desember 2026 yang dipakai `metrics.json` |
| Snapshot fitur lebih baru | **54.568 baris** | Refresh 6 Desember 2026; tidak mengubah metrik model aktif |
| Model aktif live | `lgbm-province-lean-20261206T054620Z` | Metriknya sama dengan model final 0,9079 |
| Test period | **1 Juli–21 September 2026** | 83 hari efektif; label berhenti 21 September 2026 |

Kalimat kunci:

> Model final adalah LightGBM lean D0–D2 dengan 34 fitur, dilatih pada data provinsi-hari, mencapai PR-AUC 0,9079 pada test 2026 H2, dan disajikan melalui Azure Function App. Angka itu bukan accuracy dan tidak boleh dipakai untuk mengklaim model selalu benar.

---

## 1. Elevator Pitch

### Versi 30 detik

> Saya mengerjakan bagian machine learning GeoRisk, yaitu model prediksi risiko kebakaran hutan dan lahan level provinsi untuk hari ini sampai dua hari ke depan. Model memakai data hotspot NASA FIRMS, cuaca dan kualitas udara Open-Meteo, serta label bekas terbakar MCD64A1. Model final adalah LightGBM dengan 34 fitur, mencapai PR-AUC 0,9079 pada test 2026 H2, dan disajikan lewat Azure Function App. Retraining dijalankan harian tetapi bergate: hanya berjalan jika data segar dan ada label baru yang lolos validasi.

### Versi 2 menit

> GeoRisk adalah platform pemantauan lingkungan dan risiko karhutla. Bagian ML saya menjawab pertanyaan: “provinsi mana yang berisiko mengalami hotspot kuat atau sedang dalam jendela D, D+1, dan D+2?”
>
> Saya membangun dataset provinsi-hari dari empat sumber: NASA FIRMS untuk hotspot, Open-Meteo Weather untuk cuaca, Open-Meteo Air Quality untuk polutan, dan MCD64A1 untuk label bekas terbakar. Label tidak hanya bertanya “apakah ada hotspot”, tetapi “apakah hotspot itu didukung bukti scar”. Karena itu targetnya lebih konservatif.
>
> Dataset final berisi 54.340 baris, 38 provinsi, 1.430 hari. Model final adalah LightGBM lean dengan 34 fitur, tanpa fitur `province` dan tanpa `hotspot_count`. Pada test 1 Juli–21 September 2026, model mencapai PR-AUC 0,9079, ROC-AUC 0,9474, Brier 0,0847, dan lift 2,55 kali di atas prevalensi dasar. Untuk operasional, top-5 menghasilkan precision 88,19% dan top-10 menghasilkan precision 78,43%.
>
> Model disajikan lewat Function App Python `georisk-province-func` dengan pointer `current.json`. Retraining harian memakai 15 freshness checks, Azure ML job, promotion gate, dan pointer switching. Kalau gate gagal, retrain dilewati, tetapi data serving tetap diperbarui. Jadi model dan data punya siklus yang terpisah.

### Versi 5 menit

Gunakan urutan:

1. **Masalah:** kebakaran lahan tersebar, data hotspot banyak, tetapi tidak semua hotspot menjadi kebakaran.
2. **Goal:** memprioritaskan provinsi berisiko D0–D2, bukan memprediksi titik api exact.
3. **Data:** FIRMS + Open-Meteo + MCD64A1; MAGMA tidak dipakai untuk ML.
4. **Label:** hotspot kuat/sedang D–D+2 yang dikonfirmasi scar; NULL jika coverage tidak lengkap.
5. **Fitur:** 34 fitur dari hotspot, scar, cuaca, kualitas udara, dan riwayat.
6. **Model:** LightGBM lean, kalibrasi isotonic, top-5/top-10.
7. **Hasil:** PR-AUC 0,9079; top-5 precision 88,19%; top-10 recall 58,07%.
8. **Deployment:** Function App, pointer model, 8 route, BFF.
9. **Retraining:** 15 gate, Azure ML, promotion gate, pointer.
10. **Batasan:** scar dominance, label latency, prevalence shift, bukan peringatan resmi.

---

## 2. Masalah yang Diselesaikan

### Problem statement

Kebakaran hutan dan lahan di Indonesia dipengaruhi oleh kondisi kering, hotspot, angin, hujan, kualitas udara, dan sejarah bekas terbakar. Data hotspot harian tersedia, tetapi jumlah titik panas bisa sangat banyak dan tidak semuanya menjadi kebakaran. Pengambil keputusan perlu **prioritas provinsi** untuk verifikasi dan patroli, bukan daftar titik api mentah.

### Goal model

> Memberi skor risiko level provinsi untuk jendela **D0–D2**: apakah akan ada hotspot kuat atau sedang pada hari ini, besok, atau lusa yang terkonfirmasi oleh bukti bekas terbakar MCD64A1.

### Yang model lakukan

- Menerima fitur provinsi-hari.
- Menghasilkan probabilitas 0–1.
- Memberi ranking provinsi per hari.
- Menentukan tier operasional: `SIAGA`, `WASPADA`, `NORMAL`.
- Menyediakan `top_drivers` untuk menjelaskan skor.

### Yang model tidak lakukan

- Tidak memprediksi lokasi titik api exact.
- Tidak memprediksi jumlah hotspot.
- Tidak menjadi peringatan resmi BMKG/BPBD.
- Tidak memakai MAGMA sebagai fitur.
- Tidak memakai data pribadi.
- Tidak melakukan streaming real-time; pipeline berjalan batch harian.

### Mengapa grain provinsi-hari

- Unit keputusan yang tersedia adalah provinsi, bukan piksel.
- Data cuaca, AQ, FIRMS, dan scar dapat diagregasi ke provinsi.
- Model bisa memberi daftar prioritas harian.
- Trade-off: variasi internal provinsi besar, terutama Kalimantan dan Papua, tidak tertangkap.

---

## 3. Posisi ML dalam Arsitektur GeoRisk

GeoRisk punya dua jalur data yang harus dibedakan:

```text
Jalur dashboard/web
  Sumber -> Bronze -> Silver -> Gold platform (8 dataset)
       -> Azure Functions Node 20 -> React/SWA

Jalur prediksi ML
  Sumber -> Bronze/Silver -> Gold v2 (ml_province_day)
       -> Azure ML training/retraining
       -> model di Blob + current.json
       -> Function App Python georisk-province-func
       -> BFF /api/ml/* atau direct /api/risk
       -> halaman Prediksi / peta
```

### Dua Gold yang berbeda

| Aspek | Gold platform | Gold v2 |
|---|---|---|
| Tujuan | dashboard dan web | fitur dan model ML |
| Lokasi | container `gold` | container `georisk-ml/gold_v2` |
| Isi | 8 dataset dashboard/analytics | `ml_province_day.parquet`, serving |
| Pemakai | Azure Functions Node | Azure ML, Function App Python |
| Contoh | hotspot, AQI, volcano, KPI | fitur 35 kandidat, label D0–D2 |

**Jangan bilang** dashboard membaca Gold v2 atau model membaca Gold platform. Keduanya dipisahkan.

### Komponen utama

| Lapisan | Komponen | Peran |
|---|---|---|
| Sumber | NASA FIRMS | hotspot, FRP, brightness, confidence |
| Sumber | Open-Meteo Weather | suhu, kelembapan, hujan, angin, tekanan |
| Sumber | Open-Meteo Air Quality | PM2.5, PM10, CO, AQI |
| Sumber | MCD64A1 | label D0–D2 dan fitur scar |
| Orkestrasi | GitHub Actions | pipeline harian dan CI/CD |
| Orkestrasi | Azure ML workspace | ingest, feature, train, backtest |
| Transformasi | Synapse pipeline | Bronze → Silver → Gold platform |
| Penyimpanan | ADLS Gen2 `georisk` | bronze, silver, gold, synapse |
| Penyimpanan ML | container `georisk-ml` | gold_v2, feature_seed, models |
| Serving | Function App Python | 8 route model |
| Web | Static Web App + React | dashboard, peta, halaman Prediksi |
| Notifikasi | Timer Function + Telegram | alert dan digest |

### Yang tidak ada

- Tidak ada Azure Data Factory.
- Tidak ada Managed Online Endpoint.
- Tidak ada “GOLD PREDIKSI”.
- Tidak ada Event Hub/streaming.
- MAGMA bukan sumber fitur ML.
- Website bukan kanal alert resmi; website adalah dashboard.

---

## 4. Sumber Data dan Perannya

| Sumber | Data | Peran di ML | Catatan |
|---|---|---|---|
| NASA FIRMS | hotspot, FRP, brightness, confidence, satelit, jam | fitur hotspot dan sinyal utama | MODIS_SP dan MODIS_NRT |
| Open-Meteo Weather | suhu, RH, hujan, angin, tekanan | fitur cuaca | observasi historis |
| Open-Meteo Air Quality | PM2.5, PM10, CO, NO2, SO2, O3, US AQI | fitur kualitas udara | model CAMS, bukan stasiun resmi |
| MCD64A1 | burned area/scar | label dan fitur scar | latensi beberapa minggu/bulan |
| MAGMA/PVMBG | status gunung api | **tidak dipakai ML** | hanya dashboard |

### Mengapa MAGMA tidak dipakai

- Tidak ada API histori yang stabil untuk backfill.
- Parser live bermasalah.
- Status gunung api tidak relevan langsung dengan hotspot karhutla.
- Memasukkannya akan mengaburkan sumber data dan membuat klaim tidak akurat.

Kalimat presentasi:

> MAGMA ada di dashboard GeoRisk, tetapi bukan fitur model ML. Model hanya memakai FIRMS, Open-Meteo, dan MCD64A1.

---

## 5. Pipeline Data sampai Gold v2

### Alur

```text
12.00 WIB (05.00 UTC)
  GitHub Actions ml-pipeline.yml
        |
        +-- ingest_job.yml -> Bronze
        +-- Synapse pipeline -> Silver -> Gold platform
        +-- features_job.yml -> Gold v2 + _serving
        +-- freshness gate
        +-- train_job.yml (jika lolos)
        +-- promotion gate
        +-- verifikasi /api/health
```

### Lapisan data

| Lapisan | Isi | Perlakuan |
|---|---|---|
| Bronze | CSV/JSON mentah per slot | tidak diubah |
| Silver | Parquet bersih | deduplikasi, normalisasi |
| Gold platform | 8 dataset dashboard | siap saji untuk web |
| Gold v2 | `ml_province_day` | fitur dan label untuk ML |
| Serving | `latest.parquet`, `history.parquet` | dibaca Function App |

### Mengapa batch harian

- FIRMS dan Open-Meteo tersedia harian.
- MCD64A1 tidak real-time.
- Batch harian cukup untuk prioritas provinsi.
- Lebih murah dan lebih mudah diaudit daripada streaming.
- Tidak ada kebutuhan Event Hub/ADF.

### Data version

Setiap feature run punya versi eksplisit, misalnya:

```text
20261206T0544Z-47613425174
```

Data asset training memakai:

```text
ml-province-day-local:20261206T0544Z-47613425174
```

Bukan `@latest`. Ini penting untuk reproduksibilitas.

---

## 6. Definisi Label D0–D2

### Target

```text
label_d0_d2(t) = 1
  jika ada hotspot kuat/sedang pada D, D+1, atau D+2
  dan coverage MCD64A1 lengkap

label_d0_d2(t) = 0
  jika tidak ada hotspot kuat/sedang
  dan coverage lengkap

label_d0_d2(t) = NULL
  jika coverage MCD64A1 tidak lengkap
```

### Tier hotspot

| Tier | Gap scar–hotspot | Dihitung positif? |
|---|---:|---|
| Kuat | 0–3 hari | Ya |
| Sedang | 4–7 hari | Ya |
| Lemah | 8–14 hari | Tidak |
| Kandidat | >14 hari | Tidak |

### Aturan pencocokan

- Hotspot dicocokkan ke piksel MCD64A1 yang sama.
- Tanpa buffer.
- Jendela pencarian scar D−7 sampai D+7.
- Jika ada beberapa kandidat scar, pilih gap terkecil.
- Tie-break dibuat deterministik.

### Mengapa label ini penting

Label tidak sekadar “ada hotspot”. Label menuntut bukti bekas terbakar. Ini membuat target lebih dekat ke kebakaran lahan, tetapi juga membuat label bergantung pada kualitas dan latensi MCD64A1.

### NULL bukan 0

- `0` berarti tidak ada kebakaran dan coverage lengkap.
- `NULL` berarti tidak ada bukti yang cukup.
- Baris NULL **dibuang** dari training, bukan diisi 0.
- Jika diisi 0, model belajar dari ketiadaan observasi.

---

## 7. Dataset Final

### Ringkasan

| Item | Nilai |
|---|---:|
| Grain | provinsi × tanggal |
| Provinsi | 38 |
| Rentang fitur | 1 Januari 2023–30 November 2026 |
| Jumlah hari | 1.430 |
| Baris | **54.340** |
| Fitur kandidat | 35 |
| Fitur model | **34** |
| Baris berlabel | **42.279 (77,80%)** |
| Baris label tidak lengkap | 12.061 (22,20%) |
| Positif | **2.422** |
| Prevalensi pada baris berlabel | **5,73%** |
| Prevalensi seluruh baris | 4,46% |
| Duplikat `(province,date)` | 0 |
| Null pada 34 fitur | 0 |
| Label lengkap terakhir | **21 September 2026** |

### Distribusi per tahun

| Tahun | Baris fitur | Baris berlabel | Positif | Prevalensi | Kelengkapan label |
|---|---:|---:|---:|---:|---:|
| 2023 | 13.870 | 11.856 | 679 | 5,73% | 85,48% |
| 2024 | 13.908 | 13.062 | 435 | 3,33% | 93,92% |
| 2025 | 13.870 | 7.329 | 20 | 0,27% | 52,84% |
| 2026 | 12.692 | 10.032 | 1.288 | 12,84% | 79,04% |
| **Total** | **54.340** | **42.279** | **2.422** | **5,73%** | **77,80%** |

### Distribusi per bulan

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

Pola musiman sangat kuat. Prevalensi memuncak pada September. Ini sebabnya test 2026 H2 punya prevalensi jauh lebih tinggi daripada validasi.

### Distribusi per pulau

| Pulau | Baris berlabel | Positif | Prevalensi |
|---|---:|---:|---:|
| Kalimantan | 5.542 | 669 | **12,07%** |
| Bali–Nusa | 3.363 | 324 | 9,63% |
| Maluku | 2.304 | 171 | 7,42% |
| Sumatra | 10.926 | 616 | 5,64% |
| Papua | 6.819 | 326 | 4,78% |
| Sulawesi | 6.788 | 190 | 2,80% |
| Jawa | 6.537 | 126 | 1,93% |

### Provinsi dengan prevalensi tertinggi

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

Enam provinsi tidak memiliki positif pada data berlabel: Bengkulu, Banten, DKI Jakarta, DI Yogyakarta, Papua, dan Sulawesi Barat. Untuk provinsi tanpa positif, PR-AUC per provinsi tidak dapat dihitung; evaluasi dilakukan pada level pulau/agregat.

### Split temporal

| Split | Baris | Positif | Prevalensi | Rentang efektif | Fungsi |
|---|---:|---:|---:|---|---|
| Train | 32.171 | 1.134 | 3,52% | 8 Jan 2023–29 Des 2025 | training |
| Validasi | 6.802 | 162 | 2,38% | 1 Jan–28 Jun 2026 | early stopping, kalibrasi, tuning |
| Test | 3.154 | 1.121 | **35,54%** | 1 Jul–21 Sep 2026 | evaluasi akhir |

Purge dua hari diterapkan di akhir train dan validasi karena label memakai jendela D–D+2.

---

## 8. Fitur Model

### 34 fitur final

| Kelompok | Fitur | Jumlah |
|---|---|---:|
| Hotspot | `n_night`, `n_satellite`, `frp_mean`, `frp_max`, `frp_p95`, `brightness_mean`, `confidence_max`, `confidence_mean`, `hour_of_max_frp`, `hour_sin`, `hour_cos` | 11 |
| Scar | `scar_pixels`, `scar_area_km2`, `scar_pixels_cum`, `scar_area_km2_cum`, `scar_pixels_30d`, `days_since_scar` | 6 |
| Cuaca | `temp_max`, `temp_min`, `rh_mean`, `precip_sum`, `wind_speed_max`, `wind_direction_mean`, `pressure_mean` | 7 |
| Kualitas udara | `pm25_max`, `pm10_mean`, `co_mean`, `us_aqi_max` | 4 |
| Riwayat | `hotspot_lag1`, `hotspot_lag3`, `frp_lag1`, `precip_3d`, `precip_7d`, `dry_days_7d` | 6 |
| **Total** |  | **34** |

### Fitur yang dikeluarkan

| Fitur | Alasan |
|---|---|
| `province` | agar model tidak menghafal identitas wilayah |
| `hotspot_count` | agar model lean tidak bergantung pada sinyal hotspot hari D yang sangat dekat dengan nowcast |

### Catatan fitur

- `days_since_scar` memakai 9999 jika tidak ada scar, bukan NULL.
- Tidak ada null pada 34 fitur final.
- LightGBM tidak membutuhkan scaling.
- Tidak ada SMOTE.
- Kolom label dan audit tidak masuk fitur.

### Kelompok fitur dan gain

| Kelompok | Gain total | Proporsi |
|---|---:|---:|
| Scar | 100.105,25 | **81,26%** |
| Hotspot | 10.598,80 | 8,60% |
| Cuaca | 5.501,99 | 4,47% |
| Riwayat | 4.995,47 | 4,06% |
| Kualitas udara | 1.984,20 | 1,61% |
| **Total** | **123.185,71** | **100%** |

### Top fitur

| Peringkat | Fitur | Gain | Proporsi |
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

Tiga fitur scar teratas menyumbang **79,37%** gain. Ini temuan penting sekaligus peringatan yang harus disampaikan jujur.

---

## 9. Model Final dan Training

### Mengapa LightGBM

- Data tabular, 54 ribu baris, 34 fitur.
- Mampu menangkap interaksi non-linear.
- Cepat dan ringan untuk batch harian.
- Tidak butuh GPU.
- Feature importance tersedia.
- Baseline logistic sudah 0,8873; LightGBM memberi tambahan sinyal non-linear.
- Deep learning tidak memberi keuntungan yang jelas untuk ukuran data ini dan lebih sulit dioperasikan.

### Konfigurasi

| Komponen | Nilai |
|---|---|
| Algoritma | LightGBM `LGBMClassifier` |
| Objective | `binary` |
| Metrik training | `average_precision` |
| Fitur | 34 |
| `num_leaves` | 15 |
| `learning_rate` | 0,03 |
| `n_estimators` | 2.000 |
| `min_child_samples` | 20 |
| `feature_fraction` | 0,8 |
| `lambda_l2` | 1,0 |
| `scale_pos_weight` | 1 |
| `random_state` | 42 |
| `deterministic` | true |
| `force_col_wise` | true |
| Early stopping | 50 ronde |
| Iterasi terbaik | 145 |
| Kalibrasi | isotonic regression |
| Ambang operasional | top-5 Siaga, top-10 Waspada |
| Ukuran model | ±256–262 KB |

### Pemilihan hyperparameter

Grid 18 kombinasi:

- `num_leaves`: 15, 31, 63
- `min_child_samples`: 20, 50
- `feature_fraction`: 0,6; 0,8; 1,0

Konfigurasi terbaik menurut PR-AUC validasi: `num_leaves=15`, `min_child_samples=20`, `feature_fraction=0,8`.

### Mengapa model lean

Model lean **bukan** model dengan angka test tertinggi. Dua ablation tunggal justru sedikit lebih tinggi:

- tanpa `hotspot_count`: 0,9164
- tanpa `province`: 0,9216
- lean final: 0,9079

Model lean dipilih karena:

- tidak bergantung pada identitas provinsi,
- tidak bergantung pada hotspot hari D,
- tetap mempertahankan scar,
- lebih stabil untuk serving,
- lebih mudah dijelaskan.

Ini contoh keputusan yang menyeimbangkan performa, robustness, dan interpretabilitas—bukan sekadar mengejar angka.

---

## 10. Baseline dan Ablation

### Baseline pada test 2026 H2

| Model | PR-AUC | ROC-AUC | Catatan |
|---|---:|---:|---|
| Klimatologi provinsi-bulan | 0,6581 | 0,7708 | baseline musim |
| Hotspot-only | 0,7914 | 0,8506 | hanya `hotspot_count` |
| Logistic Regression | 0,8873 | 0,9093 | fitur lengkap + scaling |
| LightGBM penuh | 0,8996 | 0,9456 | semua kandidat |
| **LightGBM lean final** | **0,9079** | **0,9474** | 34 fitur |

### Ablation

| Uji | PR-AUC | Interpretasi |
|---|---:|---|
| LightGBM penuh | 0,8996 | acuan |
| Tanpa `hotspot_count` | 0,9164 | tidak turun |
| Tanpa `province` | 0,9216 | ada indikasi memorisasi wilayah |
| Tanpa scar | 0,8433 | scar berkontribusi nyata |
| `F_early` (fitur sampai D−1) | 0,9019 | tidak ada lompatan mencurigakan |
| **Lean final** | **0,9079** | model yang dipakai |

Kalimat presentasi:

> Baseline hotspot-only sudah 0,7914, jadi sinyal persistensi hotspot kuat. LightGBM lean menambah nilai, tetapi keunggulannya bukan lompatan ajaib. Logistic Regression juga sudah 0,8873, yang menunjukkan sebagian sinyal bisa ditangkap dengan model sederhana.

---

## 11. Metrik Evaluasi dan Hasil

### Mengapa PR-AUC

Kelas positif tidak seimbang dan prevalensi berubah antar musim. Accuracy bisa menyesatkan. PR-AUC fokus pada kelas positif dan lebih informatif untuk alert.

### Cara menjelaskan metrik

| Metrik | Arti sederhana | Arah |
|---|---|---|
| PR-AUC | kualitas ranking pada kelas positif | makin tinggi makin baik |
| ROC-AUC | kemampuan ranking di semua threshold | makin tinggi makin baik |
| Brier | mean squared error probabilitas | makin rendah makin baik |
| Log loss | penalti untuk probabilitas salah yang percaya diri | makin rendah makin baik |
| ECE | selisih kalibrasi probabilitas | makin rendah makin baik |
| Lift | PR-AUC dibagi prevalensi | makin tinggi makin baik |
| Precision@k | proporsi alert yang benar | makin tinggi makin baik |
| Recall@k | proporsi positif yang tertangkap | makin tinggi makin baik |
| F2 | precision–recall yang condong ke recall | makin tinggi makin baik |

### Hasil validasi dan test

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

### Cara membaca perbedaan validasi vs test

- Validasi prevalensi 2,38%; test 35,54%.
- PR-AUC mentah tidak sebanding langsung.
- Baseline PR-AUC kira-kira sebesar prevalensi.
- Lift test 2,55× menunjukkan model masih jauh di atas baseline.
- PR-AUC test tinggi sebagian karena prevalensi test tinggi.
- Jangan bilang “model 90,79% akurat”.

### Top-k operasional

| Budget | Alert/hari | Total alert | TP | FP | Precision | Recall | F2 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Top-1 | 1 | 83 | 80 | 3 | 0,9639 | 0,0714 | 0,0876 |
| Top-3 | 3 | 249 | 233 | 16 | 0,9357 | 0,2079 | 0,2461 |
| **Top-5 (Siaga)** | 5 | 415 | 366 | 49 | **0,8819** | **0,3265** | 0,3735 |
| **Top-10 (Waspada)** | 10 | 830 | 651 | 179 | **0,7843** | **0,5807** | 0,6125 |
| Top-15 | 15 | 1.245 | 860 | 385 | 0,6908 | 0,7672 | 0,7506 |
| Top-20 | 20 | 1.660 | 1.009 | 651 | 0,6078 | 0,9001 | 0,8211 |

Top-10 confusion matrix:

- TP = 651
- FP = 179
- FN = 470
- TN = 1.854

Kalimat presentasi:

> Top-5 sangat presisi: 88,19% alert benar. Tetapi hanya menangkap 32,65% positif. Top-10 menangkap 58,07% dengan precision 78,43%. Jadi model ini daftar prioritas, bukan deteksi lengkap.

### Event-level

Pada ambang skor tinggi (kuantil 80% skor test, 0,875):

- event recall 0,7431
- event precision 0,9831
- 12 hari alarm palsu

Definisi event-level lebih longgar: prediksi dianggap benar jika berada dalam ±1 hari dari kejadian.

### Kalibrasi

| Rentang skor | Baris | Rata-rata prediksi | Frekuensi aktual | Selisih |
|---|---:|---:|---:|---:|
| 0–5% | 1.367 | 0,0061 | 0,0234 | −0,0173 |
| 5–25% | 436 | 0,1347 | 0,1743 | −0,0396 |
| 25–50% | 273 | 0,3695 | 0,3883 | −0,0188 |
| 50–75% | 328 | 0,6503 | 0,5915 | +0,0588 |
| 75–90% | 199 | 0,8505 | 0,8744 | −0,0239 |
| 90–100% | 551 | 1,0000 | 0,9782 | +0,0218 |

ECE 0,0271 menunjukkan kalibrasi cukup baik. Model sedikit over-confident pada skor sangat tinggi dan under-confident pada skor sangat rendah.

### Per pulau

| Pulau | Baris | Positif | Prevalensi | PR-AUC | ROC-AUC | Lift |
|---|---:|---:|---:|---:|---:|---:|
| Kalimantan | 415 | 299 | 72,05% | **0,9846** | 0,9679 | 1,37× |
| Maluku | 166 | 109 | 65,66% | 0,9649 | 0,9400 | 1,47× |
| Sumatra | 830 | 259 | 31,20% | 0,9118 | 0,9616 | 2,92× |
| Papua | 498 | 199 | 39,96% | 0,8873 | 0,9238 | 2,22× |
| Bali–Nusa | 249 | 67 | 26,91% | 0,7860 | 0,8977 | 2,92× |
| Sulawesi | 498 | 142 | 28,51% | 0,7412 | 0,8954 | 2,60× |
| Jawa | 498 | 46 | 9,24% | 0,7407 | 0,9377 | **8,02×** |

Poin penting:

- Kalimantan PR-AUC tinggi karena prevalensi tinggi.
- Jawa PR-AUC lebih rendah, tetapi lift 8,02× karena prevalensi rendah.
- Jangan menyimpulkan kualitas hanya dari PR-AUC mentah.

### Per bulan

| Periode | Produk | Baris | Positif | Prevalensi | PR-AUC | ROC-AUC | Lift |
|---|---|---:|---:|---:|---:|---:|---|
| Juli 2026 | MODIS_SP | 1.178 | 189 | 16,04% | 0,7330 | 0,9092 | 4,57× |
| Agustus 2026 | MODIS_SP | 1.178 | 509 | 43,21% | 0,9181 | 0,9356 | 2,12× |
| 1–21 September 2026 | MODIS_NRT | 798 | 423 | 53,01% | **0,9437** | 0,9576 | 1,78× |

PR-AUC naik dari Juli ke September, tetapi lift turun karena prevalensi naik lebih cepat. Peralihan MODIS_SP ke MODIS_NRT juga dapat mengubah sensitivitas deteksi.

### Rolling-origin retraining

| Fold | Train sampai | Validasi | Test | Baris test | Positif | Prevalensi | PR-AUC | ROC-AUC | Brier | Lift | Top-10 precision | Top-10 recall |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| F1 | 31 Des 2023 | 2024 H1 | 2024 H2 | 2.812 | 282 | 10,03% | 0,5644 | 0,9338 | 0,0571 | 5,63× | 0,2772 | 0,9043 |
| F2 | 30 Jun 2025 | 2025 H2 | 2026 Q1 | 3.420 | 117 | 3,42% | 0,6618 | 0,9585 | 0,0179 | 19,35× | 0,1256 | 0,9658 |
| F3 | 31 Des 2025 | 2026 H1 | 2026 H2 | 3.154 | 1.121 | 35,54% | **0,9079** | **0,9474** | 0,0847 | 2,55× | **0,7843** | 0,5807 |

Jangan hanya menampilkan F3. F1 dan F2 menunjukkan performa berubah menurut periode. F2 punya lift sangat tinggi karena prevalensi rendah, tetapi precision top-10 hanya 0,1256. F3 punya precision tinggi, tetapi recall lebih rendah.

---

## 12. Analisis Prediksi Risiko

### Pola musiman

- Rata-rata prediksi nasional harian berkorelasi **0,9629** dengan proporsi provinsi positif pada hari yang sama.
- Korelasi dihitung pada 83 hari test.
- Ini menunjukkan model mengikuti dinamika musiman agregat.
- Korelasi tinggi berlaku pada periode test berprevalensi tinggi; jangan generalisasi ke semua musim.

### Provinsi dengan proporsi positif tertinggi pada test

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

Sembilan provinsi tidak memiliki positif selama test: Bali, Banten, Bengkulu, DKI Jakarta, DI Yogyakarta, Papua, Sulawesi Barat, Sumatera Barat, dan Sumatera Utara. Model memberi skor rendah pada sebagian besar provinsi tersebut.

### Hubungan skor dan kejadian tidak sempurna

- Nusa Tenggara Timur: 47 positif (56,63%), rata-rata prediksi 0,6626.
- Riau: 43 positif (51,81%), rata-rata prediksi 0,4070.

Artinya skor absolut tidak identik dengan proporsi historis. Ranking harian bisa berubah tergantung kondisi.

### Trade-off alert

| Pilihan | Precision | Recall | Cocok untuk |
|---|---:|---:|---|
| Top-5 | 88,19% | 32,65% | kapasitas tindak lanjut terbatas |
| Top-10 | 78,43% | 58,07% | watchlist lebih luas |
| Top-20 | 60,78% | 90,01% | verifikasi lapangan besar |

Model sebaiknya diposisikan sebagai **skrining awal untuk memprioritaskan patroli dan verifikasi**, bukan kepastian kejadian.

---

## 13. Artefak Model

### File artefak training

| File | Fungsi |
|---|---|
| `model.pkl` | model LightGBM |
| `preprocessor.pkl` | preprocessing fitur |
| `calibration.pkl` | kalibrasi isotonic |
| `feature_list.json` | 34 fitur |
| `thresholds.json` | top-5/top-10 |
| `metadata.json` | versi, split, waktu training |
| `metrics.json` | metrik validasi/test |
| `predictions_test.parquet` | prediksi test untuk audit |

### File yang dipromosikan ke serving

Function App hanya membutuhkan:

```text
model.pkl
preprocessor.pkl
calibration.pkl
feature_list.json
thresholds.json
metadata.json
metrics.json
```

`predictions_test.parquet` tidak ikut karena tidak dibutuhkan saat inference.

### Pointer dan state

| Berkas | Isi | Peran |
|---|---|---|
| `current.json` | run_id, path, model_version | model aktif |
| `champion.json` | run champion + metrik | pembanding kandidat |
| `state.json` | data version, tanggal, hash, metrik | pembanding gate |
| `candidate.json` | kandidat ditolak | audit |

Contoh `current.json` live:

```json
{
  "run_id": "20261206T054620Z",
  "path": "models/province-d0d2/20261206T054620Z",
  "model_version": "20261206T054620Z",
  "updated_at": "2026-12-06T05:46:24.265670+00:00"
}
```

### Prinsip versi

- Setiap training menghasilkan direktori run baru.
- Model version: `lgbm-province-lean-<run_id>`.
- Data version eksplisit, bukan `@latest`.
- Model lama tidak ditimpa.
- Rollback dengan mengubah pointer.

---

## 14. Deployment Model

### Target deployment

| Item | Nilai |
|---|---|
| Function App | `georisk-province-func` |
| Resource group | `rg-georisk` |
| Lokasi | East Asia |
| Plan | Linux Consumption |
| Runtime | Python 3.12 |
| Route | 8 |
| Identity | system-assigned managed identity |
| Izin | `Storage Blob Data Reader` pada storage `georisk` |
| Model | `georisk-ml/models/province-d0d2/<run_id>/` |
| Serving | `georisk-ml/gold_v2/_serving/` |

Function App lama `georisk-platform-func` yang memakai Flex Consumption **tidak dipakai** karena deployment zip/Kudu ditolak. Yang benar-benar berjalan adalah Linux Consumption.

### App settings utama

| Setting | Nilai |
|---|---|
| `MODEL_ACCOUNT` | `georisk` |
| `MODEL_CONTAINERS` | `georisk-ml` |
| `MODEL_BASE` | `models/province-d0d2` |
| `MODEL_POINTER` | `models/province-d0d2/current.json` |
| `MODEL_PATH` | `models/province-d0d2/lean-20261204` |
| `MODEL_REFRESH_SECONDS` | `300` |
| `SERVING_PREFIX` | `gold_v2/_serving` |
| `SCM_DO_BUILD_DURING_DEPLOYMENT` | `true` |

Catatan: `TOP_K_SIAGA` dan `TOP_K_WASPADA` tidak dibaca langsung oleh `score_province.py`; nilai top-k berasal dari `thresholds.json`.

### Build dan deploy

- Workflow: `.github/workflows/deploy-function.yml`
- Build zip: `python -m scripts.build_functionapp`
- Deploy: `az functionapp deployment source config-zip --build-remote true`
- Zip berisi 8 file kode, sekitar 8,9 KB.
- Model **tidak** ada di zip.
- Remote build wajib agar dependency Python terpasang.
- Health check 20 percobaan × 10 detik.

### Mengapa model tidak dibundel di zip

- Model tinggal di Blob.
- Promosi model cukup mengubah `current.json`.
- Tidak perlu deploy ulang Function App.
- Model lama tetap tersimpan.
- Rollback lebih mudah.

### Alur pemuatan model

```text
Cold start
  -> baca current.json
  -> unduh 7 file model
  -> init score_province
  -> siap melayani

Setiap request
  -> cek pointer tiap 300 detik
  -> jika run_id berubah, muat ulang model tanpa restart
```

Data serving di-cache 600 detik. Model dan data punya siklus berbeda.

---

## 15. Endpoint API

### Delapan route Function App

| Method | Route | Auth | Fungsi |
|---|---|---|---|
| GET | `/api/health` | anonymous | status, model path, pointer |
| GET | `/api/provinces` | anonymous | 38 provinsi + centroid |
| GET | `/api/risk` | anonymous | adapter kartu UI |
| GET | `/api/risk/latest` | anonymous | 38 prediksi + rank/tier |
| GET | `/api/risk/history` | anonymous | riwayat satu provinsi |
| GET | `/api/series` | anonymous | data grafik |
| GET | `/api/model/meta` | anonymous | versi, metrik, fitur |
| POST | `/api/predict` | function key | batch inference |

### Kontrak penting

- `score` = probabilitas × 100; `0,3` berarti 0,3%.
- `confidence` = probabilitas 0–1.
- `drivers[].weight` di adapter dibagi rata, **bukan feature importance**.
- `model.trainedAt` di `/api/risk` null; tanggal training di `/api/model/meta`.
- `days` di `/api/risk` diterima, tetapi horizon tetap 3 hari.
- `/api/risk/latest` menerima nama provinsi.
- `/api/risk/history` dan `/api/series` menerima nama provinsi.
- `/api/provinces` tidak mengembalikan kode provinsi.
- `POST /api/predict` membutuhkan 34 fitur; satu baris menghasilkan `rank: null` dan `tier: NORMAL`.

### Tier dan level UI

| Kondisi | Tier | `risk_flag` | Level UI |
|---|---|---:|---|
| Rank ≤ 5 dan p ≥ 0,10 | `SIAGA` | 1 | `tinggi` |
| Rank ≤ 10 dan p ≥ 0,05 | `WASPADA` | 0 | `sedang` |
| p ≥ 0,50 | mengikuti tier | 0/1 | `ekstrem` |
| Lainnya | `NORMAL` | 0 | `rendah` |

`risk_flag` bukan “ada kebakaran”; hanya menandai `SIAGA`.

### BFF dan frontend

Dua jalur:

1. Kartu risiko peta/wilayah langsung ke Function App:
   - `GET /api/risk?province=33`
   - `GET /api/model/meta`
2. Dashboard prediksi lewat BFF:
   - `GET /api/ml/risk`
   - `GET /api/ml/risk/latest`
   - `GET /api/ml/risk/history`
   - `GET /api/ml/model/meta`
   - `GET /api/ml/series`
   - `POST /api/ml/predict`

Environment:

- `VITE_SHOW_MLOPS=true`
- `VITE_ML_API_BASE_URL=https://georisk-province-func.azurewebsites.net`
- `ML_API_BASE_URL` di Static Web App
- `ML_FUNCTION_KEY` hanya server/BFF
- `ML_TOKEN_SECRET` dan `ML_REGISTRATION_KEY` hanya API eksternal

Jika endpoint gagal, frontend mengembalikan `null` dan menampilkan “belum aktif”; tidak mengarang angka.

### Pemetaan Papua

Model memakai 38 provinsi; data web lama memakai 34. Enam provinsi Papua memakai kode khusus:

| Provinsi | Kode model | Kode web lama |
|---|---|---|
| Papua | `91-A` | `91` |
| Papua Barat | `92-A` | `92` |
| Papua Pegunungan | `91-B` | belum ada |
| Papua Selatan | `91-C` | belum ada |
| Papua Tengah | `91-D` | belum ada |
| Papua Barat Daya | `92-B` | belum ada |

### Bukti live 9 Desember 2026

| Uji | Hasil |
|---|---|
| `/api/health` | 200; model path `models/province-d0d2/20261206T054620Z` |
| `/api/model/meta` | 200; versi `lgbm-province-lean-20261206T054620Z`; PR-AUC 0,9079; 34 fitur |
| `/api/risk/latest` | 200; 38 provinsi; `valid_date` 2026-12-08 |
| `/api/risk?province=33` | 200; Jawa Tengah; score 0,3; level rendah |
| `/api/risk/history?province=Riau&days=5` | 200; 5 titik |
| `/api/series?province=Riau&...` | 200; 8 titik |
| `POST /api/predict` 3 baris | 200; prediksi batch |
| BFF `/api/ml/risk/latest` | 200; 38 provinsi |
| BFF `/api/ml/model/meta` | 200; versi dan metrik |

Pada 9 Desember 2026, semua 38 provinsi `NORMAL` karena probabilitas tertinggi hanya 0,0026. Ini bukan bug; tanggal 8 Desember berada di musim hujan dan ambang minimum tidak terpenuhi.

Latency warm yang terukur:

- `/api/health` sekitar 0,40 detik.
- `/api/risk/latest` sekitar 0,74 detik.
- BFF `/api/ml/risk/latest` sekitar 0,73 detik.

Cold start Linux Consumption dapat mencapai 4–5 detik. Frontend memakai timeout 20 detik.

---

## 16. Retraining dan Gate

### Prinsip

Retraining tidak dijalankan buta setiap hari. Pipeline harian **mencoba** retraining, lalu gate menentukan apakah training benar-benar dijalankan.

```text
12.00 WIB
  -> ingest
  -> Gold platform
  -> Gold v2 + serving
  -> freshness gate
       gagal -> retrain skip, serving tetap update
       lolos -> data asset versi eksplisit
              -> Azure ML train_job
              -> promotion gate
                   ditolak -> candidate.json
                   diterima -> current.json
  -> verifikasi health
```

### 15 freshness checks

| No | Pemeriksaan | Aturan |
|---:|---|---|
| 1 | `validation_passed` | validasi dataset true |
| 2 | `rows_positive` | jumlah baris > 0 |
| 3 | `label_complete_rate` | minimal 0,75 |
| 4 | `latest_date` | tanggal terbaru ada |
| 5 | `requested_end_reached` | lag maksimal 2 hari |
| 6 | `weather_fresh` | cuaca lag maksimal 2 hari |
| 7 | `air_quality_fresh` | AQ lag maksimal 2 hari |
| 8 | `firms_fresh` | FIRMS lag maksimal 3 hari |
| 9 | `scar_available` | tanggal scar tersedia |
| 10 | `new_features` | fitur lebih baru dari state |
| 11 | `row_count_stable` | minimal 90% run sebelumnya |
| 12 | `new_hash` | SHA-256 berbeda dari champion |
| 13 | `new_labels` | label lebih baru dari champion |
| 14 | `feature_schema_stable` | jumlah fitur sama |
| 15 | `feature_config_stable` | hash konfigurasi sama |

Jika `state.json` belum ada, gate masuk mode bootstrap dan menjalankan retrain pertama.

### Jika gate gagal

- Data asset baru tidak dibuat.
- Retrain tidak dijalankan.
- Model champion tidak berubah.
- Fitur dan `_serving` tetap diperbarui.
- Workflow mencatat warning.
- Pipeline tidak dianggap gagal total.

Kegagalan yang sering terjadi: `new_labels`, karena MCD64A1 punya latensi. Ini normal.

### Azure ML training job

| Komponen | Nilai |
|---|---|
| Entrypoint | `src/pipelines/retrain_lean.py` |
| Compute | `georisk-cluster` |
| Environment | `georisk-training-env` |
| Model | LightGBM lean D0–D2 |
| Fitur | 34 |
| Data | `ml-province-day-local:<DATA_VERSION>` |
| Output | artefak per `run_id` |

### Split produksi

Retraining harian memakai default split yang sama:

- Train sampai 31 Desember 2025.
- Validasi 1 Januari–30 Juni 2026.
- Test 1 Juli–28 September 2026.
- Purge 2 hari.

Ini adalah **fixed split**. Rolling-origin tiga fold adalah eksperimen terpisah melalui `backtest_job.yml`, bukan perilaku otomatis harian.

### Promotion gate

| Syarat | Aturan |
|---|---|
| Champion belum ada | kandidat pertama dipromosikan |
| PR-AUC kandidat | ≥ champion − 0,005 |
| Brier kandidat | ≤ champion + 0,005 |
| PR-AUC minimum | ≥ 0,5 |
| Data berubah | SHA-256 berbeda |

Promotion gate bersifat **non-inferiority**, bukan “harus lebih baik”.

Jika diterima:

- artefak diunggah ke `models/province-d0d2/<run_id>/`,
- `champion.json` diperbarui,
- `current.json` diubah,
- `state.json` diperbarui.

Jika ditolak:

- `candidate.json` ditulis,
- champion dan current tidak berubah.

### Bukti implementasi 6–9 Desember 2026

| Item | Nilai |
|---|---|
| Run aktif | `20261206T054620Z` |
| Model version | `lgbm-province-lean-20261206T054620Z` |
| Training | 2026-12-06 05:46:21 UTC |
| Data version | `20261206T0544Z-47613425174` |
| Tanggal data | 2026-11-30 |
| Label lengkap terakhir | 2026-09-21 |
| Baris training | 54.340 |
| Feature count state | 35 kandidat |
| Fitur model | 34 |
| PR-AUC test | 0,9079 |
| ROC-AUC test | 0,9474 |
| Brier test | 0,0847 |
| Serving live | `valid_date` 2026-12-08, 38 provinsi |

Pada 6 Desember 2026, job fitur 08.20 menghasilkan 54.568 baris. Gate gagal hanya pada `new_labels` karena label terakhir masih 21 September 2026. Retrain dilewati, tetapi serving diperbarui. Model 20261206 tetap aktif. Ini contoh konkret bahwa model dan data serving punya siklus berbeda.

Catatan `state.json`: `source: bootstrap-from-active-model` berarti state gate diinisialisasi dari model yang sudah aktif saat pointer mulai dipakai. Setelah itu retraining mengikuti gate normal.

### Rollback

- Ubah `current.json` ke run sebelumnya.
- Function App memuat ulang dalam ≤300 detik atau setelah restart.
- Model lama tetap ada di Blob.
- Belum ada tombol rollback otomatis; masih manual.

---

## 17. Batasan yang Harus Disebut

| Batasan | Penjelasan | Cara menyampaikan |
|---|---|---|
| Granularitas provinsi | tidak menangkap variasi internal | “model memberi prioritas provinsi, bukan lokasi titik api” |
| Latensi MCD64A1 | label berhenti 21 Sep 2026 | “retrain menunggu label baru” |
| 22,20% label NULL | coverage tidak lengkap | “NULL dibuang, bukan diisi 0” |
| Prevalensi test 35,54% | jauh di atas validasi 2,38% | “jangan bandingkan PR-AUC mentah” |
| Scar dominance | 81,26% gain | “scar penting, tetapi perlu audit point-in-time” |
| Risiko informasi masa depan | scar dari MCD64A1, produk yang sama dengan label | “PR-AUC 0,9079 adalah performa snapshot scar lengkap” |
| Peralihan FIRMS | MODIS_SP ke MODIS_NRT | “sensitivitas deteksi berubah” |
| Fixed split produksi | belum rolling otomatis | “rolling-origin eksperimen terpisah” |
| Tanpa drift monitoring | belum ada job otomatis | “masih jadi pekerjaan lanjutan” |
| CORS `*` | demo | “belum dibatasi ke domain produksi” |
| Linux Consumption EOL 2028 | plan lama | “perlu migrasi” |
| Single-row tier | `rank` null, tier NORMAL | “tier butuh batch” |
| Model registry | belum penuh | “artefak di Blob + pointer” |
| Bukan peringatan resmi | model hanya skrining | “bukan pengganti BMKG/BPBD” |

### Penjelasan scar dominance

Ini bagian paling penting untuk presentasi kritis.

- Scar group menyumbang 81,26% gain.
- Tiga fitur scar teratas 79,37%.
- Scar berasal dari MCD64A1.
- Label juga berasal dari MCD64A1.
- Pada evaluasi historis, snapshot scar sudah lengkap.
- Bisa ada informasi yang belum tersedia saat prediksi real-time.
- Uji `F_early` (fitur sampai D−1) menghasilkan 0,9019, tidak jauh berbeda.
- Artinya model tidak sepenuhnya bergantung pada fitur hari D, tetapi risiko point-in-time belum hilang.
- Audit waktu ketersediaan scar tetap diperlukan.

Kalimat aman:

> Angka 0,9079 adalah performa pada snapshot scar yang lengkap. Untuk produksi real-time, perlu audit point-in-time agar tidak memakai scar yang belum terbit saat prediksi. Jadi angka ini bukan jaminan performa real-time.

---

## 18. Apa yang Boleh dan Tidak Boleh Diklaim

### Boleh diklaim

- Model LightGBM lean 34 fitur untuk risiko provinsi D0–D2.
- Dataset 54.340 baris, 38 provinsi, 1.430 hari.
- 42.279 baris berlabel; 2.422 positif; prevalensi 5,73%.
- PR-AUC test 2026 H2 0,9079; ROC-AUC 0,9474; Brier 0,0847.
- Lift 2,55×; bootstrap PR-AUC 95% 0,8895–0,9226.
- Top-5 precision 88,19%; top-10 recall 58,07%.
- Function App live dengan 8 route.
- Retraining harian bergate dengan 15 freshness checks.
- Model disajikan lewat pointer `current.json`.
- Gold platform dan Gold v2 terpisah.

### Tidak boleh diklaim

| Klaim salah | Koreksi |
|---|---|
| “Akurasi model 90,79%” | itu PR-AUC, bukan accuracy |
| “Model memprediksi lokasi titik api” | model level provinsi |
| “Model peringatan resmi BMKG/BPBD” | hanya skrining/prioritas |
| “MAGMA dipakai model” | MAGMA hanya dashboard |
| “Azure Data Factory” | tidak ada; pakai GitHub Actions + Azure ML |
| “Managed Online Endpoint” | serving pakai Function App |
| “Gold Prediksi” | tidak ada; prediksi dihitung saat request |
| “Website adalah kanal alert” | website dashboard; Telegram notifikasi |
| “Retrain setiap hari selalu menghasilkan model baru” | hanya jika gate lolos dan ada label baru |
| “Model memakai 54.568 baris” | metrik memakai 54.340 |
| “Model memakai 35 fitur” | 35 kandidat, 34 fitur |
| “Model memakai `province`” | `province` dikeluarkan |
| “0,9079 berlaku semua musim” | hanya test 2026 H2 |
| “Model sudah production-grade penuh” | masih ada batasan demo/operasional |

---

## 19. Struktur Presentasi 13 Slide

### Slide 1 — Judul

**Judul:** Prediksi Risiko Karhutla Level Provinsi D0–D2 dengan LightGBM dan MLOps Azure

**Isi:**

- Nama
- Program studi
- Proyek GeoRisk
- Fokus: machine learning

**Narasi:**

> Saya akan menjelaskan implementasi machine learning GeoRisk, mulai dari perumusan masalah, data, model, evaluasi, deployment, sampai retraining.

### Slide 2 — Masalah dan Goal

**Isi:**

- Hotspot banyak, tidak semua menjadi kebakaran.
- Butuh prioritas provinsi D0–D2.
- Bukan prediksi titik api exact.
- Bukan peringatan resmi.

**Narasi:**

> Tujuan model adalah membantu memprioritaskan provinsi yang perlu diverifikasi, bukan menggantikan peringatan resmi.

### Slide 3 — Arsitektur End-to-End

**Isi:**

- Sumber → Bronze → Silver → Gold platform/Gold v2.
- Azure ML training.
- Blob model + pointer.
- Function App.
- BFF/frontend.

**Narasi:**

> Ada dua jalur: dashboard memakai Gold platform, ML memakai Gold v2. Keduanya dipisahkan.

### Slide 4 — Data dan Label

**Isi:**

- FIRMS, Open-Meteo, MCD64A1.
- MAGMA tidak dipakai.
- Label D0–D2.
- Kuat 0–3 hari, sedang 4–7 hari.
- NULL jika coverage tidak lengkap.

**Narasi:**

> Label tidak hanya “ada hotspot”, tetapi hotspot yang didukung scar.

### Slide 5 — Dataset Final

**Isi:**

- 54.340 baris.
- 38 provinsi × 1.430 hari.
- 42.279 berlabel.
- 2.422 positif.
- 5,73% prevalensi.
- Label terakhir 21 September 2026.

**Narasi:**

> 22,20% label NULL. Kami membuang NULL, bukan mengisinya 0.

### Slide 6 — Fitur

**Isi:**

- 35 kandidat, 34 final.
- 11 hotspot, 6 scar, 7 cuaca, 4 AQ, 6 riwayat.
- `province` dan `hotspot_count` dikeluarkan.
- Scar dominan 81,26% gain.

**Narasi:**

> Model lean dipilih bukan karena angka tertinggi, tetapi karena robustness.

### Slide 7 — Training

**Isi:**

- LightGBM.
- 34 fitur.
- `num_leaves=15`, `learning_rate=0,03`, `n_estimators=2000`.
- Early stopping 50, best iter 145.
- Isotonic calibration.
- Top-5/top-10.

**Narasi:**

> Grid 18 kombinasi; model final berhenti di iterasi 145.

### Slide 8 — Split dan Baseline

**Isi:**

- Train 32.171 / 1.134.
- Valid 6.802 / 162.
- Test 3.154 / 1.121.
- Test prevalence 35,54%.
- Baseline: climate 0,6581; hotspot 0,7914; logistic 0,8873; full LGBM 0,8996; lean 0,9079.

**Narasi:**

> Hotspot-only sudah kuat; LightGBM menambah nilai, tetapi bukan lompatan ajaib.

### Slide 9 — Hasil Utama

**Isi:**

- PR-AUC 0,9079.
- ROC-AUC 0,9474.
- Brier 0,0847.
- ECE 0,0271.
- Lift 2,55×.
- Bootstrap 0,8895–0,9226.

**Narasi:**

> PR-AUC bukan accuracy. Test prevalence 35,54%, jadi bandingkan dengan baseline dan lift.

### Slide 10 — Top-k Operasional

**Isi:**

- Top-5 precision 88,19%, recall 32,65%.
- Top-10 precision 78,43%, recall 58,07%.
- Top-20 recall 90,01%, alert 20/hari.
- Model = daftar prioritas.

**Narasi:**

> Precision tinggi tetapi recall rendah. Ini trade-off kebijakan alert.

### Slide 11 — Deployment

**Isi:**

- Function App Python 3.12 Linux Consumption.
- 8 route.
- Model di Blob, pointer `current.json`.
- Tidak perlu deploy ulang saat promosi.
- Live 9 Des 2026: 38 provinsi, data 8 Des 2026.

**Narasi:**

> Model dan data punya siklus berbeda. Model tetap, serving bisa lebih baru.

### Slide 12 — Retraining

**Isi:**

- 12.00 WIB.
- 15 freshness checks.
- Azure ML job.
- Promotion gate.
- Pointer switch.
- Gate gagal = retrain skip, serving update.

**Narasi:**

> Retraining bukan “setiap hari pasti model baru”. Label MCD64A1 sering belum tersedia.

### Slide 13 — Batasan dan Kesimpulan

**Isi:**

- Scar dominance/point-in-time.
- Prevalensi test tinggi.
- Label latency.
- Fixed split.
- Belum drift monitoring.
- Bukan peringatan resmi.
- Kontribusi: model + pipeline + gate + serving.

**Narasi:**

> Kontribusi utama bukan hanya angka PR-AUC, tetapi implementasi end-to-end yang bisa diaudit dan dioperasikan.

---

## 20. Script Demo 5 Menit

### Persiapan

Buka:

1. `docs/arsitektur-sistem.md`
2. `machine-learning/artifacts/phase3/lean/metrics.json`
3. `machine-learning/artifacts/backup-20261207/current.json`
4. `.github/workflows/ml-pipeline.yml`
5. Endpoint live

### Urutan demo

1. **Tunjukkan arsitektur**  
   “Ada dua jalur: Gold platform untuk dashboard, Gold v2 untuk ML.”

2. **Tunjukkan dataset**  
   “54.340 baris, 38 provinsi, 1.430 hari, 42.279 berlabel.”

3. **Tunjukkan metrics.json**  
   “PR-AUC 0,9079, ROC 0,9474, Brier 0,0847.”

4. **Tunjukkan top-k**  
   “Top-5 precision 88,19%, recall 32,65%.”

5. **Tunjukkan health**  
   `GET /api/health` → model path `models/province-d0d2/20261206T054620Z`.

6. **Tunjukkan meta**  
   `GET /api/model/meta` → versi, 34 fitur, metrik.

7. **Tunjukkan latest**  
   `GET /api/risk/latest` → 38 provinsi, valid_date 2026-12-08.

8. **Tunjukkan satu provinsi**  
   `GET /api/risk?province=33` → score 0,3, level rendah.

9. **Tunjukkan current.json**  
   “Promosi model hanya mengubah pointer; tidak deploy ulang.”

10. **Tunjukkan workflow gate**  
    “15 checks; kalau `new_labels` gagal, retrain skip, serving tetap update.”

11. **Tutup dengan batasan**  
    “Scar dominance dan label latency adalah batasan yang harus dibaca bersama hasil.”

---

## 21. Bank Pertanyaan dan Jawaban

### 1. Kenapa memilih LightGBM, bukan deep learning?

Karena data tabular, 54 ribu baris, 34 fitur. LightGBM kuat untuk tabular, cepat, ringan, tidak butuh GPU, dan feature importance-nya mudah dijelaskan. Deep learning tidak memberi keuntungan jelas pada ukuran data ini dan lebih sulit dioperasikan.

### 2. Kenapa PR-AUC, bukan accuracy?

Karena kelas positif tidak seimbang dan prevalensi berubah. Accuracy bisa tinggi hanya dengan menebak kelas mayoritas. PR-AUC fokus pada kelas positif dan lebih relevan untuk alert.

### 3. Apakah 0,9079 berarti akurasi 90,79%?

Bukan. Itu PR-AUC. Accuracy tidak dipakai sebagai metrik utama. Pada test, prevalensi 35,54%, jadi baseline PR-AUC sekitar 0,3554. Lift 2,55× menunjukkan model di atas baseline.

### 4. Kenapa PR-AUC validasi 0,6545 tetapi test 0,9079?

Karena prevalensi berbeda jauh. Validasi 2,38%; test 35,54%. PR-AUC mentah tidak sebanding langsung. Lihat lift, ROC-AUC, dan top-k.

### 5. Kenapa test prevalence 35,54%?

Test jatuh pada Juli–September 2026, puncak musim kemarau. Selain itu ada peralihan MODIS_SP ke MODIS_NRT yang lebih sensitif. Ini bukan kesalahan split, tetapi komposisi periode.

### 6. Kenapa 35 fitur kandidat tetapi model 34 fitur?

`hotspot_count` dikeluarkan. `province` juga tidak dipakai sebagai fitur. Jadi 35 kandidat → 34 fitur final.

### 7. Kenapa `hotspot_count` dikeluarkan?

Agar model lean tidak bergantung pada sinyal hotspot hari D yang sangat dekat dengan nowcast. Model tetap memakai fitur hotspot lain seperti FRP, brightness, confidence, dan lag.

### 8. Kenapa `province` dikeluarkan?

Agar model tidak sekadar menghafal identitas wilayah. Ablation tanpa `province` bahkan sedikit lebih tinggi, yang mengindikasikan memorisasi.

### 9. Kenapa model lean dipakai kalau ablation lain lebih tinggi?

Karena keputusan bukan hanya mengejar angka test. Lean lebih robust: tidak bergantung pada provinsi, tidak bergantung pada `hotspot_count`, tetap mempertahankan scar, dan lebih mudah dijelaskan.

### 10. Apakah model memprediksi lokasi kebakaran?

Tidak. Model memprediksi probabilitas risiko level provinsi. Tidak ada output koordinat titik api.

### 11. Apakah model memakai MAGMA?

Tidak. MAGMA hanya untuk dashboard status gunung api. Model memakai FIRMS, Open-Meteo, dan MCD64A1.

### 12. Apakah website adalah kanal alert?

Website adalah dashboard. Notifikasi Telegram adalah kanal alert. Model bukan peringatan resmi BMKG/BPBD.

### 13. Bagaimana retraining bekerja?

Pipeline harian menyiapkan data, menjalankan 15 freshness checks, membuat data asset versi eksplisit, menjalankan Azure ML training job, lalu promotion gate. Jika lolos, `current.json` diubah. Jika gagal, model lama tetap.

### 14. Apakah retrain setiap hari menghasilkan model baru?

Tidak. Retrain hanya berjalan jika gate lolos dan ada label baru. MCD64A1 sering belum tersedia, jadi `new_labels` sering gagal. Itu normal.

### 15. Apa yang terjadi kalau gate gagal?

Retrain dilewati, model champion tidak berubah, tetapi fitur dan serving tetap diperbarui. Workflow memberi warning.

### 16. Bagaimana rollback?

Ubah `current.json` ke run sebelumnya. Function App memuat ulang dalam ≤300 detik atau setelah restart. Model lama tetap di Blob.

### 17. Apakah model sudah production-grade?

Belum sepenuhnya. Ada batasan CORS `*`, Linux Consumption EOL 2028, belum ada drift monitoring otomatis, rollback manual, dan model registry belum penuh. Ini implementasi nyata dengan batasan yang ditulis terbuka.

### 18. Apa risiko terbesar dari hasil 0,9079?

Scar dominance. Scar menyumbang 81,26% gain dan berasal dari produk yang sama dengan label. Pada snapshot historis, scar sudah lengkap, sehingga bisa ada informasi yang belum tersedia saat prediksi real-time. Perlu audit point-in-time.

### 19. Apakah `F_early` menghilangkan risiko leakage?

Tidak sepenuhnya. `F_early` menggeser fitur ke D−1 dan PR-AUC 0,9019, jadi tidak ada lompatan besar. Tetapi audit waktu ketersediaan scar tetap diperlukan.

### 20. Apa kontribusi utama project ini?

Bukan hanya model, tetapi implementasi end-to-end: dataset Gold v2, label yang terdokumentasi, training, evaluasi, deployment Function App, API, BFF, freshness gate, promotion gate, dan pointer model yang bisa diaudit.

### 21. Kenapa memakai top-k, bukan threshold global?

Karena prevalensi berubah antar musim. Threshold global tidak stabil. Top-k memberi jumlah alert tetap per hari dan lebih mudah direncanakan secara operasional.

### 22. Apa arti top-5 precision 88,19%?

Dari 5 provinsi yang diberi alert Siaga setiap hari, sekitar 88,19% benar-benar positif. Tetapi top-5 hanya menangkap 32,65% dari seluruh positif.

### 23. Apa arti top-10 recall 58,07%?

Top-10 menangkap 58,07% dari seluruh province-day positif. Masih ada 41,93% positif yang tidak masuk daftar.

### 24. Apakah model bisa dipakai untuk klaim “90% benar”?

Tidak. Itu salah membaca PR-AUC. Gunakan precision/recall top-k dan lift.

### 25. Apa yang akan ditingkatkan?

- Audit point-in-time scar.
- Monitoring drift.
- Rolling-origin otomatis.
- Model registry penuh.
- CORS dan keamanan produksi.
- Migrasi dari Linux Consumption.
- Evaluasi per provinsi yang lebih baik.
- Eksperimen fitur tambahan tanpa scar leakage.

---

## 22. Cheat Sheet Angka Penting

| Item | Angka |
|---|---:|
| Model v1 PR-AUC | 0,6353 |
| Model final PR-AUC | **0,9079** |
| ROC-AUC test | 0,9474 |
| Brier test | 0,0847 |
| Log loss test | 0,3161 |
| ECE test | 0,0271 |
| Lift test | 2,55× |
| Bootstrap PR-AUC 95% | 0,8895–0,9226 |
| Validasi PR-AUC | 0,6545 |
| Validasi ROC-AUC | 0,9705 |
| Train rows | 32.171 |
| Valid rows | 6.802 |
| Test rows | 3.154 |
| Train positives | 1.134 (3,52%) |
| Valid positives | 162 (2,38%) |
| Test positives | 1.121 (35,54%) |
| Dataset rows | 54.340 |
| Labeled rows | 42.279 (77,80%) |
| Incomplete labels | 12.061 (22,20%) |
| Positives | 2.422 |
| Label prevalence | 5,73% |
| Label cut-off | 2026-09-21 |
| Top-5 precision | 0,8819 |
| Top-5 recall | 0,3265 |
| Top-10 precision | 0,7843 |
| Top-10 recall | 0,5807 |
| Top-20 recall | 0,9001 |
| Scar gain share | 81,26% |
| Top-3 scar share | 79,37% |
| Top feature | `days_since_scar` 35,15% |
| Rolling F1 PR-AUC | 0,5644 |
| Rolling F2 PR-AUC | 0,6618 |
| Rolling F3 PR-AUC | 0,9079 |
| Function App | `georisk-province-func` |
| Runtime | Python 3.12 Linux Consumption |
| Routes | 8 |
| Model refresh | 300 detik |
| Serving cache | 600 detik |
| Daily pipeline | 12.00 WIB / 05.00 UTC |
| Freshness checks | 15 |
| Promotion tolerance | PR-AUC −0,005; Brier +0,005 |
| PR-AUC minimum | 0,5 |

---

## 23. Glosarium

| Istilah | Arti |
|---|---|
| D0–D2 | hari ini, besok, lusa |
| HOTSPOT | titik panas dari satelit |
| FRP | Fire Radiative Power |
| MCD64A1 | produk burned area NASA |
| Scar | bekas terbakar |
| Label D0–D2 | target biner risiko 3 hari |
| NULL label | coverage tidak lengkap |
| Gold platform | dataset dashboard |
| Gold v2 | dataset ML |
| `ml_province_day` | tabel provinsi-hari |
| PR-AUC | area under precision-recall curve |
| ROC-AUC | area under ROC curve |
| Brier | mean squared error probabilitas |
| Log loss | penalti probabilitas |
| ECE | expected calibration error |
| Lift | PR-AUC / prevalensi |
| Top-k | k provinsi teratas per hari |
| Siaga | tier top-5 dengan ambang 0,10 |
| Waspada | tier top-10 dengan ambang 0,05 |
| Freshness gate | 15 pemeriksaan sebelum retrain |
| Promotion gate | perbandingan kandidat vs champion |
| `current.json` | pointer model aktif |
| Champion | model aktif saat ini |
| Candidate | kandidat model baru |
| OIDC | autentikasi GitHub Actions ke Azure tanpa secret statis |
| Managed identity | identitas Azure untuk Function App |
| BFF | backend for frontend |
| SWA | Azure Static Web Apps |
| Entra ID | autentikasi Microsoft |

---

## 24. Peta Berkas Implementasi

| Komponen | Berkas |
|---|---|
| Arsitektur | `docs/arsitektur-sistem.md` |
| Subbab 3.4 | `docs/bab3-4-pengembangan-model-machine-learning.md` |
| Subbab 4.3 | `docs/bab4-3-hasil-pengembangan-evaluasi-model-machine-learning.md` |
| Subbab 4.4 | `docs/bab4-4-hasil-deployment-model-implementasi-inference-dan-retraining.md` |
| Function App | `machine-learning/azure/functions/function_app.py` |
| Inference | `machine-learning/src/deployment/score_province.py` |
| Build zip | `machine-learning/scripts/build_functionapp.py` |
| Serving bundle | `machine-learning/scripts/build_serving_bundle.py` |
| Deployment Function App | `.github/workflows/deploy-function.yml` |
| Pipeline harian | `.github/workflows/ml-pipeline.yml` |
| Retraining | `machine-learning/src/pipelines/retrain_lean.py` |
| Freshness gate | `machine-learning/src/pipelines/freshness.py` |
| Promotion gate | `machine-learning/src/pipelines/promote.py` |
| Training job | `machine-learning/azure/pipelines/train_job.yml` |
| Backtest | `machine-learning/azure/pipelines/backtest_job.yml` |
| Metrics final | `machine-learning/artifacts/phase3/lean/metrics.json` |
| Model aktif | `machine-learning/artifacts/backup-20261207/` |
| BFF ML | `api/src/functions/mlRisk.js` |
| ML client | `api/src/shared/mlClient.js` |
| Frontend service | `src/services/riskService.js` |
| Handoff endpoint | `docs/handoff-web-ml-api.md` |

---

## 25. Ringkasan Satu Halaman

**Masalah:** hotspot banyak, tetapi tidak semua menjadi kebakaran; perlu prioritas provinsi D0–D2.

**Data:** NASA FIRMS, Open-Meteo Weather, Open-Meteo Air Quality, MCD64A1. MAGMA tidak dipakai.

**Label:** hotspot kuat/sedang D–D+2 yang dikonfirmasi scar; NULL jika coverage tidak lengkap.

**Dataset:** 54.340 baris, 38 provinsi, 1.430 hari, 42.279 berlabel, 2.422 positif, prevalensi 5,73%.

**Fitur:** 35 kandidat → 34 final; 11 hotspot, 6 scar, 7 cuaca, 4 AQ, 6 riwayat; `province` dan `hotspot_count` dikeluarkan.

**Model:** LightGBM lean, 34 fitur, `num_leaves=15`, `learning_rate=0,03`, early stopping 50, best iter 145, isotonic calibration.

**Split:** train 32.171/1.134; valid 6.802/162; test 3.154/1.121 (35,54%).

**Hasil:** PR-AUC 0,9079; ROC-AUC 0,9474; Brier 0,0847; ECE 0,0271; lift 2,55×; bootstrap 0,8895–0,9226.

**Top-k:** top-5 precision 88,19%, recall 32,65%; top-10 precision 78,43%, recall 58,07%.

**Deployment:** Function App `georisk-province-func`, Python 3.12 Linux Consumption, 8 route, model pointer `current.json`, serving `gold_v2/_serving`.

**Retraining:** 12.00 WIB, 15 freshness checks, Azure ML job, promotion gate, pointer switch; gate gagal = retrain skip, serving update.

**Batasan:** scar dominance 81,26%, label latency, prevalence shift, fixed split, no drift monitoring, CORS demo, bukan peringatan resmi.

**Kalimat penutup:**

> Model ini membantu memprioritaskan provinsi untuk verifikasi, bukan memprediksi lokasi kebakaran atau menggantikan peringatan resmi. Kekuatan implementasinya ada pada rantai data, evaluasi, deployment, dan retraining yang dapat diaudit.
