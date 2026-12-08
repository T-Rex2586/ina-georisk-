# 4.1 Hasil Implementasi Arsitektur Sistem

Arsitektur sistem yang diimplementasikan terdiri atas empat lapisan yang saling terhubung, yaitu lapisan sumber data dan pemrosesan batch pada Microsoft Azure, lapisan penyajian data melalui dua jalur API, lapisan antarmuka pengguna berbasis web, serta lapisan operasional dan MLOps. Seluruh lapisan dihubungkan oleh GitHub Actions sebagai orkestrator utama, dengan Azure ML jobs untuk ingesti, pembentukan fitur, dan retraining, serta Logic Apps untuk pemicu cadangan dan pemanasan Function App. Susunan lapisan tersebut ditunjukkan pada Gambar 4.1.

![Arsitektur sistem GeoRisk](assets/bab4/arsitektur-sistem.png)

**Gambar 4.1 Arsitektur sistem GeoRisk**

*[Sumber: hasil implementasi, 2026]*

Gambar 4.1 menunjukkan tujuh kelompok komponen, yaitu (1) sumber data, (2) orkestrasi dan otomasi, (3) ingesti, lakehouse, dan transformasi, (4) serving dan API, (5) aplikasi dan pengguna, (6) alerting dan operasional, serta (7) MLOps dan prediksi. Alur utama dimulai dari empat sumber data harian dan snapshot MAGMA, masuk ke Bronze melalui Azure ML ingest job, diolah oleh Synapse Spark menjadi Silver dan Gold platform, lalu disajikan melalui API web. Jalur kedua membangun Gold v2 di container `georisk-ml`, menjalankan freshness gate dan retraining, kemudian menyajikan model melalui Function App Python. Kedua jalur bertemu di aplikasi React, tetapi tetap terpisah pada tingkat data dan API.

Prinsip utama yang dipegang pada seluruh implementasi adalah pemisahan tegas antara data mentah dan data turunan. Data pada lapisan Gold tidak pernah dikirim langsung ke peramban, melainkan diolah terlebih dahulu oleh API menjadi ringkasan, skor, dan status. Dengan demikian, kredensial penyimpanan tetap berada di sisi server dan antarmuka pengguna hanya menerima keluaran yang sudah diringkas. Pemisahan ini juga berlaku pada dua jenis Gold: Gold platform untuk dashboard dan web, serta Gold v2 untuk fitur dan model ML. Skor risiko berbasis aturan pada dashboard tidak boleh disamakan dengan probabilitas risiko keluaran model.

## 4.1.1 Implementasi Infrastruktur Cloud Microsoft Azure

Seluruh komponen data ditempatkan dalam satu resource group `rg-georisk`. Penyimpanan terpusat menggunakan Azure Data Lake Storage Gen2 pada storage account `georisk` dengan fitur *hierarchical namespace* aktif, sehingga direktori dapat diperlakukan sebagai struktur folder yang sesungguhnya. Di dalamnya terdapat container `bronze`, `silver`, dan `gold` untuk Medallion Architecture, container `synapse` untuk kebutuhan Synapse, container `georisk-ml` untuk snapshot, `feature_seed`, Gold v2, dan model, serta container `notifier-state` untuk state deduplikasi notifikasi Telegram.

Lapisan komputasi data menggunakan Azure Synapse Analytics. Pipeline `pl_bronze_to_silver_to_gold` dijalankan pada Apache Spark pool `sparkgeorisk` dan mengeksekusi dua notebook PySpark secara berurutan, yaitu `bronze_to_silver.ipynb` dan `silver_to_gold.ipynb`. Pipeline tersebut dipicu oleh trigger `trg_daily_bronze_to_gold` dan juga dapat dipanggil dari GitHub Actions melalui REST API Data Plane. Untuk kebutuhan penyajian, digunakan Synapse *serverless SQL pool* `synapse-georisk-ondemand` dengan basis data `tcba_dashboard`. Pada basis data tersebut didefinisikan sejumlah view yang membaca langsung berkas Parquet pada lapisan Gold melalui `OPENROWSET`, sehingga tidak diperlukan penyalinan data tambahan ke tabel fisik.

Komponen MLOps menggunakan Azure ML workspace `georisk-ml-ws` pada resource group yang sama. Komputasi pelatihan dan pembentukan fitur menggunakan `georisk-cluster` (`Standard_DS3_v2`, minimum 0 node dan maksimum 1 node), dengan environment `georisk-training-env` dan `georisk-feature-env`. Job yang terdaftar mencakup `ingest_job.yml`, `features_job.yml`, `train_job.yml`, dan `backtest_job.yml`. Pipeline retrain `georisk-retrain-pipeline` dan schedule bulanan `georisk-retrain-monthly` tersedia sebagai jalur cadangan, tetapi jalur produksi yang aktif adalah workflow harian bergate di GitHub Actions.

Lapisan penyajian API diimplementasikan menggunakan Azure Functions dengan model pemrograman Node.js v4 dan runtime Node 20. Seluruh fungsi didaftarkan melalui satu titik masuk `src/index.js` yang memuat sepuluh fungsi pembacaan data Gold, tiga route dashboard, BFF ML `/api/ml/*`, API eksternal `/api/ext/*`, dan timer notifikasi Telegram. Serving model ML dipisahkan ke Function App Python `georisk-province-func` dengan runtime Python 3.12 pada Linux Consumption di region East Asia. Function App tersebut menyediakan delapan route layanan dan membaca model dari container `georisk-ml` melalui pointer `current.json`. Lapisan antarmuka pengguna diimplementasikan menggunakan Azure Static Web Apps dengan paket Free, yang sekaligus meng-host fungsi API web sebagai *managed functions* pada domain yang sama sehingga tidak diperlukan konfigurasi CORS. Rincian komponen beserta perannya disajikan pada Tabel 4.1.

**Tabel 4.1 Komponen infrastruktur Azure dan perannya**

| Komponen | Layanan Azure | Peran |
| --- | --- | --- |
| Penyimpanan data | ADLS Gen2 (`georisk`) | container `bronze`, `silver`, `gold`, `synapse`, `georisk-ml`, `notifier-state` |
| Pemrosesan data | Synapse Spark pool (`sparkgeorisk`) | eksekusi notebook PySpark |
| Penyajian SQL | Synapse serverless (`tcba_dashboard`) | view `OPENROWSET` untuk dashboard |
| API web | Azure Functions (Node 20) | 10 endpoint Gold, 3 route dashboard, BFF ML, API eksternal, timer |
| Serving ML | Function App (`georisk-province-func`) | 8 route layanan, Python 3.12, Linux Consumption |
| Komputasi ML | Azure ML workspace (`georisk-ml-ws`) dan compute (`georisk-cluster`) | job fitur, retrain, dan data asset |
| Antarmuka pengguna | Static Web Apps (Free, East Asia) | frontend React dan managed API |
| Otomasi | GitHub Actions dan Logic Apps | CI/CD, pipeline harian, fallback, warm-up |

*[Sumber: hasil implementasi, 2026]*

Aspek keamanan diterapkan pada beberapa titik. Autentikasi GitHub Actions ke Azure menggunakan OpenID Connect melalui identitas `georisk-github-actions`, sehingga tidak ada kredensial statis yang disimpan di repositori. Akses ke lapisan Gold dari sisi Functions menggunakan *Shared Access Signature* dengan izin terbatas baca dan list pada satu container. Akses dashboard ke Synapse menggunakan prinsipal SQL khusus `georisk_api` yang hanya diberi peran `db_datareader` serta izin `REFERENCES` pada kredensial storage, sehingga tidak memiliki hak tulis. Function App ML menggunakan *managed identity* dengan peran `Storage Blob Data Reader` pada container `georisk-ml`, sehingga tidak memerlukan account key. Seluruh nilai sensitif tersebut ditempatkan pada *application settings* Azure dan berkas `local.settings.json` yang dikecualikan dari version control.

Perlu dicatat bahwa pembuatan resource Static Web Apps pada langganan yang digunakan sempat ditolak oleh kebijakan Azure untuk region Southeast Asia, sehingga resource akhirnya ditempatkan pada region East Asia. Kebijakan tersebut tidak memengaruhi layanan data karena seluruh resource data telah berada pada region yang diizinkan.

## 4.1.2 Implementasi Arsitektur Data Pipeline

Pipeline data diimplementasikan mengikuti Medallion Architecture dengan tiga lapisan yang memiliki tanggung jawab berbeda. Lapisan **Bronze** berfungsi sebagai zona pendaratan data mentah dan disusun berdasarkan partisi waktu UTC, berisi empat sumber harian, snapshot MAGMA, serta berkas `manifest.json`. Manifest tersebut mencatat status eksekusi, jumlah rekaman, durasi, dan metadata eksekusi secara atomik, sehingga setiap batch dapat ditelusuri kembali ke proses yang menghasilkannya. Struktur direktori lapisan Bronze ditunjukkan pada potongan berikut.

```text
bronze/runs/YYYY/MM/DD/HH00/
├── firms/
├── magma/
├── air_quality/
├── weather/
├── mcd_burned_scar/
└── manifest.json
```

Lapisan **Silver** menyimpan data yang telah dibersihkan dalam format Apache Parquet terpartisi. Proses `bronze_to_silver.ipynb` melakukan penyeragaman tipe data, penyaringan baris dengan kunci utama bernilai null, penggabungan data baru dengan data historis menggunakan `unionByName(..., allowMissingColumns=True)`, serta deduplikasi lintas hari menggunakan Window Function `row_number()` berdasarkan timestamp ingestion terbaru. Penulisan dilakukan melalui mekanisme *atomic staging swap*, yaitu hasil ditulis ke direktori sementara `_staging_` sebelum menggantikan direktori target, sehingga integritas data tetap terjaga apabila proses terhenti di tengah jalan.

Lapisan **Gold platform** merupakan zona penyajian yang dihasilkan oleh `silver_to_gold.ipynb` dan terdiri atas delapan dataset Parquet yang dikelompokkan menjadi tiga, sebagaimana ditunjukkan pada Tabel 4.2.

**Tabel 4.2 Delapan dataset pada lapisan Gold**

| Kelompok | Dataset | Kegunaan |
| --- | --- | --- |
| Layanan dashboard dan web | `dashboard_fire_hotspots` | sebaran titik panas harian |
| | `dashboard_air_quality_weather` | kualitas udara dan cuaca |
| | `dashboard_volcano_status` | status gunung api |
| Agregasi analitik | `analytics_daily_national_kpi` | indikator nasional harian |
| | `analytics_province_risk_scorecard` | skor risiko per provinsi |
| | `analytics_volcano_summary` | ringkasan aktivitas gunung api |
| | `analytics_spatial_hotspot_grid` | grid spasial untuk heatmap |
| Feature store | `ml_karhutla_features` | fitur harian siap latih |

*[Sumber: hasil implementasi, 2026]*

Pada tahap Silver ke Gold dilakukan dua proses utama. Pertama, *enrichment* dan kategorisasi, yang menggabungkan data kualitas udara dan cuaca per lokasi dan waktu, mengklasifikasikan nilai US AQI ke dalam enam kategori, memberi peringkat level gunung api (`level_rank`) beserta penanda `is_high_alert`, serta mengklasifikasikan intensitas api berdasarkan nilai FRP. Kedua, *spatial join* dan agregasi Haversine, yang mencocokkan koordinat hotspot dengan bounding box tile *burned scar* untuk menghasilkan penanda `in_burned_scar_tile`, memetakan koordinat ke grid 0,25 derajat untuk heatmap, serta menghitung jumlah hotspot dan total FRP dalam radius 50 km dari setiap pusat wilayah.

Di samping Gold platform, terdapat **Gold v2** yang disimpan pada container `georisk-ml`. Gold v2 dibangun oleh Azure ML job `georisk-features` dari snapshot Bronze dan `feature_seed` MCD64A1. Hasilnya berupa `gold_v2/runs/<versi>/ml_province_day.parquet` dengan 35 fitur kandidat (34 fitur dilatih) serta `gold_v2/_serving/latest.parquet`, `history.parquet`, dan `manifest.json` untuk kebutuhan API. Gold v2 tidak dipakai oleh dashboard; dashboard tetap membaca Gold platform. Pemisahan ini mencegah dashboard dan model saling bergantung pada skema yang berbeda.

Orkestrasi pipeline dijalankan sepenuhnya otomatis melalui GitHub Actions dengan penjadwalan harian pukul 12.00 WIB atau 05.00 UTC menggunakan ekspresi cron `0 5 * * *`, dan tetap dapat dijalankan manual melalui `workflow_dispatch`. Prosesnya terdiri atas enam tahap, yaitu (1) ingesti data harian ke Bronze melalui Azure ML `ingest_job.yml`, (2) pemanggilan Synapse pipeline `pl_bronze_to_silver_to_gold`, (3) pembentukan Gold v2 dan validasi melalui `features_job.yml`, (4) freshness gate `check_freshness.py`, (5) retraining melalui `train_job.yml` apabila gate lolos, dan (6) verifikasi `/api/health` serta `/api/risk/latest`. Apabila gate gagal, retraining dilewati dan warning dicatat, tetapi fitur serta serving tetap diperbarui. Jalur ini tidak menggunakan Azure Data Factory; seluruh orkestrasi berada pada GitHub Actions, Azure ML jobs, dan Synapse pipeline. Logic App `georisk-fallback` berjalan pukul 12.10 WIB sebagai pemicu cadangan, sedangkan `georisk-warmup` berjalan setiap 10 menit untuk mengurangi cold start Function App.

## 4.1.3 Implementasi Integrasi Antarkomponen Sistem

Integrasi antara lapisan data dan API diimplementasikan melalui dua jalur yang berbeda sesuai karakter kebutuhan. Untuk data *near-real-time* seperti titik panas, kualitas udara, cuaca, angin, dan status gunung api, Azure Functions membaca berkas Parquet dari container Gold menggunakan SAS, kemudian mendeklarasikan partisi berdasarkan tanggal atau bulan terakhir dan mengekstraksi isinya dengan pustaka `hyparquet`. Hasil pembacaan disimpan pada cache dalam memori dengan masa berlaku 600 detik untuk mengurangi jumlah permintaan berulang ke storage. Untuk data analitik yang bersifat agregat, seperti KPI nasional dan scorecard risiko provinsi, Functions dapat mengirimkan kueri SQL ke Synapse melalui pustaka `mssql` dengan connection pool dan mekanisme retry untuk kegagalan yang bersifat sementara. Route `/api/dashboard` secara default membaca Gold Parquet; sumber Synapse hanya dipakai apabila `DASHBOARD_SOURCE=synapse`, sedangkan `/api/meta` dan `/api/health` memang membaca Synapse. Pemetaan endpoint terhadap sumber datanya disajikan pada Tabel 4.3.

**Tabel 4.3 Endpoint API web dan sumber datanya**

| Kelompok | Endpoint | Sumber data |
| --- | --- | --- |
| Gold (Parquet) | `/api/hotspots` | `dashboard_fire_hotspots` |
| | `/api/air-quality` | `dashboard_air_quality_weather` |
| | `/api/weather` | `dashboard_air_quality_weather` |
| | `/api/wind` | `dashboard_air_quality_weather` |
| | `/api/volcanoes` | `dashboard_volcano_status` |
| | `/api/province-risk` | `analytics_province_risk_scorecard` |
| | `/api/national-kpi` | `analytics_daily_national_kpi` |
| | `/api/volcano-summary` | `analytics_volcano_summary` |
| | `/api/hotspot-grid` | `analytics_spatial_hotspot_grid` |
| | `/api/ml-features` | `ml_karhutla_features` |
| Dashboard | `/api/dashboard` | Gold Parquet (default) atau Synapse `tcba_dashboard` |
| | `/api/meta` | view Synapse `tcba_dashboard` |
| | `/api/health` | koneksi Synapse |

*[Sumber: hasil implementasi, 2026]*

Jalur prediksi ML tidak membaca Gold platform, melainkan Gold v2 melalui Function App Python `georisk-province-func`. BFF pada Functions web meneruskan permintaan `/api/ml/*` ke Function App tersebut, sehingga peramban tidak perlu mengetahui URL absolut maupun kredensial model. Sebaliknya, klien eksternal menggunakan `/api/ext/*` dengan Bearer token berumur 12 jam. Pemetaan route ML disajikan pada Tabel 4.4.

**Tabel 4.4 Route BFF ML, Function App ML, dan API eksternal**

| Kelompok | Route | Sumber atau fungsi |
| --- | --- | --- |
| BFF ML | `/api/ml/risk`, `/api/ml/risk/latest`, `/api/ml/risk/history` | Function App ML, model `current.json` |
| | `/api/ml/model/meta`, `/api/ml/series` | metadata model dan `gold_v2/_serving` |
| | `/api/ml/predict` | prediksi manual, khusus admin |
| Function App ML | `/api/health`, `/api/provinces`, `/api/risk`, `/api/risk/latest`, `/api/risk/history`, `/api/series`, `/api/model/meta`, `POST /api/predict` | 8 route Python 3.12 |
| API eksternal | `/api/ext/register`, `/api/ext/ml/series`, `/api/ext/ml/predict` | token HMAC 12 jam |
| Timer | `telegramAlerts` | alert tiap 3 jam dan digest 07.00 WIB |

*[Sumber: hasil implementasi, 2026]*

Respons API web menggunakan amplop yang seragam, yaitu objek berisi `data`, `updatedAt`, `source`, `dataset`, `isFallback`, dan `count`. Keseragaman ini memungkinkan antarmuka menampilkan asal dan waktu pembaruan data secara konsisten, sekaligus membedakan data live dari data cadangan. Function App ML memiliki bentuk respons yang disesuaikan dengan kebutuhan prediksi, sehingga amplop tersebut tidak diberlakukan secara kaku pada seluruh route ML.

Integrasi antara API dan antarmuka diimplementasikan menggunakan jalur relatif `/api` pada seluruh permintaan web. Pada lingkungan pengembangan, Vite meneruskan permintaan tersebut ke Azure Functions lokal melalui konfigurasi proxy; pada lingkungan produksi, Static Web Apps mengarahkan jalur yang sama ke managed functions pada domain yang identik. Dengan pendekatan ini tidak diperlukan konfigurasi CORS maupun URL absolut, dan kredensial storage tetap berada di sisi server.

Antarmuka dibangun menggunakan React 18 dan Vite, dengan Leaflet untuk peta interaktif serta Chart.js untuk visualisasi dashboard. Halaman publik mencakup Beranda, Peta, Prediksi, Tentang, dan login demo; dashboard pemerintah mencakup halaman ringkasan, peta, dan data; area admin tersedia pada route `/admin`. Seluruh dataset dimuat secara paralel melalui `Promise.allSettled` di dalam `EnvironmentContext`, sehingga kegagalan satu sumber tidak menghentikan sumber lainnya. Kartu risiko pada peta dan halaman Prediksi memanggil BFF `/api/ml/*` melalui `riskService`, sehingga data model tidak bercampur dengan dataset dashboard. Setiap komponen yang bergantung pada ketersediaan data menerapkan degradasi bertingkat: apabila endpoint tidak tersedia, komponen disembunyikan atau menampilkan status belum tersedia, dan dashboard beralih ke berkas snapshot terakhir dengan penanda “Mode snapshot” yang eksplisit, bukan menampilkan angka pengganti. Tampilan dashboard pemerintah pada mode Live Gold ditunjukkan pada Gambar 4.2, sedangkan halaman peta interaktif ditunjukkan pada Gambar 4.3.

![Dashboard pemerintah pada mode Live Gold](assets/bab4/dashboard-live.jpg)

**Gambar 4.2 Dashboard pemerintah pada mode Live Gold**

*[Sumber: hasil implementasi, 2026]*

![Halaman peta interaktif](assets/bab4/peta-panel.jpg)

**Gambar 4.3 Halaman peta interaktif**

*[Sumber: hasil implementasi, 2026]*

Otomasi pengiriman aplikasi diimplementasikan melalui berkas `.github/workflows/azure-static-web-apps.yml` yang membangun frontend menjadi direktori `dist` dan mengemas folder `api` sebagai managed functions pada setiap push ke branch utama. Konfigurasi `staticwebapp.config.json` menetapkan *navigation fallback* ke `index.html` agar rute SPA tetap berfungsi saat diakses langsung, serta menetapkan `apiRuntime` Node 20 untuk fungsi API.

## 4.1.4 Implementasi MLOps dan Freshness Gate

Pipeline MLOps diimplementasikan sebagai rangkaian job Azure ML yang dipanggil oleh GitHub Actions. Job `ingest_job.yml` mengisi Bronze, Synapse pipeline membangun Gold platform, dan job `features_job.yml` membangun Gold v2 beserta `ml_province_day`. Setelah fitur terbentuk, `check_freshness.py` menjalankan lima belas pemeriksaan yang mencakup validasi dataset, kelengkapan label, kesegaran cuaca/kualitas udara/FIRMS, capaian tanggal yang diminta, stabilitas jumlah baris, ketersediaan scar, hash data, label baru, serta stabilitas skema dan konfigurasi fitur. Hasil gate disimpan bersama manifest sehingga keputusan retrain dapat diaudit.

Apabila gate lolos, workflow membentuk data asset dengan versi eksplisit, menjalankan `train_job.yml`, dan mengevaluasi kandidat terhadap champion. Kandidat dipromosikan hanya jika tidak inferior secara metrik dan hash datanya berbeda; pointer `current.json` kemudian diubah agar Function App ML memuat model baru tanpa deploy ulang. Apabila gate gagal, retrain dilewati, warning dicatat, tetapi fitur dan serving tetap diperbarui. Kebijakan ini penting karena label MCD64A1 memiliki latensi sekitar dua bulan, sehingga tidak setiap batch harian menghasilkan label baru. Alur lengkap MLOps dan gate ditunjukkan pada Gambar 4.4.

![Alur MLOps dan freshness gate](assets/bab4/mlops-freshness-gate.png)

**Gambar 4.4 Alur MLOps dan freshness gate**

*[Sumber: hasil implementasi, 2026]*

Model yang disajikan adalah LightGBM biner lean D0–D2 dengan 34 fitur hasil seleksi dari 35 fitur kandidat, kalibrasi isotonic, dan ambang operasional top-5 per hari untuk Siaga serta top-10 per hari untuk Waspada. Function App `georisk-province-func` memeriksa pointer `current.json` setiap 300 detik dan menyimpan cache data serving selama 600 detik. Pada evaluasi test, model mencapai PR-AUC 0,9079, ROC-AUC 0,9474, dan lift 2,55 kali; angka-angka ini dipakai sebagai bukti implementasi, bukan sebagai klaim bahwa model akan bekerja sama pada semua wilayah. Schedule retrain bulanan Azure ML tetap terdaftar sebagai jalur cadangan tetapi dinonaktifkan; jalur produksi yang aktif adalah workflow harian bergate.
