# FireSense

Platform pemantauan lingkungan dan risiko kebakaran hutan dan lahan Indonesia.

## Halaman publik

- `/` — Beranda
- `/peta` — Peta
- `/data` — Data

## Dashboard pemerintah

Dashboard berada di `/dashboard` dan terlihat sebagai tab di navbar publik.
Karena aksesnya terbatas, pengguna diarahkan ke `/masuk` terlebih dahulu.

Akun demo:

- Username: `pemerintah`
- Password: `firesense2026`

Dapat diganti lewat environment variable:

```bash
VITE_DASHBOARD_USER=pemerintah
VITE_DASHBOARD_PASSWORD=firesense2026
```

> Login ini hanya gerbang demo di sisi klien. Untuk akses pemerintah yang sebenarnya,
> gunakan Microsoft Entra ID + role-based access di Azure Static Web Apps, dan proteksi
> juga di sisi API/data.

## Menjalankan

```bash
npm install
npm run dev
```

## Catatan data

- Web **strict Azure Gold**: semua data monitoring (hotspot, AQI, cuaca/angin, gunung api, skor risiko provinsi) dibaca read-only dari ADLS Gen2 `georisk` melalui Azure Functions di folder `api/`.
- Tidak ada fallback ke data lokal/Open-Meteo/FIRMS; bila Gold tidak tersedia, UI menampilkan “Azure belum tersedia”.
- Cakupan cuaca/AQI mengikuti 38 provinsi yang di-ingest pipeline; gunung api memakai koordinat dari Gold.
- Prakiraan cuaca 7 hari tidak tersedia (Gold hanya menyimpan observasi hingga ~24 jam ke depan).
- Tabel Gold yang dipakai: `dashboard_air_quality_weather`, `dashboard_fire_hotspots`, `dashboard_volcano_status`, `analytics_daily_national_kpi`, `analytics_province_risk_scorecard`, `analytics_volcano_summary`, `analytics_spatial_hotspot_grid`, `ml_karhutla_features`.
- Dashboard `/api/dashboard` membaca parquet Gold langsung melalui `api/src/shared/dashboard.js`; set `DASHBOARD_SOURCE=synapse` untuk memakai database `tcba_dashboard`. `DASHBOARD_HOTSPOT_DAYS` (default 14) mengatur jendela data hotspot.
- Halaman publik `/risiko` (label navbar **Prediksi**) menampilkan keluaran model ML lewat BFF `/api/ml/*`. Skor model bukan peringatan resmi BMKG/BPBD.
- Data wilayah administratif & basemap peta tetap referensi lokal/pihak ketiga, bukan dataset Gold.

### Menjalankan API lokal

```bash
cd api
npm install
copy local.settings.example.json local.settings.json   # isi GOLD_CONTAINER_SAS_URL (SAS read-only container gold)
npm run verify:gold
func start
```

Frontend cukup `npm run dev`; Vite mem-proxy `/api` ke `http://localhost:7071`.

Untuk halaman Prediksi, isi `ML_API_BASE_URL` di `api/local.settings.json` dan set `VITE_SHOW_MLOPS=true` di `.env.local`.

### Akses API eksternal (token 12 jam)

Web publik tetap memakai `/api/ml/*` tanpa token. Konsumen eksternal yang ingin mengambil data besar harus registrasi:

```bash
curl -X POST "http://localhost:7071/api/ext/register" \
  -H "Content-Type: application/json" \
  -d "{\"name\":\"aplikasi-anda\",\"registrationKey\":\"<ML_REGISTRATION_KEY>\"}"
```

Respons berisi `token` dan `expiresAt` (berlaku 12 jam). Gunakan token untuk:

```bash
curl "http://localhost:7071/api/ext/ml/series?province=Riau&metrics=hotspot_count,frp_max,scar_pixels_30d&start=2026-11-01&end=2026-11-30" \
  -H "Authorization: Bearer <token>"

curl -X POST "http://localhost:7071/api/ext/ml/predict" \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d "{\"data\":[{...34 fitur...}]}"
```

Batas eksternal: series maksimal 90 hari, predict maksimal 100 baris, rate limit 60 request/jam per token. Setelah 12 jam, registrasi ulang. `ML_TOKEN_SECRET` dan `ML_REGISTRATION_KEY` hanya di `api/local.settings.json`/App Settings, bukan di frontend.
