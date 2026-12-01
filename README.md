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
