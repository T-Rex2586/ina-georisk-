# Mode Demo & Pre-flight

**Keputusan (7 Des 2026):** demo memakai **manual dispatch**, bukan menunggu
schedule. Schedule tetap aktif (kini 12:00 WIB), tetapi belum terbukti berjalan;
jangan bergantung padanya saat tampil.

Catatan 7 Des: run `schedule` 05:30 tidak muncul. Pipeline dijalankan manual
(run #3, commit `2e91bb5`) dan gagal di ingest karena FIRMS NRT untuk tanggal
berjalan belum tersedia pada 10:13 WIB. Run #4 pada 10:26 WIB melewati ingest,
jadi penyebabnya jam pengambilan data, bukan kode. Jadwal dipindah ke 12:00 WIB.

## Sebelum tampil (10 menit sebelum sesi)

| Cek | Perintah / cara | Nilai yang diharapkan |
|---|---|---|
| API hidup | buka `/api/risk/latest` | HTTP 200 |
| Jumlah provinsi | lihat `count` | 38 |
| Tanggal data | lihat `valid_date` | hari run terakhir (2026-12-07 atau lebih baru) |
| Model aktif | lihat `model_version` | `lgbm-province-lean-20261206T054620Z` |
| Latency | panggil 2–3× | < 1 detik setelah panggilan pertama |

Panggilan pertama bisa 1–2 detik (cold start). Lakukan 3× sebelum audiens masuk.

## Urutan demo yang disarankan (5 menit)

1. **Dashboard** — tunjukkan peta risiko dan 5 provinsi teratas.
2. **API** — tunjukkan respons `202`/`200` dan `model_version`.
3. **Azure ML → Jobs** — tunjukkan run pipeline hijau dan job `georisk-features-*`.
4. **Azure ML → Jobs → `georisk-retrain-backtest`** — tiga fold retraining.
5. **Gate** — jelaskan kenapa retrain hari ini dilewati (label belum ada).

## Plan B

| Situasi | Tindakan |
|---|---|
| Endpoint lambat/dingin | panggil ulang; sampaikan latency setelah warm |
| Pipeline demo gagal | tunjukkan run #3 yang sudah hijau + screenshot |
| Azure ML tidak bisa dibuka | pakai screenshot dan tabel 3 fold |
| Internet bermasalah | jalankan dashboard fallback + tabel dari `artifacts/retrain_backtest/summary.csv` |

## Known issue untuk laporan (3 baris)

> Pemicu terjadwal belum terbukti pada 7 Des 2026: tidak ada run `schedule`
> yang muncul. Uji manual menunjukkan ingest gagal bila dijalankan 05:30 WIB
> karena FIRMS NRT tanggal berjalan baru tersedia sekitar 10:00 WIB; jadwal
> dipindah ke 12:00 WIB. Pipeline berjalan benar setelah itu, tetapi keandalan
> pemicu terjadwal masih perlu diverifikasi dan, bila perlu, ditambah pemicu
> cadangan di luar GitHub Actions.

## Insiden 7 Des 2026 (catatan untuk laporan)

| Run | Gejala | Penyebab | Perbaikan |
|---|---|---|---|
| #3 manual 10:10 | gagal di `Ingest external data to Bronze` | FIRMS NRT untuk tanggal berjalan belum terbit pukul 10:13 WIB | jadwal dipindah ke 12:00 WIB |
| #4 manual 10:26 | gagal di `Load feature manifest` | assertion OIDC kedaluwarsa (AADSTS700024) setelah job fitur ~12 menit | login Azure di-refresh sebelum manifest dan retrain |
| #5 schedule | terpicu 10:40 WIB, bukan 05:30 | penjadwal GitHub terlambat ~5 jam | dipantau; jangan bergantung pada schedule saat demo |

## Aturan selama presentasi

- Tidak retrain di data yang sama.
- Tidak mengubah fitur, hyperparameter, atau threshold.
- Tidak menghapus model/versi lama.
