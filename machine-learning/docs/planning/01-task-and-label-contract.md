# 01 — Definisi Task dan Kontrak Label D–D+2

**Status:** LOCKED
**Tanggal:** 2026-12-04
**Berlaku untuk:** label training, evaluasi, dan serving.

---

## 1. Task

### 1.1 Target utama

> **`label_d0_d2 = 1`** bila ada minimal satu hotspot **kuat atau sedang** di provinsi pada hari **D, D+1, atau D+2**.

Ini adalah model **nowcast + forecast 3 hari**, bukan early warning murni, karena hari D ikut dihitung.

### 1.2 Target pembanding

| Target | Definisi | Peran |
|---|---|---|
| `label_d1_d3` | Hotspot kuat/sedang pada D+1..D+3 | Early warning murni |
| `label_same_day` | Hotspot kuat/sedang pada D | Nowcast |
| `label_d3_strict` | Hotspot kuat/sedang pada D+1..D+3, fitur sampai D-1 | Pembanding leakage |

### 1.3 Grain

- `province × date`.
- 38 provinsi, 2023-01-01 .. 2026-09-30 (menyesuaikan ketersediaan MCD64A1).
- Satu baris = satu provinsi pada satu tanggal.

---

## 2. Kontrak label hotspot ↔ scar

### 2.1 Tier

Setiap hotspot FIRMS dicocokkan ke piksel MCD64A1 yang memuat lokasi hotspot.

| Tier | Gap scar ke tanggal hotspot | Label |
|---|---|---|
| **Kuat** | 0–3 hari | 1 |
| **Sedang** | 4–7 hari | 1 |
| **Lemah** | 8–14 hari | 0 |
| **Kandidat** | >14 hari atau tidak ada match | 0 |
| **Incomplete** | coverage scar tidak lengkap | NULL |

### 2.2 Aturan matching

1. Tentukan piksel MCD64A1 dari lat/lon hotspot (exact pixel, tanpa buffer).
2. Baca `burn_date`, `QA`, `uncertainty`, `first_day`, `last_day`.
3. Cari scar pada piksel yang sama dalam window `D-7 .. D+7`.
4. Hitung `gap_days = |burn_date - D|`.
5. Pilih scar dengan gap terkecil; tie-break deterministik:
   - `abs(gap_days)` ascending,
   - `burn_date` ascending,
   - `burn_scar_key` ascending.
6. Assign tier sesuai tabel.
7. Cek coverage tile-month untuk `D-7 .. D+7`.
   - Tidak lengkap → `label_status='incomplete'`, `label=NULL`.

### 2.3 Aturan QA dan coverage

| Status | Kondisi | Boleh positif? | Boleh negatif? |
|---|---|---|---|
| `burned_valid` | Burn Date 1–366; QA valid; tanggal dalam bulan | Ya, jika gap ≤7 | Tidak |
| `unburned_valid` | Burn Date 0; QA valid; first/last day mencakup window | Tidak | Ya |
| `burned_outside_window` | Burn valid; gap >7 | Tidak | Ya |
| `missing` | Burn Date -1 / QA tidak valid | Tidak | Tidak |
| `water` | Burn Date -2 | Tidak | Tidak |
| `qa_insufficient` | QA menunjukkan data tidak cukup | Tidak | Tidak |
| `observation_insufficient` | first/last day tidak mencakup window | Tidak | Tidak |

Prinsip: **incomplete lebih penting daripada memaksakan 0/1**. Baris incomplete tidak masuk training.

---

## 3. Agregasi provinsi

### 3.1 Assign hotspot ke provinsi

- Gunakan polygon 38 provinsi terbaru.
- Point-in-polygon; tanpa buffer.
- Hotspot di luar polygon (laut/perbatasan) dibuang atau ditandai `out_of_province`.

### 3.2 `province_daily`

Untuk setiap provinsi dan tanggal:

- Hitung `hotspot_count`, `hotspot_kuat`, `hotspot_sedang`, `hotspot_lemah`, `hotspot_kandidat`.
- Hitung `n_confirmed = kuat + sedang`.
- Hitung FRP/brightness/confidence agregat.
- Tentukan `label_same_day`, `label_d0_d2`, `label_d1_d3`.
- Tentukan `label_status`:
  - `positive` jika label=1.
  - `negative` jika label=0 dan coverage lengkap.
  - `incomplete` jika coverage tidak lengkap di salah satu hari jendela.

### 3.3 Label D–D+2

```text
label_d0_d2(t) =
  1 jika n_confirmed(t) + n_confirmed(t+1) + n_confirmed(t+2) > 0
  0 jika semua n_confirmed = 0 dan coverage(t..t+2) lengkap
  NULL jika coverage(t..t+2) tidak lengkap
```

### 3.4 Label D+1..D+3

Sama, tetapi jendela `t+1..t+3`.

---

## 4. Leakage guard

### 4.1 Fitur yang dilarang untuk `label_d0_d2`

Jangan pakai pada hari D:

- `hotspot_kuat`, `hotspot_sedang`, `n_confirmed`
- `label_*`, `label_status`
- `tier`, `burn_date`, `gap_days`
- `audit_*`

### 4.2 Dua varian fitur

| Varian | Cutoff data | Sifat |
|---|---|---|
| `F_now` | sampai akhir D | Nowcast + forecast |
| `F_early` | sampai akhir D-1 | Forecast murni |

Model utama: `F_now` untuk dashboard operasional.
Model pembanding: `F_early` untuk klaim prediksi murni.

### 4.3 Ablation wajib

- `F_now` vs `F_early`.
- Dengan/tanpa `hotspot_count` hari D.
- Dengan/tanpa `province`.
- Dengan/tanpa scar.

---

## 5. Ekspektasi distribusi

- Positive rate D–D+2 lebih tinggi dari same-day (jendela 3 hari).
- Laporkan per tahun, bulan, provinsi.
- 2023 (El Niño) dan 2026 (musim kering) cenderung tinggi; 2024–2025 rendah.
- Jika positive rate >50%, periksa kembali definisi label/tier.

---

## 6. Contoh

Seorang hotspot muncul di Kalimantan Tengah pada 2026-08-10. MCD64A1 menunjukkan scar pada 2026-08-12 (gap 2 hari) → tier **kuat** → `n_confirmed=1` pada 2026-08-10.

Untuk provinsi dan tanggal 2026-08-09:
- Jendela D..D+2 = 09, 10, 11.
- Ada kuat pada 10 → `label_d0_d2=1`.

Untuk 2026-08-07:
- Jendela = 07, 08, 09.
- Tidak ada kuat/sedang → `label_d0_d2=0` jika coverage lengkap.

---

## 7. Keputusan yang masih terbuka

| Hal | Default sementara |
|---|---|
| Exact pixel vs toleransi 1 piksel | Exact pixel |
| Confidence FIRMS minimum | 50 (uji 80) |
| Apakah `hotspot_count` hari D dipakai di model utama | Ya, dengan ablation tanpa fitur itu |
| Threshold label kuat vs kuat+sedang | Kuat+sedang (utama), kuat saja (ablation) |
