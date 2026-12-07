# Slide — Arsitektur & Freshness Gate

**Judul:** Dari data harian ke prediksi, dengan pengaman sebelum retrain
**Satu kalimat:** Data dan fitur diperbarui otomatis setiap hari; model hanya
dilatih ulang kalau datanya benar-benar baru dan lolos pemeriksaan.

## Diagram untuk slide

```mermaid
flowchart LR
    A[Bronze<br/>FIRMS · cuaca · AQ] --> B[Silver / Gold<br/>Synapse]
    B --> C[Gold v2 + fitur<br/>Azure ML job]
    C --> D[Feature manifest<br/>+ validasi]
    D --> E{Freshness gate}
    E -- gagal --> F[Skip retrain<br/>+ warning]
    E -- lolos --> G[Data asset<br/>versi eksplisit]
    G --> H[Retrain + kalibrasi<br/>Azure ML]
    H --> I{Gate promosi}
    I -- tolak --> J[candidate.json]
    I -- lolos --> K[champion.json<br/>current.json]
    K --> L[Function App<br/>/api/risk/latest]
    C --> L
```

## Aturan gate (satu tabel kecil)

| Pemeriksaan | Aturan | Alasan |
|---|---|---|
| `new_labels` | tanggal label lengkap harus lebih baru dari champion | tidak retrain tanpa label baru |
| `latest_date` | tidak boleh mundur dari state | mencegah data lebih lama menimpa |
| `rows` | minimal 90% baris champion | mencegah data terpotong |
| `feature_count` | sama dengan champion | fitur terkunci |
| `config_sha256` | sama dengan champion | konfigurasi tidak berubah diam-diam |
| `sha256` data | berbeda dari champion | retrain di data sama tidak berguna |

## Catatan pembicara (30 detik)

1. "Setiap hari pipeline memperbarui data dan fitur, lalu memeriksa kelayakan
   retrain."
2. "Kalau belum ada label baru, retrain dilewati dan dicatat sebagai warning —
   bukan kegagalan. Ini yang terjadi hari ini: label terakhir 21 September."
3. "Kalau lolos, model baru masih harus mengalahkan champion secara non-inferior,
   dan data harus berbeda. Setelah itu pointer diganti; API ikut otomatis tanpa
   deploy ulang."
