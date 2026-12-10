# GeoRisk

Platform pemantauan lingkungan dan risiko kebakaran hutan dan lahan Indonesia.

Dokumen arsitektur: [`docs/arsitektur-sistem.md`](docs/arsitektur-sistem.md) ·
[`arsitektur-sistem.drawio`](docs/assets/bab4/arsitektur-sistem.drawio) ·
[`arsitektur-sistem.png`](docs/assets/bab4/arsitektur-sistem.png) ·
[`mlops-freshness-gate.png`](docs/assets/bab4/mlops-freshness-gate.png).

## Halaman publik

- `/` — Beranda
- `/peta` — Peta
- `/risiko` — Prediksi
- `/tentang` — Tentang
- `/masuk` — Login demo

## Dashboard pemerintah dan RBAC

Dashboard berada di `/dashboard` dan hanya boleh diakses role `pemerintah` atau
`admin`. Halaman publik tetap terbuka tanpa login.

| Role | Akses web | Akses API |
|---|---|---|
| Publik | Beranda, Peta, Prediksi read-only, tanpa akun | `/api/ml/series` maksimal 30 hari |
| `pemerintah` | Dashboard dan data dashboard | `/api/dashboard` |
| `admin` | Area admin + semua akses pemerintah + prediksi manual | `/api/ml/predict` |
| Klien eksternal | Tidak lewat login web | Register API → Bearer token 12 jam → `/api/ext/*` |

### Auth web: login pemerintah/admin

Auth web memakai endpoint custom di bawah `/api/auth/*`, bukan login demo di
browser dan bukan lagi Azure Static Web Apps roles. Mode default adalah
`VITE_AUTH_MODE=custom`.

Halaman publik tidak memerlukan akun. Login hanya disediakan untuk pemerintah
dan admin; tidak ada registrasi mandiri. Akun dibuat lewat seed atau pengelola.

Akun awal:

- `pemerintah` / `georisk2026` — role `pemerintah`, diarahkan ke `/dashboard`
- `admin` / `admin2026` — role `admin` dan `pemerintah`, diarahkan ke `/admin`

Kartu akun demo di `/masuk` tampil otomatis saat mode dev. Di production, kartu
itu tampil hanya jika build memakai `VITE_SHOW_DEMO_LOGIN=true` (di-set pada
workflow deploy). Hapus atau set `false` setelah masa penilaian, lalu ganti
password akun demo.

Endpoint login:

- `POST /api/auth/login`
- `POST /api/auth/logout`
- `GET /api/auth/me`

Password disimpan sebagai hash bcrypt. Sesi disimpan sebagai cookie
`HttpOnly`, `SameSite=Lax`, berlaku 12 jam (`AUTH_SESSION_TTL_SECONDS=43200`).
Endpoint login dibatasi rate limit. API `/api/dashboard` dan `/api/ml/predict`
memeriksa role dari sesi, bukan hanya dari tampilan frontend.

**Lokal**

- User store memakai file `api/.auth-users.json` yang di-gitignore.
- Jalankan `npm run seed:auth` di folder `api` untuk membuat akun awal.
- `AUTH_SEED_USERS=true` juga membuat akun awal saat login pertama.

**Produksi**

Set App Settings berikut:

```text
AUTH_TABLE_CONNECTION_STRING=<connection string storage account>
AUTH_TABLE_NAME=users
AUTH_SESSION_SECRET=<secret acak panjang>
AUTH_SESSION_TTL_SECONDS=43200
AUTH_COOKIE_SECURE=true
AUTH_SEED_USERS=false
```

Buat tabel user dan akun awal dari mesin yang punya akses storage:

```bash
cd api
AUTH_TABLE_CONNECTION_STRING="<connection string>" \
AUTH_SESSION_SECRET="<secret>" \
npm run seed:auth
```

Karena route role Azure Static Web Apps tidak dapat membaca cookie custom,
proteksi halaman dilakukan oleh frontend (`RequireAuth`), sedangkan sumber
kebenaran akses data tetap API. Jangan mengandalkan tombol yang disembunyikan.

Setelah deploy, jalankan smoke test dari root folder `api`:

```bash
BASE_URL=https://icy-sand-091000f00.8.azurestaticapps.net npm run smoke:prod
```

Smoke test memeriksa `/api/dashboard` dan `/api/ml/predict` tanpa login, batas
30 hari series publik, proteksi API eksternal, dan ketersediaan endpoint publik.

> Jangan menaruh secret, registration key, atau function key di variabel `VITE_*`.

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
- **AQI** yang ditampilkan adalah *US AQI* dari Open-Meteo/CAMS, bukan ISPU.
- **ISPU** dihitung sendiri dari konsentrasi PM2.5, PM10, SO2, CO, O3, dan NO2 memakai rumus dan breakpoint Permen LHK No. 14 Tahun 2020. Nilai ISPU adalah sub-indeks tertinggi.
- Konsentrasi polutan berasal dari model Open-Meteo/CAMS yang disimpan di Azure Gold, bukan stasiun pengukuran KLHK/BMKG. Karena itu ISPU di sini adalah hasil perhitungan dari data model, bukan ISPU resmi.
- Jam data AQI/ISPU diambil dari baris terdekat dengan waktu sekarang; panel peta menampilkan waktu data dan sumbernya.
- Filter tanggal peta memakai tanggal WIB. Titik panas mengikuti rentang tanggal; AQI, cuaca, dan angin mengikuti tanggal akhir rentang; gunung api memakai snapshot terbaru.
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

## Integrasi model ML

Kartu skor risiko di `/peta` memanggil langsung endpoint GET dari ML Function App:

- `VITE_ML_API_BASE_URL=https://georisk-province-func.azurewebsites.net`
- `VITE_SHOW_MLOPS=true`

Endpoint GET ML bersifat anonymous dan mengirim CORS `*`. **Jangan** menaruh function key Azure di variabel `VITE_*` karena ikut ter-bundle ke browser. Pemetaan enam provinsi Papua dilakukan berdasarkan nama provinsi di `src/services/riskService.js`.

Untuk lokal, buat `.env.local` dengan dua variabel di atas lalu restart `npm run dev`.

Untuk halaman Prediksi, isi `ML_API_BASE_URL` di `api/local.settings.json` dan set `VITE_SHOW_MLOPS=true` di `.env.local`.

### Akses API eksternal (token 12 jam)

Web publik tetap memakai `/api/ml/*` tanpa token, tetapi `/api/ml/series` dibatasi
maksimal 30 hari. Konsumen eksternal yang ingin mengambil data besar (hingga 90 hari)
harus registrasi:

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

Batas eksternal: series maksimal 90 hari, predict maksimal 100 baris, rate limit 60 request/jam per token. Token berlaku 12 jam (`ML_TOKEN_TTL_SECONDS=43200`); setelah kedaluwarsa, registrasi ulang. `ML_TOKEN_SECRET` dan `ML_REGISTRATION_KEY` hanya di `api/local.settings.json`/App Settings, bukan di frontend.

Ringkasnya: data publik ≤30 hari, data besar >30 hari wajib token 12 jam lewat
`/api/ext/*`, sedangkan dashboard pemerintah memakai login custom dengan role.

## Notifikasi Telegram otomatis

Timer Telegram ada di `api/src/functions/telegramAlerts.js` dan hanya didaftarkan bila `ENABLE_TELEGRAM_TIMER=true`. Di Azure Static Web Apps, managed functions praktis hanya HTTP, jadi timer harus dijalankan di Function App terpisah (atau Function App yang sama dengan seluruh `api/`).

Jadwal default: setiap 3 jam. Digest harian dikirim pukul 07.00 WIB. Notifikasi berisi hotspot, AQI, gunung api level III/IV, dan tier SIAGA/WASPADA dari model ML bila ada. Setiap kelompok peringatan menyertakan satu baris tindakan yang disarankan, diikuti tautan peta dan disclaimer bahwa GeoRisk bukan peringatan resmi BMKG, PVMBG, atau BPBD.

Uji isi pesan tanpa mengirim:

```bash
cd api
npm run test:telegram
```

Environment yang dibutuhkan di Function App notifier:

```text
ENABLE_TELEGRAM_TIMER=true
TELEGRAM_BOT_TOKEN=<token BotFather>
TELEGRAM_CHAT_ID=<chat/grup/channel>
TELEGRAM_DRY_RUN=false
GOLD_CONTAINER_SAS_URL=<SAS read-only container gold>
ML_API_BASE_URL=https://georisk-province-func.azurewebsites.net
APP_BASE_URL=https://icy-sand-091000f00.8.azurestaticapps.net
ALERT_COOLDOWN_HOURS=6
ALERT_HOTSPOT_LOOKBACK_DAYS=30
ALERT_HOTSPOT_MIN=20
ALERT_HOTSPOT_CRITICAL=40
ALERT_FRP_MIN=60
ALERT_AQI_WARNING=150
ALERT_AQI_CRITICAL=200
ALERT_VOLCANO_LEVEL=3
ALERT_DAILY_DIGEST=true
ALERT_DIGEST_HOUR=7
ALERT_STATE_CONTAINER=notifier-state
```

State dedup disimpan sebagai blob JSON di container `notifier-state` pada storage milik Function App. Jangan menaruh token Telegram di kode atau di variabel `VITE_*`.
