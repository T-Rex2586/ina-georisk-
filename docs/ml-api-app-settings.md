# ML API App Settings (Static Web App)

Dokumen ini mencatat konfigurasi yang wajib ada agar BFF Static Web App bisa
meneruskan request ke Function App model ML.

## Kenapa perlu

Frontend memanggil BFF:

```text
GET /api/ml/risk/latest
GET /api/ml/risk/history
GET /api/ml/model/meta
```

BFF `api/src/shared/mlClient.js` memakai `ML_API_BASE_URL`. Kalau variabel ini
kosong, endpoint mengembalikan:

```text
HTTP 502
{"error":"ML_API_BASE_URL belum diset"}
```

Sejak perbaikan ini, BFF memakai default publik:

```text
https://georisk-province-func.azurewebsites.net
```

Environment variable tetap bisa menimpa default tersebut.

## App settings yang disarankan

Production (`default`):

```powershell
az staticwebapp appsettings set `
  -n Website-GeoRisk `
  -g rg-georisk `
  --setting-names ML_API_BASE_URL=https://georisk-province-func.azurewebsites.net `
  --output none
```

Branch environment `dev`:

```powershell
az staticwebapp appsettings set `
  -n Website-GeoRisk `
  -g rg-georisk `
  --environment-name dev `
  --setting-names ML_API_BASE_URL=https://georisk-province-func.azurewebsites.net `
  --output none
```

Preview environment PR (contoh `12`, `14`, `15`):

```powershell
az staticwebapp appsettings set `
  -n Website-GeoRisk `
  -g rg-georisk `
  --environment-name 12 `
  --setting-names ML_API_BASE_URL=https://georisk-province-func.azurewebsites.net `
  --output none
```

## Prediksi manual (opsional)

`POST /api/ml/predict` membutuhkan `ML_FUNCTION_KEY`. Jangan commit key ke repo.

```powershell
$key = az functionapp keys list `
  -n georisk-province-func `
  -g rg-georisk `
  --query "functionKeys.default" `
  -o tsv

az staticwebapp appsettings set `
  -n Website-GeoRisk `
  -g rg-georisk `
  --setting-names ML_FUNCTION_KEY=$key `
  --output none
```

Untuk environment lain, tambahkan `--environment-name <nama>`.

## Verifikasi

```powershell
curl.exe -sS -o NUL -w "HTTP %{http_code}`n" `
  https://icy-sand-091000f00.8.azurestaticapps.net/api/ml/risk/latest
```

Harus `HTTP 200`, dengan 38 provinsi. Halaman `/risiko` harus menampilkan badge
**MODEL ML**, bukan **MODEL BELUM AKTIF**.

## Catatan

- `api/local.settings.json` dan `.env` memang di-ignore; nilainya tidak ikut PR.
- `valid_date` masih `2026-11-30` sampai pipeline feature refresh ML dijalankan.
  Perbaikan app settings ini hanya memperbaiki akses endpoint, bukan freshness data.
- Kalau hostname Function App berubah, update default di `mlClient.js` atau set
  `ML_API_BASE_URL` di setiap environment.
