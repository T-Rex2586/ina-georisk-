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

- NASA FIRMS: titik panas dan FRP.
- Open-Meteo: kualitas udara, cuaca, dan angin.
- PVMBG: status gunung api.
- Data cadangan selalu diberi label “cadangan”.
- Prediksi risiko belum terhubung.
