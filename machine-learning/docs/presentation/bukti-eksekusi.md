# Bukti Eksekusi Pipeline — 7 Des 2026

Satu halaman untuk ditunjukkan saat presentasi: semua angka di bawah berasal
dari eksekusi nyata, bukan contoh.

| Item | Nilai |
|---|---|
| Commit | `7cb25cd` (`main`) |
| Run utama | #7 · 7 Des 2026 18:08–18:25 WIB |
| Durasi | 16 menit 32 detik |
| Hasil | **Success** |
| Link | https://github.com/T-Rex2586/ina-georisk-/actions/runs/47807105651 |

## 1. Run hijau

![Run #7 hijau](screenshots/run-7-hijau.jpg)

Semua langkah berjalan. `Publish feature data asset` dan `Retrain` **skipped**
karena gate menolak — itu perilaku yang benar, bukan kegagalan.

Satu-satunya warning fungsional:

```
Gate kesegaran gagal: new_labels. Retrain dilewati.
```

Warning kedua hanya deprecation Node.js 20 dari GitHub, bukan bagian pipeline.

## 2. Gate kesegaran: 15 pemeriksaan

| Pemeriksaan | Hasil |
|---|---|
| `validation_passed` | ✅ |
| `rows_positive` | ✅ |
| `label_complete_rate` | ✅ |
| `latest_date` | ✅ |
| `requested_end_reached` | ✅ |
| `weather_fresh` | ✅ |
| `air_quality_fresh` | ✅ |
| `firms_fresh` | ✅ |
| `scar_available` | ✅ |
| `new_features` | ✅ |
| `row_count_stable` | ✅ |
| `new_hash` | ✅ |
| `new_labels` | ❌ label terakhir 2026-09-21 |
| `feature_schema_stable` | ✅ |
| `feature_config_stable` | ✅ |

```json
{ "passed": false, "reasons": ["new_labels"] }
```

Artinya: data baru valid dan layak dipakai, tetapi belum ada label MCD64A1
baru, sehingga model tidak dilatih ulang. Data fitur tetap diperbarui untuk
serving; model dan champion tidak berubah.

## 3. Manifest data

Sumber: `gold_v2/latest.json` (Azure Blob `georisk-ml`).

| Field | Nilai |
|---|---|
| `version` | `20261207T1139Z-47810933828` |
| `latest_date` | 2026-12-07 |
| `latest_label_complete_date` | 2026-09-21 |
| `rows` | 54.606 |
| `feature_count` | 35 |
| `sha256` | `45cc602c…b170b0` |
| `config_sha256` | `ae2fea8e…061dfd76` |

Run #7 menghasilkan versi `20261207T1122Z-47807105651`; run #8 (uji pemicu
cadangan) menghasilkan versi di atas. **sha256 keduanya sama** karena input
harian identik — bukti pipeline deterministik.

## 4. API dan dashboard

![Dashboard risiko 7 Des 2026](screenshots/risiko-2026-12-07.jpg)

Respons `GET /api/risk/latest`:

| Field | Nilai |
|---|---|
| `valid_date` | 2026-12-07 |
| `count` | 38 |
| `model_version` | `lgbm-province-lean-20261206T054620Z` |

Dashboard: **38 dari 38 provinsi**, snapshot 07 Des 2026, model PR-AUC 0,908 ·
ROC-AUC 0,947 · Brier 0,085.

Latency terukur: **14,2 detik** pada panggilan pertama setelah idle (sebelum
warm-up). Setelah warm-up berjalan: **1,07 detik**, lalu **0,16–0,17 detik**
pada panggilan berikutnya.

## 5. Bukti retraining (3 fold)

| Fold | Latih s.d. | Uji (out-of-time) | PR-AUC | Lift | Top-10 recall |
|---|---|---|---|---|---|
| 1 | 2023-12-31 | 2024 H2 | 0,5644 | 5,63× | 0,9043 |
| 2 | 2025-06-30 | 2026 Q1 | 0,6618 | 19,35× | 0,9658 |
| 3 | 2025-12-31 | 2026 H2 | 0,9079 | 2,55× | 0,5807 |

Job: `musing_truck_n5m884g254`, `strong_kettle_161mtkjq4z`,
`zen_answer_9l5c9jsz7n` (experiment `georisk-retrain-backtest`).
Sumber: `artifacts/retrain_backtest/summary.csv`.

## 6. Pemicu cadangan dan warm-up

| Uji | Waktu | Hasil |
|---|---|---|
| Guard fallback | 18:30 WIB | dispatch **Skipped** karena run #7 sudah ada |
| Dispatch fallback | 18:31 WIB | dispatch **Succeeded** → run #8 dibuat dan **hijau** (gate `new_labels`) |
| Warm-up | 18:27 WIB | GET `/api/risk/latest` **Succeeded** (HTTP 200) |

Logic App: `georisk-fallback` (12:10 WIB) dan `georisk-warmup` (tiap 10 menit),
keduanya di `rg-georisk`.

## 7. Cara mereproduksi

```powershell
# 1. Jalankan pipeline (butuh izin Actions)
#    GitHub → Actions → GeoRisk Daily Pipeline → Run workflow (main)

# 2. Cek API
curl.exe -s https://georisk-province-func.azurewebsites.net/api/risk/latest

# 3. Cek manifest
az storage blob download --account-name georisk --container-name georisk-ml `
  --name gold_v2/latest.json --file latest.json --auth-mode login

# 4. Cek riwayat Logic App
az rest --method get --url "https://management.azure.com/subscriptions/<sub>/resourceGroups/rg-georisk/providers/Microsoft.Logic/workflows/georisk-fallback/runs?api-version=2019-05-01"
```

## 8. Catatan jujur untuk dosen

- Cron GitHub tidak tepat waktu: jadwal 12:00 WIB 7 Des tidak muncul, dan
  jadwal sebelumnya terlambat sekitar 5 jam. Karena itu ada pemicu cadangan.
- Cabang retrain → promote belum pernah dijalankan di jalur 6B karena selalu
  terblokir `new_labels`. Bukti mesin retrain ada di 3 fold dan smoke retrain.
- Cold start Function App ±14 detik; warm-up dan panggilan awal sebelum sesi
  mengurangi dampaknya.

## Skrip demo 3 menit

1. Buka run #7 → tunjukkan **Success** dan annotation `new_labels`.
2. Buka JSON gate → tunjukkan 15 cek, hanya `new_labels` merah.
3. Buka dashboard → 38 provinsi, model dan tanggal.
4. Panggil API → `valid_date`, `count`, `model_version`.
5. Buka experiment `georisk-retrain-backtest` → tiga fold.
