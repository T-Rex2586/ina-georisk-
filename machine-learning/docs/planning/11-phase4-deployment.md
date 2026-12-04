# 11 — Deployment Fase 4 (Azure Function App)

**Status:** SELESAI
**Tanggal:** 2026-12-04
**Model:** pointer `models/province-d0d2/current.json` (aktif: `lgbm-province-lean-20261204T055403Z`)
**Endpoint:** `https://georisk-province-func.azurewebsites.net`

---

## 1. Ringkasan

| Item | Nilai |
|---|---|
| Function App | `georisk-province-func` |
| Resource group | `rg-georisk` |
| Plan | Linux Consumption (East Asia) |
| Runtime | Python 3.12 |
| Model pointer (blob) | `georisk-ml/models/province-d0d2/current.json` |
| Model fallback | `georisk-ml/models/province-d0d2/lean-20261204/` |
| Serving bundle (blob) | `georisk-ml/gold_v2/_serving/` |
| Storage account | `georisk` |
| Container | `georisk-ml` |
| Zip | `build/functionapp_v2.zip` |
| Identity | System-assigned managed identity |
| Role | `Storage Blob Data Reader` pada storage `georisk` |

Catatan: Function App lama `georisk-platform-func` (Flex Consumption) **tidak dipakai**
karena zip/Kudu deploy ditolak oleh SKU Flex di environment ini. Model lama diarsipkan.

---

## 2. Artefak model

Model lean berisi:

```text
model.pkl
preprocessor.pkl
calibration.pkl
feature_list.json
thresholds.json
metadata.json
metrics.json
predictions_test.parquet
```

`thresholds.json`:

```json
{
  "topk_siaga": 5,
  "topk_waspada": 10,
  "min_probability_siaga": 0.10,
  "min_probability_waspada": 0.05
}
```

`preprocessor.pkl` memakai kelas `src.training.preprocess.Preprocessor`; karena itu
`src/training/preprocess.py` **wajib** ikut di zip Function App.

---

## 3. Bundel serving

`data/processed/gold_v2/_serving/`:

| File | Isi |
|---|---|
| `latest.parquet` | 38 provinsi tanggal terakhir (2026-11-30) |
| `history.parquet` | 54.340 baris historis |
| `manifest.json` | metadata |

Fitur + centroid provinsi + label. Function App hanya membaca fitur; tidak
menghitung ulang lag/rolling.

---

## 4. App settings

```text
MODEL_ACCOUNT=georisk
MODEL_CONTAINERS=georisk-ml
MODEL_BASE=models/province-d0d2
MODEL_POINTER=models/province-d0d2/current.json
MODEL_REFRESH_SECONDS=300
MODEL_PATH=models/province-d0d2/lean-20261204
SERVING_PREFIX=gold_v2/_serving
TOP_K_SIAGA=5
TOP_K_WASPADA=10
SCM_DO_BUILD_DURING_DEPLOYMENT=true
```

`MODEL_PATH` hanya fallback jika `current.json` tidak ada. Pointer dibaca ulang
setiap 300 detik; jika `run_id` berubah, model dimuat ulang tanpa restart.
Managed identity Function App diberi `Storage Blob Data Reader` pada storage
`georisk`.

---

## 5. Build & deploy

```powershell
# 1. build zip
python -m scripts.build_functionapp

# 2. deploy ke Linux Consumption (WAJIB remote build)
az functionapp deployment source config-zip `
  -g rg-georisk `
  -n georisk-province-func `
  --src build/functionapp_v2.zip `
  --build-remote true
```

Tanpa `--build-remote true`, deployment bisa sukses tetapi semua route
mengembalikan 404 karena dependency Python tidak terpasang.

Zip berisi:

```text
function_app.py
host.json
requirements.txt
src/__init__.py
src/deployment/__init__.py
src/deployment/score_province.py
src/training/__init__.py
src/training/preprocess.py
```

---

## 6. Endpoint

| Method | Path | Auth | Isi |
|---|---|---|---|
| GET | `/api/health` | anonymous | status + pointer + model path/run_id |
| GET | `/api/provinces` | anonymous | 38 provinsi + centroid |
| GET | `/api/risk/latest` | anonymous | probability + rank + tier |
| GET | `/api/risk?province=33` | anonymous | adapter UI (score 0–100) |
| GET | `/api/model/meta` | anonymous | versi + metrik + fitur |
| GET | `/api/risk/history?province=Riau&days=30` | anonymous | riwayat |
| POST | `/api/predict` | function key | batch fitur |

### Hasil uji

| Uji | Hasil |
|---|---|
| `GET /api/health` | 200, `model_pointer` + `model_path` benar |
| `GET /api/risk/latest` | 200, 38 provinsi, `model_version=lgbm-province-lean-20261204T055403Z` |
| `GET /api/risk?province=33` | 200, Jawa Tengah, score/level/drivers |
| `GET /api/model/meta` | 200, PR-AUC 0,9079, ROC 0,9474, Brier 0,0847 |
| `POST /api/predict` (38 baris, 2026-07-01) | 200, top-5 SIAGA |
| CORS | `*` (demo) |

Catatan: pada 2026-11-30 semua provinsi NORMAL karena probability rendah
(musim hujan). Pada 2026-07-01, top-5 SIAGA muncul.

---

## 7. Web

`src/services/riskService.js` diarahkan ke:

```env
VITE_ML_API_BASE_URL=https://georisk-province-func.azurewebsites.net
VITE_SHOW_MLOPS=true
```

Kontrak UI lama tetap dipenuhi lewat adapter:

- `GET /api/risk?province=<kode>` → `{data:{province,score,level,confidence,horizonDays,drivers,model}}`
- `GET /api/model/meta` → `{data:{version,trainedAt,metrics,features,lastRun}}`

---

## 8. Monitoring

- `/api/health` untuk status.
- Application Insights `georisk-province-func`.
- Log prediksi top-k harian (belum disimpan ke tabel; endpoint mengembalikan).
- Retrospektif setelah scar MCD64A1 Oktober–November tersedia.
- Drift: bandingkan distribusi fitur dengan training.
- Alert volume: top-5/top-10 fixed; pantau perubahan score.

---

## 9. Limitasi

1. Function App Linux Consumption akan EOL 2028; migrasi ke Flex perlu solusi deploy.
2. Model hanya provinsi; belum kabupaten/grid.
3. Prediksi 2026-11-30 rendah karena musim hujan.
4. Test model hanya Jul–Sep 2026; prevalence shift besar.
5. CORS `*` untuk demo; batasi sebelum produksi.
6. `trainRows` di `/api/model/meta` masih null.

---

## 10. Rollback

- Model lama ada di `models/archive/` dan blob `models/lgbm/20261201T050749Z`.
- Untuk rollback, ubah `current.json` ke run lean yang valid (mis.
  `models/province-d0d2/lean-20261204`); Function App memuat ulang ≤300 detik.
- Jangan mencampur fitur model lama dengan model baru.
