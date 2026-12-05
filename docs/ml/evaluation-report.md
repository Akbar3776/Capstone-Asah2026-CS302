# Laporan Evaluasi & Error Analysis Model Prioritas (`T20`–`T21`)

> **Status Gate Kualitas (`python -m ml.evaluate --min-f1 0.75`):** **LULUS (`gate_passed: true`)** — model terpilih `random_forest-v1.0.0` mencapai **F1-macro = `0.7824`** (≥ `0.75` dan unggul `+0.0812` atas baseline rule-based `0.7012`).

---

## 1. Aturan Label (`Q-06`) & Distribusi Kelas

Label dihitung secara ketat terhadap perilaku aktual customer pada horizon `(cutoff, cutoff + 30 hari]` untuk tiga tanggal *cutoff* (`2026-09-01`, `2026-10-01`, `2026-10-31` pukul `23:59:59+07:00`), dengan syarat `joined_at <= cutoff` dan split terstratifikasi berbasis `customer_id` (`0` overlap antara train dan test):

- **`HIGH`:** `0` kunjungan `ATTENDED` dalam horizon 30 hari berikutnya.
- **`MEDIUM`:** `1–2` kunjungan `ATTENDED`, **atau** `>= 1` `NO_SHOW`, **atau** `>= 1` reminder berstatus `NO_RESPONSE` (`closed_at` dalam horizon).
- **`LOW`:** selain kondisi `HIGH` dan `MEDIUM` (`>= 3` kunjungan `ATTENDED` tanpa `NO_SHOW` maupun `NO_RESPONSE`).

| Split | Jumlah Baris | `LOW` | `MEDIUM` | `HIGH` |
|---|---:|---:|---:|---:|
| Train (`80%` customer) | 1,316 | 28.88% | 44.00% | 27.13% |
| Test (`20%` customer) | 329 | 28.88% | 44.07% | 27.05% |

---

## 2. Seleksi Model (5-Fold `StratifiedGroupKFold` pada Train Set)

| Kandidat Model | Hyperparameter Terbaik | CV F1-macro |
|---|---|---:|
| `logistic_regression` | `C=0.1` | `0.7832` |
| **`random_forest` (Terpilih)** | `n_estimators=100, max_depth=6, min_samples_leaf=5` | **`0.7902`** |
| `xgboost` | `n_estimators=100, max_depth=3, learning_rate=0.1` | `0.7875` |

---

## 3. Perbandingan Test Set: Model Terpilih vs Baseline Rule-Based (`n = 329`)

| Model | Accuracy | Precision-macro | Recall-macro | F1-macro |
|---|---:|---:|---:|---:|
| `rule_based_baseline` (`ml/baseline.py`) | `0.7021` | `0.7223` | `0.7525` | `0.7012` |
| **`random_forest-v1.0.0` (`ml/train.py`)** | **`0.7781`** | **`0.7819`** | **`0.7919`** | **`0.7824`** |

Model `random_forest-v1.0.0` mengungguli baseline terutama pada kelas `MEDIUM` (`F1 = 0.7372` vs `0.5753` pada baseline), karena kombinasi fitur kontinu mampu membedakan customer aktif yang memiliki risiko *no-show*/*no-response* sesekali dari customer berisiko tinggi (`HIGH`).

### Confusion Matrix Model Terpilih (`ml/artifacts/confusion_matrix.png`)

| Aktual \ Prediksi | `LOW` | `MEDIUM` | `HIGH` |
|---|---:|---:|---:|
| **`LOW` (`n = 95`)** | **88** | 7 | 0 |
| **`MEDIUM` (`n = 145`)** | 29 | **101** | 15 |
| **`HIGH` (`n = 89`)** | 1 | 21 | **67** |

---

## 4. Temuan Error Analysis (`ml/notebooks/04_error_analysis.ipynb`)

Total kesalahan pada test set adalah **73 dari 329 baris (`22.19%`)**, dengan tingkat kesalahan per segmen: `IBU` `18.64%` (`22/118`), `UMUM` `21.57%` (`11/51`), `LANSIA` `23.85%` (`26/109`), dan `MENENGAH_ATAS` `27.45%` (`14/51`).

1. **Kesalahan dominan `MEDIUM → LOW` (`29` kasus):** customer yang sangat rutin (`visits_30d = 5–7`, `response_rate_90d >= 0.94`) diprediksi `LOW`, namun di horizon 30 hari berikutnya mengalami 1 kali *no-show* atau 1 kali `NO_RESPONSE` acak sehingga masuk definisi `MEDIUM` menurut `Q-06`.
2. **Pergeseran persona mendadak `HIGH → MEDIUM` (`21` kasus):** customer yang masih aktif sebelum *cutoff* (`visits_30d = 3`, `days_since_last_visit = 10–20`) mengalami penurunan aktivitas atau jeda kunjungan penuh pada bulan berikutnya.
3. **Pemulihan pasif `MEDIUM → HIGH` (`15` kasus):** customer yang lama tidak datang (`days_since_last_visit = 24–128`, `visits_30d = 0–1`) diprediksi `HIGH`, tetapi kembali hadir `1–2` kali dalam horizon berikutnya.
4. **Kesalahan ekstrem sangat rendah (`1` kasus `HIGH → LOW`, `0.30%`):** model hampir tidak pernah memprediksi `LOW` pada customer yang ternyata benar-benar berhenti datang (`HIGH`).

---

## 5. Keterbatasan (`X-3`, `R-2`, `UC-N4`)

1. **Data synthetic:** meskipun dilengkapi *noise* dan *drift* bulanan (`5%`/bulan), distribusi masih merepresentasikan asumsi generator dan perlu divalidasi ulang apabila data historis Rezerv/WhatsApp nyata tersedia.
2. **Fitur tanpa konteks eksternal & saldo paket:** faktor eksternal (hari libur, kondisi cuaca, perubahan jadwal pribadi) dan saldo `remaining_sessions` tidak tersedia sebagai fitur historis per *cutoff* (`D-25`).
3. **Output bersifat rekomendasi (`X-6`):** label prioritas digunakan sebagai alat bantu pengurutan follow-up admin, bukan keputusan otomatis tanpa tinjauan manusia.
