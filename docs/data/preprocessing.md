# Dokumentasi Pembersihan Data & Preprocessing (`T74`)

Dokumen ini mencatat tahapan pembersihan data kotor (`data/raw/` → `data/cleaned/`) menggunakan `ml/clean.py` serta persiapan fitur sebelum pemodelan (`T18`). Dataset kanonik untuk training tetap berasal dari `data/synthetic/`, sedangkan `data/raw/` dan `data/cleaned/` membuktikan seluruh mekanisme pembersihan berjalan idempoten dan lolos `ml.validate`.

---

## 1. Ringkasan Pembersihan Data (`data/cleaned/clean_report.json`)

Perintah eksekusi:

```bash
python -m ml.generate --seed 42 --end-date 2026-11-30 --dirty --out data/raw
python -m ml.clean data/raw --out data/cleaned
python -m ml.validate data/cleaned
```

### 1.1 Langkah Pembersihan Berurutan

| Urutan | Langkah (`clean_report.json`) | Aturan Penanganan | Alasan | Baris Terdampak |
|---|---|---|---|---:|
| 1 | `normalize_whitespace` | Hapus spasi berlebih di awal/akhir serta spasi ganda pada `name` dan `class_name`. | Mencegah duplikasi semu dan kegagalan pencocokan nama pada UI/draft. | 21 |
| 2 | `normalize_phones` | Hapus karakter non-digit dan ubah awalan `0…` atau `+62…` menjadi `62…`. | Menyeragamkan format telepon sesuai kontrak `^6280000\d{6}$`. | 16 |
| 3 | `deduplicate_rows` | Hapus duplikat identik, duplikat primary key, duplikat nomor telepon, dan duplikat pasangan `(schedule_id, customer_id)`. | Menjaga integritas unik tabel dan mencegah penghitungan ganda pada agregasi fitur. | 317 |
| 4 | `clip_numeric_ranges` | Klip `duration_minutes` ke rentang `15..240`, `remaining_sessions >= 0`, dan `capacity` ke `1..100`. | Menangani outlier ekstrem input jadwal (mis. 5 atau 360 menit) tanpa membuang histori valid. | 12 |
| 5 | `fix_status_and_timestamps` | Kosongkan `sent_at`/`closed_at` tak valid pada status `SCHEDULED`/`SENT`, tukar `sent_at` ↔ `closed_at` bila `closed_at < sent_at`, selaraskan `created_at <= sent_at`, dan kembalikan kehadiran masa depan yang terisi ke `BOOKED`. | Menjamin konsistensi mesin status dan kronologi waktu bisnis WIB. | 74 |
| 6 | `drop_missing_or_invalid` | Buang baris dengan kolom wajib kosong/null atau format tanggal/telepon tidak dapat dipulihkan. | Kolom wajib seperti `name` atau `class_name` tidak dapat diimputasi secara aman. | 16 |
| 7 | `drop_orphan_fk` | Buang baris `bookings` dan `reminders` yang merujuk `customer_id` atau `schedule_id` yang terhapus pada langkah 6. | Menjaga integritas referensial 100% antar tabel sebelum pemodelan. | 430 |

### 1.2 Dampak Jumlah Baris per Tabel

| Tabel | Sebelum (`data/raw`) | Sesudah (`data/cleaned`) | Kehilangan Baris (%) |
|---|---:|---:|---:|
| `customers.csv` | 606 | 596 | 1.65% |
| `schedules.csv` | 1,596 | 1,569 | 1.69% |
| `bookings.csv` | 15,433 | 15,066 | 2.38% |
| `reminders.csv` | 14,974 | 14,615 | 2.40% |

Seluruh tabel memiliki kehilangan baris `<= 5%` dan lolos validasi akhir (`ml.validate data/cleaned` exit `0`, 0 isu). Menjalankan ulang `ml.clean` pada hasil `data/cleaned` menghasilkan keluaran identik (idempoten).

---

## 2. Tahapan Preprocessing Fitur (`T18` — `ml/features.py`)

Setelah data tervalidasi bersih, ekstraksi fitur pada timestamp referensi `as_of` menerapkan aturan kontrak `contracts/domain.md` §4:

1. **Isolasi anti-kebocoran:** hanya booking dengan `starts_at <= as_of` dan reminder dengan timestamp terkait `<= as_of` yang diikutkan. Booking lampau berstatus `BOOKED` diabaikan.
2. **Penanganan penyebut nol:** fitur rasio (`no_show_rate_90d`, `cancel_rate_90d`, `response_rate_90d`) diisi `0.0` bila jumlah kejadian penyebut sama dengan nol.
3. **Pembatasan rentang (`days_since_last_visit`):** dibatasi ke `0..365`; customer yang belum pernah hadir memakai `min(365, tenure_days)`.
4. **Penghilangan kolom raw non-fitur:** `remaining_sessions` tidak dimasukkan ke matriks fitur karena berisiko membocorkan kondisi masa depan (`D-25`, `Q-04`).
5. **Standardisasi di pipeline model (`T20`):** hanya dilakukan pada model linier (`LogisticRegression` dengan `StandardScaler`) di dalam `sklearn.pipeline.Pipeline` menggunakan parameter split train saja.
