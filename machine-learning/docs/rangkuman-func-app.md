# Rangkuman Perjalanan Proyek — sampai Function App

Dokumen ringkas, urut kronologis. Untuk detail teknis lihat `docs/laporan-proyek.md`.

---

## 1. Titik awal

Repository `machine-learning-georisk` awalnya **kosong**: hanya `README.md` berisi
"### KELOMPOK 2". Tidak ada kode, data, atau konfigurasi.

Tujuan proyek: prediksi **risiko hotspot besok** per provinsi, dengan pendekatan
**hybrid** — training di lokal (hemat biaya), serving dan penyimpanan di Azure.

---

## 2. Audit (FASE 0)

Yang ditemukan:

| Hal | Fakta |
|---|---|
| Akun Azure | milik Rexy, resource group `rg-georisk` |
| Storage | `georisk` (ADLS Gen2) |
| Data lama | 7 hari (23–30 Nov 2026), 10 kota |
| Target data lama | selalu 0 → tidak layak training |
| Azure ML Workspace | belum ada saat audit |
| Synapse | `synapse-georisk`, notebook `bronze_to_silver` & `silver_to_gold` |
| MAGMA | parser rusak (nama gunung berisi deskripsi) |

Keputusan: bangun dataset sendiri dari API publik, **38 provinsi**, **2023–2026**,
tanpa mengubah resource milik Rexy.

---

## 3. Membangun data (FASE A)

### Backfill

| Sumber | Baris |
|---|---|
| Open-Meteo Air Quality | 1.304.160 |
| Open-Meteo Weather | 1.304.160 |
| NASA FIRMS (MODIS) | 253.597 |
| MCD64A1 (STAC) | 669 |
| **Total** | **2.862.586** |

- 4 slot tahunan digabung menjadi satu slot `2023/01/01/0000`.
- Ukuran 343,9 MB.
- Sensor dikunci MODIS (SP sampai Agu 2026, NRT setelahnya).

### Silver dan gold

| Lapisan | Hasil |
|---|---|
| Silver | Parquet per jam, 41,1 MB |
| Gold | `ml_georisk_features`, **54.340 baris** × 34 kolom |
| Positif | 11,01% |
| Validasi | 0 duplikat, 0 null fitur, integritas target lulus |

---

## 4. Training (FASE A)

| Split | Baris |
|---|---|
| Train | 34.618 |
| Valid | 6.954 |
| Test | 12.654 |

| Model | PR-AUC test |
|---|---|
| Dummy | 0,1598 |
| hotspot-only | 0,4193 |
| Logistic Regression | 0,5878 |
| **LightGBM** | **0,6353** |

LightGBM: ROC-AUC **0,8703**, F1 0,583, Precision@100 0,94, ambang **0,2362**.

Ablation tanpa `province`: PR-AUC 0,6135 (−0,022) → sebagian memorisasi, fitur tetap dipakai.

Artifact: `models/lgbm/20261201T050749Z/` + MLflow + backup ke Azure.

---

## 5. Upload ke Azure (FASE B)

Container baru **`georisk-ml`** (terpisah dari milik Rexy):

```
bronze/   343,9 MB
silver/    41,1 MB
gold/       4,8 MB
models/     1,7 MB
```

236 file, 389,9 MB. Container `bronze`/`silver`/`gold` dan Synapse milik Rexy tidak disentuh.

---

## 6. Function App — masalah dan perbaikan

### Kondisi awal
- Function App `georisk-platform-func` (Flex Consumption, Python 3.12, East Asia).
- ZIP berisi `function_app.py`, `host.json`, `requirements.txt`, `src/`.
- Deploy dilaporkan sukses, tetapi `az functionapp function list` → `[]`.

### Diagnosis dari App Insights

```
File "/home/site/wwwroot/function_app.py", line 12
    from src.deployment.score import init, run
ModuleNotFoundError: No module named 'src'
→ 0 functions loaded
→ Worker failed to index functions
```

`sys.path` worker tidak memuat `/home/site/wwwroot`, sehingga paket `src` tidak ditemukan
dan fungsi gagal diindeks.

### Perbaikan

```python
APP_ROOT = Path(__file__).resolve().parent
if str(APP_ROOT) not in sys.path:
    sys.path.insert(0, str(APP_ROOT))
```

Setelah deploy ulang:

```
1 functions loaded
Mapped function route 'api/predict' [POST] to 'predict'
```

### Bukti berhasil
- `POST /api/predict` dengan key → **200**.
- Tanpa key → **401**.
- Body kosong → **400** dengan daftar fitur hilang.

---

## 7. Mengembangkan serving untuk dashboard

Karena web teman (FE React) tidak mungkin mengirim 27 fitur, Function App ditambah
endpoint baca yang **mengambil data gold sendiri** lalu menjalankan model.

| Method | Endpoint | Auth |
|---|---|---|
| GET | `/api/health` | anonymous |
| GET | `/api/provinces` | anonymous |
| GET | `/api/risk/latest` | anonymous |
| GET | `/api/risk/history` | anonymous |
| GET | `/api/series` | anonymous |
| POST | `/api/predict` | function key |

Base URL:
```
https://georisk-platform-func-buawepejc2cqaehj.eastasia-01.azurewebsites.net
```

CORS aktif: `http://localhost:3000`, `http://localhost:5173`, `https://portal.azure.com`.

### Hasil uji live

`GET /api/risk/latest` → 38 provinsi, `as_of 2026-11-30`, 3 provinsi berisiko:

| Provinsi | Probabilitas |
|---|---|
| Papua Selatan | 0,611 |
| Sulawesi Tenggara | 0,602 |
| Kalimantan Timur | 0,252 |

Latensi: 4–7 detik saat instance dingin, < 0,5 detik saat hangat.

### Optimasi yang dilakukan

Membuat bundel serving agar cold start turun dari ±17 detik ke ±4,5 detik:

```
georisk-ml/gold/_serving/latest.parquet     25 KB
georisk-ml/gold/_serving/history.parquet   1,91 MB
```

---

## 8. Yang sekarang tersedia

| Bagian | Status |
|---|---|
| Data 2023–2026, 38 provinsi | selesai |
| Gold 54.340 baris | selesai |
| Model LightGBM + metrik | selesai |
| Backup model di Azure | selesai |
| Function App + 6 endpoint | live |
| CORS untuk React lokal | aktif |
| Dokumentasi frontend | `docs/handoff-frontend.md` |

---

## 9. Status terbaru (termasuk 6B)

| Item | Catatan |
|---|---|
| Dashboard frontend | dikerjakan Dhea & Aulia |
| Halaman `/api/docs` | opsional |
| Azure ML Workspace | sudah dipakai untuk job fitur `georisk-features` + retrain |
| Refresh fitur harian Gold v2 | **selesai (6B)**, publish `gold_v2/_serving` |
| Gate kesegaran | **selesai (6B)**, retrain dilewati bila belum ada label baru |
| Retraining otomatis + promosi | **selesai (6B)**, menunggu label MCD64A1 Oktober 2026 |
| Monitoring & rollback | champion/state sudah ada; alerting belum |

---

## 10. Bukti dan tautan

| Dokumen | Isi |
|---|---|
| `docs/laporan-proyek.md` | laporan lengkap seluruh fase |
| `docs/phase0-audit.md` | audit + hasil tiap tahap |
| `docs/project-summary.md` | ringkasan proyek |
| `docs/handoff-frontend.md` | panduan Dhea & Aulia |
| `models/lgbm/20261201T050749Z/` | artifact model |
| `azure/functions/function_app.py` | kode Function App |

Tes proyek: seluruh suite lulus; `ruff`, compile, dan YAML valid.
Pembaruan 6B (refresh fitur + gate + retrain) dijelaskan di
`docs/project-summary.md` bagian 2A dan `docs/laporan-proyek.md` bagian 2A.
