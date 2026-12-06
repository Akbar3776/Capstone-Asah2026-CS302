# Skema Database — Gymnasyum Smart Reminder & Follow-up (A26-CS302)

> **Sumber kebenaran:** `backend/prisma/schema.prisma` (PostgreSQL 16, Prisma 7 + `@prisma/adapter-pg`).  
> Nama tabel & kolom di database menggunakan `snake_case` (`@@map` / `@map`), sedangkan model & field Prisma di TypeScript menggunakan `camelCase`.

---

## 1. Entity-Relationship Diagram (ERD)

```mermaid
erDiagram
  admins ||--o{ reminder_status_events : "changed_by_admin_id (SET NULL)"
  customers ||--o{ bookings : "customer_id (CASCADE)"
  customers ||--o{ reminders : "customer_id (CASCADE)"
  customers ||--o| priority_predictions : "customer_id (CASCADE, UNIQUE)"
  schedules ||--o{ bookings : "schedule_id (CASCADE)"
  schedules ||--o{ reminders : "schedule_id (CASCADE)"
  reminders ||--o| drafts : "reminder_id (CASCADE, UNIQUE)"
  reminders ||--o{ reminder_status_events : "reminder_id (CASCADE)"

  admins {
    uuid id PK
    text email UK
    text password_hash
    text name
    timestamptz created_at
  }

  customers {
    uuid id PK
    varchar_100 name
    varchar_15 phone UK
    Segment segment
    int remaining_sessions
    date joined_at
    timestamptz history_changed_at
    timestamptz created_at
    timestamptz updated_at
  }

  schedules {
    uuid id PK
    varchar_100 class_name
    SessionType session_type
    timestamptz starts_at
    int duration_minutes
    varchar_100 coach_name
    varchar_100 location
    int capacity
    timestamptz created_at
    timestamptz updated_at
  }

  bookings {
    uuid id PK
    uuid schedule_id FK
    uuid customer_id FK
    AttendanceStatus attendance
    timestamptz created_at
    timestamptz updated_at
  }

  reminders {
    uuid id PK
    uuid customer_id FK
    uuid schedule_id FK
    ReminderType type
    ReminderStatus status
    timestamptz sent_at
    timestamptz closed_at
    timestamptz created_at
    timestamptz updated_at
  }

  drafts {
    uuid id PK
    uuid reminder_id FK
    varchar_1000 content
    DraftSource source
    boolean is_stale
    timestamptz created_at
    timestamptz updated_at
  }

  reminder_status_events {
    uuid id PK
    uuid reminder_id FK
    ReminderStatus from_status
    ReminderStatus to_status
    timestamptz changed_at
    uuid changed_by_admin_id FK
  }

  priority_predictions {
    uuid id PK
    uuid customer_id FK
    PriorityLabel label
    int label_rank
    float prob_low
    float prob_medium
    float prob_high
    text model_version
    jsonb features
    jsonb top_factors
    timestamptz predicted_at
  }
```

---

## 2. Daftar Enum

| Enum | Nilai | Keterangan |
|---|---|---|
| `Segment` | `LANSIA`, `IBU`, `MENENGAH_ATAS`, `UMUM` | Segmen customer untuk nada pesan GenAI/template |
| `PriorityLabel` | `LOW`, `MEDIUM`, `HIGH` | Label prioritas follow-up hasil model ML |
| `SessionType` | `GROUP_CLASS`, `PRIVATE` | Jenis sesi jadwal latihan |
| `AttendanceStatus` | `BOOKED`, `ATTENDED`, `NO_SHOW`, `CANCELLED` | Status kehadiran peserta pada booking |
| `ReminderType` | `REMINDER`, `FOLLOW_UP` | Jenis pesan reminder atau follow-up |
| `ReminderStatus` | `SCHEDULED`, `SENT`, `RESPONDED`, `NO_RESPONSE` | Siklus status reminder |
| `DraftSource` | `GEMINI`, `TEMPLATE`, `MANUAL` | Asal teks draft yang disimpan admin |

---

## 3. Definisi Tabel, Kolom & Constraint

### 3.1 `admins` (Model `Admin`)
Akun admin pengelola sistem (dibuat dari env oleh `seed.ts`; tidak ada registrasi publik).

| Kolom DB | Field Prisma | Tipe DB | Constraint / Default | Keterangan |
|---|---|---|---|---|
| `id` | `id` | `uuid` | `PRIMARY KEY`, `DEFAULT uuid()` | ID admin |
| `email` | `email` | `text` | `NOT NULL`, `UNIQUE` | Email login (dinormalisasi lowercase) |
| `password_hash` | `passwordHash` | `text` | `NOT NULL` | Hash `bcryptjs` (cost 12); tidak pernah dikembalikan ke klien |
| `name` | `name` | `text` | `NOT NULL` | Nama tampil admin |
| `created_at` | `createdAt` | `timestamptz` | `NOT NULL`, `DEFAULT now()` | Waktu pembuatan akun |

### 3.2 `customers` (Model `Customer`)
Master data pelanggan Gymnasyum (synthetic/fiktif pada prototype).

| Kolom DB | Field Prisma | Tipe DB | Constraint / Default | Keterangan |
|---|---|---|---|---|
| `id` | `id` | `uuid` | `PRIMARY KEY`, `DEFAULT uuid()` | ID customer |
| `name` | `name` | `varchar(100)` | `NOT NULL` | Nama lengkap customer |
| `phone` | `phone` | `varchar(15)` | `NOT NULL`, `UNIQUE` | Nomor WhatsApp ternormalisasi (`62...`) |
| `segment` | `segment` | `Segment` | `NOT NULL` | Segmen pelanggan |
| `remaining_sessions` | `remainingSessions` | `int` | `NOT NULL`, `DEFAULT 0` | Sisa sesi paket latihan |
| `joined_at` | `joinedAt` | `date` | `NOT NULL` | Tanggal bergabung |
| `history_changed_at` | `historyChangedAt` | `timestamptz` | `NOT NULL`, `DEFAULT now()` | Diperbarui saat histori kehadiran/respons berubah untuk mendeteksi prediksi stale |
| `created_at` | `createdAt` | `timestamptz` | `NOT NULL`, `DEFAULT now()` | Waktu pembuatan baris |
| `updated_at` | `updatedAt` | `timestamptz` | `NOT NULL`, `@updatedAt` | Waktu pembaruan terakhir |

### 3.3 `schedules` (Model `Schedule`)
Jadwal kelas/sesi latihan beserta waktu mulai dalam `timestamptz` (UTC).

| Kolom DB | Field Prisma | Tipe DB | Constraint / Default | Keterangan |
|---|---|---|---|---|
| `id` | `id` | `uuid` | `PRIMARY KEY`, `DEFAULT uuid()` | ID jadwal |
| `class_name` | `className` | `varchar(100)` | `NOT NULL` | Nama kelas atau sesi |
| `session_type` | `sessionType` | `SessionType` | `NOT NULL` | `GROUP_CLASS` atau `PRIVATE` |
| `starts_at` | `startsAt` | `timestamptz` | `NOT NULL`, `INDEX (starts_at)` | Tanggal & jam mulai sesi |
| `duration_minutes` | `durationMinutes` | `int` | `NOT NULL`, `DEFAULT 60` | Durasi sesi (menit) |
| `coach_name` | `coachName` | `varchar(100)` | Nullable | Nama pelatih |
| `location` | `location` | `varchar(100)` | Nullable | Ruangan/lokasi |
| `capacity` | `capacity` | `int` | Nullable | Kapasitas maksimal peserta |
| `created_at` | `createdAt` | `timestamptz` | `NOT NULL`, `DEFAULT now()` | Waktu pembuatan baris |
| `updated_at` | `updatedAt` | `timestamptz` | `NOT NULL`, `@updatedAt` | Waktu pembaruan terakhir |

### 3.4 `bookings` (Model `Booking`)
Pendaftaran peserta ke jadwal beserta status kehadirannya.

| Kolom DB | Field Prisma | Tipe DB | Constraint / Default | Keterangan |
|---|---|---|---|---|
| `id` | `id` | `uuid` | `PRIMARY KEY`, `DEFAULT uuid()` | ID booking |
| `schedule_id` | `scheduleId` | `uuid` | `NOT NULL`, `FK -> schedules.id (ON DELETE CASCADE)` | Referensi jadwal |
| `customer_id` | `customerId` | `uuid` | `NOT NULL`, `FK -> customers.id (ON DELETE CASCADE)` | Referensi customer |
| `attendance` | `attendance` | `AttendanceStatus` | `NOT NULL`, `DEFAULT 'BOOKED'` | Status kehadiran |
| `created_at` | `createdAt` | `timestamptz` | `NOT NULL`, `DEFAULT now()` | Waktu daftar |
| `updated_at` | `updatedAt` | `timestamptz` | `NOT NULL`, `@updatedAt` | Waktu pembaruan terakhir |

- **Unique constraint:** `UNIQUE (schedule_id, customer_id)` mencegah peserta ganda pada jadwal yang sama.

### 3.5 `reminders` (Model `Reminder`)
Entitas pengingat kelas dan follow-up untuk pasangan customer & jadwal.

| Kolom DB | Field Prisma | Tipe DB | Constraint / Default | Keterangan |
|---|---|---|---|---|
| `id` | `id` | `uuid` | `PRIMARY KEY`, `DEFAULT uuid()` | ID reminder |
| `customer_id` | `customerId` | `uuid` | `NOT NULL`, `FK -> customers.id (CASCADE)`, `INDEX` | Customer sasaran |
| `schedule_id` | `scheduleId` | `uuid` | `NOT NULL`, `FK -> schedules.id (CASCADE)`, `INDEX` | Jadwal terkait |
| `type` | `type` | `ReminderType` | `NOT NULL` | `REMINDER` atau `FOLLOW_UP` |
| `status` | `status` | `ReminderStatus` | `NOT NULL`, `DEFAULT 'SCHEDULED'`, `INDEX` | Status saat ini |
| `sent_at` | `sentAt` | `timestamptz` | Nullable | Waktu ditandai `SENT` |
| `closed_at` | `closedAt` | `timestamptz` | Nullable | Waktu ditutup (`RESPONDED` / `NO_RESPONSE`) |
| `created_at` | `createdAt` | `timestamptz` | `NOT NULL`, `DEFAULT now()` | Waktu pembuatan baris |
| `updated_at` | `updatedAt` | `timestamptz` | `NOT NULL`, `@updatedAt` | Waktu pembaruan terakhir |

### 3.6 `drafts` (Model `Draft`)
Teks pesan reminder/follow-up yang telah disimpan admin (relasi 1-ke-1 dengan `reminders`).

| Kolom DB | Field Prisma | Tipe DB | Constraint / Default | Keterangan |
|---|---|---|---|---|
| `id` | `id` | `uuid` | `PRIMARY KEY`, `DEFAULT uuid()` | ID draft |
| `reminder_id` | `reminderId` | `uuid` | `NOT NULL`, `UNIQUE`, `FK -> reminders.id (CASCADE)` | Relasi 1:1 ke reminder |
| `content` | `content` | `varchar(1000)` | `NOT NULL` | Isi pesan Bahasa Indonesia |
| `source` | `source` | `DraftSource` | `NOT NULL` | Sumber (`GEMINI`, `TEMPLATE`, atau `MANUAL`) |
| `is_stale` | `isStale` | `boolean` | `NOT NULL`, `DEFAULT false` | `true` bila jadwal terkait di-reschedule |
| `created_at` | `createdAt` | `timestamptz` | `NOT NULL`, `DEFAULT now()` | Waktu pembuatan draft |
| `updated_at` | `updatedAt` | `timestamptz` | `NOT NULL`, `@updatedAt` | Waktu penyimpanan terakhir |

### 3.7 `reminder_status_events` (Model `ReminderStatusEvent`)
Log audit setiap transisi status reminder beserta waktu dan admin pengubah.

| Kolom DB | Field Prisma | Tipe DB | Constraint / Default | Keterangan |
|---|---|---|---|---|
| `id` | `id` | `uuid` | `PRIMARY KEY`, `DEFAULT uuid()` | ID event |
| `reminder_id` | `reminderId` | `uuid` | `NOT NULL`, `FK -> reminders.id (CASCADE)`, `INDEX` | Reminder terkait |
| `from_status` | `fromStatus` | `ReminderStatus` | Nullable | `NULL` saat inisialisasi `SCHEDULED` |
| `to_status` | `toStatus` | `ReminderStatus` | `NOT NULL` | Status tujuan |
| `changed_at` | `changedAt` | `timestamptz` | `NOT NULL`, `DEFAULT now()` | Timestamp perubahan |
| `changed_by_admin_id` | `changedByAdminId` | `uuid` | Nullable, `FK -> admins.id (ON DELETE SET NULL)` | Admin pelaku transisi |

### 3.8 `priority_predictions` (Model `PriorityPrediction`)
Cache prediksi prioritas terbaru per customer beserta snapshot 9 fitur dan alasan prioritas (`top_factors`).

| Kolom DB | Field Prisma | Tipe DB | Constraint / Default | Keterangan |
|---|---|---|---|---|
| `id` | `id` | `uuid` | `PRIMARY KEY`, `DEFAULT uuid()` | ID prediksi |
| `customer_id` | `customerId` | `uuid` | `NOT NULL`, `UNIQUE`, `FK -> customers.id (CASCADE)` | Relasi 1:1 ke customer |
| `label` | `label` | `PriorityLabel` | `NOT NULL` | `LOW`, `MEDIUM`, atau `HIGH` |
| `label_rank` | `labelRank` | `int` | `NOT NULL` | `3` (`HIGH`), `2` (`MEDIUM`), `1` (`LOW`) untuk pengurutan |
| `prob_low` | `probLow` | `double precision` (`Float`) | `NOT NULL` | Probabilitas kelas `LOW` |
| `prob_medium` | `probMedium` | `double precision` (`Float`) | `NOT NULL` | Probabilitas kelas `MEDIUM` |
| `prob_high` | `probHigh` | `double precision` (`Float`) | `NOT NULL` | Probabilitas kelas `HIGH` |
| `model_version` | `modelVersion` | `text` | `NOT NULL` | Versi artefak model (mis. `random_forest-v1.0.0`) |
| `features` | `features` | `jsonb` (`Json`) | `NOT NULL` | Snapshot 9 fitur inference pada `predicted_at` |
| `top_factors` | `topFactors` | `jsonb` (`Json`) | Nullable | 2–3 faktor alasan prioritas (SHAP/coef) |
| `predicted_at` | `predictedAt` | `timestamptz` | `NOT NULL` | Waktu referensi (`asOf`) prediksi |

---

## 4. Aturan Status, Stale Draft & Proteksi Histori

1. **Mesin status reminder (`status-machine.ts`):**
   - Transisi sah hanya: `SCHEDULED → SENT`, `SENT → RESPONDED`, dan `SENT → NO_RESPONSE`.
   - `SCHEDULED → RESPONDED` / `NO_RESPONSE` serta `NO_RESPONSE → RESPONDED` ditolak `422 INVALID_TRANSITION` (untuk tindak lanjut ulang, admin membuat reminder `FOLLOW_UP` baru).
   - Transisi ke `SENT` mewajibkan draft tersimpan dan `is_stale = false` (`422 DRAFT_REQUIRED_OR_STALE`).
   - Transisi dijalankan atomik (`UPDATE ... WHERE id=$1 AND status=$expected` + insert `reminder_status_events` dalam satu transaksi; konflik paralel mengembalikan `409 STATUS_CONFLICT`).
2. **Aturan draft stale saat reschedule (`schedules.service.ts`):**
   - Perubahan `starts_at` pada jadwal menandai `drafts.is_stale = true` untuk seluruh reminder berstatus `SCHEDULED` pada jadwal tersebut.
   - Reminder yang sudah `SENT`/`RESPONDED`/`NO_RESPONSE` tidak diubah; perubahan non-waktu (mis. `location` atau `coach_name`) tidak menandai stale.
3. **Aturan prediksi prioritas stale:**
   - Prediksi customer dianggap stale apabila belum ada baris `priority_predictions`, `customer.history_changed_at > predicted_at`, atau `predicted_at < awal hari ini WIB` (`00:00 WIB`).
4. **Proteksi histori model (`409`):**
   - Reminder dengan status selain `SCHEDULED` ditolak dihapus (`409 REMINDER_LOCKED`) maupun diubah (`409 REMINDER_LOCKED`).
   - Jadwal yang sudah dimulai dan memiliki booking berkehadiran tercatat (`ATTENDED` / `NO_SHOW` / `CANCELLED`) ditolak dihapus (`409 SCHEDULE_LOCKED`).
