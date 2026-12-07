# 14 — Phase 6: End-to-End Scheduling (Ingestion → ML)

**Status:** LOCKED — SEBAGIAN DIEKSEKUSI 2026-12-04
**Tanggal lock:** 2026-12-04
**Ruang lingkup:** `machine-learning/`, Azure `rg-georisk`
**Target MVP:** satu alur terjadwal dari pengambilan data eksternal sampai retraining dan serving.

**Catatan status:** ingest, Synapse trigger, data asset version, dan retrain eksplisit
sudah diuji. Feature refresh v2 dan eksekusi workflow GitHub Actions belum selesai;
lihat bagian 9A.

---

## 1. Tujuan

Menutup rantai yang saat ini masih terputus:

```text
Fetch data eksternal  →  Bronze
Bronze → Silver → Gold  →  Synapse
Gold → ml_province_day  →  fitur ML
Retraining              →  Azure ML
Promotion               →  current.json
Serving                 →  Function App
```

Phase 5 sudah membuat retraining model otomatis. Phase 6 menambahkan **data
refresh** dan **orchestrator** agar retraining memakai data baru, bukan snapshot
`ml-province-day-local:1`.

---

## 2. Temuan audit 2026-12-04

| Hal | Kondisi saat ini |
|---|---|
| Synapse pipeline | ✅ `pl_bronze_to_silver_to_gold` |
| Isi Synapse | `bronze_to_silver` → `silver_to_gold` |
| Synapse trigger | ❌ kosong |
| Riwayat Synapse | 12 run 23 Nov–4 Des 2026 |
| Cara run Synapse | ❌ semua `invokedByType: Manual` |
| Data Factory | ❌ tidak ada |
| Logic Apps / Automation | ❌ tidak ada |
| Function timer | ❌ tidak ada |
| Azure ML schedule | ✅ hanya retraining |
| GitHub Actions root | ✅ hanya Static Web App |
| CI/CD ML/ingestion | ❌ belum ada |
| Fetch eksternal ke Bronze | ✅ script ada, ❌ belum terjadwal |
| Data asset retraining | ❌ masih terkunci ke versi 1 |

Catatan: `pl_bronze_to_silver_to_gold` hanya membaca Bronze yang sudah ada.
Pipeline itu **tidak** mengambil FIRMS, MCD64A1, Open-Meteo weather/AQ dari
internet. Fetch tetap dilakukan oleh `scripts/backfill_bronze.py`.

---

## 3. Arsitektur yang dikunci

```text
GitHub Actions (cron 05.30 WIB)
│
├─ 1. Ingest
│     az ml job create ingest_job.yml
│     └─ backfill_bronze di Azure ML
│        └─ upload Bronze + manifest
│
├─ 2. Transform
│     trigger Synapse pipeline
│     └─ pl_bronze_to_silver_to_gold
│        └─ Bronze → Silver → Gold
│
├─ 3. Features
│     az ml job create features_job.yml
│     └─ build province_daily + ml_province_day
│     └─ upload parquet
│     └─ buat data asset versi baru
│
├─ 4. Retrain
│     az ml job create retrain_job.yml
│     └─ training + evaluasi + promosi
│
└─ 5. Verify
      cek current.json + /api/health
```

Prinsip:

- GitHub Actions hanya menjadi **remote control**; pekerjaan berat tetap di Azure.
- Ingest dijalankan sebagai **Azure ML job**, bukan di GitHub runner, agar akses
  ke storage private dan API tetap aman.
- Synapse tetap menjadi tempat transformasi Bronze → Silver → Gold.
- Retraining memakai **versi data eksplisit**, bukan `@latest` yang tidak jelas.
- Serving tetap memakai pointer `models/province-d0d2/current.json`.

---

## 4. Keputusan Phase 6 (LOCKED)

| ID | Keputusan | Alasan | Status |
|---|---|---|---|
| D-033 | Phase 6 mencakup ingestion eksternal → Bronze → Silver/Gold → fitur ML → retrain → serving | Menutup gap data refresh yang belum otomatis | LOCKED |
| D-034 | Orchestrator MVP: **GitHub Actions**; pekerjaan berat di Azure ML/Synapse | Repo sudah GitHub; CI/CD dan scheduler satu tempat; tidak perlu ADF baru | LOCKED |
| D-035 | Ingest dijalankan sebagai **Azure ML command job** (`ingest_job.yml`), bukan di runner | Storage private, kredensial, dan beban I/O lebih aman di Azure | LOCKED |
| D-036 | Synapse pipeline `pl_bronze_to_silver_to_gold` wajib punya **daily trigger** | Saat ini trigger kosong; run hanya manual | LOCKED |
| D-037 | Feature builder `ml_province_day` dijalankan sebagai job Azure ML dan menghasilkan **data asset versi baru** | Data asset lama terkunci ke versi 1 | LOCKED |
| D-038 | Retrain menerima **versi data eksplisit**; tidak memakai `@latest` di schedule | Menghindari retrain data lama tanpa sadar | LOCKED |
| D-039 | Freshness gate: `latest_date`, coverage, label completeness, row count, hash; gagal = skip + alert | Mencegah retrain data basi/rusak | LOCKED |
| D-040 | Jadwal harian: ingest 05.30, Synapse 06.00, fitur 06.30, retrain 07.00 WIB; fallback bulanan tanggal 12 | Memberi ruang latensi sumber dan scar | LOCKED |
| D-041 | CI/CD: CI saat push/PR; CD Function App; workflow harian dengan `concurrency` + OIDC/Key Vault | Mencegah deploy manual dan duplikasi job | LOCKED |
| D-042 | Observability: job ID, manifest, `state.json`, alert failure; `/api/health` dicek setelah promosi | Supaya kegagalan tidak silent | LOCKED |
| D-043 | Migrasi ke ADF/Synapse trigger + Container Apps Job ditunda sampai setelah presentasi | Waktu terbatas; MVP GitHub Actions lebih cepat | LOCKED |

---

## 5. Alur dan jadwal

| Waktu WIB | Tahap | Aksi |
|---|---|---|
| 05.30 | Ingest | `backfill_bronze` untuk slot harian, upload Bronze |
| 06.00 | Transform | Trigger Synapse `pl_bronze_to_silver_to_gold` |
| 06.30 | Features | Build `province_daily` + `ml_province_day`; upload; buat data asset versi baru |
| 07.00 | Retrain | Training + evaluasi + promotion gate |
| 07.30 | Verify | Cek `current.json`, `/api/health`, `/api/risk/latest` |
| Tanggal 12, 02.00 | Fallback | Retrain bulanan jika data valid |

Catatan: jadwal ini adalah **urutan target**, bukan jaminan jam selesai. Jika
ingest lebih lama, tahap berikutnya menunggu (`needs`), bukan berjalan paralel.

### Slot data

- Format slot mengikuti layout Bronze: `YYYY/MM/DD/HHMM`.
- Slot harian default: `0600`.
- Fetch memakai `scripts.backfill_bronze.py` dengan `--start`, `--end`,
  `--slot`, dan `--sources`.
- Untuk MVP, satu slot per hari; jika dibutuhkan, slot 0000/1200/1800 dapat
  ditambahkan tanpa mengubah kontrak.

---

## 6. Data asset dan freshness gate

### Versi data asset

Format versi:

```text
YYYYMMDDTHHMMZ
```

Contoh:

```text
ml-province-day:20261204T2230Z
```

Aturan:

1. Setelah feature job sukses, upload `ml_province_day.parquet`.
2. Buat data asset versi baru.
3. Simpan `data_version`, `latest_date`, `row_count`, dan `sha256` di manifest.
4. Retrain job menerima versi eksplisit tersebut.
5. Model metadata mencatat `data_version` dan `latest_date`.

### Freshness gate

| Cek | Ambang/aksi |
|---|---|
| `latest_date` | harus lebih baru dari `last_trained_date` |
| MCD64A1 coverage | ≥ 85% |
| Label complete rate | cukup untuk D–D+2 |
| Row count | tidak turun drastis |
| Hash | berbeda dari data terakhir |
| Hasil | gagal → skip retrain + alert |

State disimpan di:

```text
models/province-d0d2/state.json
```

Catatan penting: label berbasis scar MCD64A1 memiliki latensi. Jika label terbaru
belum lengkap, gate harus **skip retrain**, bukan memaksa training dengan label
NULL. Retrain bulanan tetap menjadi fallback.

---

## 7. CI/CD

### CI — setiap push/PR

- `ruff check`
- `pytest`
- validasi YAML Azure ML
- build `build/functionapp_v2.zip`
- build web bila berubah

### CD — deploy Function App

- login Azure via OIDC (bukan secret statis)
- build zip
- deploy:

```powershell
az functionapp deployment source config-zip `
  -g rg-georisk `
  -n georisk-province-func `
  --src build/functionapp_v2.zip `
  --build-remote true
```

### Pipeline harian

- File: `.github/workflows/ml-pipeline.yml`
- Trigger: `schedule` + `workflow_dispatch`
- Cron: `0 5 * * *` UTC = **12.00 WIB** (revisi 7 Des 2026; jadwal lama
  `30 22 * * *` = 05.30 WIB gagal di ingest karena FIRMS NRT belum tersedia)
- `concurrency` agar tidak ada dua run bersamaan
- Job: ingest → transform → features → retrain → verify
- Gagal di tahap mana pun: hentikan rantai dan kirim alert

---

## 8. Acceptance criteria

- [ ] Satu workflow harian berjalan tanpa manual.
- [ ] Bronze baru masuk dari API.
- [ ] Synapse trigger berjalan dan tercatat.
- [ ] `ml_province_day` versi baru terbentuk.
- [ ] Retrain memakai versi data baru.
- [ ] Model dipromosikan hanya jika lolos gate.
- [ ] `/api/health` menampilkan model terbaru.
- [ ] Jika data belum siap, pipeline skip, bukan retrain data lama.
- [ ] CI/CD Function App berjalan dari GitHub Actions.
- [ ] Kegagalan tercatat dan tidak silent.

---

## 9. Status implementasi

| Item | Status |
|---|---|
| Ingest script lokal | ✅ ada |
| Ingest job Azure ML | ✅ `dynamic_steelpan_btfrvsqfvn`, `sad_garden_z60w3dpp1k` |
| Synapse pipeline | ✅ ada |
| Synapse trigger | ✅ `trg_daily_bronze_to_gold` (Started) |
| Synapse run uji slot baru | ✅ `29eaa4d1-efe3-11f1-b677-107c61676168` |
| Feature job + data asset otomatis | ⚠️ data asset version sudah; feature refresh v2 belum |
| Retraining schedule | ✅ ada |
| Retrain dengan versi data eksplisit | ✅ `gentle_goat_28jm3v7w2c`, data `20261204T1310Z` |
| Freshness gate | ❌ belum |
| GitHub Actions CI ML | ✅ ditulis, belum dijalankan |
| GitHub Actions CD Function App | ✅ ditulis, belum dijalankan |
| End-to-end workflow | ✅ ditulis, belum dijalankan penuh |
| Serving pointer | ✅ ada; run `20261204T131417Z` |

### 9A. Bukti eksekusi 2026-12-04

1. **Ingest**
   - Job sukses: `dynamic_steelpan_btfrvsqfvn` dan `sad_garden_z60w3dpp1k`.
   - Bronze slot `runs/2026/12/04/0600/` berisi air quality, weather, firms,
     scar, magma (reuse), dan manifest.
   - `magma` di-reuse dari slot terakhir karena script ingest utama hanya
     mengambil 4 sumber resmi.

2. **Synapse**
   - Trigger `trg_daily_bronze_to_gold` dibuat dan **Started**.
   - Run manual slot `2026/12/04/0600` sukses:
     `29eaa4d1-efe3-11f1-b677-107c61676168`.

3. **Data asset + retrain**
   - Data asset `ml-province-day-local:20261204T1310Z` dibuat.
   - Retrain eksplisit sukses: `gentle_goat_28jm3v7w2c`.
   - Pointer aktif: `models/province-d0d2/20261204T131417Z`.
   - `/api/health` mengembalikan run tersebut.

4. **CI/CD**
   - Workflow ditulis:
     - `.github/workflows/ml-ci.yml`
     - `.github/workflows/deploy-function.yml`
     - `.github/workflows/ml-pipeline.yml`
   - Belum dijalankan karena butuh OIDC/service principal dan secret
     `FIRMS_MAP_KEY` di GitHub.

### 9B. Blocker utama

Feature builder v2 (`ml_province_day`) masih memakai snapshot yang di-commit.
Data historis v2 belum tersedia lengkap di Azure untuk dibangun ulang dari
Bronze/Synapse. Akibatnya workflow harian saat ini membuat **versi data asset
baru dari snapshot yang sama**, bukan fitur yang benar-benar di-refresh.

Rencana penutup blocker:

1. Port `build_province_daily` + `build_ml_province_day` ke job Azure ML.
2. Simpan hasil Silver/Gold v2 ke Blob.
3. Ganti langkah “Publish feature data asset” di workflow dengan output job
   tersebut.
4. Tambahkan freshness gate sebelum retrain.

---

## 10. Timeline MVP

| Tanggal | Target |
|---|---|
| 4 Des | Lock rencana; siapkan `ingest_job.yml` + wrapper |
| 5 Des | Tes ingest satu slot; pasang Synapse trigger |
| 6 Des | Feature job + data asset version + freshness gate |
| 7 Des | Workflow GitHub Actions end-to-end; CI/CD |
| 8 Des | Uji sekali, freeze artefak, dokumentasi |
| 9–12 Des | Presentasi |

---

## 11. Risiko

| Risiko | Mitigasi |
|---|---|
| GitHub Actions cron telat | fallback schedule bulanan |
| Storage private tidak bisa diakses runner | ingest di Azure ML, bukan runner |
| Synapse trigger belum ada | buat trigger harian + uji manual |
| Data asset terkunci versi lama | kirim versi eksplisit |
| Label scar belum lengkap | freshness gate skip |
| Feature builder belum masuk pipeline | jadikan job terpisah |
| Waktu mepet | MVP GitHub Actions, ADF setelah presentasi |

---

## 12. Non-goals

- Tidak mengubah grain provinsi.
- Tidak mengubah test window yang sudah dikunci.
- Tidak menambah fitur tanpa ablasi.
- Tidak mengganti Synapse dengan pipeline lokal.
- Tidak melakukan retrain dengan data yang gagal freshness gate.

---

## 13. Referensi

- [`12-phase5-automated-retraining.md`](12-phase5-automated-retraining.md)
- [`13-retraining-3x.md`](13-retraining-3x.md)
- [`06-decisions.md`](06-decisions.md)
- `azure/pipelines/`
- `scripts/backfill_bronze.py`
- Synapse `pl_bronze_to_silver_to_gold`

---

## 14. Temuan operasional 7 Des 2026

| Temuan | Dampak | Tindakan |
|---|---|---|
| FIRMS NRT tanggal berjalan baru terbit ~10:00 WIB | ingest gagal pada jadwal 05:30 WIB | jadwal dipindah ke 12:00 WIB (`0 5 * * *`) |
| Assertion OIDC berlaku ~5 menit | langkah setelah job fitur gagal `AADSTS700024` | `azure/login` di-refresh sebelum manifest dan retrain |
| `config_sha256` berbeda antara runner Linux dan laptop Windows | gate `feature_config_stable` gagal walau config sama | `sha256_config()` menormalkan CRLF → LF; state di-*patch* dengan `bootstrap_model_state --config-only` |

Catatan hash: `sha256_file()` menghitung byte mentah, sehingga CRLF (checkout
Windows) dan LF (runner Linux) menghasilkan hash berbeda. Perbaikan: helper
`sha256_config()` yang menormalkan `\r\n` → `\n`, dipakai di
`feature_refresh.py` dan `bootstrap_model_state.py`. Setelah perbaikan, gate
hanya gagal di `new_labels` — sesuai rancangan.

---

## 15. Pemicu cadangan & warm-up (7 Des 2026)

Cron GitHub terbukti tidak tepat waktu: jadwal 12:00 WIB tidak muncul, dan
jadwal sebelumnya terlambat sekitar 5 jam. Dua Logic App Consumption
ditambahkan di `rg-georisk` (Indonesia Central):

| Komponen | Jadwal | Fungsi |
|---|---|---|
| `georisk-fallback` | 12:10 WIB | dispatch `ml-pipeline.yml` bila belum ada run pada hari itu |
| `georisk-warmup` | tiap 10 menit | GET `/api/risk/latest` agar Function App tidak cold start |

Uji 7 Des:

- Guard: run #7 sudah ada → `Dispatch_pipeline` **Skipped**, cabang "lewati"
  Succeeded.
- Dispatch: tanggal uji diarahkan ke 2026-12-01 → `Dispatch_pipeline`
  Succeeded (HTTP 204) → run #8 muncul.
- Warm-up: `Ping_endpoint` Succeeded (HTTP 200).

Keterbatasan: bila cron datang setelah fallback, bisa ada dua run;
`concurrency` membuatnya berurutan, bukan bersamaan. Token GitHub disimpan
sebagai parameter `SecureString` di `georisk-fallback`; rotasi setelah
presentasi.

