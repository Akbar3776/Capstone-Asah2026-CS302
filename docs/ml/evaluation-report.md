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

---

## 6. Pengaruh Penanganan Imbalance, Tuning & Feature Engineering

Eksperimen di bawah dijalankan oleh `python -m ml.experiments` (`ml/artifacts/experiments.json`) pada dataset terproses (`train = 1.316` baris, `test = 329` baris) menggunakan CV 5-fold `StratifiedGroupKFold` berbasis `customer_id` (`seed = 42`), tanpa mengubah model terpilih `random_forest-v1.0.0`. Pada set train, distribusi kelas adalah `LOW = 380` (`28.8754%`), `MEDIUM = 579` (`43.9970%`), dan `HIGH = 357` (`27.1277%`) dengan `imbalance_ratio = 1.6218` (ketidakseimbangan ringan).

### 6.1 Pengaruh Penanganan Ketidakseimbangan Kelas (`imbalance`)

| Model | Penanganan Imbalance | CV F1-macro | Test F1-macro | Recall `LOW` | Recall `MEDIUM` | Recall `HIGH` |
|---|---|---:|---:|---:|---:|---:|
| `random_forest` (best params) | `class_weight="balanced"` | `0.7902` | `0.7824` | `0.9263` | `0.6966` | `0.7528` |
| `random_forest` (best params) | `class_weight=None` | `0.7936` | `0.7792` | `0.9158` | `0.7103` | `0.7303` |
| `xgboost` (best params) | `sample_weight="balanced"` | `0.7875` | `0.7790` | `0.9158` | `0.7034` | `0.7416` |
| `xgboost` (best params) | Tanpa `sample_weight` | `0.7833` | `0.7636` | `0.8947` | `0.7034` | `0.7079` |

Karena rasio ketidakseimbangan hanya `1.6218`, dampak pembobotan kelas relatif kecil dan berbeda arah antar keluarga model pada CV train: pada `random_forest`, `class_weight="balanced"` justru mencatat CV F1-macro sedikit lebih rendah (`0.7902` vs `0.7936`, selisih `-0.0034`), sedangkan pada `xgboost`, `sample_weight` seimbang meningkatkan CV F1-macro sebesar `+0.0042` (`0.7875` vs `0.7833`). Sebagai catatan observasi pada data uji (`n = 329`), kedua model dengan pembobotan seimbang tetap mencatat recall kelas `HIGH` lebih tinggi (`0.7528` vs `0.7303` pada RF; `0.7416` vs `0.7079` pada XGBoost) serta `test_f1_macro` sedikit lebih tinggi.

### 6.2 Pengaruh Tuning Hyperparameter (`tuning`)

| Keluarga Model | Ukuran Grid | Parameter Default | Parameter Terbaik (`metrics.json`) | Default CV F1-macro | Tuned CV F1-macro | Delta CV |
|---|---:|---|---|---:|---:|---:|
| `logistic_regression` | `3` | `C=1.0` | `C=0.1` | `0.7780` | `0.7832` | `+0.0052` |
| `random_forest` | `12` | `n_estimators=100, max_depth=None, min_samples_leaf=1` | `n_estimators=100, max_depth=6, min_samples_leaf=5` | `0.7756` | `0.7902` | `+0.0146` |
| `xgboost` | `8` | `n_estimators=100, max_depth=6, learning_rate=0.3` | `n_estimators=100, max_depth=3, learning_rate=0.1` | `0.7493` | `0.7875` | `+0.0382` |

Grid search meningkatkan CV F1-macro seluruh keluarga model secara konsisten. Peningkatan terbesar terjadi pada `xgboost` (`+0.0382`, menaikkan CV dari `0.7493` menjadi `0.7875`) dengan membatasi kedalaman pohon (`max_depth=3`) dan menurunkan `learning_rate` (`0.1`), diikuti `random_forest` (`+0.0146`) lewat pembatasan `max_depth=6` dan `min_samples_leaf=5` untuk mengurangi overfitting. Pada `logistic_regression`, regularisasi lebih kuat (`C=0.1`) memberi kenaikan tipis (`+0.0052`).

### 6.3 Pengaruh Feature Engineering / Ablasi Kelompok Fitur (`feature_ablation`)

Acuan 9 fitur lengkap (`random_forest` best params, `class_weight="balanced"`): CV F1-macro = `0.7902`, Test F1-macro = `0.7824`.

| Kelompok Fitur yang Dihapus | Fitur yang Dihapus | Sisa Fitur | CV F1-macro | Test F1-macro | Delta CV |
|---|---|---:|---:|---:|---:|
| `recency_frequency` | `days_since_last_visit`, `visits_30d`, `visits_90d` | `6` | `0.7746` | `0.7627` | `-0.0156` |
| `reminder_engagement` | `reminders_sent_90d`, `response_rate_90d`, `consecutive_no_response` | `6` | `0.7798` | `0.7729` | `-0.0104` |
| `reliability` | `no_show_rate_90d`, `cancel_rate_90d` | `7` | `0.7882` | `0.7917` | `-0.0020` |
| `tenure` | `tenure_days` | `8` | `0.7890` | `0.7856` | `-0.0012` |

Penghapusan kelompok fitur mana pun menurunkan CV F1-macro terhadap set 9 fitur lengkap, dengan penurunan terbesar saat membuang `recency_frequency` (`-0.0156`) dan `reminder_engagement` (`-0.0104`). Sebaliknya, penghapusan `reliability` (`-0.0020`) maupun `tenure` (`-0.0012`) hanya memberi efek negatif sangat kecil pada CV, dan pada data uji tunggal (`n = 329`) test F1-macro justru tercatat sedikit lebih tinggi (`0.7917` dan `0.7856`), sehingga sinyal utama model memang bertumpu pada frekuensi kunjungan terkini dan respons reminder.
