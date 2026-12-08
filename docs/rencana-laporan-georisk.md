# Rencana Laporan GeoRisk — Cloud & Big Data Analytics

**Tujuan dokumen:** peta pemahaman dari awal sampai akhir proyek, dipakai sebagai acuan menulis laporan.
**Bukan laporan final.** Dokumen ini menjelaskan apa yang dibangun, urutan kejadian, angka yang benar, bukti yang tersedia, dan kerangka bab yang disarankan.
**Tanggal disusun:** 2026-12-08
**Repo:** `E:\ina-georisk-` (branch `main`)
**Disimpan di repo:** `docs/rencana-laporan-georisk.md`
**Daftar referensi ilmiah:** `docs/referensi-ml.md`

---

## 0. Cara memakai dokumen ini

1. Baca **Bagian 1–2** untuk memahami gambaran besar dan kronologi.
2. Baca **Bagian 3–6** untuk detail arsitektur, data, model, dan otomasi.
3. Pakai **Bagian 7 (bank angka)** sebagai satu-satunya sumber angka saat menulis.
4. Pakai **Bagian 8 (peta dokumen)** untuk mengambil bukti dan kutipan.
5. Pakai **Bagian 9 (kerangka laporan)** sebagai outline bab.
6. Sebelum menulis, baca **Bagian 10 (inkonsistensi)** agar tidak mencampur model/versi yang berbeda.

---

## 1. Gambaran besar sistem

GeoRisk adalah platform pemantauan lingkungan dan prediksi risiko kebakaran hutan/lahan (karhutla) Indonesia. Sistem ini punya **empat lapisan** yang harus dibedakan saat menulis laporan:

| Lapisan | Teknologi | Fungsi |
|---|---|---|
| 1. Platform data | ADLS Gen2 + Azure Synapse (Spark & serverless SQL) | Menyimpan dan mengolah data mentah → Bronze → Silver → Gold |
| 2. API data & dashboard | Azure Functions Node.js 20 + Synapse SQL | Membaca Gold/Parquet dan view SQL, menyajikan JSON ke web |
| 3. Aplikasi web | React 18 + Vite + Leaflet + Chart.js + Azure Static Web Apps | Halaman publik, peta, dashboard pemerintah, halaman prediksi |
| 4. ML & MLOps | Python + LightGBM + Azure ML + Function App Python + GitHub Actions | Melatih, menyajikan, memantau, dan meretrain model |

Ada **dua jalur data** yang sering tertukar:

- **Jalur dashboard**: Gold platform (Synapse) → `/api/*` Node → dashboard web.
- **Jalur ML**: data mentah → Gold v2 `georisk-ml` → model → Function App Python → BFF `/api/ml/*` → halaman Prediksi.

Prinsip utama proyek:

> Data dan training awal dikerjakan lokal (biaya compute Azure = Rp0), sedangkan Azure dipakai untuk penyimpanan, serving, refresh fitur, dan retraining otomatis dengan gate kesegaran.

---

## 2. Kronologi dari awal sampai akhir

### Fase 0 — Prototipe dan eksplorasi (27 Okt – 30 Nov 2026)

| Tanggal | Kejadian | Bukti |
|---|---|---|
| 18 Okt 2026 | Dokumen perencanaan awal: integrasi BMKG, overlay gambut, spesifikasi skor risiko, spesifikasi alert | `workspace/*.md` |
| 27 Okt 2026 | Commit awal NusantaraWatch dashboard | `263d0c2`, `fb02bad` |
| 30 Nov 2026 | Revamp FireSense: public site, dashboard, fire hero | `b635085` |

Ciri fase ini:

- Frontend React + Vite + Leaflet, data live dari browser (Open-Meteo, NASA FIRMS).
- Cache `localStorage`, fallback data sintetis, belum ada platform data terpusat.
- Dokumen perencanaan belum semuanya diimplementasikan (BMKG dan gambut masih rencana).
- Pelajaran: data live dari browser tidak cukup untuk analitik historis dan ML.

### Fase 1 — Platform data Azure dan situs GeoRisk (1 Des 2026)

| Tanggal | Kejadian | Bukti |
|---|---|---|
| 1 Des 2026 | Halaman Risiko, filter tanggal dari data Azure, perbaikan peta | `1708076`, PR #1 |
| 1 Des 2026 | Dashboard Gold: analytics, magma, hotspots, data explorer | `cb6eb40`, PR #3 |

Yang dibangun:

- ADLS Gen2 `georisk` dengan container `bronze`, `silver`, `gold`.
- Synapse `synapse-georisk`: notebook `bronze_to_silver.ipynb`, `silver_to_gold.ipynb`; Spark pool `sparkgeorisk`; serverless SQL `synapse-georisk-ondemand`; database `tcba_dashboard`.
- Pipeline `pl_bronze_to_silver_to_gold` (nama di sebagian dokumen: `pl_bronze_to_silver`).
- 8 dataset Gold untuk dashboard + 1 feature store.
- Azure Functions Node 20 membaca Parquet Gold lewat SAS + `hyparquet`; dashboard analytics membaca Synapse SQL lewat `mssql`.
- Azure Static Web App `Website-GeoRisk` (Free) meng-host React + managed functions.

### Fase 2 — Dashboard pemerintah, RBAC, dan notifikasi (1–4 Des 2026)

| Tanggal | Kejadian | Bukti |
|---|---|---|
| 1–4 Des | Dashboard pemerintah, role `pemerintah`/`admin`, halaman admin | PR #3, `5bc0954` |
| 4 Des | Redesign dashboard, chart theme, integrasi ML | `9d89b74`, PR #6 |
| 4 Des | Notifier Telegram otomatis | `4a65a4e`, PR #7 |

Yang dibangun:

- `/dashboard` untuk role `pemerintah`/`admin`; `/admin` untuk admin.
- Mode demo lokal: `pemerintah/georisk2026`, `admin/admin2026`.
- Jalur produksi SWA + Microsoft Entra ID sudah didokumentasikan, tetapi workflow saat ini memakai `VITE_AUTH_MODE=demo`.
- Pemeriksaan role di API memakai header `x-ms-client-principal`.
- Telegram: timer tiap 3 jam, digest harian 07.00 WIB, dedup state di blob `notifier-state`, threshold AQI 150/200, gunung api level 3, hotspot 20/40, FRP 60.

### Fase 3 — Pipeline ML hybrid dan model pertama (1–3 Des 2026)

| Tanggal | Kejadian | Bukti |
|---|---|---|
| 1 Des 2026 | Pipeline ML hybrid lokal + backfill 2023–2026 | `8c8d6b4`, `bf47957` |
| 1 Des 2026 | Ablation, backup model, scoring script | `f872136` |
| 3 Des 2026 | Repo ML diimpor ke repo web | `4244c31`, `29a3193`, `379d2e4` |

Yang dibangun:

- Backfill 4 sumber: Open-Meteo Air Quality, Open-Meteo Weather, NASA FIRMS (MODIS), MCD64A1 (metadata STAC).
- 4 slot tahunan digabung menjadi `2023/01/01/0000`; 2.862.586 baris; 343,9 MB.
- Silver Parquet per jam 41,1 MB; Gold `ml_georisk_features` 54.340 baris × 34 kolom.
- Model v1 LightGBM: target hotspot besok dalam radius 50 km; 27 fitur; test PR-AUC 0,6353.
- Baseline: Dummy 0,1598; hotspot-only 0,4193; Logistic Regression 0,5878.
- Ablation `province`: PR-AUC 0,6353 → 0,6135 (ada sebagian memorisasi provinsi).
- Artefak: `models/lgbm/20261201T050749Z/`, MLflow, importance.

### Fase 4 — Model lean D0–D2, label MCD64A1, dan serving (4 Des 2026)

| Tanggal | Kejadian | Bukti |
|---|---|---|
| 4 Des 2026 | Planning D0–D2 dikunci; label MCD64A1; model lean | `fa37992` |
| 4 Des 2026 | Deploy model lean ke Function App + adapter web | `41a4b40` |
| 4 Des 2026 | Retraining otomatis + pointer model | `bf9a613`, `23a2dd` |
| 4 Des 2026 | 3 fold rolling-origin retraining | `b23d2dd` |

Yang berubah dari model v1:

- Target menjadi `label_d0_d2`: hotspot kuat/sedang pada D, D+1, atau D+2.
- Label memakai bukti MCD64A1: tier kuat 0–3 hari, sedang 4–7 hari, lemah 8–14 hari, kandidat >14 hari; incomplete = NULL.
- 35 fitur kandidat; VIF; model final **lean** tanpa `province` dan `hotspot_count` → 34 fitur dilatih.
- Kalibrasi isotonic; ambang operasional berbasis top-k: Siaga top-5, Waspada top-10.
- Final test 2026 H2 (2026-07-01..2026-09-28): PR-AUC 0,9079; ROC-AUC 0,9474; Brier 0,0847; lift 2,55×.
- Model disajikan lewat Function App Python `georisk-province-func`, model dibaca dari blob dengan pointer `current.json`, refresh tiap 300 detik.

### Fase 5 — MLOps dan otomasi end-to-end (4–7 Des 2026)

| Tanggal | Kejadian | Bukti |
|---|---|---|
| 4 Des 2026 | Phase 6 end-to-end scheduling dikunci | `2d26991` |
| 4 Des 2026 | Schedule ingestion → retraining | `218cae5` |
| 6 Des 2026 | Refresh fitur harian + freshness gate (6B) | `9588f7e`, PR #16 |
| 6 Des 2026 | Runbook seed MCD64A1 | `1eb8ace` |
| 7 Des 2026 | Perbaikan jadwal 12.00 WIB + refresh OIDC | `75ca37c` |
| 7 Des 2026 | Normalisasi hash config | `2eb403c` |
| 7 Des 2026 | Bukti eksekusi, fallback trigger, warm-up | `72e1b0f` |

Yang dibangun:

- Azure ML workspace `georisk-ml-ws`; compute `georisk-cluster` (`Standard_DS3_v2`, min 0/max 1).
- Environment `georisk-training-env`, `georisk-feature-env`.
- Job `ingest_job.yml`, `features_job.yml`, `train_job.yml`, `backtest_job.yml`.
- Pipeline `georisk-retrain-pipeline`; schedule bulanan `georisk-retrain-monthly` (kemudian dinonaktifkan; jalur produksi = workflow harian bergate).
- Workflow harian `.github/workflows/ml-pipeline.yml`:
  1. Ingest slot harian ke Bronze.
  2. Trigger Synapse `pl_bronze_to_silver_to_gold`.
  3. Job `georisk-features`: rebuild Gold v2 + validasi + publish `gold_v2/_serving`.
  4. Gate `check_freshness`.
  5. Jika lolos: data asset versi eksplisit → retrain → promosi non-inferiority.
  6. Jika gagal: warning, retrain dilewati; fitur/serving tetap diperbarui.
- Jadwal 12.00 WIB (05.00 UTC) karena FIRMS NRT baru tersedia sekitar 10.00 WIB.
- Logic App `georisk-fallback` (12.10 WIB) dan `georisk-warmup` (tiap 10 menit).
- CI/CD: `ml-ci.yml`, `deploy-function.yml`, `azure-static-web-apps.yml`.

### Fase 6 — Productization dan hardening (6–8 Des 2026)

| Tanggal | Kejadian | Bukti |
|---|---|---|
| 6 Des | ML BFF bekerja di main/dev; snapshot fallback; demo login; Synapse REST | PR #16, `1909343`, `ae3ccd8`, `7d983fb`, `9a65b38`, `1e9d14b` |
| 6 Des | Peta tab di dashboard; hapus tab skor provinsi yang membingungkan | `40aae8d`, `3325b95` |
| 7 Des | Evidence, fallback, warm-up, normalisasi hash | `72e1b0f`, `2eb403c` |
| 8 Des | Merge PR #17 dan #18 | `beafc71`, `5d8a082` |

Hasil akhir yang bisa didemokan:

- Web publik: beranda, peta, prediksi/risiko, tentang.
- Dashboard pemerintah + admin + RBAC demo.
- API Gold, dashboard, ML BFF, API eksternal bertoken, timer Telegram.
- Model lean live di `georisk-province-func`.
- Pipeline harian + gate + retraining + fallback.

---

## 3. Arsitektur lengkap

### 3.1 Diagram logis

```text
SUMBER PUBLIK
  Open-Meteo Weather ─┐
  Open-Meteo Air Q.  ─┼─► Azure ML ingest job ─► Bronze (ADLS Gen2)
  NASA FIRMS (MODIS) ─┤                              │
  MCD64A1 (STAC/COG) ─┘                              ▼
                                          Synapse Spark: Bronze → Silver
                                                       │
                                                       ▼
                                          Synapse Gold (8 dataset dashboard)
                                                       │
                        ┌──────────────────────────────┴──────────────────────┐
                        ▼                                                     ▼
          Azure Functions Node 20 (api/)                         Azure ML features job
          ├─ baca Parquet Gold via SAS + hyparquet               ├─ baca Bronze + snapshot
          ├─ baca Synapse SQL via mssql                          ├─ rebuild Gold v2 (35 fitur)
          └─ BFF /api/ml/* ──► Function App Python               └─ publish _serving
                                     │
                                     ▼
                          Model LightGBM + serving parquet
                                     │
                                     ▼
                    React + Vite + Leaflet + Chart.js
                    Azure Static Web Apps (Website-GeoRisk)

OTOMASI
  GitHub Actions (cron 12.00 WIB)
    ├─ Azure ML ingest job
    ├─ Synapse REST pipeline
    ├─ Azure ML features job
    ├─ freshness gate
    ├─ Azure ML retrain job
    └─ verifikasi /api/health + /api/risk/latest

  Logic App georisk-fallback (12.10 WIB)
  Logic App georisk-warmup (tiap 10 menit)
```

### 3.2 Azure resource inventory

| Komponen | Nama | Peran |
|---|---|---|
| Resource group | `rg-georisk` | Wadah seluruh resource |
| Storage | `georisk` (ADLS Gen2) | Container `bronze`, `silver`, `gold`, `synapse`, `georisk-ml`, `notifier-state` |
| Synapse workspace | `synapse-georisk` | Spark + serverless SQL |
| Spark pool | `sparkgeorisk` | Eksekusi notebook PySpark |
| Serverless SQL | `synapse-georisk-ondemand` | Database `tcba_dashboard`, view `OPENROWSET` |
| Synapse pipeline | `pl_bronze_to_silver_to_gold` | Orkestrasi Bronze → Silver → Gold |
| Synapse trigger | `trg_daily_bronze_to_gold` | Trigger harian (status perlu dicek di portal) |
| Azure Functions (web) | managed functions di SWA, Node 20 | 10 endpoint Gold + 3 dashboard + BFF ML + external API + timer |
| Static Web App | `Website-GeoRisk` (Free) | Frontend React + managed API |
| Function App (ML) | `georisk-province-func` (Linux Consumption, Python 3.12) | Serving model, 8 route |
| Azure ML workspace | `georisk-ml-ws` | Job, environment, data asset, pipeline |
| Azure ML compute | `georisk-cluster` (`Standard_DS3_v2`, min 0/max 1) | Training/feature job |
| Azure ML environment | `georisk-training-env`, `georisk-feature-env` | Runtime Python 3.12 + LightGBM/geopandas |
| Azure ML data asset | `ml-province-day-local:<version>` | Input retrain versi eksplisit |
| Azure ML pipeline | `georisk-retrain-pipeline` | Retrain + evaluasi + promosi |
| Azure ML schedule | `georisk-retrain-monthly` | Fallback bulanan (dinonaktifkan; produksi = workflow harian) |
| Logic Apps | `georisk-fallback`, `georisk-warmup` | Pemicu cadangan + anti cold start |
| Identitas | `georisk-github-actions` (OIDC) | Login GitHub Actions tanpa secret statis |
| SQL principal | `georisk_api` | `db_datareader` + `REFERENCES` pada storage credential |

Catatan: beberapa nama/region perlu diverifikasi di portal sebelum ditulis final (lihat Bagian 10).

### 3.3 Tiga lapisan Medallion

| Lapisan | Isi | Format | Partisi |
|---|---|---|---|
| Bronze | Data mentah dari 4 sumber + manifest | CSV | `runs/YYYY/MM/DD/HH00/` |
| Silver | Data bersih, tipe seragam, dedup | Parquet per jam | `year=/month=` |
| Gold | Tabel siap pakai dashboard + fitur ML | Parquet | `year=/month=` / per dataset |

Prinsip:

- Bronze tidak diubah; semua pembersihan di Silver.
- Manifest mencatat status, jumlah rekaman, durasi, metadata eksekusi.
- Silver memakai `unionByName(..., allowMissingColumns=True)` dan dedup `row_number()` berbasis ingestion terbaru.
- Penulisan memakai atomic staging swap (`_staging_`) agar aman jika proses terhenti.
- Gold dashboard berisi 8 dataset: `dashboard_fire_hotspots`, `dashboard_air_quality_weather`, `dashboard_volcano_status`, `analytics_daily_national_kpi`, `analytics_province_risk_scorecard`, `analytics_volcano_summary`, `analytics_spatial_hotspot_grid`, `ml_karhutla_features`.

### 3.4 Dua Gold yang berbeda (penting!)

| Gold | Lokasi | Isi | Dipakai oleh |
|---|---|---|---|
| Gold platform | `georisk/bronze|silver|gold` (Synapse) | 8 tabel dashboard + `ml_karhutla_features` | Web dashboard, API Node |
| Gold v2 ML | `georisk-ml/gold_v2/` | `ml_province_day.parquet`, `_serving/latest.parquet`, `_serving/history.parquet` | Function App Python, training/retraining |

Implikasi untuk laporan:

- Dashboard pemerintah membaca **Gold platform**, bukan Gold v2.
- Halaman Prediksi membaca **model ML** lewat BFF, bukan tabel `analytics_province_risk_scorecard`.
- `composite_risk_score` di dashboard adalah skor rule-based dari Gold platform; `risk_probability` adalah keluaran model ML. **Jangan disamakan.**

---

## 4. Data dan label

### 4.1 Sumber data

| Sumber | Peran | Frekuensi | Catatan |
|---|---|---|---|
| Open-Meteo Weather | Fitur cuaca (suhu, kelembapan, hujan, angin, tekanan) | Harian/per jam | Model global, bukan stasiun lokal |
| Open-Meteo Air Quality | Fitur polutan (PM2.5, PM10, CO, NO2, SO2, O3, US AQI) | Harian/per jam | US AQI, bukan ISPU resmi |
| NASA FIRMS | Hotspot, FRP, brightness, confidence | Harian | MODIS_SP sampai 31 Agu 2026, lalu MODIS_NRT |
| MCD64A1 | Bukti burned area, tier label, fitur scar | Bulanan | Latensi ±2 bulan; beberapa bulan kosong |
| MAGMA | Status gunung api untuk dashboard | Harian | Tidak dipakai di ML (tidak ada histori, parser live rusak) |

### 4.2 Volume data

| Item | Nilai |
|---|---|
| Rentang | 2023-01-01 .. 2026-12-06 (fitur v2) |
| Provinsi | 38 |
| Baris Bronze | 2.862.586 |
| Ukuran Bronze | 343,9 MB |
| Baris Air Quality | 1.304.160 |
| Baris Weather | 1.304.160 |
| Hotspot FIRMS | 253.597 (beberapa dokumen menulis 253.667; selisih kecil) |
| Scar MCD64A1 | 669 tile-month |
| Silver | 41,1 MB, 181–182 Parquet |
| Gold v1 | 54.340 baris × 34 kolom, 4,8 MB |
| Gold v2 | 54.568 baris, 35 kolom fitur (34 dilatih), 2026-12-06 |
| Positif v1 | 11,02% (5.983 dari 54.302 baris berlabel) |
| Positif test final | 35,54% (1.121 dari 3.154) |

### 4.3 Kontrak label final (`label_d0_d2`)

```text
label_d0_d2(t) = 1  jika ada minimal satu hotspot kuat/sedang pada D, D+1, atau D+2
label_d0_d2(t) = 0  jika tidak ada dan coverage MCD64A1 lengkap
label_d0_d2(t) = NULL jika coverage tidak lengkap (incomplete)
```

Tier:

| Tier | Gap scar ke tanggal hotspot | Label |
|---|---|---|
| Kuat | 0–3 hari | 1 |
| Sedang | 4–7 hari | 1 |
| Lemah | 8–14 hari | 0 |
| Kandidat | >14 hari / tidak ada match | 0 |
| Incomplete | Coverage tidak lengkap | NULL |

Aturan penting:

- Exact pixel MCD64A1, tanpa buffer.
- Jendela pencarian scar `D-7 .. D+7`.
- Gap terkecil menang; tie-break deterministik.
- Jangan mengisi bulan kosong dengan 0.
- Baris incomplete tidak dipakai training.
- Fitur terlarang: `hotspot_kuat`, `hotspot_sedang`, `n_confirmed`, `label_*`, `label_status`, `tier`, `burn_date`, `gap_days`, `audit_*`.

### 4.4 Fitur final

35 fitur kandidat; VIF <10; model lean membuang `province` dan `hotspot_count` → **34 fitur dilatih**.

| Kelompok | Fitur |
|---|---|
| Hotspot | `n_night`, `n_satellite`, `frp_mean`, `frp_max`, `frp_p95`, `brightness_mean`, `confidence_max`, `confidence_mean`, `hour_of_max_frp`, `hour_sin`, `hour_cos` |
| Scar | `scar_pixels`, `scar_area_km2`, `scar_pixels_cum`, `scar_area_km2_cum`, `scar_pixels_30d`, `days_since_scar` |
| Cuaca | `temp_max`, `temp_min`, `rh_mean`, `precip_sum`, `wind_speed_max`, `wind_direction_mean`, `pressure_mean` |
| Kualitas udara | `pm25_max`, `pm10_mean`, `co_mean`, `us_aqi_max` |
| Riwayat | `hotspot_lag1`, `hotspot_lag3`, `frp_lag1`, `precip_3d`, `precip_7d`, `dry_days_7d` |

Catatan: konfigurasi `experiments/lgbm-province-d0d2.yaml` mencantumkan 35 fitur termasuk `hotspot_count`; `metadata.json` model lean menyatakan `excluded_features: ["hotspot_count", "province"]`, sehingga 34 fitur dipakai.

---

## 5. Model, evaluasi, dan serving

### 5.1 Split dan baseline

| Split | Baris | Positif | Rentang |
|---|---:|---:|---|
| Train | 34.618 | 3.399 (9,82%) | 2023-01-01 .. 2025-06-29 |
| Validasi | 6.954 | 559 (8,04%) | 2025-07-01 .. 2025-12-30 |
| Test | 12.654 | 2.022 (15,98%) | 2026-01-01 .. 2026-11-29 |

Catatan: tabel di atas adalah split **model v1** (target hotspot besok). Model lean D0–D2 memakai final test 2026 H2: 3.154 baris, 1.121 positif (35,54%), validasi 6.802 baris, 162 positif (2,38%). Jangan mencampur keduanya.

Baseline v1 (test PR-AUC):

| Model | PR-AUC |
|---|---:|
| Dummy (prior) | 0,1598 |
| Hotspot-only | 0,4193 |
| Logistic Regression | 0,5878 |
| LightGBM v1 | 0,6353 |

### 5.2 Model final (lean D0–D2)

| Komponen | Nilai |
|---|---|
| Algoritma | LightGBM binary |
| Fitur | 34 (tanpa `province`, tanpa `hotspot_count`) |
| `num_leaves` | 15 |
| `learning_rate` | 0,03 |
| `n_estimators` | 2.000 + early stopping |
| `feature_fraction` | 0,8 |
| `min_child_samples` | 20 |
| `lambda_l2` | 1,0 |
| `random_state` | 42 |
| Kalibrasi | Isotonic |
| Ambang operasional | Top-5/hari Siaga, top-10/hari Waspada |

### 5.3 Metrik final

| Metrik | Validasi | Test |
|---|---:|---:|
| PR-AUC | 0,6545 | **0,9079** |
| ROC-AUC | 0,9705 | **0,9474** |
| Brier | 0,0123 | 0,0847 |
| Log loss | 0,0457 | 0,3161 |
| ECE | 0,0000 | 0,0271 |
| Lift | — | **2,55×** |

Metrik operasional test:

| Metrik | Nilai |
|---|---:|
| Event recall | 0,7431 |
| Event precision | 0,9831 |
| Top-5 precision / recall | 0,8819 / 0,3265 |
| Top-10 precision / recall | 0,7843 / 0,5807 |

Per pulau (test):

| Pulau | PR-AUC | ROC-AUC |
|---|---:|---:|
| Kalimantan | 0,9846 | 0,9679 |
| Maluku | 0,9649 | 0,9400 |
| Sumatra | 0,9118 | 0,9616 |
| Papua | 0,8873 | 0,9238 |
| Bali-Nusa | 0,7860 | 0,8977 |
| Jawa | 0,7407 | 0,9377 |
| Sulawesi | 0,7412 | 0,8954 |

### 5.4 Tiga siklus retraining (rolling-origin)

| Fold | Train s.d. | Validasi | Test | PR-AUC | ROC-AUC | Brier | Lift | Top-10 recall |
|---|---|---|---|---|---:|---:|---:|---:|---:|
| F1 | 2023-12-31 | 2024 H1 | 2024 H2 | 0,5644 | 0,9338 | 0,0571 | 5,63× | 0,9043 |
| F2 | 2025-06-30 | 2025 H2 | 2026 Q1 | 0,6618 | 0,9585 | 0,0179 | 19,35× | 0,9658 |
| F3 | 2025-12-31 | 2026 H1 | 2026 H2 | 0,9079 | 0,9474 | 0,0847 | 2,55× | 0,5807 |

Interpretasi: prevalensi test berbeda jauh (10,03% / 3,42% / 35,54%), jadi PR-AUC mentah tidak boleh dibandingkan langsung. Gunakan lift dan top-k.

### 5.5 Serving

- Function App `georisk-province-func` (Linux Consumption, Python 3.12).
- Model dimuat dari blob `models/province-d0d2/<run_id>/`; pointer `current.json`; fallback `MODEL_PATH`.
- Cek pointer tiap 300 detik; cache `latest.parquet`/`history.parquet` 600 detik.
- 8 route: `/api/health`, `/api/provinces`, `/api/risk`, `/api/model/meta`, `/api/risk/latest`, `/api/risk/history`, `/api/series`, `/api/predict`.
- `POST /api/predict` butuh function key; bukan untuk browser.
- CORS `*` untuk demo; belum dibatasi ke domain produksi.
- Cold start 4–15 detik; setelah hangat <1 detik.

### 5.6 Promosi dan rollback

- Kandidat dipromosikan jika PR-AUC ≥ champion − 0,005; Brier ≤ champion + 0,005; PR-AUC ≥ 0,5.
- Kandidat dengan hash data sama atau metrik inferior ditolak.
- Pointer `current.json` diubah; Function App memuat ulang ≤300 detik.
- Rollback: ubah `current.json` ke run lama; jangan campur fitur model lama dengan model baru.
- Model registry Azure ML belum dipakai; artefak resmi di Blob.

---

## 6. API, web, keamanan, dan otomasi

### 6.1 Web

Halaman:

| Route | Isi |
|---|---|
| `/` | Beranda |
| `/peta` | Peta interaktif, hotspot, AQI, cuaca, gunung api, kartu risiko ML |
| `/risiko` | Halaman Prediksi (ML) |
| `/tentang` | Tentang |
| `/masuk` | Login demo |
| `/dashboard` | Dashboard pemerintah |
| `/dashboard/peta` | Peta dalam layout dashboard |
| `/dashboard/data` | Data explorer |
| `/admin` | Area admin |

Catatan: `/wilayah`, `/data`, `/prediksi` dialihkan ke route lain.

### 6.2 API

| Kelompok | Endpoint |
|---|---|
| Gold Parquet | `/api/hotspots`, `/api/air-quality`, `/api/weather`, `/api/wind`, `/api/volcanoes`, `/api/province-risk`, `/api/national-kpi`, `/api/volcano-summary`, `/api/hotspot-grid`, `/api/ml-features` |
| Dashboard SQL | `/api/dashboard`, `/api/meta`, `/api/health` |
| ML BFF | `/api/ml/risk`, `/api/ml/risk/latest`, `/api/ml/risk/history`, `/api/ml/model/meta`, `/api/ml/series`, `/api/ml/predict` |
| Eksternal | `/api/ext/register`, `/api/ext/ml/series`, `/api/ext/ml/predict` |
| Timer | `telegramAlerts` |

Amplop respons: `data`, `updatedAt`, `source`, `dataset`, `isFallback`, `count`.

### 6.3 Auth dan RBAC

| Role | Akses web | Akses API |
|---|---|---|
| Publik | Beranda, Peta, Prediksi read-only | `/api/ml/series` maksimal 30 hari |
| `pemerintah` | Dashboard | `/api/dashboard` |
| `admin` | Admin + semua akses pemerintah + prediksi manual | `/api/ml/predict` |
| Klien eksternal | Registrasi → Bearer token 12 jam | `/api/ext/*` |

- Demo: `pemerintah/georisk2026`, `admin/admin2026`.
- Produksi: SWA + Microsoft Entra ID + custom roles; route `staticwebapp.config.json`; API membaca `x-ms-client-principal`.
- Saat ini workflow memakai `VITE_AUTH_MODE=demo`; route admin/dashboard masih `anonymous` di config. Tulis sebagai **mode demo**, bukan produksi.
- `/api/ml/predict` admin-only; function key tetap di server.

### 6.4 API eksternal

- Registrasi: `POST /api/ext/register` dengan `registrationKey`.
- Token 12 jam (`ML_TOKEN_TTL_SECONDS=43200`), HMAC `ML_TOKEN_SECRET`.
- Series maksimal 90 hari; predict maksimal 100 baris; rate limit 60 request/jam per token.
- Data publik `/api/ml/series` maksimal 30 hari.

### 6.5 Telegram

- Timer tiap 3 jam; digest harian 07.00 WIB.
- Isi: hotspot, AQI, gunung api level III/IV, tier SIAGA/WASPADA dari model.
- Dedup state di blob `notifier-state`; cooldown 6 jam.
- Hanya aktif jika `ENABLE_TELEGRAM_TIMER=true`.
- Token/chat ID hanya di app settings, bukan `VITE_*`.

### 6.6 Freshness gate

Gate memeriksa:

- Validasi dataset.
- `label_complete_rate`.
- Kesegaran weather/AQ/FIRMS.
- Capai `requested_end`.
- Stabilitas jumlah baris.
- Hash data.
- Label baru.
- Stabilitas skema/config.

Kebijakan:

- Lolos → data asset versi eksplisit → retrain → promosi.
- Gagal → warning + retrain dilewati; fitur/serving tetap diperbarui.
- Gate gagal `new_labels` adalah kondisi normal saat label MCD64A1 belum bertambah.

### 6.7 CI/CD dan operasional

| Workflow | Fungsi |
|---|---|
| `.github/workflows/azure-static-web-apps.yml` | Build React + deploy SWA + managed functions |
| `.github/workflows/deploy-function.yml` | Build zip Function App ML + deploy remote build + health check |
| `.github/workflows/ml-ci.yml` | Ruff, compile, validasi YAML/JSON, build zip, pytest |
| `.github/workflows/ml-pipeline.yml` | Pipeline harian ingest → Synapse → fitur → gate → retrain → verify |

Keamanan:

- OIDC `georisk-github-actions`; tidak ada credential statis.
- Function App ML memakai managed identity `Storage Blob Data Reader`.
- Web Functions memakai SAS read-only pada container Gold.
- Synapse SQL memakai principal `georisk_api` (`db_datareader`).
- Secret di app settings / `local.settings.json`; `.env` di-ignore.
- Jangan menaruh secret di `VITE_*`.

---

## 7. Bank angka (pakai ini saat menulis)

| Kategori | Angka | Sumber |
|---|---|---|
| Rentang data | 2023-01-01 .. 2026-12-06 | `machine-learning/README.md`, `project-summary.md` |
| Provinsi | 38 | Semua dokumen |
| Bronze | 2.862.586 baris / 343,9 MB | `laporan-proyek.md`, `bab4` |
| Silver | 41,1 MB / 181–182 Parquet | `project-summary.md` |
| Gold v1 | 54.340 baris × 34 kolom / 4,8 MB | `laporan-proyek.md` |
| Gold v2 | 54.568 baris / 35 kolom / 34 fitur latih | `machine-learning/README.md`, `project-summary.md` |
| Positif v1 | 11,02% | `bab4` |
| Test final | 3.154 baris / 1.121 positif / 35,54% | `metrics.json` |
| Validasi final | 6.802 baris / 162 positif / 2,38% | `metrics.json` |
| PR-AUC test final | 0,9079 | `metrics.json`, `laporan-proyek.md` |
| ROC-AUC test final | 0,9474 | idem |
| Brier test final | 0,0847 | idem |
| Lift test final | 2,55× | idem |
| ECE test final | 0,0271 | `metrics.json` |
| Event recall / precision | 0,7431 / 0,9831 | `metrics.json` |
| Top-5 P/R | 0,8819 / 0,3265 | `metrics.json` |
| Top-10 P/R | 0,7843 / 0,5807 | `metrics.json` |
| PR-AUC v1 | 0,6353 | `laporan-proyek.md` |
| Baseline v1 | 0,1598 / 0,4193 / 0,5878 | `bab4` |
| Fold 1 | PR-AUC 0,5644 / lift 5,63× | `13-retraining-3x.md` |
| Fold 2 | PR-AUC 0,6618 / lift 19,35× | idem |
| Fold 3 | PR-AUC 0,9079 / lift 2,55× | idem |
| Label terakhir lengkap | 2026-09-21 | `project-summary.md` |
| Data fitur terakhir | 2026-12-06 | idem |
| Jadwal harian | 12.00 WIB (05.00 UTC) | `ml-pipeline.yml` |
| Fallback | 12.10 WIB | `14-phase6...md` |
| Warm-up | tiap 10 menit | idem |
| Biaya training awal | Rp0 (lokal) | `laporan-proyek.md` |
| Storage | ±$0,01/bulan (estimasi dokumen) | `bab4` |

Aturan: kalau dua dokumen berbeda, pakai angka dari artefak terbaru (`metrics.json`, `latest.json`) dan tulis catatan versi.

---

## 8. Peta dokumen sumber

> Referensi jurnal untuk landasan teori dan pembahasan ada di `docs/referensi-ml.md` (dikelompokkan per klaim, lengkap dengan DOI).

| Kebutuhan laporan | File |
|---|---|
| Arsitektur web/Azure paling lengkap | `docs/bab4-1-hasil-implementasi-arsitektur.md` |
| Ringkasan proyek ML + Azure | `machine-learning/docs/project-summary.md` |
| Laporan naratif seluruh fase ML | `machine-learning/docs/laporan-proyek.md` |
| Bab 4 ML siap pakai | `machine-learning/docs/bab4-hasil-pembahasan.md` |
| Planning terkunci (task, label, fitur, model, serving) | `machine-learning/docs/planning/01`–`05` |
| Retraining otomatis | `machine-learning/docs/planning/12-phase5-automated-retraining.md` |
| Bukti 3x retraining | `machine-learning/docs/planning/13-retraining-3x.md` |
| End-to-end scheduling + gate | `machine-learning/docs/planning/14-phase6-end-to-end-scheduling.md` |
| Keputusan dan change control | `machine-learning/docs/planning/06-decisions.md` |
| Kontrak endpoint ML | `docs/handoff-web-ml-api.md` |
| Pembagian tugas ML vs web | `docs/handoff-web-dhea-aul.md` |
| Kontrak UI MLOps | `docs/mlops-ui-contract.md` |
| App settings ML BFF | `docs/ml-api-app-settings.md` |
| Mode demo + bukti operasional | `machine-learning/docs/presentation/mode-demo.md` |
| README web + API + auth + Telegram | `README.md` |
| README ML + backfill + 6B | `machine-learning/README.md` |
| Spesifikasi skor risiko rule-based | `workspace/risk_score_spec.md` |
| Rencana BMKG | `workspace/bmkg_integration_plan.md` |
| Rencana overlay gambut | `workspace/peat_overlay_plan.md` |
| Spesifikasi alert | `workspace/alert_spec.md` |
| Metrik mentah model | `machine-learning/models/lgbm_province_lean/lean-20261204/metrics.json` |
| Metadata model | `.../metadata.json` |
| Konfigurasi fitur | `machine-learning/experiments/lgbm-province-d0d2.yaml` |

---

## 9. Kerangka laporan yang disarankan

### Bab 1 — Pendahuluan

1.1 Latar belakang: karhutla, dampak ekonomi/kesehatan, kebutuhan monitoring dan prediksi.
1.2 Rumusan masalah:
   - Bagaimana merancang platform cloud big data untuk data lingkungan multi-sumber?
   - Bagaimana membangun pipeline Medallion yang dapat direproduksi?
   - Bagaimana membangun model prediksi risiko yang terkalibrasi dan dapat disajikan?
   - Bagaimana mengotomasi refresh data dan retraining?
1.3 Tujuan: implementasi arsitektur, pipeline, model, API/web, otomasi, evaluasi.
1.4 Manfaat: skrining awal prioritas patroli, integrasi data, replikasi.
1.5 Batasan: 38 provinsi, 2023–2026, API publik, grain provinsi, bukan peringatan resmi.
1.6 Sistematika.

### Bab 2 — Landasan teori

2.1 Cloud computing dan model layanan (IaaS/PaaS/SaaS).
2.2 Azure: ADLS Gen2, Synapse, Functions, Static Web Apps, Azure ML, Logic Apps, OIDC.
2.3 Big data: 5V, data lake, Medallion, Parquet, partisi, Spark.
2.4 Kualitas data: kontrak skema, manifest, lineage, freshness, incomplete.
2.5 Machine learning: gradient boosting/LightGBM, temporal split, leakage, imbalance.
2.6 Metrik: PR-AUC, ROC-AUC, Brier, log loss, ECE, lift, top-k, event-level.
2.7 MLOps: experiment tracking, model pointer/registry, CI/CD, retraining, gate, monitoring.
2.8 Sumber data: Open-Meteo, FIRMS, MCD64A1, MAGMA.

### Bab 3 — Metodologi dan perancangan

3.1 Analisis kebutuhan dan batasan (biaya, subscription student, ketersediaan data).
3.2 Rancangan arsitektur: 4 lapisan + otomasi; prinsip hybrid; diagram.
3.3 Rancangan data: sumber, Bronze/Silver/Gold, partisi, manifest, 38 provinsi.
3.4 Rancangan label: tier MCD64A1, D0–D2, incomplete = NULL, leakage guard.
3.5 Rancangan fitur: 35 kandidat, VIF, lag/rolling, fitur terlarang.
3.6 Rancangan model: split temporal/rolling origin, baseline, LightGBM, kalibrasi, top-k.
3.7 Rancangan serving: Function App, pointer, cache, BFF, auth, rate limit.
3.8 Rancangan otomasi: GitHub Actions, AML job, Synapse REST, freshness gate, fallback.
3.9 Rancangan keamanan dan biaya: OIDC, MI, SAS, RBAC, least privilege, budget.

### Bab 4 — Hasil dan pembahasan

4.1 Implementasi infrastruktur Azure:
   - Resource group, ADLS, Synapse, Functions, SWA, AML, Logic Apps.
   - Tabel komponen + peran + region.
   - Screenshot: `docs/assets/bab4/arsitektur-sistem.png`.

4.2 Hasil pipeline data:
   - Volume Bronze/Silver/Gold.
   - Validasi 15 cek; 0 duplikat; 0 null fitur; target D+1.
   - Distribusi target per tahun/bulan/provinsi.
   - Pola musiman Agustus–Oktober.

4.3 Hasil model:
   - Split, fitur, hyperparameter.
   - Baseline vs LightGBM.
   - Metrik validasi/test, kalibrasi, per pulau.
   - 3 fold retraining.
   - Feature importance.
   - Diskusi PR-AUC tinggi vs prevalensi; lift/top-k.

4.4 Hasil serving dan web:
   - 8 route ML; contoh respons; latency.
   - Halaman web + dashboard + RBAC.
   - BFF ML; mapping provinsi.
   - Telegram + API eksternal.
   - Screenshot: `dashboard-live.jpg`, `peta-panel.jpg`.

4.5 Hasil otomasi:
   - Run harian; gate output; retrain skip/promotion.
   - Fallback + warm-up.
   - CI/CD.
   - Job ID dan run ID sebagai bukti.

4.6 Pembahasan:
   - Mengapa arsitektur hybrid dipilih (biaya vs kecepatan).
   - Mengapa PR-AUC testlebih tinggi dari validasi (prevalensi).
   - Mengapa margin LightGBM vs Logistic kecil (v1).
   - Mengapa `province` dominan dan kemudian dibuang di model lean.
   - Mengapa label MCD64A1 lebih jujur tetapi menurunkan absolut.
   - Trade-off Function App vs AML endpoint.
   - Dua Gold dan implikasi tata kelola data.

4.7 Keterbatasan:
   - MCD64A1 gap/latency; label terakhir 2026-09-21.
   - MODIS SP→NRT.
   - Grain provinsi, bukan titik api.
   - API publik, bukan sensor lokal.
   - Cold start.
   - Cron GitHub tidak tepat waktu.
   - CORS `*`, auth demo.
   - Belum ada model registry/drift monitoring.
   - BMKG/gambut belum diimplementasikan.

### Bab 5 — Kesimpulan dan saran

5.1 Kesimpulan per rumusan masalah.
5.2 Saran:
   - Aktifkan Entra ID + batasi CORS.
   - Otomasi refresh label MCD64A1.
   - Tambah model registry + monitoring drift.
   - Turunkan granularitas ke kabupaten/grid.
   - Integrasi BMKG/gambut.
   - Monitoring biaya Azure.
   - SLA dan alert kegagalan pipeline.

### Lampiran

- A. Inventory resource Azure.
- B. Kontrak endpoint.
- C. Konfigurasi dan hyperparameter.
- D. Job/run ID dan bukti eksekusi.
- E. Perintah reproduksi.
- F. Screenshot.

---

## 10. Inkonsistensi yang harus dibereskan sebelum menulis

| No | Isu | Yang benar untuk laporan |
|---|---|---|
| 1 | Nama pipeline `pl_bronze_to_silver` vs `pl_bronze_to_silver_to_gold` | Cek Synapse Studio; pakai nama yang benar, sebut varian di catatan |
| 2 | Model v1 27 fitur vs model lean 34 fitur | Tulis sebagai dua model berbeda; final = lean 34 fitur |
| 3 | PR-AUC 0,6353 vs 0,9079 | 0,6353 = v1 (target besok, test 2026); 0,9079 = lean D0–D2 (test 2026 H2) |
| 4 | Target "besok" vs D0–D2 | Final = D0–D2 (termasuk hari ini); v1 = besok |
| 5 | Gold v1 54.340 vs Gold v2 54.568 | Sebut versi dan tanggal |
| 6 | Auth demo vs Entra ID produksi | Saat ini demo; Entra ID jalur produksi yang didokumentasikan |
| 7 | Schedule bulanan aktif vs nonaktif | Produksi = workflow harian bergate; schedule bulanan lama dinonaktifkan |
| 8 | `georisk-platform-func` vs `georisk-province-func` | Nama aktif = `georisk-province-func`; `georisk-platform-func` dokumen lama |
| 9 | 8 dataset Gold vs `ml_karhutla_features` | 8 tabel dashboard + 1 feature store; Gold v2 ML terpisah |
| 10 | `composite_risk_score` vs `risk_probability` | Dua skor berbeda; jangan disamakan |
| 11 | Kartu `/peta` memanggil ML langsung vs BFF | `/peta` memanggil ML Function App; `/risiko` memakai BFF `/api/ml/*` |
| 12 | Snapshot fallback vs strict Gold | Dashboard memakai snapshot fallback; halaman publik menampilkan "Azure belum tersedia" |
| 13 | FIRMS 253.597 vs 253.667 | Pakai 253.597; catat selisih kecil |
| 14 | `trainRows` null | Jangan tampilkan 0; tulis "belum tersedia" |
| 15 | Bab 4 lama menyebut Fase C "belum" | Fase C sudah diimplementasikan (6B); perbarui |
| 16 | CORS `*` | Sebut sebagai konfigurasi demo, bukan produksi |
| 17 | `VITE_AUTH_MODE=demo` | Sebut mode demo; jangan klaim SSO produksi sudah aktif |
| 18 | Label terakhir 2026-09-21 vs data fitur 2026-12-06 | Jelaskan latensi label; retrain menunggu label baru |

---

## 11. Rencana kerja menulis (7 hari)

| Hari | Fokus | Output |
|---|---|---|
| 1 | Inventarisasi artefak, angka, screenshot, job ID | Tabel bukti + folder gambar |
| 2 | Buat diagram arsitektur + alur data final | 1 diagram utama + 1 diagram ML |
| 3 | Tulis Bab 3 (metodologi) | Draft Bab 3 |
| 4 | Tulis Bab 4.1–4.3 (infrastruktur, data, model) | Draft hasil data + model |
| 5 | Tulis Bab 4.4–4.6 (serving, otomasi, pembahasan) | Draft hasil serving + pembahasan |
| 6 | Tulis Bab 1, 2, 5 + lampiran | Draft lengkap |
| 7 | Konsistensi angka, sitasi, format, cek plagiarisme | Final |

---

## 12. Checklist bukti yang perlu dikumpulkan

- [ ] Screenshot Azure Portal: resource group, ADLS container, Synapse pipeline run, Function App, SWA, Azure ML job, Logic App.
- [ ] Screenshot dashboard Live Gold dan halaman peta.
- [ ] Screenshot halaman Prediksi + kartu model.
- [ ] Screenshot respons `/api/health`, `/api/risk/latest`, `/api/model/meta`.
- [ ] Screenshot GitHub Actions run hijau + gate output.
- [ ] Tabel job ID: ingest, features, retrain, backtest 3 fold.
- [ ] Tabel metrik dari `metrics.json`.
- [ ] Grafik distribusi target bulanan/provinsi.
- [ ] Grafik feature importance.
- [ ] Diagram arsitektur final.
- [ ] Bukti biaya dari Azure Cost Management (jika diminta).
- [ ] Daftar endpoint dan contoh request/response.
- [ ] Catatan limitasi dan rencana perbaikan.

---

## 13. Pertanyaan yang perlu dikonfirmasi sebelum menulis final

1. **Fokus laporan:** cloud/big data end-to-end, atau lebih berat ke ML?
2. **Cakupan bab:** Bab 4 saja (hasil & pembahasan) atau Bab 1–5 lengkap?
3. **Kontribusi:** laporan individu atau kelompok? Bagian mana yang menjadi kontribusi utama kamu?
4. **Bukti biaya:** apakah dosen meminta rincian biaya Azure (Cost Management) atau cukup kualitatif?
5. **Format:** template kampus, jumlah halaman, gaya sitasi (APA/IEEE), dan apakah lampiran screenshot diwajibkan?

---

## 14. Satu paragraf ringkasan untuk abstrak

> Proyek ini membangun GeoRisk, platform berbasis cloud untuk pemantauan lingkungan dan prediksi risiko kebakaran lahan di Indonesia. Data dari Open-Meteo, NASA FIRMS, dan MCD64A1 diolah melalui arsitektur Medallion di Azure Data Lake Storage Gen2 dan Azure Synapse, lalu disajikan melalui Azure Functions dan aplikasi React pada Azure Static Web Apps. Model LightGBM lean D0–D2 dilatih secara lokal, disajikan melalui Azure Function App, dan dioperasikan dengan pipeline harian GitHub Actions yang mencakup ingest, transformasi, refresh fitur, freshness gate, dan retraining di Azure ML. Pada test 2026 H2, model mencapai PR-AUC 0,9079, ROC-AUC 0,9474, Brier 0,0847, dan lift 2,55×; karena prevalensi test 35,54%, metrik operasional yang lebih jujur adalah lift dan top-k. Keterbatasan utama meliputi latensi/gap label MCD64A1, grain provinsi, ketergantungan pada API publik, dan autentikasi yang masih dalam mode demo.
