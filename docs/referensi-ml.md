# Referensi Ilmiah untuk Komponen ML — GeoRisk

**Untuk:** Bab 2 (landasan teori), Bab 3 (metodologi), dan Bab 4.3/4.6 (hasil & pembahasan) laporan.
**Fokus:** hanya bagian ML (label, fitur, model, evaluasi, kalibrasi, validasi temporal, retraining, serving), bukan keseluruhan platform cloud.
**Tanggal disusun:** 2026-12-08
**Status:** semua DOI sudah dicek ke halaman penerbit/Crossref saat dokumen ini dibuat. Tetap buka satu kali sebelum final untuk memastikan halaman/volume tidak berubah.

---

## 0. Cara pakai

1. Untuk **precedent implementasi**, pakai Kelompok A. Ini paper yang paling mirip dengan GeoRisk: prediksi kebakaran **harian**, grain **wilayah administratif/grid**, **LightGBM/gradient boosting**, data **meteorologi + hotspot satelit**, split **temporal**, dan evaluasi **PR-AUC + kalibrasi + top-k**.
2. Untuk **definisi metode**, pakai Kelompok B (LightGBM, imbalance, PR-AUC, kalibrasi, rolling origin, leakage).
3. Untuk **sumber data**, pakai Kelompok C (FIRMS, MCD64A1, ERA5, CAMS, Open-Meteo).
4. Untuk **MLOps dan arsitektur**, pakai Kelompok D.
5. Kelompok E dipakai di latar belakang/pembahasan konteks Indonesia.
6. Kelompok F adalah daftar yang **jangan langsung dipakai** tanpa verifikasi.

Aturan aman: satu klaim di laporan minimal didukung **satu paper peer-review** + artefak repo (`metrics.json`, `metadata.json`, log job). Jangan menggantungkan klaim metodologis hanya pada dokumentasi vendor.

---

## 1. Kelompok A — Implementasi paling mirip (prioritas utama)

### A1. Phelps & Woolford (2021) — kalibrasi model probabilitas kebakaran harian

> Phelps, N., & Woolford, D. G. (2021). Comparing calibrated statistical and machine learning methods for wildland fire occurrence prediction: A case study of human-caused fires in Lac La Biche, Alberta, Canada. *International Journal of Wildland Fire, 30*(11), 850–870. https://doi.org/10.1071/WF20139

**Kenapa mirip:** prediksi kemunculan kebakaran **per hari per sel grid (~10 km²)**, data 1996–2016, membandingkan bagged trees, random forest, neural network, logistic regression, dan GAM; semua **dikalibrasi**; evaluasi memakai **AUC-PR**, negative log score, dan validasi temporal/spasial.

**Yang bisa dikutip:**
- Model ML untuk kebakaran sering **overpredict** jika tidak dikalibrasi → dasar kuat untuk memakai **isotonic calibration** dan melaporkan **Brier/ECE**, bukan hanya ROC-AUC.
- PR-AUC lebih tepat daripada ROC-AUC pada kejadian langka.
- Probabilitas harus bisa dibaca sebagai peluang nyata agar berguna untuk keputusan operasional.

**Kredibilitas:** jurnal Q1 di bidangnya (International Journal of Wildland Fire, CSIRO). Sitasi tinggi. **Paling direkomendasikan** untuk Bab 3.6 dan 4.3.

---

### A2. Wang (2026) — LightGBM next-day + kalibrasi + ambang kuantil

> Wang, H. (2026). Next-day forest fire risk classification based on multisource spatiotemporal features and cumulative meteorological effects. In *Second International Conference on Artificial Intelligence and Remote Sensing Applications (AIRSA 2026)* (p. 3). SPIE. https://doi.org/10.1117/12.3117781

**Kenapa mirip (hampir kembar metodologis):**
- **LightGBM** untuk klasifikasi risiko kebakaran **hari berikutnya**.
- Fitur spatiotemporal multi-sumber + **efek meteorologi kumulatif 7 hari** (mirip `precip_3d`, `precip_7d`, `dry_days_7d`).
- Melaporkan **PR-AUC 0,9210 / AUC 0,9553** untuk model 7 hari; model final terkalibrasi **AUC 0,9678 / PR-AUC 0,9500 / F1 0,8816**.
- Memakai **skema risiko 5 level berbasis kuantil harian**: level tertinggi hanya mencakup **5,0% area** tetapi menangkap **78,1% titik api**.

**Yang bisa dikutip:** preseden langsung untuk kombinasi “LightGBM + target D+1 + PR-AUC + kalibrasi + top-k/kuantil” dan argumen bahwa **top-k lebih jujur** daripada akurasi global.

**Catatan:** ini **proceedings konferensi**, sangat baru, belum banyak sitasi. Pakai sebagai pendukung, bukan satu-satunya sumber. Tetap sebut sebagai “studi terbaru” bukan “konsensus”.

---

### A3. Heo et al. (2026) — LightGBM + VIF + Brier + ambang kuantil

> Heo, S., Ahn, S., Lee, Y.-E., Jung, S.-C., & Jang, M. (2026). Bridging climate and socio-environmental vulnerability for wildfire risk assessment using explainable machine learning: Evidence from the 2025 wildfire in Korea. *Forests, 17*(2), 182. https://doi.org/10.3390/f17020182

**Kenapa mirip:**
- **LightGBM** dan CatBoost untuk probabilitas ignisi.
- **VIF** untuk menyaring multikolinearitas (VIF < 5), sejalan dengan VIF < 10 di GeoRisk.
- Evaluasi **Brier score + reliability curve**, bukan hanya AUC.
- Dua ambang: **Youden 0,37** untuk validasi statistik dan **top-30% kuantil** untuk prioritas spasial; **>80% piksel terbakar** jatuh di top 30%.
- PR-AUC dilaporkan (LightGBM 0,78; CatBoost 0,81).

**Yang bisa dikutip:** pembenaran **ambang operasional berbasis kuantil** (top-5/top-10) dan pelaporan **Brier + kurva reliabilitas**. Juga contoh jujur bahwa ambang statistik dan ambang operasional itu **dua hal berbeda**.

**Kredibilitas:** MDPI *Forests* (Q1/Q2 tergantung kategori). Peer-review, open access. Baik untuk Bab 3.5–3.6.

---

### A4. Lee et al. (2025) — panel harian per kabupaten/kota + split temporal

> Lee, C., Choi, E. H., Han, Y., & Lee, Y. (2025). Year-round daily wildfire prediction and key factor analysis using machine learning: A case study of Gangwon State, South Korea. *Scientific Reports, 15*, 29910. https://doi.org/10.1038/s41598-025-15508-5

**Kenapa mirip:**
- Dataset dibentuk sebagai **“(per Si/Gun) × (per tanggal)”** — persis pola **province × day** GeoRisk.
- Latih 2013–2022, uji **2023** (temporal hold-out murni, tanpa shuffle).
- Membandingkan **Logistic Regression, Random Forest, XGBoost, Extra Trees, LightGBM**; LightGBM AUC 0,835.
- Menangani imbalance dengan **SMOTE** dan melaporkan keterbatasan grain administratif.

**Yang bisa dikutip:** preseden **grain administratif harian** dan **split temporal**, serta argumen bahwa model ensemble tidak selalu jauh mengungguli logistic regression (relevan untuk pembahasan “margin LightGBM vs LR kecil” di model v1).

**Kredibilitas:** *Scientific Reports* (Nature Portfolio), open access, peer-review. Kuat.

---

### A5. Ouazri et al. (2026) — ERA5 + FIRMS + ablation + LightGBM

> Ouazri, C., El Mhouti, A., Fahim, M., & El Ayat, N. (2026). Machine learning-based wildfire occurrence prediction using integrated meteorological and fire weather indicators: A case study of northern Morocco. *Ecological Engineering & Environmental Technology, 27*(6), 259–273. https://doi.org/10.12912/27197050/221629

**Kenapa mirip:**
- Data **ERA5 + indeks fire weather + NASA FIRMS**, 2019–2024.
- **Temporal hold-out** (latih 2019–2022, uji 2023–2024).
- Membandingkan **XGBoost vs LightGBM** dan melakukan **ablation per kelompok fitur**.
- Melaporkan **ROC-AUC 0,813 / PR-AUC 0,739** dan SHAP.

**Yang bisa dikutip:** desain **ablation** (kontribusi kelompok fitur cuaca vs spasial) dan pipeline **ERA5/FIRMS**. Cocok untuk Bab 3.5 dan 4.6.

**Catatan:** jurnal lebih baru dan visibilitasnya lebih rendah daripada A1–A4. Pakai sebagai pendukung, bukan tulang punggung.

---

## 2. Kelompok B — Metodologi inti

### B0. Review dan latar belakang

| Sitasi | Dipakai untuk |
|---|---|
| Jain, P., Coogan, S. C. P., Subramanian, S. G., Crowley, M., Taylor, S., & Flannigan, M. D. (2020). A review of machine learning applications in wildfire science and management. *Environmental Reviews, 28*(4), 478–505. https://doi.org/10.1139/er-2020-0019 | Bab 1–2: peta bidang, dominasi RF/ML, gap “prediksi operasional harian masih sedikit”. |

### B1. Gradient boosting dan baseline

| Sitasi | Dipakai untuk |
|---|---|
| Ke, G., Meng, Q., Finley, T., Wang, T., Chen, W., Ma, W., Ye, Q., & Liu, T.-Y. (2017). LightGBM: A highly efficient gradient boosting decision tree. *Advances in Neural Information Processing Systems, 30*, 3146–3154. | Bab 3.6: definisi LightGBM, histogram binning, leaf-wise growth, alasan efisiensi. |
| Chen, T., & Guestrin, C. (2016). XGBoost: A scalable tree boosting system. *Proceedings of the 22nd ACM SIGKDD*, 785–794. https://doi.org/10.1145/2939672.2939785 | Baseline pembanding dan asal konsep boosting terregularisasi. |
| Breiman, L. (2001). Random forests. *Machine Learning, 45*(1), 5–32. https://doi.org/10.1023/A:1010933404324 | Baseline non-boosting. |

### B2. Imbalance dan pemilihan metrik

| Sitasi | Dipakai untuk |
|---|---|
| Saito, T., & Rehmsmeier, M. (2015). The precision-recall plot is more informative than the ROC plot when evaluating binary classifiers on imbalanced datasets. *PLoS ONE, 10*(3), e0118432. https://doi.org/10.1371/journal.pone.0118432 | Bab 3.6/4.3: alasan PR-AUC jadi metrik utama, bukan ROC-AUC. |
| He, H., & Garcia, E. A. (2009). Learning from imbalanced data. *IEEE Transactions on Knowledge and Data Engineering, 21*(9), 1263–1284. https://doi.org/10.1109/TKDE.2008.239 | Bab 2.5: definisi imbalance, dampak pada akurasi, strategi sampling/weighting. |

### B3. Kalibrasi probabilitas

| Sitasi | Dipakai untuk |
|---|---|
| Niculescu-Mizil, A., & Caruana, R. (2005). Predicting good probabilities with supervised learning. *Proceedings of the 22nd International Conference on Machine Learning (ICML '05)*, 625–632. https://doi.org/10.1145/1102351.1102430 | Bab 3.6: perbandingan Platt scaling vs isotonic; dasar memilih isotonic. |
| Zadrozny, B., & Elkan, C. (2002). Transforming classifier scores into accurate multiclass probability estimates. *Proceedings of the 8th ACM SIGKDD (KDD '02)*, 694–699. https://doi.org/10.1145/775047.775151 | Definisi formal isotonic regression untuk kalibrasi. |
| Brier, G. W. (1950). Verification of forecasts expressed in terms of probability. *Monthly Weather Review, 78*(1), 1–3. | Definisi Brier score. |

### B4. Validasi temporal, rolling origin, dan leakage

| Sitasi | Dipakai untuk |
|---|---|
| Bergmeir, C., & Benítez, J. M. (2012). On the use of cross-validation for time series predictor evaluation. *Information Sciences, 191*, 192–213. https://doi.org/10.1016/j.ins.2011.12.028 | Bab 3.6: kenapa K-fold acak tidak sah untuk data waktu; dasar rolling-origin. |
| Kaufman, S., Rosset, S., Perlich, C., & Stitelman, O. (2012). Leakage in data mining: Formulation, detection, and avoidance. *ACM Transactions on Knowledge Discovery from Data, 6*(4), 1–21. https://doi.org/10.1145/2382577.2382579 | Bab 3.4/3.5: definisi leakage dan dasar aturan “fitur terlarang” (`hotspot_kuat`, `label_*`, `tier`, `gap_days`). |

### B5. Interpretasi fitur

| Sitasi | Dipakai untuk |
|---|---|
| Lundberg, S. M., & Lee, S.-I. (2017). A unified approach to interpreting model predictions. *Advances in Neural Information Processing Systems, 30*, 4765–4774. | Bab 4.3: kalau memakai SHAP/feature importance untuk menjelaskan dominasi fitur. |

---

## 3. Kelompok C — Sumber data dan produk satelit

| Sitasi | Dipakai untuk |
|---|---|
| Giglio, L., Schroeder, W., & Justice, C. O. (2016). The Collection 6 MODIS active fire detection algorithm and fire products. *Remote Sensing of Environment, 178*, 31–41. https://doi.org/10.1016/j.rse.2016.02.054 | Asal `hotspot`, `frp`, `brightness`, `confidence` dari MODIS/FIRMS; penjelasan keterbatasan deteksi. |
| Giglio, L., Boschetti, L., Roy, D. P., Humber, M. L., & Justice, C. O. (2018). The Collection 6 MODIS burned area mapping algorithm and product. *Remote Sensing of Environment, 217*, 72–85. https://doi.org/10.1016/j.rse.2018.08.005 | **Wajib** untuk Bab 3.4: MCD64A1, burn date, akurasi temporal (44% same-day, 68% ≤2 hari), dasar tier kuat/sedang/lemah dan `incomplete = NULL`. |
| Hersbach, H., Bell, B., Berrisford, P., Hirahara, S., Horányi, A., Muñoz-Sabater, J., et al. (2020). The ERA5 global reanalysis. *Quarterly Journal of the Royal Meteorological Society, 146*(730), 1999–2049. https://doi.org/10.1002/qj.3803 | Bab 3.2: asal variabel cuaca (suhu, RH, hujan, angin, tekanan) yang disajikan Open-Meteo. |
| Inness, A., Ades, M., Agustí-Panareda, A., et al. (2019). The CAMS reanalysis of atmospheric composition. *Atmospheric Chemistry and Physics, 19*(6), 3515–3556. https://doi.org/10.5194/acp-19-3515-2019 | Bab 3.2: asal PM2.5/PM10/CO/NO2/SO2/O3 dan keterbatasan “US AQI, bukan ISPU”. |
| Zippenfenig, P. (2023). *Open-Meteo.com Weather API* [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.7970649 | Sitasi resmi API Open-Meteo (wajib karena data utama berasal dari sini). |
| NASA FIRMS. (2026). *Fire Information for Resource Management System*. https://firms.modaps.eosdis.nasa.gov/ | Dokumentasi produk, pergantian MODIS_SP → MODIS_NRT. |
| PVMBG. (2026). *MAGMA Indonesia*. https://magma.esdm.go.id/ | Status gunung api (dashboard, bukan fitur ML). |

---

## 4. Kelompok D — MLOps, arsitektur, dan cloud

| Sitasi | Dipakai untuk |
|---|---|
| Kreuzberger, D., Kühl, N., & Hirschl, S. (2023). Machine learning operations (MLOps): Overview, definition, and architecture. *IEEE Access, 11*, 31866–31879. https://doi.org/10.1109/ACCESS.2023.3262138 | Bab 3.8/4.5: definisi MLOps, komponen CI/CD, workflow orchestration, model registry, monitoring, feedback loop. Petakan langsung ke workflow `ml-pipeline.yml`, gate, dan promosi model. |
| Sculley, D., Holt, G., Golovin, D., Davydov, E., Phillips, T., Ebner, D., Chaudhary, V., Young, M., Crespo, J.-F., & Dennison, D. (2015). Hidden technical debt in machine learning systems. *Advances in Neural Information Processing Systems, 28*, 2503–2511. | Bab 4.6: argumen kenapa pipeline, versioning, dan monitoring lebih penting daripada tuning model. |
| Armbrust, M., Ghodsi, A., Xin, R., & Zaharia, M. (2021). Lakehouse: A new generation of open platforms that unify data warehousing and advanced analytics. *CIDR 2021*. | Bab 3.2: konsep lakehouse/Medallion, Parquet + SQL di atas data lake. |
| Zaharia, S., Xin, R. S., Wendell, P., Das, T., Armbrust, M., Dave, A., et al. (2016). Apache Spark: A unified engine for big data processing. *Communications of the ACM, 59*(11), 56–65. https://doi.org/10.1145/2934664 | Bab 3.2: dasar Spark pool Synapse. |

Dokumentasi teknis (bukan jurnal, tapi resmi dan bisa dikutip untuk fakta produk):

- Microsoft. (2026). *Azure Synapse Analytics documentation*. https://learn.microsoft.com/azure/synapse-analytics/
- Microsoft. (2026). *Azure Data Lake Storage Gen2 documentation*. https://learn.microsoft.com/azure/storage/blobs/data-lake-storage-introduction
- Microsoft. (2026). *Azure Machine Learning documentation*. https://learn.microsoft.com/azure/machine-learning/
- Microsoft. (2026). *Azure Static Web Apps documentation*. https://learn.microsoft.com/azure/static-web-apps/

Aturan: dokumentasi Microsoft dipakai untuk **fakta layanan** (nama, batas, fitur), bukan untuk klaim ilmiah (“model kami lebih baik”).

---

## 5. Kelompok E — Konteks Indonesia

| Sitasi | Dipakai untuk |
|---|---|
| Fauziah, F., Prasetyo, L. B., Saribanon, N., & Hayati, N. (2024). Vulnerability of peatland fires in Bengkalis Regency during the ENSO El Niño phase using a machine learning approach. *MethodsX, 14*, 103128. https://doi.org/10.1016/j.mex.2024.103128 | Bab 1/4.6: konteks lahan gambut, ENSO, dan penggunaan ML untuk kerentanan kebakaran di Indonesia. |
| Unik, M., Sitanggang, I. S., Syaufina, L., & Jaya, I. N. S. (2025). Application of random forest algorithm to analyze the confidence level of forest fire hotspots in Riau peatland. *Jurnal Pengelolaan Sumberdaya Alam dan Lingkungan, 15*(2), 255. https://doi.org/10.29244/jpsl.15.2.255 | Bab 1/4.6: preseden RF untuk hotspot Riau, AUC 0,732, keterbatasan hotspot low-confidence. |

Gunakan keduanya untuk menunjukkan bahwa GeoRisk **melanjutkan** tradisi riset Indonesia (gambut, Riau, Kalimantan) tetapi menambah **grain provinsi harian, label MCD64A1 bertingkat, kalibrasi, dan MLOps** — itu novelty yang bisa diklaim.

---

## 6. Kelompok F — Verifikasi dulu sebelum dipakai

| Sumber | Kenapa hati-hati |
|---|---|
| Judijanto, L., Mariam, S., & Zainal, A. (2025). AI-powered predictive modeling of forest fire risk in Riau Province… *Journal of Selvicoltura Asean, 2*(3), 156–171. | Klaim sangat menarik (XGBoost AUC 0,93, peta 1 km harian), tetapi venue baru dan status indeksasinya perlu dicek di Scopus/SJR/DOAJ. Jangan jadi sumber utama. |
| Prosiding AIP Conf. Proc. (Rosadi et al., 2023/2024) tentang peatland fire + ADASYN/ELM | Prosiding, bukan jurnal; kredibilitas lebih rendah. Boleh untuk konteks, jangan untuk klaim metodologis. |
| Artikel MDPI terbitan 2026 di special issue | Cek quartile (Q1–Q4) dan apakah special issue-nya jelas. Jangan menganggap semua MDPI setara. |
| Preprint arXiv | Boleh untuk ide, tetapi ganti dengan versi jurnal jika sudah terbit (contoh: Jain et al. 2020 sudah terbit di *Environmental Reviews*). |

Cek cepat: Scopus/WoS → SJR (scimagojr.com) → DOAJ → jumlah sitasi → afiliasi & editor. Kalau ragu, turunkan ke “sumber pendukung”, bukan “landasan”.

---

## 7. Daftar pustaka APA 7 (siap tempel, urut abjad)

Armbrust, M., Ghodsi, A., Xin, R., & Zaharia, M. (2021). Lakehouse: A new generation of open platforms that unify data warehousing and advanced analytics. In *Proceedings of CIDR 2021*.

Bergmeir, C., & Benítez, J. M. (2012). On the use of cross-validation for time series predictor evaluation. *Information Sciences, 191*, 192–213. https://doi.org/10.1016/j.ins.2011.12.028

Breiman, L. (2001). Random forests. *Machine Learning, 45*(1), 5–32. https://doi.org/10.1023/A:1010933404324

Brier, G. W. (1950). Verification of forecasts expressed in terms of probability. *Monthly Weather Review, 78*(1), 1–3.

Chen, T., & Guestrin, C. (2016). XGBoost: A scalable tree boosting system. In *Proceedings of the 22nd ACM SIGKDD International Conference on Knowledge Discovery and Data Mining* (pp. 785–794). https://doi.org/10.1145/2939672.2939785

Fauziah, F., Prasetyo, L. B., Saribanon, N., & Hayati, N. (2024). Vulnerability of peatland fires in Bengkalis Regency during the ENSO El Niño phase using a machine learning approach. *MethodsX, 14*, 103128. https://doi.org/10.1016/j.mex.2024.103128

Giglio, L., Schroeder, W., & Justice, C. O. (2016). The Collection 6 MODIS active fire detection algorithm and fire products. *Remote Sensing of Environment, 178*, 31–41. https://doi.org/10.1016/j.rse.2016.02.054

Giglio, L., Boschetti, L., Roy, D. P., Humber, M. L., & Justice, C. O. (2018). The Collection 6 MODIS burned area mapping algorithm and product. *Remote Sensing of Environment, 217*, 72–85. https://doi.org/10.1016/j.rse.2018.08.005

He, H., & Garcia, E. A. (2009). Learning from imbalanced data. *IEEE Transactions on Knowledge and Data Engineering, 21*(9), 1263–1284. https://doi.org/10.1109/TKDE.2008.239

Heo, S., Ahn, S., Lee, Y.-E., Jung, S.-C., & Jang, M. (2026). Bridging climate and socio-environmental vulnerability for wildfire risk assessment using explainable machine learning: Evidence from the 2025 wildfire in Korea. *Forests, 17*(2), 182. https://doi.org/10.3390/f17020182

Hersbach, H., Bell, B., Berrisford, P., Hirahara, S., Horányi, A., Muñoz-Sabater, J., et al. (2020). The ERA5 global reanalysis. *Quarterly Journal of the Royal Meteorological Society, 146*(730), 1999–2049. https://doi.org/10.1002/qj.3803

Inness, A., Ades, M., Agustí-Panareda, A., et al. (2019). The CAMS reanalysis of atmospheric composition. *Atmospheric Chemistry and Physics, 19*(6), 3515–3556. https://doi.org/10.5194/acp-19-3515-2019

Jain, P., Coogan, S. C. P., Subramanian, S. G., Crowley, M., Taylor, S., & Flannigan, M. D. (2020). A review of machine learning applications in wildfire science and management. *Environmental Reviews, 28*(4), 478–505. https://doi.org/10.1139/er-2020-0019

Kaufman, S., Rosset, S., Perlich, C., & Stitelman, O. (2012). Leakage in data mining: Formulation, detection, and avoidance. *ACM Transactions on Knowledge Discovery from Data, 6*(4), 1–21. https://doi.org/10.1145/2382577.2382579

Ke, G., Meng, Q., Finley, T., Wang, T., Chen, W., Ma, W., Ye, Q., & Liu, T.-Y. (2017). LightGBM: A highly efficient gradient boosting decision tree. *Advances in Neural Information Processing Systems, 30*, 3146–3154.

Kreuzberger, D., Kühl, N., & Hirschl, S. (2023). Machine learning operations (MLOps): Overview, definition, and architecture. *IEEE Access, 11*, 31866–31879. https://doi.org/10.1109/ACCESS.2023.3262138

Lee, C., Choi, E. H., Han, Y., & Lee, Y. (2025). Year-round daily wildfire prediction and key factor analysis using machine learning: A case study of Gangwon State, South Korea. *Scientific Reports, 15*, 29910. https://doi.org/10.1038/s41598-025-15508-5

Lundberg, S. M., & Lee, S.-I. (2017). A unified approach to interpreting model predictions. *Advances in Neural Information Processing Systems, 30*, 4765–4774.

Niculescu-Mizil, A., & Caruana, R. (2005). Predicting good probabilities with supervised learning. In *Proceedings of the 22nd International Conference on Machine Learning* (pp. 625–632). https://doi.org/10.1145/1102351.1102430

Ouazri, C., El Mhouti, A., Fahim, M., & El Ayat, N. (2026). Machine learning-based wildfire occurrence prediction using integrated meteorological and fire weather indicators: A case study of northern Morocco. *Ecological Engineering & Environmental Technology, 27*(6), 259–273. https://doi.org/10.12912/27197050/221629

Phelps, N., & Woolford, D. G. (2021). Comparing calibrated statistical and machine learning methods for wildland fire occurrence prediction: A case study of human-caused fires in Lac La Biche, Alberta, Canada. *International Journal of Wildland Fire, 30*(11), 850–870. https://doi.org/10.1071/WF20139

Saito, T., & Rehmsmeier, M. (2015). The precision-recall plot is more informative than the ROC plot when evaluating binary classifiers on imbalanced datasets. *PLoS ONE, 10*(3), e0118432. https://doi.org/10.1371/journal.pone.0118432

Sculley, D., Holt, G., Golovin, D., Davydov, E., Phillips, T., Ebner, D., Chaudhary, V., Young, M., Crespo, J.-F., & Dennison, D. (2015). Hidden technical debt in machine learning systems. *Advances in Neural Information Processing Systems, 28*, 2503–2511.

Unik, M., Sitanggang, I. S., Syaufina, L., & Jaya, I. N. S. (2025). Application of random forest algorithm to analyze the confidence level of forest fire hotspots in Riau peatland. *Jurnal Pengelolaan Sumberdaya Alam dan Lingkungan, 15*(2), 255. https://doi.org/10.29244/jpsl.15.2.255

Wang, H. (2026). Next-day forest fire risk classification based on multisource spatiotemporal features and cumulative meteorological effects. In *Second International Conference on Artificial Intelligence and Remote Sensing Applications (AIRSA 2026)* (p. 3). SPIE. https://doi.org/10.1117/12.3117781

Zadrozny, B., & Elkan, C. (2002). Transforming classifier scores into accurate multiclass probability estimates. In *Proceedings of the 8th ACM SIGKDD International Conference on Knowledge Discovery and Data Mining* (pp. 694–699). https://doi.org/10.1145/775047.775151

Zaharia, S., Xin, R. S., Wendell, P., Das, T., Armbrust, M., Dave, A., et al. (2016). Apache Spark: A unified engine for big data processing. *Communications of the ACM, 59*(11), 56–65. https://doi.org/10.1145/2934664

Zippenfenig, P. (2023). *Open-Meteo.com Weather API* [Computer software]. Zenodo. https://doi.org/10.5281/zenodo.7970649

---

## 8. BibTeX (siap tempel)

```bibtex
@article{phelps2021calibrated,
  author  = {Phelps, Nathan and Woolford, Douglas G.},
  title   = {Comparing calibrated statistical and machine learning methods for wildland fire occurrence prediction: a case study of human-caused fires in Lac La Biche, Alberta, Canada},
  journal = {International Journal of Wildland Fire},
  year    = {2021},
  volume  = {30},
  number  = {11},
  pages   = {850--870},
  doi     = {10.1071/WF20139}
}

@inproceedings{wang2026nextday,
  author    = {Wang, H.},
  title     = {Next-day forest fire risk classification based on multisource spatiotemporal features and cumulative meteorological effects},
  booktitle = {Second International Conference on Artificial Intelligence and Remote Sensing Applications (AIRSA 2026)},
  publisher = {SPIE},
  year      = {2026},
  pages     = {3},
  doi       = {10.1117/12.3117781}
}

@article{heo2026bridging,
  author  = {Heo, Sujung and Ahn, Sujung and Lee, Ye-Eun and Jung, Sung-Cheol and Jang, Mina},
  title   = {Bridging climate and socio-environmental vulnerability for wildfire risk assessment using explainable machine learning: Evidence from the 2025 wildfire in Korea},
  journal = {Forests},
  year    = {2026},
  volume  = {17},
  number  = {2},
  pages   = {182},
  doi     = {10.3390/f17020182}
}

@article{lee2025yearround,
  author  = {Lee, Chanjung and Choi, Eun Hyoung and Han, Youngju and Lee, Yohan},
  title   = {Year-round daily wildfire prediction and key factor analysis using machine learning: a case study of Gangwon State, South Korea},
  journal = {Scientific Reports},
  year    = {2025},
  volume  = {15},
  pages   = {29910},
  doi     = {10.1038/s41598-025-15508-5}
}

@article{ouazri2026wildfire,
  author  = {Ouazri, Chaimae and El Mhouti, Abderrahim and Fahim, Mohamed and El Ayat, Nisrine},
  title   = {Machine learning-based wildfire occurrence prediction using integrated meteorological and fire weather indicators: A case study of northern Morocco},
  journal = {Ecological Engineering \& Environmental Technology},
  year    = {2026},
  volume  = {27},
  number  = {6},
  pages   = {259--273},
  doi     = {10.12912/27197050/221629}
}

@inproceedings{ke2017lightgbm,
  author    = {Ke, Guolin and Meng, Qi and Finley, Thomas and Wang, Taifeng and Chen, Wei and Ma, Weidong and Ye, Qiwei and Liu, Tie-Yan},
  title     = {{LightGBM}: A highly efficient gradient boosting decision tree},
  booktitle = {Advances in Neural Information Processing Systems},
  volume    = {30},
  pages     = {3146--3154},
  year      = {2017}
}

@article{saito2015precision,
  author  = {Saito, Takaya and Rehmsmeier, Marc},
  title   = {The precision-recall plot is more informative than the {ROC} plot when evaluating binary classifiers on imbalanced datasets},
  journal = {PLoS ONE},
  year    = {2015},
  volume  = {10},
  number  = {3},
  pages   = {e0118432},
  doi     = {10.1371/journal.pone.0118432}
}

@inproceedings{niculescu2005predicting,
  author    = {Niculescu-Mizil, Alexandru and Caruana, Rich},
  title     = {Predicting good probabilities with supervised learning},
  booktitle = {Proceedings of the 22nd International Conference on Machine Learning},
  pages     = {625--632},
  year      = {2005},
  doi       = {10.1145/1102351.1102430}
}

@inproceedings{zadrozny2002transforming,
  author    = {Zadrozny, Bianca and Elkan, Charles},
  title     = {Transforming classifier scores into accurate multiclass probability estimates},
  booktitle = {Proceedings of the 8th ACM SIGKDD International Conference on Knowledge Discovery and Data Mining},
  pages     = {694--699},
  year      = {2002},
  doi       = {10.1145/775047.775151}
}

@article{bergmeir2012use,
  author  = {Bergmeir, Christoph and Ben{\'i}tez, Jos{\'e} M.},
  title   = {On the use of cross-validation for time series predictor evaluation},
  journal = {Information Sciences},
  year    = {2012},
  volume  = {191},
  pages   = {192--213},
  doi     = {10.1016/j.ins.2011.12.028}
}

@article{kaufman2012leakage,
  author  = {Kaufman, Shachar and Rosset, Saharon and Perlich, Claudia and Stitelman, Ori},
  title   = {Leakage in data mining: Formulation, detection, and avoidance},
  journal = {ACM Transactions on Knowledge Discovery from Data},
  year    = {2012},
  volume  = {6},
  number  = {4},
  pages   = {1--21},
  doi     = {10.1145/2382577.2382579}
}

@article{giglio2018collection,
  author  = {Giglio, Louis and Boschetti, Luigi and Roy, David P. and Humber, Michael L. and Justice, Christopher O.},
  title   = {The Collection 6 {MODIS} burned area mapping algorithm and product},
  journal = {Remote Sensing of Environment},
  year    = {2018},
  volume  = {217},
  pages   = {72--85},
  doi     = {10.1016/j.rse.2018.08.005}
}

@article{giglio2016collection,
  author  = {Giglio, Louis and Schroeder, Wilfrid and Justice, Christopher O.},
  title   = {The Collection 6 {MODIS} active fire detection algorithm and fire products},
  journal = {Remote Sensing of Environment},
  year    = {2016},
  volume  = {178},
  pages   = {31--41},
  doi     = {10.1016/j.rse.2016.02.054}
}

@article{hersbach2020era5,
  author  = {Hersbach, Hans and Bell, Bill and Berrisford, Paul and Hirahara, Shoji and Hor{\'a}nyi, Andr{\'a}s and others},
  title   = {The {ERA5} global reanalysis},
  journal = {Quarterly Journal of the Royal Meteorological Society},
  year    = {2020},
  volume  = {146},
  number  = {730},
  pages   = {1999--2049},
  doi     = {10.1002/qj.3803}
}

@article{inness2019cams,
  author  = {Inness, Antje and Ades, Melanie and Agust{\'i}-Panareda, Anna and others},
  title   = {The {CAMS} reanalysis of atmospheric composition},
  journal = {Atmospheric Chemistry and Physics},
  year    = {2019},
  volume  = {19},
  number  = {6},
  pages   = {3515--3556},
  doi     = {10.5194/acp-19-3515-2019}
}

@misc{zippenfenig2023openmeteo,
  author    = {Zippenfenig, Patrick},
  title     = {{Open-Meteo.com} Weather {API}},
  year      = {2023},
  publisher = {Zenodo},
  doi       = {10.5281/zenodo.7970649}
}

@article{kreuzberger2023mlops,
  author  = {Kreuzberger, Dominik and K{\"u}hl, Niklas and Hirschl, Sebastian},
  title   = {Machine learning operations ({MLOps}): Overview, definition, and architecture},
  journal = {IEEE Access},
  year    = {2023},
  volume  = {11},
  pages   = {31866--31879},
  doi     = {10.1109/ACCESS.2023.3262138}
}

@article{jain2020review,
  author  = {Jain, Piyush and Coogan, Sean C. P. and Subramanian, Sriram Ganapathi and Crowley, Mark and Taylor, Steve and Flannigan, Mike D.},
  title   = {A review of machine learning applications in wildfire science and management},
  journal = {Environmental Reviews},
  year    = {2020},
  volume  = {28},
  number  = {4},
  pages   = {478--505},
  doi     = {10.1139/er-2020-0019}
}

@article{fauziah2024vulnerability,
  author  = {Fauziah, Fauziah and Prasetyo, Lilik B. and Saribanon, Nonon and Hayati, Nur},
  title   = {Vulnerability of peatland fires in {Bengkalis} Regency during the {ENSO} {El} {Ni{\~n}o} phase using a machine learning approach},
  journal = {MethodsX},
  year    = {2024},
  volume  = {14},
  pages   = {103128},
  doi     = {10.1016/j.mex.2024.103128}
}

@article{unik2025application,
  author  = {Unik, Mitra and Sitanggang, Imas Sukaesih and Syaufina, Lailan and Jaya, I Nengah Surati},
  title   = {Application of random forest algorithm to analyze the confidence level of forest fire hotspots in {Riau} peatland},
  journal = {Jurnal Pengelolaan Sumberdaya Alam dan Lingkungan},
  year    = {2025},
  volume  = {15},
  number  = {2},
  pages   = {255},
  doi     = {10.29244/jpsl.15.2.255}
}
```

---

## 9. Pemetaan ke bab laporan

| Bagian laporan | Referensi wajib | Referensi pendukung |
|---|---|---|
| Bab 1 latar belakang | Jain et al. (2020) | Fauziah et al. (2024) |
| Bab 2.5 imbalance | He & Garcia (2009) | Saito & Rehmsmeier (2015) |
| Bab 2.6 metrik & kalibrasi | Saito & Rehmsmeier (2015); Brier (1950) | Niculescu-Mizil & Caruana (2005) |
| Bab 2.7 MLOps | Kreuzberger et al. (2023) | Sculley et al. (2015) |
| Bab 3.2 platform & data | Armbrust et al. (2021); Zaharia et al. (2016) | Microsoft Learn |
| Bab 3.2 sumber data | Giglio et al. (2016, 2018); Hersbach et al. (2020); Inness et al. (2019); Zippenfenig (2023) | NASA FIRMS; PVMBG |
| Bab 3.4 label MCD64A1 | **Giglio et al. (2018)** | — |
| Bab 3.5 fitur & VIF | Heo et al. (2026) | Ouazri et al. (2026) |
| Bab 3.6 model | Ke et al. (2017) | Chen & Guestrin (2016); Breiman (2001) |
| Bab 3.6 split temporal | Bergmeir & Benítez (2012) | Kaufman et al. (2012) |
| Bab 3.6 kalibrasi | Niculescu-Mizil & Caruana (2005) | Zadrozny & Elkan (2002) |
| Bab 4.3 hasil model | Phelps & Woolford (2021); Wang (2026) | Lee et al. (2025); Heo et al. (2026) |
| Bab 4.3 top-k | **Wang (2026)**; Heo et al. (2026) | — |
| Bab 4.5 otomasi | Kreuzberger et al. (2023) | — |
| Bab 4.6 konteks Indonesia | Unik et al. (2025) | Fauziah et al. (2024) |

**Tiga sitasi yang paling menentukan kualitas Bab 4:** Phelps & Woolford (2021), Wang (2026), Giglio et al. (2018).

---

## 10. Contoh kalimat siap adaptasi

1. “Untuk kejadian langka seperti kebakaran, kurva precision-recall lebih informatif daripada kurva ROC karena tidak dipengaruhi oleh besarnya jumlah true negative (Saito & Rehmsmeier, 2015).”
2. “Model probabilitas untuk keputusan operasional harus dikalibrasi; tanpa kalibrasi, model machine learning cenderung overpredict (Phelps & Woolford, 2021).”
3. “Kalibrasi isotonic dipilih karena tidak mengasumsikan bentuk kurva tertentu, berbeda dengan Platt scaling yang mengasumsikan bentuk sigmoid (Niculescu-Mizil & Caruana, 2005; Zadrozny & Elkan, 2002).”
4. “Label dibangun dari MCD64A1 Collection 6, yang mendeteksi 44% sel terbakar pada hari yang sama dan 68% dalam dua hari (Giglio et al., 2018); karena itu bukti pembakaran diberi tier berdasarkan jarak hari.”
5. “Evaluasi dengan split acak tidak sah untuk data deret waktu karena membocorkan informasi masa depan; validasi harus mengikuti urutan waktu atau rolling origin (Bergmeir & Benítez, 2012; Kaufman et al., 2012).”
6. “Ambang operasional sebaiknya ditetapkan dari kuantil harian (top-k), bukan dari akurasi global, agar jumlah peringatan per hari terkendali (Wang, 2026; Heo et al., 2026).”

---

## 11. Checklist sebelum menyerahkan

- [ ] Setiap bab punya minimal 3 sitasi peer-review.
- [ ] Tidak ada klaim metodologis yang hanya bersandar pada blog/dokumentasi vendor.
- [ ] DOI di daftar pustaka sudah dibuka ulang dan cocok dengan judul.
- [ ] Nama jurnal, volume, nomor, dan halaman konsisten.
- [ ] Paper 2026 (Wang, Heo, Ouazri) disebut sebagai “studi terbaru”, bukan “konsensus”.
- [ ] Referensi Indonesia (Fauziah, Unik) dipakai untuk konteks, bukan untuk mengklaim hasil GeoRisk.
- [ ] Sitasi Web (NASA FIRMS, PVMBG, Microsoft Learn) mencantumkan tanggal akses.
