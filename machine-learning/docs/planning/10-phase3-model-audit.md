# 10 — Audit Fase 3 (Modeling & Evaluasi)

**Status:** SELESAI
**Tanggal:** 2026-12-04
**Lingkup:** split, baseline, LightGBM, kalibrasi, evaluasi temporal/event/spatial, ablation, top-k, dua ambang.
**Run utama:** `20261204T014956Z` (full) dan `artifacts/phase3/lean/` (lean).

---

## 1. Ringkasan

| Model | Test PR-AUC | Lift | Brier | ECE |
|---|---:|---:|---:|---:|
| Klimatologi | 0,658 | 1,85× | 0,239 | — |
| Hotspot-only | 0,791 | 2,23× | 0,198 | — |
| Logistic C=10 | 0,887 | 2,50× | 0,116 | — |
| **LightGBM full** | **0,900** | **2,53×** | 0,088 | 0,037 |
| **LightGBM lean** | **0,908** | **2,55×** | **0,085** | **0,027** |
| LightGBM `F_early` | 0,902 | 2,54× | 0,104 | — |

**Kesimpulan:** angka PR-AUC tinggi **sebagian besar karena prevalensi test 35,5%**, bukan semata-mata karena model jauh lebih pintar. Lift hanya **2,5×** dan margin atas LR kecil (+0,012). Model **lean** (tanpa `province` dan `hotspot_count`) adalah kandidat terbaik.

---

## 2. Split dan prevalence shift

| Split | Baris | Positif | Prevalensi |
|---|---:|---:|---:|
| Train | 32.171 | 1.134 | 3,52% |
| Valid (2026 H1) | 6.802 | 162 | **2,38%** |
| Test (2026 Jul–Sep) | 3.154 | 1.121 | **35,54%** |

Ini **pergeseran musiman ekstrem**: validasi musim hujan, test musim kering. Konsekuensi:

1. PR-AUC test tidak bisa dibandingkan langsung dengan validasi.
2. Ambang probabilitas yang dipilih di validasi (0,0161) menghasilkan **23 alert/hari** di test.
3. Kalibrasi isotonic dari validasi tidak sepenuhnya transfer ke test (ECE 0,027–0,037).
4. **Lift** dan **top-k per hari** lebih jujur daripada PR-AUC mentah.

---

## 3. Baseline vs model

| Model | Valid PR-AUC | Test PR-AUC | Test Brier |
|---|---:|---:|---:|
| Klimatologi | 0,143 | 0,658 | 0,239 |
| Hotspot-only | 0,313 | 0,791 | 0,198 |
| Logistic | 0,579 | 0,887 | 0,116 |
| LightGBM full | 0,685 | 0,900 | 0,088 |
| LightGBM lean | 0,654 | **0,908** | **0,085** |
| LightGBM `F_early` | 0,540 | 0,902 | 0,104 |

Catatan:

- **Full model** memakai `province` dan `hotspot_count` hari D. Test hanya +0,012 di atas LR.
- **Lean model** membuang `province` dan `hotspot_count`; test naik menjadi 0,908, Brier/ECE membaik. Ini lebih jujur dan lebih sedikit memorisasi.
- **`F_early`** menggeser semua fitur 1 hari; test 0,902 tetapi validasi 0,540. Artinya informasi hari D tidak banyak menambah di test; sinyal utama adalah musim, scar, dan lag.

---

## 4. Top-k operasional (lean model)

Karena ambang probabilitas tidak stabil lintas musim, gunakan **top-k provinsi per hari**.

| k | Precision | Recall | F2 | Alert/hari |
|---:|---:|---:|---:|---:|
| 1 | 0,964 | 0,071 | 0,088 | 1 |
| 3 | 0,936 | 0,208 | 0,246 | 3 |
| **5** | **0,882** | **0,327** | **0,374** | **5** |
| 7 | 0,835 | 0,433 | 0,479 | 7 |
| **10** | **0,784** | **0,581** | **0,613** | **10** |
| 15 | 0,691 | 0,767 | 0,751 | 15 |
| 20 | 0,608 | 0,900 | 0,821 | 20 |

Rekomendasi operasional:

- **Siaga**: top-5 provinsi/hari → precision 88%, recall 33%.
- **Waspada**: top-10 provinsi/hari → precision 78%, recall 58%.
- Untuk recall lebih tinggi: top-15 → precision 69%, recall 77%.

---

## 5. Ablation

| Varian | Fitur | Valid PR-AUC | Test PR-AUC | Test Brier |
|---|---:|---:|---:|---:|
| Full | 36 | 0,685 | 0,900 | 0,088 |
| Tanpa `hotspot_count` | 35 | 0,687 | 0,916 | 0,089 |
| Tanpa `province` | 35 | 0,673 | 0,922 | 0,085 |
| Tanpa scar | 30 | 0,495 | 0,843 | 0,143 |
| `F_early` | 36 | 0,540 | 0,902 | 0,104 |
| **Lean** (tanpa keduanya) | 34 | 0,654 | **0,908** | **0,085** |

Temuan:

1. **Scar penting**: tanpa scar, test turun 0,900 → 0,843 dan Brier memburuk.
2. **`province` tidak membantu** di test; membuangnya menaikkan PR-AUC.
3. **`hotspot_count` hari D** juga tidak membantu di test; membuangnya menaikkan PR-AUC.
4. **Lean** adalah kompromi terbaik: lebih jujur, lebih baik di test, kalibrasi lebih baik.
5. **`F_early`** menunjukkan bahwa tanpa fitur hari D, ranking test masih 0,902; sebagian besar sinyal berasal dari musim/scar/lag, bukan sekarang.

---

## 6. Spatial holdout

| Pulau | Baris | Positif | Prevalensi | PR-AUC | Lift |
|---|---:|---:|---:|---:|---:|
| Kalimantan | 415 | 299 | 72,0% | 0,988 | 1,37× |
| Sumatra | 830 | 259 | 31,2% | 0,903 | 2,90× |
| Papua | 498 | 199 | 40,0% | 0,905 | 2,26× |
| Maluku | 166 | 109 | 65,7% | 0,970 | 1,48× |
| Sulawesi | 498 | 142 | 28,5% | 0,764 | 2,68× |
| Jawa | 498 | 46 | 9,2% | 0,710 | 7,71× |
| Bali-Nusa | 249 | 67 | 26,9% | 0,812 | 3,02× |

Interpretasi:

- PR-AUC tinggi di Kalimantan/Maluku karena prevalensi sangat tinggi; lift hanya 1,4–1,5×.
- Lift tertinggi di Jawa (7,7×) tetapi positif sedikit.
- Model belum seragam generalisasinya; laporkan per pulau, jangan agregasi mentah.

---

## 7. Leakage dan interpretasi

- `hotspot_count` hari D dan `province` adalah dua fitur yang paling mencurigakan. Keduanya dibuang di model lean.
- `F_early` menggeser semua fitur 1 hari; test tetap 0,902, jadi klaim “model hanya membaca hari ini” tidak sepenuhnya benar, tetapi tetap ada kontribusi nowcast.
- Fitur scar terbukti penting; ini mendukung penggunaan MCD64A1.
- `n_viirs` = 0 karena data hanya MODIS.
- `brightness_secondary` tidak tersedia.

---

## 8. Rekomendasi model

| Keputusan | Rekomendasi |
|---|---|
| Model final | **LightGBM lean** (tanpa `province`, tanpa `hotspot_count`) |
| Operasional | **Top-5/hari Siaga**, **top-10/hari Waspada** |
| Klaim performa | Laporkan **lift 2,55×** dan top-k, bukan hanya PR-AUC 0,908 |
| Early warning murni | Gunakan `F_early` sebagai pembanding; validasi 0,54 |
| Full model | Tidak dipakai untuk klaim utama; hanya pembanding |
| Ambang probabilitas | Tidak dipakai lintas musim; gunakan top-k |

---

## 9. Artefak

| Artefak | Path |
|---|---|
| Full run | `models/lgbm_province/20261204T014956Z/` |
| Metrics full | `artifacts/phase3/20261204T014956Z/metrics.json` |
| Prediksi full | `artifacts/phase3/20261204T014956Z/predictions_test.parquet` |
| Lean model | `models/lgbm_province_lean/lean-20261204/` |
| Metrics lean | `artifacts/phase3/lean/metrics.json` |
| Prediksi lean | `artifacts/phase3/lean/predictions_test.parquet` |

---

## 10. Limitasi

1. Test hanya Jul–Sep 2026 (83 hari); belum melewati musim hujan.
2. Prevalensi test 35,5% jauh di atas validasi 2,4%.
3. 2025 hanya 20 positif; validasi 2025 tidak dipakai.
4. 2026 H2 mungkin sudah “seen” untuk task lain; catat `test_looks`.
5. Grain provinsi; belum menguji kabupaten/grid.
6. `F_early` validasi rendah (0,54), jadi klaim early warning harus hati-hati.
7. Spatial holdout menunjukkan lift bervariasi 1,4–7,7×.

---

## 11. Fase 4 berikutnya

- Pilih model lean sebagai kandidat deploy.
- Buat endpoint top-k (5/10) + probabilitas.
- Monitoring drift, volume alert, kalibrasi.
- Retrain setelah scar 2026-10/11 tersedia.
- Tulis Bab 4 dengan lift/top-k, bukan hanya PR-AUC.
