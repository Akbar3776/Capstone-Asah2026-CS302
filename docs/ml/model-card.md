# Model Card — Gymnasyum Follow-up Priority Classifier (`random_forest-v1.0.0`)

> **Sumber metrik & metadata:** `ml/artifacts/metrics.json`, `ml/artifacts/metadata.json`, `docs/ml/evaluation-report.md`, `data/README.md`, `contracts/domain.md`.

---

## 1. Informasi Model

| Atribut | Nilai |
|---|---|
| Nama & Versi | `random_forest-v1.0.0` (kandidat terpilih: `random_forest`) |
| Jenis Tugas | Klasifikasi multi-kelas 3 label (`LOW`, `MEDIUM`, `HIGH`) |
| Tujuan | Merekomendasikan prioritas tindak lanjut (follow-up) admin terhadap customer gym/private coaching berdasarkan histori kehadiran dan respons reminder |
| Hyperparameter | `n_estimators=100`, `max_depth=6`, `min_samples_leaf=5`, `seed=42` |
| Tanggal Training | `2026-12-06T05:05:44+07:00` |
| Pin Lingkungan | `scikit-learn==1.9.1`, `xgboost==3.4.1`, `numpy==2.5.5`, `joblib==1.6.0` |
| Penjelasan Prediksi | `shap.TreeExplainer` mengembalikan 2–3 faktor pendorong utama (`top_factors`) dalam Bahasa Indonesia saat `explain=true` |

---

## 2. Data, Fitur & Pelabelan

- **Sumber data:** Dataset synthetic (`data/synthetic/*.csv`, 600 customer fiktif, histori 6 bulan + 14 hari jadwal mendatang; `seed=42`, `end_date=2026-11-30`).
- **9 Fitur Input (`feature_order`):**
  1. `days_since_last_visit` (hari sejak kunjungan `ATTENDED` terakhir, `0..365`)
  2. `visits_30d` (jumlah kunjungan `ATTENDED` dalam 30 hari terakhir)
  3. `visits_90d` (jumlah kunjungan `ATTENDED` dalam 90 hari terakhir)
  4. `no_show_rate_90d` (rasio `NO_SHOW` dalam 90 hari terakhir)
  5. `cancel_rate_90d` (rasio `CANCELLED` dalam 90 hari terakhir)
  6. `reminders_sent_90d` (jumlah reminder terkirim dalam 90 hari terakhir)
  7. `response_rate_90d` (rasio reminder berstatus `RESPONDED` dalam 90 hari terakhir)
  8. `consecutive_no_response` (jumlah `NO_RESPONSE` berturut-turut terbaru)
  9. `tenure_days` (lama bergabung sejak `joined_at` dalam hari)
- **Aturan Label (Horizon 30 hari setelah cutoff):**
  - `HIGH`: `0` kunjungan pada periode 30 hari berikutnya.
  - `MEDIUM`: `1–2` kunjungan, atau `>= 1` `NO_SHOW`, atau `>= 1` `NO_RESPONSE`.
  - `LOW`: kondisi lainnya (aktif rutin tanpa no-show/no-response).
- **Split & Pencegahan Kebocoran (`R-2`):** Split berbasis customer & waktu (`joined_at <= cutoff`, `closed_at <= as_of`). Fitur `remaining_sessions` dan `segment` tidak digunakan dalam prediksi (`D-25`, `Q-04`).

---

## 3. Hasil Evaluasi (`ml/artifacts/metrics.json`)

### 3.1 Perbandingan Kandidat & Baseline (Test Set: 329 sampel)

| Model | CV F1-Macro | Test F1-Macro | Test Accuracy | Catatan |
|---|---|---|---|---|
| Baseline (rule-based) | — | `0.7012` | `0.7021` | Aturan ambang sederhana |
| Logistic Regression (`C=0.1`) | `0.7832` | — | — | Kandidat linear |
| XGBoost (`n_estimators=100, max_depth=3, lr=0.1`) | `0.7875` | — | — | Kandidat boosting |
| **Random Forest (Terpilih)** | **`0.7902`** | **`0.7824`** | **`0.7781`** | **Delta +0.0812 vs baseline, lulus gate `min_f1 = 0.75`** |

### 3.2 Metrik Per Kelas & Ringkasan Test Set (`random_forest-v1.0.0`)

| Kelas | Precision | Recall | F1-Score | Support |
|---|---|---|---|---|
| `LOW` | `0.7458` | `0.9263` | `0.8263` | `95` |
| `MEDIUM` | `0.7829` | `0.6966` | `0.7372` | `145` |
| `HIGH` | `0.8171` | `0.7528` | `0.7836` | `89` |
| **Macro Avg** | **`0.7819`** | **`0.7919`** | **`0.7824`** | **`329`** |
| **Weighted Avg** | `0.7814` | `0.7781` | `0.7755` | `329` |

**Confusion Matrix** (baris = aktual `[LOW, MEDIUM, HIGH]`, kolom = prediksi `[LOW, MEDIUM, HIGH]`):

```text
[[ 88,   7,  0],
 [ 29, 101, 15],
 [  1,  21, 67]]
```

---

## 4. Keterbatasan, Bias & Etika Penggunaan

1. **Data synthetic (`X-3`):** Model dilatih sepenuhnya pada data fiktif hasil generator (`ml/generate.py`) karena data operasional aktual Gymnasyum tidak tersedia. Distribusi perilaku dunia nyata dapat berbeda.
2. **Hanya rekomendasi (`X-6`):** Keluaran model (`LOW`/`MEDIUM`/`HIGH` dan `top_factors`) bersifat pendukung keputusan, bukan keputusan final otomatis atas pelanggan.
3. **Ketiadaan fitur finansial/paket:** `remaining_sessions` tidak dijadikan fitur karena tidak ada tabel histori pembelian paket per tanggal historis (`D-25`).
4. **Kesesuaian lingkungan (`D-11`):** Karena artefak diserialisasi dengan `joblib`, versi `scikit-learn`, `numpy`, dan `joblib` di `ml/requirements.txt` dan `ai-service/requirements.txt` harus tetap identik.

---

## 5. Cara Melatih Ulang (Retrain)

Jalankan dari root repo dengan `.venv` aktif:

```bash
python -m ml.generate --seed 42 --end-date 2026-11-30 --out data/synthetic
python -m ml.validate data/synthetic
python -m ml.dataset
python -m ml.baseline
python -m ml.train
python -m ml.evaluate --min-f1 0.75
```

Setelah artefak baru di `ml/artifacts/model.joblib` diverifikasi, salin ke `ai-service/models/model.joblib`, jalankan `pytest ai-service/tests/test_model_artifact.py`, dan ekspor ulang `contracts/ai-openapi.json` bila skema berubah.
