# 4.1 Hasil Implementasi Arsitektur Sistem

Arsitektur sistem yang diimplementasikan terdiri atas tiga lapisan yang saling terhubung, yaitu lapisan pemrosesan data pada Microsoft Azure, lapisan penyajian data melalui API, dan lapisan antarmuka pengguna berbasis web. Ketiga lapisan dihubungkan oleh mekanisme otomasi berupa GitHub Actions sebagai orkestrator CI/CD, sehingga penambahan data maupun perubahan kode dapat diproses tanpa intervensi manual. Susunan lapisan tersebut ditunjukkan pada Gambar 4.1.

![Arsitektur sistem GeoRisk](assets/bab4/arsitektur-sistem.png)

**Gambar 4.1 Arsitektur sistem GeoRisk**

*[Sumber: hasil implementasi, 2026]*

Prinsip utama yang dipegang pada seluruh implementasi adalah pemisahan tegas antara data mentah dan data turunan. Data pada lapisan Gold tidak pernah dikirim langsung ke peramban, melainkan diolah terlebih dahulu oleh API menjadi ringkasan, skor, dan status. Dengan demikian, kredensial penyimpanan tetap berada di sisi server dan antarmuka pengguna hanya menerima keluaran yang sudah diringkas.

## 4.1.1 Implementasi Infrastruktur Cloud Microsoft Azure

Seluruh komponen data ditempatkan dalam satu resource group `rg-georisk`. Penyimpanan terpusat menggunakan Azure Data Lake Storage Gen2 pada storage account `georisk` dengan fitur *hierarchical namespace* aktif, sehingga direktori dapat diperlakukan sebagai struktur folder yang sesungguhnya. Di dalamnya terdapat tiga container yang merepresentasikan lapisan Medallion, yaitu `bronze`, `silver`, dan `gold`.

Lapisan komputasi data menggunakan Azure Synapse Analytics. Pipeline `pl_bronze_to_silver` dijalankan pada Apache Spark pool `sparkgeorisk` dan mengeksekusi dua notebook PySpark secara berurutan, yaitu `bronze_to_silver.ipynb` dan `silver_to_gold.ipynb`. Untuk kebutuhan penyajian, digunakan Synapse *serverless SQL pool* `synapse-georisk-ondemand` dengan basis data `tcba_dashboard`. Pada basis data tersebut didefinisikan sejumlah view yang membaca langsung berkas Parquet pada lapisan Gold melalui `OPENROWSET`, sehingga tidak diperlukan penyalinan data tambahan ke tabel fisik.

Lapisan penyajian API diimplementasikan menggunakan Azure Functions dengan model pemrograman Node.js v4 dan runtime Node 20. Seluruh fungsi didaftarkan melalui satu titik masuk `src/index.js` yang memuat sepuluh fungsi pembacaan data Gold serta tiga fungsi pembacaan dashboard. Lapisan antarmuka pengguna diimplementasikan menggunakan Azure Static Web Apps dengan paket Free, yang sekaligus meng-host fungsi API sebagai *managed functions* pada domain yang sama sehingga tidak diperlukan konfigurasi CORS. Rincian komponen beserta perannya disajikan pada Tabel 4.1.

**Tabel 4.1 Komponen infrastruktur Azure dan perannya**

| Komponen | Layanan Azure | Peran |
| --- | --- | --- |
| Penyimpanan data | ADLS Gen2 (`georisk`) | container `bronze`, `silver`, `gold` |
| Pemrosesan data | Synapse Spark pool (`sparkgeorisk`) | eksekusi notebook PySpark |
| Penyajian SQL | Synapse serverless (`tcba_dashboard`) | view `OPENROWSET` untuk dashboard |
| API | Azure Functions (Node 20) | 13 endpoint pada jalur `/api` |
| Antarmuka pengguna | Static Web Apps (Free) | frontend React dan managed API |
| Otomasi | GitHub Actions | CI/CD dan penjadwalan harian |

*[Sumber: hasil implementasi, 2026]*

Aspek keamanan diterapkan pada tiga titik. Autentikasi GitHub Actions ke Azure menggunakan OpenID Connect melalui identitas `georisk-github-actions`, sehingga tidak ada kredensial statis yang disimpan di repositori. Akses ke lapisan Gold dari sisi Functions menggunakan *Shared Access Signature* dengan izin terbatas baca dan list pada satu container. Akses dashboard ke Synapse menggunakan prinsipal SQL khusus `georisk_api` yang hanya diberi peran `db_datareader` serta izin `REFERENCES` pada kredensial storage, sehingga tidak memiliki hak tulis. Seluruh nilai sensitif tersebut ditempatkan pada *application settings* Azure dan berkas `local.settings.json` yang dikecualikan dari version control.

Perlu dicatat bahwa pembuatan resource Static Web Apps pada langganan yang digunakan sempat ditolak oleh kebijakan Azure untuk region Southeast Asia, sehingga resource akhirnya ditempatkan pada region East Asia. Kebijakan tersebut tidak memengaruhi layanan data karena seluruh resource data telah berada pada region yang diizinkan.

## 4.1.2 Implementasi Arsitektur Data Pipeline

Pipeline data diimplementasikan mengikuti Medallion Architecture dengan tiga lapisan yang memiliki tanggung jawab berbeda. Lapisan **Bronze** berfungsi sebagai zona pendaratan data mentah dan disusun berdasarkan partisi waktu UTC, berisi lima subdirektori sumber serta berkas `manifest.json`. Manifest tersebut mencatat status eksekusi, jumlah rekaman, durasi, dan metadata eksekusi secara atomik, sehingga setiap batch dapat ditelusuri kembali ke proses yang menghasilkannya. Struktur direktori lapisan Bronze ditunjukkan pada potongan berikut.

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

Lapisan **Gold** merupakan zona penyajian yang dihasilkan oleh `silver_to_gold.ipynb` dan terdiri atas delapan dataset Parquet yang dikelompokkan menjadi tiga, sebagaimana ditunjukkan pada Tabel 4.2.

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

Orkestrasi pipeline dijalankan sepenuhnya otomatis melalui GitHub Actions dengan penjadwalan harian pukul 00.00 UTC menggunakan ekspresi cron `0 0 * * *`, dan tetap dapat dijalankan manual melalui `workflow_dispatch`. Prosesnya terbagi menjadi dua job berurutan. Job pertama menjalankan pengambilan data dari lima sumber, memvalidasi kelengkapan hasil beserta manifest, lalu mengunggahnya ke container Bronze menggunakan autentikasi OIDC. Job kedua memicu pipeline Synapse melalui REST API Data Plane setelah unggahan terverifikasi berhasil.

## 4.1.3 Implementasi Integrasi Antarkomponen Sistem

Integrasi antara lapisan data dan API diimplementasikan melalui dua jalur yang berbeda sesuai karakter kebutuhan. Untuk data *near-real-time* seperti titik panas, kualitas udara, cuaca, angin, dan status gunung api, Azure Functions membaca berkas Parquet dari container Gold menggunakan SAS, kemudian mendeklarasikan partisi berdasarkan tanggal atau bulan terakhir dan mengekstraksi isinya dengan pustaka `hyparquet`. Hasil pembacaan disimpan pada cache dalam memori dengan masa berlaku 600 detik untuk mengurangi jumlah permintaan berulang ke storage. Untuk data analitik yang bersifat agregat, seperti KPI nasional dan scorecard risiko provinsi, Functions mengirimkan kueri SQL ke Synapse melalui pustaka `mssql` dengan connection pool dan mekanisme retry untuk kegagalan yang bersifat sementara. Pemetaan endpoint terhadap sumber datanya disajikan pada Tabel 4.3.

**Tabel 4.3 Endpoint API dan sumber datanya**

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
| Dashboard (SQL) | `/api/dashboard` | view Synapse `tcba_dashboard` |
| | `/api/meta` | view Synapse `tcba_dashboard` |
| | `/api/health` | koneksi Synapse |

*[Sumber: hasil implementasi, 2026]*

Seluruh respons API menggunakan amplop yang seragam, yaitu objek berisi `data`, `updatedAt`, `source`, `dataset`, `isFallback`, dan `count`. Keseragaman ini memungkinkan antarmuka menampilkan asal dan waktu pembaruan data secara konsisten, sekaligus membedakan data live dari data cadangan.

Integrasi antara API dan antarmuka diimplementasikan menggunakan jalur relatif `/api` pada seluruh permintaan. Pada lingkungan pengembangan, Vite meneruskan permintaan tersebut ke Azure Functions lokal melalui konfigurasi proxy; pada lingkungan produksi, Static Web Apps mengarahkan jalur yang sama ke managed functions pada domain yang identik. Dengan pendekatan ini tidak diperlukan konfigurasi CORS maupun URL absolut, dan kredensial storage tetap berada di sisi server.

Antarmuka dibangun menggunakan React 18 dan Vite, dengan Leaflet untuk peta interaktif serta Chart.js untuk visualisasi dashboard. Seluruh dataset dimuat secara paralel melalui `Promise.allSettled` di dalam `EnvironmentContext`, sehingga kegagalan satu sumber tidak menghentikan sumber lainnya. Setiap komponen yang bergantung pada ketersediaan data menerapkan degradasi bertingkat: apabila endpoint tidak tersedia, komponen disembunyikan atau menampilkan status belum tersedia, dan dashboard beralih ke berkas snapshot terakhir dengan penanda “Mode snapshot” yang eksplisit, bukan menampilkan angka pengganti. Tampilan dashboard pemerintah pada mode Live Gold ditunjukkan pada Gambar 4.2, sedangkan halaman peta interaktif ditunjukkan pada Gambar 4.3.

![Dashboard pemerintah pada mode Live Gold](assets/bab4/dashboard-live.jpg)

**Gambar 4.2 Dashboard pemerintah pada mode Live Gold**

*[Sumber: hasil implementasi, 2026]*

![Halaman peta interaktif](assets/bab4/peta-panel.jpg)

**Gambar 4.3 Halaman peta interaktif**

*[Sumber: hasil implementasi, 2026]*

Otomasi pengiriman aplikasi diimplementasikan melalui berkas `.github/workflows/azure-static-web-apps.yml` yang membangun frontend menjadi direktori `dist` dan mengemas folder `api` sebagai managed functions pada setiap push ke branch utama. Konfigurasi `staticwebapp.config.json` menetapkan *navigation fallback* ke `index.html` agar rute SPA tetap berfungsi saat diakses langsung, serta menetapkan `apiRuntime` Node 20 untuk fungsi API.
