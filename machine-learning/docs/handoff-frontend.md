# Handoff Frontend â€” GeoRisk Dâ€“D+2 (Model Lean)

**Model:** LightGBM lean provinsi, target **Dâ€“D+2** (hotspot kuat/sedang + scar MCD64A1).
**Tanggal model:** 2026-12-04
**Status:** endpoint Azure Function App aktif.

---

## 1. Alamat API

```
https://georisk-province-func.azurewebsites.net
```

Semua endpoint **GET baca** bersifat anonymous. Jangan menaruh function key di frontend.
`POST /api/predict` memakai function key dan hanya untuk server/agent, bukan browser.

---

## 2. Environment frontend

```env
VITE_ML_API_BASE_URL=https://georisk-province-func.azurewebsites.net
VITE_SHOW_MLOPS=true
```

`src/services/riskService.js` sudah diarahkan ke `VITE_ML_API_BASE_URL` dan memanggil
`/api/risk` + `/api/model/meta`.

---

## 3. Endpoint

| Method | Path | Kegunaan |
|---|---|---|
| GET | `/api/health` | status + model pointer/path/run_id |
| GET | `/api/provinces` | 38 provinsi + centroid |
| GET | `/api/risk/latest` | 38 provinsi + probability/rank/tier |
| GET | `/api/risk/latest?province=Riau` | filter satu provinsi |
| GET | `/api/risk?province=33` | **adapter UI**: skor 0â€“100 + level + drivers |
| GET | `/api/model/meta` | versi model, metrik, fitur |
| GET | `/api/risk/history?province=Riau&days=30` | riwayat 30 hari |
| GET | `/api/series?province=Riau&metrics=hotspot_count,frp_max` | data grafik |
| POST | `/api/predict` | batch fitur (butuh key) |

---

## 4. Contoh respons

### `GET /api/risk/latest`

```json
{
  "valid_date": "2026-11-30",
  "horizon": "D0-D2",
  "model_version": "lgbm-province-lean-20261204T060854Z",
  "topk": {"siaga": 5, "waspada": 10, "min_probability_siaga": 0.1, "min_probability_waspada": 0.05},
  "count": 38,
  "predictions": [
    {
      "province": "Papua Selatan",
      "date": "2026-11-30",
      "risk_probability": 0.0216,
      "risk_flag": 0,
      "rank": 1,
      "tier": "NORMAL",
      "top_drivers": ["days_since_scar", "scar_pixels_30d", "frp_max"]
    }
  ]
}
```

`model_version` dapat berubah setelah retraining otomatis; frontend tidak boleh
meng-hardcode nilai ini. Ambang top-k tetap 5/10.

Tier:
- `SIAGA`: rank 1â€“5 dan probability â‰¥ 0,10.
- `WASPADA`: rank 6â€“10 dan probability â‰¥ 0,05.
- `NORMAL`: lainnya.

`risk_flag = 1` hanya untuk SIAGA.

### `GET /api/risk?province=33`

Adapter untuk komponen UI lama (`RiskScoreCard`):

```json
{
  "data": {
    "province": {"code": "33", "name": "Jawa Tengah"},
    "score": 0.1,
    "level": "rendah",
    "confidence": 0.0012,
    "horizonDays": 3,
    "drivers": [{"label": "days_since_scar", "weight": 0.333}],
    "model": {
      "name": "lgbm-province-lean",
      "version": "lgbm-province-lean-20261204T060854Z",
      "trainedAt": null
    }
  },
  "updatedAt": "2026-11-30T00:00:00Z"
}
```

### `GET /api/model/meta`

```json
{
  "data": {
    "version": "lgbm-province-lean-20261204T060854Z",
    "trainedAt": "2026-12-04T06:08:54+00:00",
    "trainRows": null,
    "metrics": {"pr_auc": 0.9079, "roc_auc": 0.9474, "brier": 0.0847},
    "features": ["n_night", "frp_mean", "scar_pixels_cum", "..."],
    "lastRun": {"status": "succeeded", "at": "2026-12-04T01:54:03+00:00"}
  }
}
```

---

## 5. Cara memakai di React

`src/services/riskService.js` sudah menangani semuanya:

```js
import { fetchRisk, fetchModelMeta, mlopsEnabled } from './services/riskService';

if (mlopsEnabled) {
  const risk = await fetchRisk({ province: '33' });
  const meta = await fetchModelMeta();
}
```

`fetchRisk` mengembalikan:
```js
{
  province: null,
  score: 0.1,            // 0â€“100
  level: 'rendah',       // rendah/sedang/tinggi/ekstrem
  confidence: 0.0012,
  horizonDays: 3,
  drivers: [{label, weight}],
  model: {name, version, trainedAt},
  updatedAt
}
```

`fetchModelMeta` mengembalikan `{version, trainedAt, trainRows, metrics, features, lastRun}`.

---

## 6. Catatan

- Angka ini **bukan peringatan resmi BMKG/BPBD**.
- Pada 2026-11-30 (musim hujan) semua provinsi NORMAL karena probability rendah.
- Pada musim kering, SIAGA/WASPADA akan muncul. Uji dengan `POST /api/predict`
  memakai baris historis 2026-07-01.
- Jangan memakai ambang probabilitas tetap; gunakan tier/top-k.
- Jangan menaruh function key Azure di frontend.
- CORS saat ini `*` untuk demo; batasi ke domain web sebelum produksi.

