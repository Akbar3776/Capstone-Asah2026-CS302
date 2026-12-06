# Laporan Kecocokan Fitur & Label Aplikasi vs Pipeline ML (T75)

## Ringkasan Eksekusi

| Parameter | Nilai |
|---|---|
| Timestamp `as_of` | `2026-12-06T10:12:16.024Z` (`2026-12-06T17:12:16.024+07:00` WIB) |
| Anchor date (`SEED_ANCHOR_DATE`) | `2026-12-06` |
| Sumber data | `data/synthetic/` (600 customer, digeser +6 hari dari `dataset_end_date: 2026-11-30`) |
| Database uji paritas | `gymnasyum_parity` (DB terisolasi terpisah dari `gymnasyum` dan `gymnasyum_test`) |
| Model AI | `random_forest-v1.0.0` (`ai-service/models/model.joblib`, dilayani via container lokal `127.0.0.1:7860`) |
| Jumlah customer diperiksa | **600** (seluruh populasi dataset synthetic) |
| Selisih fitur (toleransi `±1e-6`, 9 fitur × 600 customer = 5.400 nilai) | **0** (`missing_customers = 0`) |
| Kecocokan label (`priority_predictions.label` vs prediksi offline) | **600 / 600 cocok (`label_mismatches = 0`)** |

## Rincian Verifikasi

1. **Fitur Backend (`computeFeatures`) vs Pipeline ML (`ml.features.compute_features`):**
   - Seluruh 9 fitur (`days_since_last_visit`, `visits_30d`, `visits_90d`, `no_show_rate_90d`, `cancel_rate_90d`, `reminders_sent_90d`, `response_rate_90d`, `consecutive_no_response`, `tenure_days`) dievaluasi pada `as_of` yang sama (`2026-12-06T10:12:16.024Z`) menggunakan pergeseran tanggal identik (`anchor_date = 2026-12-06`).
   - Hasil perbandingan per customer per fitur menunjukkan **0 selisih** di luar batas toleransi `±1e-6`.
2. **Label Aplikasi (DB `priority_predictions`) vs Model Offline (`ai-service/models/model.joblib`):**
   - Backend memanggil layanan AI (`ai-service` container lokal di `127.0.0.1:7860`) lewat `refreshPriorities(..., { force: true })` untuk menghitung prediksi semua 600 customer ke DB `gymnasyum_parity`.
   - `ml/parity_check.py` menjalankan inferensi offline dari artefak `ai-service/models/model.joblib` pada fitur yang sama dan membandingkannya dengan kolom `priority_predictions.label` di DB.
   - Hasil perbandingan menunjukkan **600 / 600 label identik** (`0` perbedaan).

## Perintah Reproduksi

```bash
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5433/gymnasyum_parity \
  npm --prefix backend run export:features -- --out ../data/processed/app_features.json
python -m ml.parity_check data/processed/app_features.json
```

> Catatan isolasi: Verifikasi ini dijalankan pada database terpisah `gymnasyum_parity` dan container `gai-parity` (`127.0.0.1:7860`, dihentikan segera setelah refresh) sehingga DB `gymnasyum` dan `gymnasyum_test` tidak tersentuh sama sekali.
