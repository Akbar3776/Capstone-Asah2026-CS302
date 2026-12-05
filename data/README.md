# Data Dictionary — Dataset Synthetic Gymnasyum (`data/synthetic/`)

> **Pernyataan Privasi:** Dataset ini **tidak memuat data pribadi asli** (PP X-3, UC-N4). Seluruh nama customer dibuat secara acak dengan `Faker("id_ID")` dan seluruh nomor telepon memakai prefiks fiktif `6280000xxxxxx` (13 digit, D-10).

## 1. Gambaran Umum Berkas

Dataset kanonik terletak di `data/synthetic/` (600 customer, histori ±190 hari sebelum `dataset_end_date` `2026-11-30` ditambah jadwal 14 hari ke depan hingga `2026-12-14`, D-14). Seluruh ID entitas menggunakan UUID v4 deterministik dari seed (`--seed 42`) dan dipakai apa adanya saat proses seed database (D-27).

### Cara Regenerasi

```bash
python -m ml.generate --seed 42 --customers 600 --months 6 --end-date 2026-11-30 --out data/synthetic
```

---

## 2. Kamus Kolom per Berkas

### 2.1 `customers.csv`

| Kolom | Tipe | Satuan / Format | Rentang / Nilai | Nullable | Contoh | Keterangan & Relasi |
|---|---|---|---|---|---|---|
| `customer_id` | UUID string | UUID v4 | Unik | Tidak | `10000000-0000-4000-8000-000000000001` | Primary key, dirujuk `bookings` & `reminders` |
| `name` | string | Teks (1–100 karakter) | Non-blank | Tidak | `Siti Aminah` | Nama fiktif (`Faker("id_ID")`) |
| `phone` | string | 13 digit (`^6280000\d{6}$`) | Unik | Tidak | `6280000000001` | Nomor WhatsApp fiktif (unik) |
| `segment` | enum string | `Segment` | `IBU`, `LANSIA`, `MENENGAH_ATAS`, `UMUM` | Tidak | `LANSIA` | Segmen target customer Gymnasyum |
| `remaining_sessions` | integer | Jumlah sesi | `>= 0` | Tidak | `8` | Sisa paket sesi (tidak dipakai sebagai fitur model, D-25) |
| `joined_at` | date | `YYYY-MM-DD` (WIB) | `<= dataset_end_date` | Tidak | `2026-06-01` | Tanggal bergabung customer |

### 2.2 `schedules.csv`

| Kolom | Tipe | Satuan / Format | Rentang / Nilai | Nullable | Contoh | Keterangan & Relasi |
|---|---|---|---|---|---|---|
| `schedule_id` | UUID string | UUID v4 | Unik | Tidak | `20000000-0000-4000-8000-000000000001` | Primary key, dirujuk `bookings` & `reminders` |
| `class_name` | string | Teks (1–100 karakter) | Non-blank | Tidak | `Senam Sehat Pagi` | Nama kelas / sesi latihan |
| `session_type` | enum string | `SessionType` | `GROUP_CLASS`, `PRIVATE` | Tidak | `GROUP_CLASS` | Jenis sesi latihan |
| `starts_at` | datetime | ISO-8601 `+07:00` (WIB) | Histori ≥180 hari s.d. +14 hari | Tidak | `2026-11-25T07:00:00+07:00` | Waktu mulai sesi dalam zona waktu WIB |
| `duration_minutes` | integer | Menit | `15..240` | Tidak | `60` | Durasi sesi latihan |
| `coach_name` | string | Teks (≤100 karakter) | Opsional | Ya | `Coach Sari` | Nama pelatih / instruktur |
| `location` | string | Teks (≤100 karakter) | Opsional | Ya | `Studio A` | Lokasi / ruang kelas |
| `capacity` | integer | Orang | `1..100` (kosong = tanpa batas) | Ya | `15` | Kapasitas maksimal peserta (`1` untuk `PRIVATE`) |

### 2.3 `bookings.csv`

| Kolom | Tipe | Satuan / Format | Rentang / Nilai | Nullable | Contoh | Keterangan & Relasi |
|---|---|---|---|---|---|---|
| `booking_id` | UUID string | UUID v4 | Unik | Tidak | `30000000-0000-4000-8000-000000000001` | Primary key |
| `schedule_id` | UUID string | UUID v4 | Eksis di `schedules.csv` | Tidak | `20000000-0000-4000-8000-000000000001` | Foreign key ke `schedules.schedule_id`; `(schedule_id, customer_id)` unik |
| `customer_id` | UUID string | UUID v4 | Eksis di `customers.csv` | Tidak | `10000000-0000-4000-8000-000000000002` | Foreign key ke `customers.customer_id` |
| `attendance` | enum string | `AttendanceStatus` | `BOOKED`, `ATTENDED`, `NO_SHOW`, `CANCELLED` | Tidak | `ATTENDED` | Status kehadiran; jadwal masa depan hanya `BOOKED` / `CANCELLED` |

### 2.4 `reminders.csv`

| Kolom | Tipe | Satuan / Format | Rentang / Nilai | Nullable | Contoh | Keterangan & Relasi |
|---|---|---|---|---|---|---|
| `reminder_id` | UUID string | UUID v4 | Unik | Tidak | `40000000-0000-4000-8000-000000000001` | Primary key |
| `customer_id` | UUID string | UUID v4 | Eksis di `customers.csv` | Tidak | `10000000-0000-4000-8000-000000000002` | Foreign key ke `customers.customer_id` |
| `schedule_id` | UUID string | UUID v4 | Eksis di `schedules.csv` | Tidak | `20000000-0000-4000-8000-000000000001` | Foreign key ke `schedules.schedule_id` |
| `type` | enum string | `ReminderType` | `REMINDER`, `FOLLOW_UP` | Tidak | `REMINDER` | Tipe pesan pengingat / tindak lanjut |
| `status` | enum string | `ReminderStatus` | `SCHEDULED`, `SENT`, `RESPONDED`, `NO_RESPONSE` | Tidak | `RESPONDED` | Siklus hidup status reminder |
| `created_at` | datetime | ISO-8601 `+07:00` (WIB) | `<= dataset_end_date` | Tidak | `2026-11-24T07:00:00+07:00` | Waktu pembuatan reminder |
| `sent_at` | datetime | ISO-8601 `+07:00` (WIB) | `>= created_at` | Ya (kosong saat `SCHEDULED`) | `2026-11-24T08:00:00+07:00` | Waktu pesan ditandai terkirim |
| `closed_at` | datetime | ISO-8601 `+07:00` (WIB) | `>= sent_at` | Ya (kosong saat `SCHEDULED`/`SENT`) | `2026-11-24T12:00:00+07:00` | Waktu respons atau penutupan status akhir |

### 2.5 `meta.json`

| Field | Tipe | Contoh | Keterangan |
|---|---|---|---|
| `dataset_end_date` | date string (`YYYY-MM-DD`) | `"2026-11-30"` | Tanggal akhir periode histori; dipakai `seed.ts` menghitung penggeseran tanggal |
| `seed` | integer | `42` | Seed PRNG yang digunakan saat generasi |
| `customers` | integer | `600` | Jumlah customer yang dihasilkan |
