# Handoff Frontend — GeoRisk Dashboard

Untuk: **Dhea & Aulia** (frontend)
Dari: tim ML/backend
Tanggal: 2026-12-01

Dokumen ini menjelaskan apa yang sudah selesai di sisi backend, cara mengakses API,
dan apa yang perlu dibuat di dashboard.

---

## 1. Apa yang sudah jadi

| Bagian | Status |
|---|---|
| Data historis 2023–2026, 38 provinsi | selesai |
| Model LightGBM (prediksi risiko besok) | selesai, PR-AUC 0,635 |
| Model tersimpan di Azure Blob | selesai |
| Function App sebagai API | **live** |
| CORS untuk React lokal | aktif |

Model memprediksi: **besok, apakah provinsi ini akan punya hotspot dalam radius 50 km.**

---

## 2. Alamat API

```
https://georisk-platform-func-buawepejc2cqaehj.eastasia-01.azurewebsites.net
```

Semua endpoint baca (GET) **tidak butuh key**. Jangan menyimpan key apa pun di frontend.

---

## 3. Endpoint yang tersedia

| Method | Path | Kegunaan |
|---|---|---|
| GET | `/api/health` | cek API hidup |
| GET | `/api/provinces` | daftar 38 provinsi + koordinat |
| GET | `/api/risk/latest` | risiko semua provinsi, tanggal terbaru |
| GET | `/api/risk/latest?province=Riau` | satu provinsi |
| GET | `/api/risk/history?province=Riau&start=2026-11-01&end=2026-11-30` | tren risiko harian |
| GET | `/api/series?province=Riau&metrics=pm2_5_mean,us_aqi_max&start=...&end=...` | data grafik |

### Contoh respons

**`GET /api/provinces`**

```json
[{"province": "Aceh", "latitude": 5.6, "longitude": 95.3},
 {"province": "Bali", "latitude": -8.6, "longitude": 115.2}]
```

**`GET /api/risk/latest`**

```json
{
  "as_of": "2026-11-30",
  "threshold": 0.2362,
  "count": 38,
  "items": [
    {"province": "Papua Selatan", "latitude": -8.5, "longitude": 140.4,
     "date": "2026-11-30", "risk_probability": 0.6109, "risk_flag": 1},
    {"province": "Bali", "latitude": -8.6, "longitude": 115.2,
     "date": "2026-11-30", "risk_probability": 0.0117, "risk_flag": 0}
  ]
}
```

**`GET /api/risk/history`**

```json
{"province": "Riau",
 "points": [
   {"date": "2026-11-29", "risk_probability": 0.0751,
    "risk_flag": 0, "actual_next_day": 0},
   {"date": "2026-11-30", "risk_probability": 0.1046,
    "risk_flag": 0, "actual_next_day": null}
 ]}
```

**`GET /api/series`**

```json
{"province": "Riau",
 "metrics": ["pm2_5_mean", "us_aqi_max"],
 "points": [{"date": "2026-11-30", "pm2_5_mean": 6.5, "us_aqi_max": 55}]}
```

---

## 4. Cara memakai di React

```jsx
const BASE = "https://georisk-platform-func-buawepejc2cqaehj.eastasia-01.azurewebsites.net";

// daftar provinsi untuk dropdown/peta
const provinces = await fetch(`${BASE}/api/provinces`).then((r) => r.json());

// risiko terbaru semua provinsi
const latest = await fetch(`${BASE}/api/risk/latest`).then((r) => r.json());
// latest.items -> array 38 provinsi

// tren satu provinsi
const history = await fetch(
  `${BASE}/api/risk/history?province=Riau&start=2026-11-01&end=2026-11-30`
).then((r) => r.json());

// data grafik
const series = await fetch(
  `${BASE}/api/series?province=Riau&metrics=pm2_5_mean,us_aqi_max&start=2026-11-01&end=2026-11-30`
).then((r) => r.json());
```

Contoh komponen:

```jsx
function RiskTable() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`${BASE}/api/risk/latest`)
      .then((r) => r.json())
      .then((d) => setItems(d.items))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p>Memuat prediksi…</p>;
  return (
    <table>
      <thead><tr><th>Provinsi</th><th>Peluang</th><th>Status</th></tr></thead>
      <tbody>
        {items.map((x) => (
          <tr key={x.province}>
            <td>{x.province}</td>
            <td>{(x.risk_probability * 100).toFixed(1)}%</td>
            <td>{x.risk_flag ? "Waspada" : "Aman"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
```

---

## 5. Aturan data yang wajib dipahami

| Hal | Nilai |
|---|---|
| Nama provinsi | harus persis dari `/api/provinces` (`DKI Jakarta`, `DI Yogyakarta`) |
| `risk_probability` | 0–1, peluang besok ada hotspot ≤50 km |
| `risk_flag` | 1 jika probabilitas ≥ 0,2362 |
| `as_of` | tanggal data terakhir (saat ini 2026-11-30) |
| Prediksi | untuk **besok** (D+1), bukan hari itu |
| `actual_next_day` | kejadian nyata besok; `null` untuk hari terakhir |
| Rentang data | 2023-01-01 .. 2026-11-30 |

---

## 6. CORS

Origin yang sudah diizinkan:

```
http://localhost:3000
http://localhost:5173
```

Kalau React jalan di port lain (mis. 5174) atau nanti di Vercel/Netlify, **minta
backend menambahkan origin tersebut**. Tanpa itu browser akan memblokir request.

---

## 7. Catatan performa

- Request pertama setelah idle bisa **4–7 detik** (instance dingin).
- Request berikutnya cepat (<0,5 detik).
- Tampilkan loading state; jangan anggap error kalau lama sedikit.

---

## 8. Yang sebaiknya dibuat di dashboard

| Komponen | Endpoint |
|---|---|
| Peta choropleth risiko | `/api/risk/latest` + `/api/provinces` |
| Tabel ranking risiko | `/api/risk/latest` (urut probabilitas) |
| Grafik tren satu provinsi | `/api/risk/history` |
| Grafik AQI/PM2.5/hotspot | `/api/series` |
| Kartu ringkasan | hitung dari `/api/risk/latest` (jumlah flag=1, rata-rata probabilitas) |

---

## 9. Yang tidak boleh dilakukan

- Jangan memanggil `POST /api/predict` dari frontend (butuh function key).
- Jangan menaruh key/secret di kode React.
- Jangan mengubah nama field; kontrak JSON sudah tetap.
- Jangan menganggap `province` bisa disingkat.

---

## 10. Checklist untuk Dhea & Aulia

- [ ] Jalankan React di `localhost:3000` atau `5173` (CORS sudah aktif).
- [ ] Coba `fetch('/api/health')` dan pastikan 200.
- [ ] Ambil `/api/provinces`, tampilkan dropdown.
- [ ] Ambil `/api/risk/latest`, tampilkan tabel/peta.
- [ ] Ambil `/api/risk/history` untuk satu provinsi, tampilkan line chart.
- [ ] Ambil `/api/series` untuk AQI/PM2.5, tampilkan grafik.
- [ ] Tambahkan loading state (cold start 4–7 detik).
- [ ] Kabari backend kalau butuh origin CORS baru atau endpoint tambahan.

---

## 11. Uji cepat dari terminal

```bash
BASE="https://georisk-platform-func-buawepejc2cqaehj.eastasia-01.azurewebsites.net"
curl -s "$BASE/api/health"
curl -s "$BASE/api/risk/latest?province=Riau"
```

Kalau dua perintah itu mengembalikan JSON, backend siap dipakai.
