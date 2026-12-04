# Handoff Web — Akses Endpoint Serving Model ML

**Untuk:** Dhea & Aul (tim web/FE)
**Dari:** pemilik pipeline ML & deployment
**Tanggal:** 4 Desember 2026
**Status:** endpoint baca (GET) **sudah live** dan sudah diuji; deployment masih dalam tahap finalisasi (monitoring, pembatasan CORS, dan operasional).

---

## 0. Ringkasan cepat (TL;DR)

- Base URL: `https://georisk-province-func.azurewebsites.net`
- Endpoint GET bersifat **anonymous** — tidak perlu API key, jangan taruh key apa pun di frontend.
- Semua endpoint GET sudah mengirim header CORS `Access-Control-Allow-Origin: *` (mode demo).
- Frontend **cukup memakai dua endpoint** untuk kartu skor:
  - `GET /api/risk?province=<kode>`
  - `GET /api/model/meta`
- Data terakhir: **2026-11-30** (snapshot). Model **tidak** update otomatis setiap hari.
- `POST /api/predict` **butuh function key** dan **bukan untuk browser** — jangan dipanggil dari frontend.
- Kalau endpoint gagal/timeout, tampilkan status **“belum aktif”**. Jangan mengarang angka.
- Di web GeoRisk, `/api/ml/series` publik dibatasi **30 hari**. Data lebih besar wajib lewat
  `/api/ext/*` dengan token 12 jam (registrasi memakai registration key).

---

## 1. Status deployment

| Bagian | Status |
|---|---|
| Function App `georisk-province-func` | live |
| Endpoint read (GET) | live, anonymous |
| Model | `lgbm-province-lean-20261204` (LightGBM lean, horizon D0–D2) |
| Snapshot data | `2026-11-30`, 38 provinsi |
| CORS | `*` (demo) |
| `POST /api/predict` | live, wajib function key |
| Retraining/update harian otomatis | belum |
| Pembatasan CORS produksi | belum (masih proses) |

**Implikasi buat tim web:** kontrak GET di dokumen ini sudah bisa dipakai untuk integrasi. Karena deployment masih difinalisasi, jangan menganggap ada SLA produksi; tetap siapkan fallback UI saat endpoint tidak tersedia.

**Aksi untuk Dhea & Aul:**

1. Set `VITE_SHOW_MLOPS=true` dan `VITE_ML_API_BASE_URL` di `.env`, lalu restart dev server.
2. Uji dua endpoint utama: `/api/risk?province=33` dan `/api/model/meta`.
3. Terapkan pemetaan kode provinsi Papua (`91` → `91-A`, `92` → `92-A`, plus empat provinsi baru) sebelum memanggil `/api/risk` — lihat bagian 8.

---

## 2. Base URL dan autentikasi

```text
https://georisk-province-func.azurewebsites.net
```

| Jenis endpoint | Auth | Dipakai browser? |
|---|---|---|
| `GET /api/health`, `/api/provinces`, `/api/risk*`, `/api/model/meta`, `/api/series` | anonymous | ya |
| `POST /api/predict` | function key (`x-functions-key`) | **tidak** |

Aturan keamanan:

- **Jangan** menaruh Azure function key, storage key, atau SAS token di kode frontend.
- Jangan memakai prefix `VITE_` untuk secret apa pun; semua `VITE_*` ikut ter-bundle ke browser.
- Kalau butuh batch scoring, minta backend/agent yang memanggil `POST /api/predict`.

---

## 3. Setup environment frontend

Di root repo web, file `.env` (gitignored) isi minimal:

```env
VITE_ML_API_BASE_URL=https://georisk-province-func.azurewebsites.net
VITE_SHOW_MLOPS=true
```

Catatan:

- `VITE_SHOW_MLOPS` harus `true` (atau `1`/`on`). Default di `.env.example` masih `false`, jadi kartu risiko tidak akan muncul.
- `VITE_ML_API_BASE_URL` sebenarnya sudah punya fallback ke URL di atas di `src/services/riskService.js`, tetapi tetap disarankan diisi eksplisit.
- Kalau base URL berubah, cukup ganti nilai env ini; jangan hardcode URL di komponen.
- Variabel `VITE_*` dibaca **saat build**. Setelah mengubah `.env`, restart `npm run dev` atau build ulang.
- Untuk deployment Azure Static Web Apps: workflow `.github/workflows/azure-static-web-apps.yml` saat ini **belum** mengeset variabel ini. Tambahkan di step build/deploy, misalnya:

```yaml
- name: Build and Deploy
  uses: Azure/static-web-apps-deploy@v1
  env:
    VITE_ML_API_BASE_URL: https://georisk-province-func.azurewebsites.net
    VITE_SHOW_MLOPS: "true"
  with:
    # ...konfigurasi yang sudah ada...
```

Tanpa itu, build produksi akan memakai default `VITE_SHOW_MLOPS=false` dan kartu risiko tidak tampil.

---

## 4. Daftar endpoint

| Method | Path | Auth | Kegunaan |
|---|---|---|---|
| GET | `/api/health` | anonymous | cek status + path model |
| GET | `/api/provinces` | anonymous | 38 provinsi + centroid (tanpa kode) |
| GET | `/api/risk/latest` | anonymous | skor 38 provinsi + rank + tier |
| GET | `/api/risk/latest?province=Riau` | anonymous | filter satu provinsi (**nama**) |
| GET | `/api/risk?province=33` | anonymous | adapter UI: skor 0–100 + level + drivers |
| GET | `/api/model/meta` | anonymous | versi model, metrik, fitur |
| GET | `/api/risk/history?province=Riau&days=30` | anonymous | riwayat skor satu provinsi (**nama**) |
| GET | `/api/series?province=Riau&metrics=hotspot_count,frp_max` | anonymous | data grafik (**nama**) |
| POST | `/api/predict` | function key | batch fitur (server/agent saja) |

Bentuk respons **tidak seragam**:

- `/api/health`, `/api/provinces`, `/api/risk/latest`, `/api/risk/history`, `/api/series` → objek/array langsung.
- `/api/risk` dan `/api/model/meta` → dibungkus `{ "data": ... }`.

---

## 5. Detail endpoint + contoh respons

Semua contoh di bawah adalah respons **live** saat handoff (4 Des 2026).

### 5.1 `GET /api/health`

```bash
curl.exe -s "https://georisk-province-func.azurewebsites.net/api/health"
```

```json
{
  "status": "ok",
  "time": "2026-12-04T03:54:21.048004+00:00",
  "model_path": "models/province-d0d2/lean-20261204",
  "serving_prefix": "gold_v2/_serving"
}
```

Dipakai untuk indikator “API aktif” di dashboard. Kalau gagal, tampilkan “belum aktif”.

---

### 5.2 `GET /api/provinces`

```bash
curl.exe -s "https://georisk-province-func.azurewebsites.net/api/provinces"
```

Respons: **array langsung** (bukan `{data:...}`), 38 item:

```json
[
  {
    "province": "Aceh",
    "latitude": 4.226257394132623,
    "longitude": 96.91324608299394
  },
  {
    "province": "Bali",
    "latitude": -8.36848975568058,
    "longitude": 115.13128356556177
  }
]
```

Penting: **tidak ada field `code`**. Kalau butuh kode, join berdasarkan `province` (nama) dengan data wilayah lokal, atau pakai pemetaan di bagian 8.

---

### 5.3 `GET /api/risk/latest`

```bash
curl.exe -s "https://georisk-province-func.azurewebsites.net/api/risk/latest"
```

```json
{
  "valid_date": "2026-11-30",
  "horizon": "D0-D2",
  "model_version": "lgbm-province-lean-20261204",
  "topk": {
    "siaga": 5,
    "waspada": 10,
    "min_probability_siaga": 0.1,
    "min_probability_waspada": 0.05
  },
  "count": 38,
  "predictions": [
    {
      "province": "Papua Selatan",
      "date": "2026-11-30",
      "risk_probability": 0.0216,
      "risk_flag": 0,
      "rank": 1,
      "tier": "NORMAL",
      "top_drivers": ["wind_direction_mean", "n_night", "days_since_scar"]
    }
  ]
}
```

Contoh di atas hanya menampilkan satu item dari 38. Respons asli juga punya field `items` yang isinya **sama persis** dengan `predictions` (alias untuk kompatibilitas); pakai salah satu, disarankan `predictions`.
- `count` = jumlah provinsi yang dikembalikan.
- `rank` 1–38, dihitung dari seluruh batch 38 provinsi pada tanggal itu.
- Filter nama: `/api/risk/latest?province=Riau` (case-insensitive).
- Filter **kode** (`?province=33`) akan mengembalikan `count: 0` — bukan error, tapi kosong. Untuk kode, pakai `/api/risk`.

---

### 5.4 `GET /api/risk?province=<kode|nama>` — adapter UI

Ini endpoint yang dipakai `RiskScoreCard` lewat `fetchRisk`.

```bash
curl.exe -s "https://georisk-province-func.azurewebsites.net/api/risk?province=33"
```

```json
{
  "data": {
    "province": { "code": "33", "name": "Jawa Tengah" },
    "score": 0.1,
    "level": "rendah",
    "confidence": 0.0012,
    "horizonDays": 3,
    "drivers": [
      { "label": "days_since_scar", "weight": 0.333 },
      { "label": "scar_pixels_30d", "weight": 0.333 },
      { "label": "wind_direction_mean", "weight": 0.333 }
    ],
    "model": {
      "name": "lgbm-province-lean",
      "version": "lgbm-province-lean-20261204",
      "trainedAt": null
    }
  },
  "updatedAt": "2026-11-30T00:00:00Z"
}
```

Catatan penting:

- `score` = `risk_probability × 100` (0–100, satu desimal). Contoh `0.1` berarti probabilitas **0,1%**, bukan 10%.
- `confidence` = probabilitas 0–1 (sama dengan `risk_probability`).
- `level`: `rendah` / `sedang` / `tinggi` / `ekstrem`.
- `drivers[].weight` di sini **bukan** feature importance sungguhan; nilainya dibagi rata `1 / jumlah driver` (0,333). Jangan tampilkan sebagai “kontribusi %”.
- `model.trainedAt` selalu `null` di adapter ini. Kalau butuh tanggal training, ambil dari `/api/model/meta`.
- Query `days` diterima tetapi **diabaikan**; horizon tetap 3 hari (`D0-D2`).
- `province` boleh kode (`33`) atau nama (`Jawa Tengah`). Nama case-insensitive.

---

### 5.5 `GET /api/model/meta`

```bash
curl.exe -s "https://georisk-province-func.azurewebsites.net/api/model/meta"
```

```json
{
  "data": {
    "version": "lgbm-province-lean-20261204",
    "trainedAt": "2026-12-04T01:54:03.779765+00:00",
    "trainRows": null,
    "metrics": {
      "pr_auc": 0.9079,
      "roc_auc": 0.9474,
      "brier": 0.0847
    },
    "features": [
      "n_night",
      "n_satellite",
      "frp_mean",
      "frp_max",
      "frp_p95",
      "brightness_mean",
      "confidence_max",
      "confidence_mean",
      "hour_of_max_frp",
      "hour_sin",
      "hour_cos",
      "scar_pixels",
      "scar_area_km2",
      "scar_pixels_cum",
      "scar_area_km2_cum",
      "scar_pixels_30d",
      "days_since_scar",
      "temp_max",
      "temp_min",
      "rh_mean",
      "precip_sum",
      "wind_speed_max",
      "wind_direction_mean",
      "pressure_mean",
      "pm25_max",
      "pm10_mean",
      "co_mean",
      "us_aqi_max",
      "hotspot_lag1",
      "hotspot_lag3",
      "frp_lag1",
      "precip_3d",
      "precip_7d",
      "dry_days_7d"
    ],
    "lastRun": {
      "status": "succeeded",
      "at": "2026-12-04T01:54:03.779765+00:00"
    }
  }
}
```

Dipakai untuk panel “Model & pipeline” di dashboard. `trainRows` masih `null`; jangan tampilkan sebagai 0.

---

### 5.6 `GET /api/risk/history?province=<nama>&days=<n>`

```bash
curl.exe -s "https://georisk-province-func.azurewebsites.net/api/risk/history?province=Riau&days=5"
```

```json
{
  "province": "Riau",
  "days": 5,
  "points": [
    { "date": "2026-11-26", "risk_probability": 0.0, "risk_flag": 0, "tier": "NORMAL", "actual_d0_d2": null },
    { "date": "2026-11-27", "risk_probability": 0.0, "risk_flag": 0, "tier": "NORMAL", "actual_d0_d2": null },
    { "date": "2026-11-28", "risk_probability": 0.0012, "risk_flag": 0, "tier": "NORMAL", "actual_d0_d2": null },
    { "date": "2026-11-29", "risk_probability": 0.0012, "risk_flag": 0, "tier": "NORMAL", "actual_d0_d2": null },
    { "date": "2026-11-30", "risk_probability": 0.0012, "risk_flag": 0, "tier": "NORMAL", "actual_d0_d2": null }
  ],
  "model_version": "lgbm-province-lean-20261204"
}
```

- `province` **wajib nama** (bukan kode). `?province=33` → `404 Data tidak ditemukan`.
- `days` default 30; data diambil dari ekor riwayat.
- `actual_d0_d2` adalah label aktual; sering `null` untuk tanggal terbaru karena label belum lengkap. Jangan dianggap 0.
- Riwayat mencakup 2023-01-01 s/d 2026-11-30.

---

### 5.7 `GET /api/series?province=<nama>&metrics=<daftar>&start=&end=`

```bash
curl.exe -s "https://georisk-province-func.azurewebsites.net/api/series?province=Riau&metrics=hotspot_count,frp_max,scar_pixels_30d&start=2026-11-24"
```

```json
{
  "province": "Riau",
  "metrics": ["hotspot_count", "frp_max", "scar_pixels_30d"],
  "points": [
    { "date": "2026-11-24", "hotspot_count": 0, "frp_max": 20.7, "scar_pixels_30d": 0 },
    { "date": "2026-11-25", "hotspot_count": 0, "frp_max": 20.7, "scar_pixels_30d": 0 },
    { "date": "2026-11-26", "hotspot_count": 0, "frp_max": 20.7, "scar_pixels_30d": 0 },
    { "date": "2026-11-27", "hotspot_count": 0, "frp_max": 20.7, "scar_pixels_30d": 0 },
    { "date": "2026-11-28", "hotspot_count": 0, "frp_max": 20.7, "scar_pixels_30d": 0 },
    { "date": "2026-11-29", "hotspot_count": 0, "frp_max": 20.7, "scar_pixels_30d": 0 },
    { "date": "2026-11-30", "hotspot_count": 0, "frp_max": 20.7, "scar_pixels_30d": 0 }
  ]
}
```

- `province` **wajib nama**.
- `metrics` dipisah koma; default `hotspot_count,frp_max,scar_pixels_30d`.
- Metrik yang aman untuk grafik: `hotspot_count`, `frp_max`, `frp_mean`, `scar_pixels_30d`, `days_since_scar`, `precip_sum`, `dry_days_7d`, `temp_max`, `rh_mean`, `wind_speed_max`, `pm25_max`, `us_aqi_max`.
- `start`/`end` format `YYYY-MM-DD`, opsional.
- Nama provinsi tidak dikenal → `200` dengan `points: []` (bukan 404). Cek panjang array sebelum render.

---

### 5.8 `POST /api/predict` — jangan dipakai di browser

```powershell
curl.exe -s -X POST "https://georisk-province-func.azurewebsites.net/api/predict" `
  -H "Content-Type: application/json" `
  -H "x-functions-key: <FUNCTION_KEY>" `
  -d "{\"data\":[{\"...34 fitur...\":0}]}"
```

- Tanpa key → `401` (body kosong).
- Body harus berisi 34 fitur model; kalau kurang → `400` dengan daftar fitur yang hilang.
- Endpoint ini untuk server/agent, bukan web. **Jangan** menaruh `FUNCTION_KEY` di frontend.
- Kalau tim web butuh skor massal, koordinasi dengan pemilik ML.

---

## 6. Arti field dan aturan tampilan

| Field | Arti | Catatan untuk UI |
|---|---|---|
| `risk_probability` | Probabilitas 0–1 (terkalibrasi) | Bisa ditampilkan sebagai persen |
| `score` | `probability × 100`, 0–100 | Satu desimal; `0.1` = 0,1% |
| `level` | `rendah` / `sedang` / `tinggi` / `ekstrem` | Warna mengikuti `RISK_LEVELS` di `riskService.js` |
| `tier` | `SIAGA` / `WASPADA` / `NORMAL` | Berbasis top-k, bukan ambang tetap |
| `risk_flag` | `1` hanya untuk `SIAGA`, selain itu `0` | Jangan artikan sebagai “ada kebakaran” |
| `rank` | Peringkat 1–38 dalam batch | Bisa `null` untuk prediksi satu baris |
| `top_drivers` | 3 nama fitur kontribusi terbesar | Nama teknis; sebaiknya dipetakan ke label Indonesia |
| `horizon` / `horizonDays` | `D0-D2` / `3` hari | Bukan “besok” saja |
| `valid_date` | Tanggal data snapshot | Bukan tanggal hari ini |
| `topk` | Aturan tier | SIAGA: rank ≤5 & p ≥0,10; WASPADA: rank ≤10 & p ≥0,05 |

Aturan tier:

```text
SIAGA   : rank 1–5  dan risk_probability ≥ 0,10
WASPADA : rank 1–10 dan risk_probability ≥ 0,05
NORMAL  : lainnya
```

Konsekuensinya: pada musim hujan, semua provinsi bisa `NORMAL` meskipun ada yang rank 1. Itu **bukan bug**. Contoh live 2026-11-30: rank 1 Papua Selatan hanya `0,0216` → tetap `NORMAL`.

Label yang perlu ditampilkan di UI:

> **Bukan peringatan resmi BMKG/BPBD.** Gunakan sebagai indikator risiko berbasis model.

`RiskScoreCard` sudah menangani disclaimer ini; pertahankan.

### 6.1 Saran label driver

`top_drivers` dan `drivers[].label` masih memakai nama fitur. Kalau mau lebih ramah pengguna:

| Fitur | Label UI |
|---|---|
| `days_since_scar` | Hari sejak bekas terbakar terakhir |
| `scar_pixels_30d` | Bekas terbakar 30 hari |
| `scar_pixels_cum` | Akumulasi bekas terbakar |
| `frp_max` / `frp_mean` | Intensitas api (FRP) |
| `n_night` / `n_satellite` | Jumlah deteksi hotspot |
| `wind_direction_mean` | Arah angin |
| `wind_speed_max` | Kecepatan angin maksimum |
| `precip_sum` / `precip_3d` / `precip_7d` | Curah hujan |
| `dry_days_7d` | Hari kering 7 hari |
| `temp_max` / `rh_mean` | Suhu / kelembapan |
| `pm25_max` / `pm10_mean` | Polutan PM2.5 / PM10 |
| `hotspot_lag1` / `hotspot_lag3` | Hotspot hari sebelumnya |

---

## 7. Contoh integrasi React

Service yang sudah ada: `src/services/riskService.js`.

```js
import { fetchRisk, fetchModelMeta, mlopsEnabled } from './services/riskService';

if (mlopsEnabled) {
  const risk = await fetchRisk({ province: '33' });
  // risk = { province, score, level, confidence, horizonDays, drivers, model, updatedAt }
  // atau null kalau endpoint gagal / flag mati

  const meta = await fetchModelMeta();
  // meta = { version, trainedAt, trainRows, metrics, features, lastRun }
  // atau null
}
```

Perilaku penting:

- `mlopsEnabled` hanya `true` jika `VITE_SHOW_MLOPS` = `true`/`1`/`on`.
- `fetchRisk` dan `fetchModelMeta` mengembalikan `null` saat gagal — tidak melempar error ke komponen.
- Komponen yang menerima `null` wajib menyembunyikan kartu (halaman publik) atau menampilkan “belum aktif” (dashboard).
- Timeout fetch 20 detik (cold start Function App bisa 4–5 detik).

Kalau memanggil langsung tanpa service:

```js
const BASE = import.meta.env.VITE_ML_API_BASE_URL;
const res = await fetch(`${BASE}/api/risk?province=33`, {
  headers: { Accept: 'application/json' }
});
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const payload = await res.json();
const risk = payload.data;
```

---

## 8. Pemetaan provinsi: 38 model vs 34 data wilayah web

Model memakai **38 provinsi**. `src/data/indonesiaRegions.json` di web masih **34 provinsi** (data 2012). Enam provinsi Papua memakai kode khusus di model:

| Nama provinsi (model) | Kode model | Kode di data web lama | Tindakan |
|---|---|---|---|
| Papua | `91-A` | `91` | ganti `91` → `91-A` |
| Papua Barat | `92-A` | `92` | ganti `92` → `92-A` |
| Papua Pegunungan | `91-B` | — | tambahkan |
| Papua Selatan | `91-C` | — | tambahkan |
| Papua Tengah | `91-D` | — | tambahkan |
| Papua Barat Daya | `92-B` | — | tambahkan |

32 provinsi lainnya memakai kode BPS 2 digit yang sama dengan data web (`11` Aceh … `82` Maluku Utara).

Contoh helper di frontend:

```js
const MODEL_CODE = {
  '91': '91-A',
  '92': '92-A',
  '91-B': '91-B', // sudah kode model
  '91-C': '91-C',
  '91-D': '91-D',
  '92-B': '92-B'
};

function toModelCode(code) {
  return MODEL_CODE[String(code)] || String(code);
}

// dipakai saat memanggil adapter:
fetchRisk({ province: toModelCode(region.code) });
```

Karena `RiskScoreCard` memanggil `fetchRisk` langsung dengan prop `provinceCode`, terapkan `toModelCode` di dalam komponen tersebut (atau sebelum prop dikirim dari `MapPage`/`RegionsPage`).

Catatan:

- `GET /api/risk` menerima kode **atau** nama.
- `GET /api/risk/latest?province=`, `/api/risk/history`, `/api/series` menerima **nama** saja (case-insensitive). `RiskScoreCard` sudah punya prop `provinceName` yang bisa dipakai untuk ini.
- `GET /api/provinces` hanya mengembalikan nama, bukan kode.
- Kode `91` atau `92` (tanpa suffix) akan `404` di `/api/risk`.

---

## 9. Error, timeout, cache, dan CORS

| Kondisi | Respons | Tindakan frontend |
|---|---|---|
| Sukses | `200` + JSON | render |
| `province` tidak diisi di `/api/risk`, `/api/risk/history`, `/api/series` | `400 {"error":"Parameter 'province' wajib"}` | jangan panggil tanpa provinsi |
| Provinsi tidak ditemukan | `404 {"error":"Provinsi tidak ditemukan"}` | tampilkan “data tidak tersedia” |
| Riwayat tidak ditemukan | `404 {"error":"Data tidak ditemukan"}` | sembunyikan grafik |
| Metrik grafik tidak dikenal | `400 {"error":"Metrik tidak dikenal: [...]"}` | pakai daftar metrik di bagian 5.7 |
| `POST /api/predict` tanpa key | `401` | jangan dipanggil dari web |
| Error server | `500 {"error":"..."}` | fallback “belum aktif” |
| Network/timeout | fetch reject | fallback “belum aktif” |

- **Cold start:** instance Linux Consumption bisa butuh ±4–5 detik saat dingin, <1 detik saat hangat. Timeout 20 detik di `riskService.js` sudah cukup.
- **Cache:** Function App meng-cache `latest.parquet` dan `history.parquet` selama 10 menit. Data tidak berubah sampai bundle/model di-deploy ulang.
- **Hemat request:** jangan fetch di setiap render; simpan hasil di state/React Query. Untuk satu provinsi pakai `/api/risk?province=`, bukan `/api/risk/latest` berulang kali.
- **CORS:** `Access-Control-Allow-Origin: *`, method `GET`, preflight `OPTIONS` → `204`. Tidak memakai credentials/cookie.
- **Produksi:** CORS `*` hanya untuk demo. Sebelum produksi, minta pemilik deployment membatasi ke domain web.

---

## 10. Checklist uji untuk Dhea & Aul

1. Buka di browser:
   `https://georisk-province-func.azurewebsites.net/api/health` → `status: ok`.
2. Cek adapter:
   `https://georisk-province-func.azurewebsites.net/api/risk?province=33` → ada `data.score`.
3. Cek meta:
   `https://georisk-province-func.azurewebsites.net/api/model/meta` → `data.version` = `lgbm-province-lean-20261204`.
4. Cek kasus kode baru: `?province=91` → `404` (memang begitu), `?province=91-A` → `200`.
5. Set `.env`:
   ```env
   VITE_SHOW_MLOPS=true
   VITE_ML_API_BASE_URL=https://georisk-province-func.azurewebsites.net
   ```
   Restart `npm run dev`.
6. Buka `/peta` dan `/wilayah`; kartu risiko muncul untuk provinsi yang dipilih.
7. Buka DevTools → Network:
   - request ke `georisk-province-func.azurewebsites.net` status `200`;
   - response header `access-control-allow-origin: *`;
   - tidak ada error CORS di console.
8. Matikan network (atau pakai URL salah) → UI menampilkan “belum aktif”, bukan angka palsu.
9. `npm run build` → pastikan build sukses. Ingat: `VITE_*` sudah ter-bake saat build.
10. Setelah deploy ke Static Web Apps, ulangi cek No. 6–7 di domain produksi.

---

## 11. Yang belum tersedia / batasan

- **Belum ada update harian otomatis.** Snapshot terakhir 2026-11-30; endpoint tidak akan berubah sampai pipeline + bundle di-deploy ulang.
- **Belum ada retraining otomatis / promotion / rollback otomatis.** Rollback masih manual.
- **CORS masih `*`.** Belum dibatasi ke domain web.
- **`trainRows` masih `null`** di `/api/model/meta`.
- **`trainedAt` null di adapter `/api/risk`.** Gunakan `/api/model/meta`.
- **`days` di `/api/risk` diabaikan.** Horizon tetap 3 hari.
- **`drivers[].weight` bukan importance asli.** Nilainya dibagi rata.
- **Hanya level provinsi.** Belum kabupaten/grid.
- **`POST /api/predict` bukan untuk browser.** Function key tidak boleh dibagikan ke frontend.
- **Bukan peringatan resmi.** Selalu tampilkan disclaimer BMKG/BPBD.

---

## 12. Referensi file

| File | Isi |
|---|---|
| `src/services/riskService.js` | integrasi frontend yang sudah ada |
| `docs/mlops-ui-contract.md` | kontrak UI MLOps |
| `machine-learning/docs/handoff-frontend.md` | handoff versi ringkas (dokumen lama) |
| `machine-learning/docs/planning/11-phase4-deployment.md` | detail deployment Function App |
| `machine-learning/build/functionapp_v2/function_app.py` | implementasi endpoint |
| `machine-learning/models/lgbm_province_lean/lean-20261204/` | artefak model + metrik |
| `machine-learning/data/processed/gold_v2/_serving/manifest.json` | metadata snapshot serving |

---

## 13. Kontak & perubahan

- **Pemilik ML/deployment:** _(isi nama kamu)_
- **Tim web:** Dhea & Aul
- **Waktu uji live terakhir:** 2026-12-04 03:54 UTC (10:54 WIB)
- **Versi dokumen:** 1.0

Kalau ada perubahan kontrak endpoint, versi model, atau base URL, dokumen ini akan diperbarui dan diberi catatan di bawah.

| Tanggal | Perubahan |
|---|---|
| 2026-12-04 | Dokumen awal; endpoint read live, model lean `lgbm-province-lean-20261204` |
