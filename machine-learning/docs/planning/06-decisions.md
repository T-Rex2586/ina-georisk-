# 06 — Decision Log dan Change Control

**Status:** LOCKED untuk keputusan berstatus LOCKED.
**Tanggal:** 2026-12-04
**Aturan:** Setiap perubahan harus menambah entri baru; jangan mengedit keputusan lama tanpa jejak.

---

## 1. Keputusan yang dikunci

| ID | Keputusan | Nilai | Alasan | Status |
|---|---|---|---|---|
| D-001 | Sumber data | FIRMS, MCD64A1, Open-Meteo Weather, Open-Meteo AQ | Sudah tersedia & sesuai kebutuhan | LOCKED |
| D-002 | Grain | Provinsi (38) | Permintaan pengguna; sesuai dashboard | LOCKED |
| D-003 | Target utama | `label_d0_d2` (D..D+2) | Model risiko 3 hari | LOCKED |
| D-004 | Label tier | Kuat 0–3, sedang 4–7, lemah 8–14, kandidat >14 | Kontrak DABD; bukti scar | LOCKED |
| D-005 | Label biner | 1 hanya kuat/sedang; incomplete = NULL | Menghindari label palsu | LOCKED |
| D-006 | Model utama | `nowcast_d0_d2` | Operasional harian | LOCKED |
| D-007 | Model pembanding | `forecast_d1_d3` | Klaim early warning | LOCKED |
| D-008 | Split | Temporal + rolling origin + spatial holdout | Menguji generalisasi | LOCKED |
| D-009 | Final test | 2026 H2 (2026-07..09) | Musim kering; window akhir | LOCKED (default) |
| D-010 | Baseline | Hotspot-only, LR C=10, LightGBM | Pembanding wajib | LOCKED |
| D-011 | Metrik utama | PR-AUC + lift + Brier + event-level | Tidak menipu | LOCKED |
| D-012 | Serving | Azure Function App / managed endpoint | Stack yang ada | LOCKED |
| D-013 | Arsip | `archive/2026-12-04` frozen | Mencegah kehilangan data | LOCKED |
| D-014 | Data gap | Tidak diisi 0; incomplete = NULL | Mencegah label palsu | LOCKED |
| D-015 | Sensor | Simpan flag SP/NRT | Menghindari drift tak terjelaskan | LOCKED |
| D-016 | Jumlah fitur | **35 fitur** (VIF <10), target 29 tidak dipaksakan | Max VIF sudah <10; memaksa 29 akan membuang fitur tanpa alasan kolinearitas | LOCKED |
| D-017 | Model final | **LightGBM lean**: tanpa `province` dan `hotspot_count` | Uji test lebih baik, kalibrasi lebih baik, mengurangi memorisasi/nowcast | LOCKED |
| D-018 | Ambang operasional | **Top-5/hari Siaga, top-10/hari Waspada** | Ambang probabilitas tidak stabil lintas musim | LOCKED |
| D-019 | Klaim performa | Laporkan **lift** dan top-k, bukan hanya PR-AUC | Prevalensi test 35,5% vs validasi 2,4% | LOCKED |
| D-020 | Hosting serving | **Azure Function App `georisk-province-func`** (Linux Consumption) | Flex lama menolak zip/Kudu deploy | LOCKED |
| D-021 | Kontrak web | Adapter `/api/risk` dan `/api/model/meta` | Web lama memakai kontrak berbeda | LOCKED |
| D-022 | CORS | `*` sementara untuk demo | Web origin belum ditetapkan | OPEN |
| D-023 | Retraining | Azure ML workspace `georisk-ml-ws`, cluster `georisk-cluster` (`Standard_DS3_v2`, min 0/max 1) | Cukup untuk data provinsi; idle tanpa biaya compute | LOCKED |
| D-024 | Data retraining | Data asset `ml-province-day-local:1` dari Gold v2 snapshot | Cepat dan reprodusibel; rebuild Gold menyusul | LOCKED |
| D-025 | Model retraining | LightGBM lean tanpa `province` dan `hotspot_count` | Konsisten dengan model serving | LOCKED |
| D-026 | Promosi | Non-inferiority: PR-AUC ≥ champion − 0,005, Brier ≤ champion + 0,005, PR-AUC ≥ 0,5 | Menolak model jelas lebih buruk; toleransi kecil untuk variasi retrain | LOCKED |
| D-027 | Pointer model | `models/province-d0d2/current.json` + `champion.json` | Function App tidak perlu redeploy saat model berubah | LOCKED |
| D-028 | Refresh serving | Function App cek pointer tiap 300 detik, fallback `MODEL_PATH` | Promosi terbaca tanpa restart | LOCKED |
| D-029 | Jadwal retraining | Bulanan tanggal 10 pukul 02.00 WIB | Memberi waktu latensi MCD64A1 | LOCKED |
| D-030 | Deploy Function App | `--build-remote true` wajib untuk zip deploy | Zip biasa menghasilkan 404 karena dependency tidak terpasang | LOCKED |
| D-031 | Identitas Azure | Workspace + cluster `Storage Blob Data Contributor` pada `georisk-ml`; Function App `Storage Blob Data Reader` | Tanpa account key | LOCKED |
| D-032 | Bukti 3x retraining | Tiga fold rolling-origin: test 2024 H2, 2026 Q1, 2026 H2; hyperparameter tetap; fold historis tidak dipromosikan | Memenuhi syarat 3x retraining tanpa test leakage | LOCKED |
| D-033 | Scope Phase 6 | End-to-end: ingestion eksternal → Bronze → Silver/Gold → fitur ML → retrain → serving | Menutup gap data refresh | LOCKED |
| D-034 | Orchestrator MVP | GitHub Actions; pekerjaan berat di Azure ML/Synapse | Repo GitHub; CI/CD dan scheduler satu tempat | LOCKED |
| D-035 | Ingest | Azure ML command job `ingest_job.yml`, bukan GitHub runner | Akses storage private dan kredensial lebih aman | LOCKED |
| D-036 | Synapse trigger | `pl_bronze_to_silver_to_gold` wajib daily trigger | Saat ini trigger kosong | LOCKED |
| D-037 | Feature + data asset | Feature job menghasilkan `ml_province_day` dan data asset versi baru | Data asset lama terkunci versi 1 | LOCKED |
| D-038 | Retrain input | Versi data eksplisit, bukan `@latest` | Mencegah retrain data lama | LOCKED |
| D-039 | Freshness gate | `latest_date`, coverage, label completeness, row count, hash; gagal = skip + alert | Mencegah retrain data basi/rusak | LOCKED |
| D-040 | Jadwal harian | Ingest 05.30, Synapse 06.00, fitur 06.30, retrain 07.00 WIB; fallback bulanan tanggal 12 | Memberi ruang latensi sumber | LOCKED |
| D-041 | CI/CD | CI push/PR; CD Function App; workflow harian + `concurrency` + OIDC/Key Vault | Mencegah deploy manual dan duplikasi job | LOCKED |
| D-042 | Observability | Job ID, manifest, `state.json`, alert failure, cek `/api/health` | Kegagalan tidak silent | LOCKED |
| D-043 | Migrasi production | ADF/Synapse trigger + Container Apps Job setelah presentasi | Waktu terbatas; MVP lebih cepat | LOCKED |

---

## 2. Keputusan yang dikunci pada Fase 0 (2026-12-04)

| ID | Hal | Keputusan | Alternatif | Status |
|---|---|---|---|---|
| O-001 | Matching scar | **Exact pixel** | Toleransi 1 piksel | LOCKED |
| O-002 | Confidence FIRMS | **≥50** | ≥80 | LOCKED |
| O-003 | Budget alert | **5/hari (Siaga), 10/hari (Waspada)** | 3/7 atau 10/20 | LOCKED |
| O-004 | Test final | **2026 H2 (2026-07-01..2026-09-30)** | Window lain yang belum dilihat | LOCKED |
| O-005 | Stack | **Metodologi DABD di Azure** | dbt/Prefect/Feast penuh | LOCKED |
| O-006 | Timeline | **4 minggu** | 2 minggu (V1.5) | LOCKED |
| O-007 | `hotspot_count` hari D | **Dipakai + ablation tanpa fitur itu** | Drop sepenuhnya | LOCKED |
| O-008 | Label kuat saja vs kuat+sedang | **Kuat+sedang** | Kuat saja | LOCKED |

Keputusan ini final untuk Fase 0. Perubahan berikutnya dicatat sebagai `D-016`, `D-017`, dst.

---

## 3. Change control

1. Perubahan pada dokumen `01`–`05` harus disertai entri baru di sini.
2. Perubahan pada test window setelah evaluasi **dilarang**; buat window baru.
3. Perubahan definisi label harus menaikkan `label_rule_version`.
4. Perubahan fitur harus menaikkan `feature_version` + ablasi.
5. Perubahan model harus menyertakan metrics + metadata.
6. Jangan menghapus entri lama; tandai `SUPERSEDED` dengan tanggal.

---

## 4. Riwayat keputusan

| Tanggal | ID | Perubahan | Alasan |
|---|---|---|---|
| 2026-12-04 | D-001..D-015 | Lock awal | Finalisasi planning |
| 2026-12-04 | O-001..O-008 | Dikunci dengan default | Fase 0 dieksekusi tanpa perubahan |
| 2026-12-04 | D-016 | 35 fitur final | VIF berhenti di 35 karena max VIF <10 |
| 2026-12-04 | D-017..D-019 | Model lean + top-k + lift | Prevalence shift validasi vs test |
| 2026-12-04 | D-020..D-022 | Deploy Function App baru + adapter web | Flex lama tidak mendukung zip deploy |
| 2026-12-04 | D-023..D-031 | Automated retraining Azure ML + pointer model | Model otomatis, promote non-inferior, serving tanpa redeploy |
| 2026-12-04 | D-032 | Tiga fold rolling-origin untuk bukti 3x retraining | Syarat dosen; test out-of-time tanpa tuning |
| 2026-12-04 | D-033..D-043 | Lock Phase 6: scheduling ingestion → ML | Menutup gap data refresh dan CI/CD |

---

## 5. Format entri baru

```markdown
| 2026-12-05 | D-016 | Final test dipindah ke 2026-10 | Window 2026 H2 sudah dilihat |
```

atau

```markdown
### D-016 — Judul keputusan

- **Tanggal:** 2026-12-05
- **Status:** LOCKED
- **Konteks:** ...
- **Keputusan:** ...
- **Konsekuensi:** ...
- **Bukti:** ...
```

---

## 6. Yang tidak boleh dilakukan

- Jangan mengubah keputusan LOCKED tanpa entri baru.
- Jangan mengubah test window setelah melihat hasil.
- Jangan menambah fitur setelah test dilihat.
- Jangan menghapus riwayat.
