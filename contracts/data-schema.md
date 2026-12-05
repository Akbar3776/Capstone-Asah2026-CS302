# Kontrak Skema Data CSV & Pemetaan Tabel DB

Dokumen ini mendefinisikan struktur berkas dataset synthetic/cleaned di `data/` serta pemetaannya ke tabel PostgreSQL (`backend/prisma/schema.prisma`). Seluruh ID entitas berupa **UUID v4 (RFC 4122)** dan dipakai apa adanya saat proses seed (D-27).

---

## 1. Berkas Dataset (`data/synthetic/`, `data/cleaned/`, `backend/tests/fixtures/mini-dataset/`)

### 1.1 `customers.csv` → tabel `customers`

| Kolom CSV | Tipe | Kolom DB | Aturan & Constraint |
|---|---|---|---|
| `customer_id` | UUID string | `id` | Wajib, unik, UUID v4 valid |
| `name` | string (1..100) | `name` | Wajib, non-blank |
| `phone` | string (10..15) | `phone` | Wajib, unik, hanya digit, format synthetic `^6280000\d{6}$` |
| `segment` | enum `Segment` | `segment` | `LANSIA` \| `IBU` \| `MENENGAH_ATAS` \| `UMUM` |
| `remaining_sessions` | int (`>=0`) | `remaining_sessions` | Bilangan bulat non-negatif (default `0`) |
| `joined_at` | date (`YYYY-MM-DD`) | `joined_at` | Tanggal bergabung (WIB), tidak melebihi `dataset_end_date` |

### 1.2 `schedules.csv` → tabel `schedules`

| Kolom CSV | Tipe | Kolom DB | Aturan & Constraint |
|---|---|---|---|
| `schedule_id` | UUID string | `id` | Wajib, unik, UUID v4 valid |
| `class_name` | string (1..100) | `class_name` | Wajib, non-blank |
| `session_type` | enum `SessionType` | `session_type` | `GROUP_CLASS` \| `PRIVATE` |
| `starts_at` | ISO-8601 (`+07:00`) | `starts_at` | Wajib, timestamp ber-offset `+07:00` (WIB) |
| `duration_minutes` | int (`15..240`) | `duration_minutes` | Wajib, rentang `15..240` |
| `coach_name` | string? (`<=100`) | `coach_name` | Opsional (string kosong → `null` di DB) |
| `location` | string? (`<=100`) | `location` | Opsional (string kosong → `null` di DB) |
| `capacity` | int? (`1..100`) | `capacity` | Opsional (kosong → `null` di DB) |

### 1.3 `bookings.csv` → tabel `bookings`

| Kolom CSV | Tipe | Kolom DB | Aturan & Constraint |
|---|---|---|---|
| `booking_id` | UUID string | `id` | Wajib, unik, UUID v4 valid |
| `schedule_id` | UUID string | `schedule_id` | Wajib, FK ke `schedules.csv(schedule_id)` |
| `customer_id` | UUID string | `customer_id` | Wajib, FK ke `customers.csv(customer_id)` |
| `attendance` | enum `AttendanceStatus` | `attendance` | `BOOKED` \| `ATTENDED` \| `NO_SHOW` \| `CANCELLED` |

Constraint unik: pasangan `(schedule_id, customer_id)` harus unik.

### 1.4 `reminders.csv` → tabel `reminders`

| Kolom CSV | Tipe | Kolom DB | Aturan & Constraint |
|---|---|---|---|
| `reminder_id` | UUID string | `id` | Wajib, unik, UUID v4 valid |
| `customer_id` | UUID string | `customer_id` | Wajib, FK ke `customers.csv(customer_id)` |
| `schedule_id` | UUID string | `schedule_id` | Wajib, FK ke `schedules.csv(schedule_id)` |
| `type` | enum `ReminderType` | `type` | `REMINDER` \| `FOLLOW_UP` |
| `status` | enum `ReminderStatus` | `status` | `SCHEDULED` \| `SENT` \| `RESPONDED` \| `NO_RESPONSE` |
| `created_at` | ISO-8601 (`+07:00`) | `created_at` | Wajib |
| `sent_at` | ISO-8601? (`+07:00`) | `sent_at` | Kosong bila `SCHEDULED`; wajib bila status selain `SCHEDULED` |
| `closed_at` | ISO-8601? (`+07:00`) | `closed_at` | Kosong bila `SCHEDULED`/`SENT`; wajib bila `RESPONDED`/`NO_RESPONSE` |

### 1.5 `meta.json`

Menyimpan metadata dataset:

```json
{
  "dataset_end_date": "2026-11-30",
  "seed": 42,
  "customers": 600
}
```

Field `dataset_end_date` (`YYYY-MM-DD`) wajib ada karena dipakai oleh `backend/prisma/seed.ts` untuk menghitung penggeseran tanggal (`shift = SEED_ANCHOR_DATE - dataset_end_date`).

---

## 2. Aturan Konsistensi Data

1. **Integritas referensial:** setiap `schedule_id` dan `customer_id` pada `bookings.csv` dan `reminders.csv` harus eksis di `schedules.csv` dan `customers.csv`.
2. **Konsistensi status reminder:**
   - `status == SCHEDULED` ⇒ `sent_at` kosong **dan** `closed_at` kosong.
   - `status == SENT` ⇒ `sent_at` terisi (`sent_at >= created_at`) **dan** `closed_at` kosong.
   - `status IN (RESPONDED, NO_RESPONSE)` ⇒ `sent_at` terisi (`sent_at >= created_at`) **dan** `closed_at` terisi dengan `closed_at >= sent_at`.
3. **Konsistensi jadwal & kehadiran:**
   - Untuk jadwal setelah `dataset_end_date` (`starts_at > dataset_end_date 23:59:59+07:00`), `attendance` hanya boleh `BOOKED` atau `CANCELLED` (tidak boleh `ATTENDED` atau `NO_SHOW`).
   - Sebagian kecil (~3%) booking lampau dibiarkan `BOOKED` untuk mensimulasikan kehadiran yang belum dicatat admin (sesuai aturan fitur §4.1 `contracts/domain.md`).
4. **Kronologi tanggal customer:** `joined_at` tidak lebih besar daripada tanggal `starts_at` booking customer tersebut (kecuali jadwal masa depan yang dibuat saat baru bergabung).
5. **Privasi (X-3, D-10):** seluruh nama bersifat fiktif (`Faker("id_ID")`) dan nomor telepon memakai prefiks fiktif `6280000xxxxxx`.
