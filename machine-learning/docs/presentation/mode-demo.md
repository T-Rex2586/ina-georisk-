# Mode Demo & Pre-flight

**Keputusan (7 Des 2026):** demo memakai **manual dispatch** sebagai pemicu utama
saat tampil, karena paling bisa dikendalikan. Mulai 7 Des ada **pemicu cadangan
otomatis** dan **warm-up** agar tidak bergantung pada cron GitHub:

| Komponen | Jadwal | Fungsi |
|---|---|---|
| GitHub Actions `ml-pipeline.yml` | cron 12:00 WIB | pemicu utama |
| Logic App `georisk-fallback` | 12:10 WIB | memicu run bila belum ada run hari itu |
| Logic App `georisk-warmup` | tiap 10 menit | GET `/api/risk/latest` agar tidak cold start |

Catatan 7 Des: run `schedule` 05:30 tidak muncul. Pipeline dijalankan manual
(run #3, commit `2e91bb5`) dan gagal di ingest karena FIRMS NRT untuk tanggal
berjalan belum tersedia pada 10:13 WIB. Run #4 pada 10:26 WIB melewati ingest,
jadi penyebabnya jam pengambilan data, bukan kode. Jadwal dipindah ke 12:00 WIB.
Cron 12:00 WIB juga tidak muncul sampai 18:00, sehingga pemicu cadangan dibuat.

## Sebelum tampil (10 menit sebelum sesi)

| Cek | Perintah / cara | Nilai yang diharapkan |
|---|---|---|
| API hidup | buka `/api/risk/latest` | HTTP 200 |
| Jumlah provinsi | lihat `count` | 38 |
| Tanggal data | lihat `valid_date` | hari run terakhir (2026-12-07 atau lebih baru) |
| Model aktif | lihat `model_version` | `lgbm-province-lean-20261206T054620Z` |
| Latency | panggil 2–3× | < 1 detik setelah panggilan pertama |

Warm-up otomatis berjalan tiap 10 menit; tetap lakukan 3× sebelum audiens masuk.
Jika Function App baru bangun, panggilan pertama bisa 10–15 detik.

## Urutan demo yang disarankan (5 menit)

1. **Dashboard** — tunjukkan peta risiko dan 5 provinsi teratas.
2. **API** — tunjukkan respons `202`/`200` dan `model_version`.
3. **Azure ML → Jobs** — tunjukkan run pipeline hijau dan job `georisk-features-*`.
4. **Azure ML → Jobs → `georisk-retrain-backtest`** — tiga fold retraining.
5. **Gate** — jelaskan kenapa retrain hari ini dilewati (label belum ada).

## Plan B

| Situasi | Tindakan |
|---|---|
| Endpoint lambat/dingin | panggil ulang; warm-up otomatis sudah berjalan tiap 10 menit |
| Pipeline demo gagal | tunjukkan run #7 yang sudah hijau + screenshot |
| Azure ML tidak bisa dibuka | pakai screenshot dan tabel 3 fold |
| Internet bermasalah | jalankan dashboard fallback + tabel dari `artifacts/retrain_backtest/summary.csv` |

## Known issue untuk laporan (3 baris)

> Cron GitHub tidak tepat waktu: jadwal 12:00 WIB 7 Des tidak muncul, dan
> jadwal 22:30 UTC 6 Des baru muncul sekitar 5 jam kemudian. Karena itu
> ditambahkan pemicu cadangan Logic App `georisk-fallback` (12:10 WIB) dengan
> penjaga agar tidak membuat run ganda, serta warm-up `georisk-warmup` setiap
> 10 menit. Pipeline sendiri terbukti berjalan benar (run #7, 16m32s, hijau).

## Insiden 7 Des 2026 (catatan untuk laporan)

| Run | Gejala | Penyebab | Perbaikan |
|---|---|---|---|
| #3 manual 10:10 | gagal di `Ingest external data to Bronze` | FIRMS NRT untuk tanggal berjalan belum terbit pukul 10:13 WIB | jadwal dipindah ke 12:00 WIB |
| #4 manual 10:26 | gagal di `Load feature manifest` | assertion OIDC kedaluwarsa (AADSTS700024) setelah job fitur ~12 menit | login Azure di-refresh sebelum manifest dan retrain |
| #5 schedule | terpicu 10:40 WIB, bukan 05:30 | penjadwal GitHub terlambat ~5 jam | dipantau; jangan bergantung pada schedule saat demo |

## Bukti pemicu cadangan & warm-up (7 Des 2026)

| Uji | Waktu | Hasil |
|---|---|---|
| Guard fallback | 18:30 WIB | `Dispatch_pipeline` = **Skipped**, `Lewati_karena_sudah_ada` = Succeeded (run #7 sudah ada) |
| Dispatch fallback | 18:31 WIB | `Dispatch_pipeline` = **Succeeded** (`NoContent`) → run #8 muncul |
| Warm-up | 18:27 WIB | `Ping_endpoint` = Succeeded (HTTP 200) |

Keduanya Logic App Consumption di `rg-georisk` (Indonesia Central):
`georisk-fallback` dan `georisk-warmup`.

Fallback hanya memicu bila **belum ada run pada hari itu**. Bila cron datang
terlambat setelah fallback, bisa terjadi dua run; `concurrency` membuatnya
berurutan, bukan bersamaan.

Catatan keamanan: token GitHub disimpan sebagai parameter `SecureString` di
`georisk-fallback`. Rotasi token setelah presentasi.

## Aturan selama presentasi

- Tidak retrain di data yang sama.
- Tidak mengubah fitur, hyperparameter, atau threshold.
- Tidak menghapus model/versi lama.
