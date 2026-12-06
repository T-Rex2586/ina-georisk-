# 12 — Automated Retraining Fase 5 (Azure ML)

**Status:** SELESAI (model retraining otomatis) — data refresh BELUM
**Tanggal:** 2026-12-04
**Workspace:** `georisk-ml-ws` (`rg-georisk`, East Asia)
**Pipeline:** `georisk-retrain-pipeline`
**Schedule:** `georisk-retrain-monthly`
**Model aktif:** `lgbm-province-lean-20261204T060854Z` (schedule trigger test)

---

## 1. Ringkasan

Fase 5 memasang retraining model **lean D–D+2** di Azure ML, lengkap dengan
evaluasi, promosi kandidat, dan pointer model yang dibaca Function App.

| Komponen | Nilai |
|---|---|
| Azure ML workspace | `georisk-ml-ws` |
| Compute | `georisk-cluster`, `Standard_DS3_v2`, min 0 / max 1 |
| Environment | `georisk-training-env:2` (Python 3.12 + LightGBM 4.x) |
| Data asset | `ml-province-day-local:1` |
| Dataset | `gold_v2/ml_province_day/ml_province_day.parquet` (54.340 baris, 35 fitur) |
| Pipeline | `azure/pipelines/retrain_pipeline.yml` |
| Schedule | `azure/pipelines/schedule_retrain.yml` |
| Model pointer | `georisk-ml/models/province-d0d2/current.json` |
| Champion metrics | `georisk-ml/models/province-d0d2/champion.json` |
| Function App | `georisk-province-func` |
| Endpoint | `https://georisk-province-func.azurewebsites.net` |

---

## 2. Alur

```text
Schedule (tanggal 10, 02.00 WIB)
        │
        ▼
Azure ML pipeline: retrain (satu step)
  - baca data asset ml-province-day-local
  - split temporal train/valid/test
  - latih LightGBM lean (tanpa province, tanpa hotspot_count)
  - kalibrasi isotonic pada validasi
  - evaluasi test + top-k + per-island + bootstrap
        │
        ▼
promote_run_dir()
  - baca champion.json
  - bandingkan PR-AUC/Brier kandidat vs champion
  - unggah model ke models/province-d0d2/<run_id>/
  - tulis champion.json + current.json
        │
        ▼
Function App
  - baca current.json saat model pertama dimuat
  - cek pointer tiap 300 detik
  - muat ulang model jika run_id berubah
```

### Catatan desain

1. Pipeline sengaja **satu step**. Output antar-step Azure ML (`${{outputs...}}`)
   pada environment ini diterima sebagai `DatasetOutputConfig`, bukan folder
   mount, sehingga penulisan parquet gagal. Solusinya: training menulis ke
   `/tmp`, lalu promosi mengunggah ke Blob. Dengan demikian tidak ada
   ketergantungan pada output antar-step.
2. Data yang dipakai adalah **snapshot** `ml-province-day-local:1`. Pipeline
   belum membangun ulang Gold v2 dari Silver/BRONZE.
3. Model tidak didaftarkan ke Azure ML Model Registry. Artefak resmi ada di
   Blob dan ditunjuk oleh `current.json`.

---

## 3. Keputusan Fase 5

| ID | Keputusan | Alasan | Status |
|---|---|---|---|
| D-023 | Workspace `georisk-ml-ws`, cluster `georisk-cluster` Standard_DS3_v2 min 0/max 1 | Cukup untuk 54 ribu baris; biaya nol saat idle | LOCKED |
| D-024 | Data asset `ml-province-day-local:1` dari Gold v2 snapshot | Cepat, reprodusibel; rebuild Gold menyusul | LOCKED |
| D-025 | Kandidat dilatih dengan model lean yang sama (tanpa `province`, `hotspot_count`) | Konsisten dengan model serving | LOCKED |
| D-026 | Promosi non-inferiority: PR-AUC kandidat ≥ champion − 0,005, Brier ≤ champion + 0,005, PR-AUC ≥ 0,5 | Menolak model jelas lebih buruk; toleransi kecil untuk variasi retrain | LOCKED |
| D-027 | Pointer model `models/province-d0d2/current.json`; champion di `champion.json` | Function App tidak perlu redeploy saat model berubah | LOCKED |
| D-028 | Function App cek pointer tiap 300 detik dan fallback ke `MODEL_PATH` | Promosi terbaca tanpa restart; aman jika pointer hilang | LOCKED |
| D-029 | Schedule bulanan tanggal 10 pukul 02.00 WIB | Memberi waktu latensi MCD64A1 bulan sebelumnya | LOCKED |
| D-030 | Deploy Function App wajib `--build-remote true` | Zip deploy biasa menghasilkan 404 karena dependency tidak terpasang | LOCKED |
| D-031 | Identitas: workspace + cluster diberi `Storage Blob Data Contributor` pada container `georisk-ml`; Function App `Storage Blob Data Reader` | Tanpa account key; least privilege per komponen | LOCKED |

---

## 4. Hasil uji

### 4.1 Training ulang

| Uji | Hasil |
|---|---|
| Manual command job `frosty_cherry_lxmt3lvwkj` | **Completed** |
| Pipeline job `eager_actor_ps19jbvkwq` | **Completed** |
| Schedule trigger `georisk-retrain-monthly-dfb640d6-a1e5-4c00-940a-fb3c419d1297` | **Completed** |
| Test PR-AUC | **0,9079** (sama dengan model lokal) |
| Lift test | **2,554×** |
| Brier test | **0,0847** |
| Top-5/hari precision / recall | **0,8819 / 0,3265** |
| Top-10/hari precision / recall | **0,7843 / 0,5807** |
| Promosi | kandidat `20261204T060854Z` dipromosikan lewat schedule trigger |

Catatan: test prevalence 35,5% vs validasi 2,4%; PR-AUC 0,9079 tidak boleh
dibaca sebagai performa pada prevalence operasional. Lift 2,554× dan top-k
adalah klaim yang lebih jujur.

### 4.2 Function App

| Uji | Hasil |
|---|---|
| `GET /api/health` | 200; `model_pointer=models/province-d0d2/current.json` |
| `GET /api/risk/latest` | 200; 38 provinsi; `model_version=lgbm-province-lean-20261204T060854Z` |
| Pointer berubah tanpa restart | Terbukti dua kali: `lean-20261204` → `...055403Z` → `...060854Z` |
| Deploy | `--build-remote true` berhasil; zip tanpa remote build → 404 |

---

## 5. Perintah operasional

```powershell
# Cek schedule
az ml schedule show -n georisk-retrain-monthly -g rg-georisk -w georisk-ml-ws

# Jalankan schedule sekarang (uji)
az ml schedule trigger -n georisk-retrain-monthly -g rg-georisk -w georisk-ml-ws

# Lihat job pipeline terakhir
az ml job list -g rg-georisk -w georisk-ml-ws `
  --query "[?display_name=='georisk-retrain-pipeline'].{name:name,status:status}" -o table

# Cek pointer model
python -c "from src.pipelines.promote import blob_container, read_json; import json; print(json.dumps(read_json(blob_container('georisk','georisk-ml'),'models/province-d0d2/current.json'),indent=2))"

# Deploy Function App
python -m scripts.build_functionapp
az functionapp deployment source config-zip `
  -g rg-georisk -n georisk-province-func `
  --src build/functionapp_v2.zip --build-remote true
```

---

## 6. Yang sudah selesai

| Item | Status |
|---|---|
| Azure ML workspace + compute + environment | ✅ |
| Data asset Gold v2 | ✅ |
| Pipeline training lean | ✅ |
| Promosi kandidat vs champion | ✅ |
| Pointer model + champion metrics | ✅ |
| Function App membaca pointer + refresh 300 detik | ✅ |
| Deploy Function App dengan remote build | ✅ |
| Schedule bulanan + trigger manual | ✅ |
| Endpoint memakai model hasil retraining | ✅ (diuji, termasuk refresh pointer) |
| Dokumentasi + decision log | ✅ |

## 7. Yang belum selesai

| Item | Dampak | Rencana |
|---|---|---|
| Rebuild Gold v2 di dalam pipeline | Model masih dilatih pada snapshot yang sama | Tambah step data refresh FIRMS/MCD64A1/weather/AQ → Silver → Gold sebelum training |
| Data asset otomatis versi baru | `@latest` belum berubah | Pipeline data harian/bulanan + `az ml data create` versi baru |
| Model Registry Azure ML | Tidak ada lineage/version registry | Daftarkan model kandidat/champion dengan `MLClient.models.create_or_update` |
| Notifikasi promosi | Tim tidak tahu kapan model berubah | Email/Teams/webhook dari komponen promote |
| Approval gate | Promosi langsung otomatis | Tambah status `candidate` + approval manual untuk produksi |
| Monitoring drift & performa | Belum ada alert | Job monitoring bulanan + metrik drift + evaluasi scar |
| Serving bundle harian | `latest.parquet` masih 2026-11-30 | Batch harian untuk `gold_v2/_serving` |
| Multi-step pipeline | Pipeline saat ini satu step | Selesaikan penanganan output Azure ML atau gunakan Blob handoff dengan dependency eksplisit |
| Jadwal otomatis pertama | Trigger manual sudah diuji; jadwal kalender berikutnya 2026-12-10 02.00 WIB | Pantau run pertama |
| CORS `*` | Terbuka untuk demo | Batasi ke origin web produksi |
| MCD64A1 gap | 2023-09, 2025-05/08/09/10 hilang; 2024-07/2025-07 parsial | Backfill/quality flag sebelum data refresh |

---

## 8. Bukti 3x retraining

Tiga siklus rolling-origin (2024 H2, 2026 Q1, 2026 H2) sudah dijalankan di
Azure ML dan didokumentasikan di [`13-retraining-3x.md`](13-retraining-3x.md).
Fold historis tidak dipromosikan; model production tetap mengikuti pointer
`current.json`.

---

## 9. Rollback

1. Baca `models/province-d0d2/champion.json` untuk run sebelumnya (jika disimpan).
2. Ubah `current.json` ke `models/province-d0d2/lean-20261204` atau run yang valid.
3. Function App akan memuat ulang dalam ≤300 detik, atau restart paksa.
4. Jangan mencampur fitur model lama dengan model baru.

---

## 10. Limitasi

- Retraining otomatis saat ini berarti **model** otomatis, bukan **data** otomatis.
- Metrik test tetap prevalence-inflated; gunakan lift/top-k untuk klaim operasional.
- Trigger schedule manual sudah diuji; jadwal kalender pertama 2026-12-10 02.00 WIB.
- Biaya: cluster min 0, tetapi setiap run menyalakan `Standard_DS3_v2` selama beberapa menit.
- Model registry belum dipakai; lineage hanya dari `metrics.json` + `metadata.json` di Blob.
