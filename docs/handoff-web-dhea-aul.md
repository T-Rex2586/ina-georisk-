# Pembagian Tugas ML vs Web Dashboard

**Untuk:** Dhea & Aulia (tim web/dashboard)
**Dari:** pemilik pipeline ML & deployment
**Tanggal:** 4 Desember 2026
**Status:** endpoint ML sudah live; backend web ada di folder `api/`

---

## 0. Ringkasan

Ada dua tanggung jawab yang berbeda:

1. **Model serving (bagian ML)** — menjalankan model dan mengembalikan skor lewat HTTP.
2. **Backend + dashboard (bagian web)** — mengatur route, controller, DTO, service, repository, tampilan, auth, dan fallback UI.

**ML tidak perlu membangun Router / Controller / DTO / Service / Repository untuk dashboard.** Layer-layer itu milik backend web di folder `api/`, bukan milik model serving.

ML tetap bertanggung jawab pada **kontrak API**: bentuk request, bentuk response, CORS, versi model, dan ketersediaan endpoint.

---

## 1. Gambaran arsitektur

```text
Sekarang:

Dashboard (React)
   │
   ├──► api/ (Azure Functions Node) ──► ADLS Gold / Synapse
   │       └── Router, Controller, DTO, Service, Repository web
   │
   └──► georisk-province-func (Azure Functions Python)
           └── model serving: /api/risk, /api/model/meta, /api/predict


Kalau mau satu pintu (BFF):

Dashboard (React)
   │
   └──► api/ (backend web / BFF)
           ├──► ML Function App   (ambil skor)
           └──► Gold / Synapse    (ambil data lain)
```

Intinya:

- **ML Function App** = dapur prediksi.
- **`api/`** = pelayan yang mengatur pesanan, validasi, gabungan data, dan bentuk response untuk dashboard.
- **Dashboard** = etalase yang dilihat pengguna.

Dapur tidak perlu mengatur meja dan etalase. Tapi dapur tetap harus menyediakan menu yang jelas.

---

## 2. Siapa mengerjakan apa

| Pekerjaan | ML | Web |
|---|---|---|
| Training dan evaluasi model | ✅ | |
| Endpoint inference (`/api/risk`, `/api/model/meta`) | ✅ | |
| Kontrak response dan CORS endpoint ML | ✅ | |
| Update snapshot/model | ✅ | |
| Function key untuk `POST /api/predict` | ✅ | jangan disimpan di frontend |
| Router / Controller / DTO / Service / Repository dashboard | | ✅ |
| Halaman dan komponen dashboard | | ✅ |
| Auth/login dashboard | | ✅ |
| Cache, error handling, fallback UI | | ✅ |
| Mapping kode provinsi di UI | data dari ML | ✅ |
| BFF yang menggabungkan ML + Gold | | ✅ (di `api/`) |

---

## 3. Yang ML sediakan

Base URL:

```text
https://georisk-province-func.azurewebsites.net
```

Endpoint GET yang bisa dipakai browser (anonymous, CORS `*`):

| Endpoint | Kegunaan |
|---|---|
| `GET /api/risk?province=33` | skor 0–100 + level + drivers untuk satu provinsi |
| `GET /api/model/meta` | versi model, metrik, daftar fitur |
| `GET /api/risk/latest` | skor 38 provinsi + rank + tier |
| `GET /api/risk/history?province=Riau&days=30` | riwayat skor satu provinsi |
| `GET /api/series?province=Riau&metrics=hotspot_count,frp_max` | data grafik |

Endpoint yang **bukan untuk browser**:

| Endpoint | Catatan |
|---|---|
| `POST /api/predict` | butuh function key; hanya untuk server/agent |

Model yang sedang dipakai:

```text
lgbm-province-lean-20261204
horizon D0-D2 (3 hari)
snapshot data: 2026-11-30
38 provinsi
```

Detail kontrak lengkap ada di:

```text
docs/handoff-web-ml-api.md
```

---

## 4. Yang web kerjakan

### 4.1 Layer backend web

Layer yang kita bahas sudah ada implementasinya di `api/`:

| Layer | Lokasi |
|---|---|
| Router | `api/src/index.js` + `app.http({ route: ... })` di `api/src/functions/*.js` dan `api/src/routes/*.js` |
| Controller | fungsi `handle(request, context)` di file-function/route |
| DTO | `api/src/shared/normalize.js`, `api/src/shared/http.js` (`ok`, `fail`) |
| Service | `api/src/shared/gold.js`, agregasi di `api/src/routes/dashboard.js`, cache di `api/src/shared/cache.js` |
| Repository / Data Access | `api/src/db.js` (Synapse SQL), `api/src/shared/blob.js` + `parquet.js` (Gold/Parquet) |

Catatan: **Repository/SQL** hanya relevan kalau backend web menyimpan datanya sendiri (user, audit, cache). Data model dan Gold saat ini ada di Parquet/Blob, jadi aksesnya berupa adapter Blob/Parquet atau HTTP ke ML — bukan SQL repository.

### 4.2 Dashboard

- Halaman `/peta`, `/wilayah`, `/dashboard`.
- Komponen `RiskScoreCard`, `ModelMetaPanel`.
- Auth/login dashboard (saat ini masih gerbang demo di sisi klien).
- Tampilan disclaimer: **“Bukan peringatan resmi BMKG/BPBD.”**
- Fallback saat endpoint gagal: sembunyikan kartu atau tampilkan “belum aktif”.

---

## 5. Kalau butuh response gabungan ML + Gold

Itu tugas **BFF di `api/`**, bukan tugas model serving.

Contoh endpoint yang bisa dibuat:

```text
GET /api/ml/risk?province=33
```

Alurnya:

```text
Router        : api/src/functions/mlRisk.js
Controller    : handle(request, context)
DTO           : api/src/shared/normalize.js
Service       : api/src/shared/mlRiskService.js
Repository    : api/src/shared/mlClient.js  → HTTP ke ML Function App
                api/src/shared/gold.js      → data Gold
```

Dengan begitu:

- frontend hanya bicara ke satu API (`api/`);
- function key (kalau nanti butuh `POST /api/predict`) tetap di server;
- bentuk response bisa diseragamkan;
- cache dan fallback bisa diatur di backend web.

Yang **tidak** boleh dilakukan: memuat ulang `model.pkl` dan menjalankan LightGBM di backend Node. Model sudah jadi service di Azure; backend cukup memanggil HTTP.

---

## 6. Yang perlu Dhea & Aulia lakukan sekarang

1. Set environment di `.env`:

   ```env
   VITE_ML_API_BASE_URL=https://georisk-province-func.azurewebsites.net
   VITE_SHOW_MLOPS=true
   ```

2. Restart `npm run dev` (Vite membaca env saat build/start).

3. Uji endpoint:

   ```text
   GET /api/risk?province=33
   GET /api/model/meta
   ```

4. Gunakan `src/services/riskService.js` yang sudah ada:

   ```js
   import { fetchRisk, fetchModelMeta, mlopsEnabled } from './services/riskService';

   if (mlopsEnabled) {
     const risk = await fetchRisk({ province: '33' });
     const meta = await fetchModelMeta();
   }
   ```

5. Terapkan mapping kode provinsi Papua:

   ```text
   91   → 91-A
   92   → 92-A
   tambahan: 91-B, 91-C, 91-D, 92-B
   ```

6. Jangan menaruh function key Azure di frontend.

7. Kalau endpoint gagal/timeout, tampilkan “belum aktif” — jangan mengarang angka.

---

## 7. Batas koordinasi

| Kebutuhan | Siapa yang mengerjakan |
|---|---|
| Bentuk response dashboard berbeda | Web (DTO di `api/` atau normalisasi di frontend) |
| Field/data baru dari model | Koordinasi dengan ML |
| Endpoint ML error/berubah | ML |
| UI, auth, cache, fallback | Web |
| BFF gabungan ML + Gold | Web (di `api/`) |
| Function key `POST /api/predict` | ML/server; jangan di frontend |

Aturan praktis:

- **ML** menjaga model, inference, kontrak API, CORS, dan snapshot.
- **Web** menjaga route/controller/DTO/service/repository dashboard, UI, auth, dan fallback.
- Kalau butuh mengubah *bentuk* response untuk UI, selesaikan di sisi web.
- Kalau butuh mengubah *isi prediksi* atau menambah field model, baru minta ML.

---

## 8. Catatan deployment

- `api/` adalah Azure Functions Node yang ikut deploy lewat Azure Static Web Apps (lihat `.github/workflows/azure-static-web-apps.yml`, `api_location: "api"`).
- `api/` bisa dijalankan lokal dengan `func start` di port `7071`; Vite mem-proxy `/api` ke sana.
- ML Function App adalah service terpisah di Azure; tetap bisa dipanggil dari lokal.
- Kalau membuat backend Express/NestJS terpisah, itu hanya untuk demo lokal. Web yang sudah deploy **tidak bisa** mengakses `localhost`; backend tersebut harus di-deploy juga.
- URL ML dan function key kalau dipanggil dari backend taruh di `local.settings.json` (server-side), bukan di `VITE_*`.

---

## 9. Referensi

| File | Isi |
|---|---|
| `docs/handoff-web-ml-api.md` | kontrak endpoint ML lengkap + contoh response |
| `docs/mlops-ui-contract.md` | kontrak UI MLOps |
| `src/services/riskService.js` | integrasi frontend yang sudah ada |
| `api/src/functions/*.js` | router/controller backend web |
| `api/src/shared/normalize.js` | DTO/normalisasi backend web |
| `api/src/shared/gold.js` | service data Gold |
| `api/src/db.js` | akses Synapse SQL |
| `machine-learning/docs/planning/11-phase4-deployment.md` | detail deployment ML Function App |

---

## 10. Satu kalimat untuk diingat

> **ML menyediakan service prediksi dan kontrak API. Web menyediakan backend dashboard, layer Router/Controller/DTO/Service/Repository, dan tampilan.**
