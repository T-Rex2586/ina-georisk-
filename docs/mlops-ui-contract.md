# Kontrak UI MLOps FireSense

Frontend sudah menyediakan tiga slot untuk hasil pipeline MLOps. Selama endpoint
belum ada, slot tidak menampilkan angka apa pun (tidak ada data karangan).

## Cara mengaktifkan

```bash
VITE_SHOW_MLOPS=true
```

Default `false`. Saat mati:

- Halaman publik (`/peta`, `/wilayah`) tidak menampilkan kartu skor risiko sama sekali.
- Dashboard menampilkan panel "Model & pipeline" dengan status belum aktif.

Integrasi hanya lewat `src/services/riskService.js`. Ganti isi file itu kalau nama
atau bentuk endpoint berbeda — halaman dan komponen tidak perlu diubah.

## GET /api/risk

Query: `province` (kode provinsi, mis. `33`), `days` (opsional, default 7).

```json
{
  "data": {
    "province": { "code": "33", "name": "Jawa Tengah" },
    "score": 72,
    "level": "tinggi",
    "confidence": 0.81,
    "horizonDays": 7,
    "drivers": [{ "label": "Hotspot 7 hari", "weight": 0.42 }],
    "model": { "name": "xgb-hotspot", "version": "1.2.0", "trainedAt": "2026-11-12" }
  },
  "updatedAt": "2026-12-01T05:30:00Z"
}
```

| Field | Wajib | Catatan |
| --- | --- | --- |
| `score` | ya | 0–100. Tanpa ini, kartu tidak dirender. |
| `level` | tidak | `rendah` / `sedang` / `tinggi` / `ekstrem`. |
| `confidence` | tidak | 0–1 atau 0–100, keduanya diterima. |
| `drivers` | tidak | Maksimal 5 ditampilkan. `weight` 0–1 atau persen. |
| `model.version` | tidak | Ditampilkan di footer kartu. |

Dipakai di: kartu ringkasan provinsi (`/peta`) dan detail wilayah (`/wilayah`).

## GET /api/model/meta

```json
{
  "data": {
    "version": "1.2.0",
    "trainedAt": "2026-11-12",
    "trainRows": 120000,
    "metrics": { "auc": 0.87, "f1": 0.74 },
    "features": ["frp_7d", "hotspot_count", "rainfall_7d", "ndvi"],
    "lastRun": { "status": "succeeded", "at": "2026-12-01T03:00:00Z" }
  }
}
```

`metrics` boleh berisi kunci apa pun; yang dikenali: `auc`, `f1`, `precision`,
`recall`, `accuracy`, `mae`, `rmse`.

Dipakai di: panel "Model & pipeline" pada `/dashboard`.

## Prosedur data

Frontend tidak pernah menerima data mentah atau kredensial Azure. Semua akses ke
container Gold terjadi di dalam Azure Functions. Skor dan metadata model adalah
satu-satunya keluaran yang boleh melewati batas itu.

Semua tampilan skor wajib disertai keterangan "bukan peringatan resmi BMKG/BPBD"
(komponen `RiskScoreCard` sudah menanganinya).
