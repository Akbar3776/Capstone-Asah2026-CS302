# Kontrak Backend REST API (`backend/`)

Semua payload JSON backend menggunakan **`camelCase`** dengan prefiks `/api`. Aturan enum, timezone (`Asia/Jakarta`, WIB UTC+7), mesin status, dan stale prediksi mengikuti [contracts/domain.md](domain.md).

---

## 1. Autentikasi, Cookie & Rate Limit

- **Mekanisme sesi (Q-03):** JWT HS256 (`JWT_SECRET` ≥32 karakter, masa berlaku `8h`) disimpan di cookie bernama **`session`** dengan atribut `HttpOnly; SameSite=Lax; Path=/` (ditambah `Secure` saat `NODE_ENV=production`).
- **Same-origin:** di mode demo/produksi lokal (`D-31`), `backend` menyajikan `web/dist` sekaligus melayani `/api/*` di `127.0.0.1:3000` di balik Cloudflare Tunnel (`https://gymnasyum.akbar3776.me`, tanpa CORS); di pengembangan lokal via proxy Vite `/api` → `http://localhost:3000`.
- **Cakupan wajib login:** seluruh endpoint `/api/*` kecuali `GET /api/health` dan `POST /api/auth/login` wajib menyertakan cookie `session` yang valid; jika tidak ada / tidak valid / kedaluwarsa → `401 UNAUTHENTICATED`.
- **Rate limit:**
  - `POST /api/auth/login`: maksimal **10 percobaan gagal** per 15 menit per kombinasi `email + IP` (`skipSuccessfulRequests: true`) → `429 RATE_LIMITED`.
  - API umum (`/api/*`): maksimal **300 permintaan/menit** per IP → `429 RATE_LIMITED`.
  - Menggunakan `app.set('trust proxy', env.TRUST_PROXY_HOPS)`.
- **Batas body JSON:** `100kb` (melebihi → `413 PAYLOAD_TOO_LARGE`).

---

## 2. Format Error Standar & Pemetaan Kode Error

Setiap respons error (4xx/5xx) selalu berbentuk:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Input tidak valid.",
    "details": {
      "fieldErrors": {
        "phone": ["Nomor telepon hanya boleh berisi angka"]
      }
    }
  }
}
```

Field `details` bersifat opsional (wajib ada pada `VALIDATION_ERROR` dengan kunci `fieldErrors`). Parameter path `:id` yang bukan UUID valid selalu mengembalikan `404 NOT_FOUND`.

| Kode Error | HTTP Status | Kondisi & Endpoint Terkait |
|---|---|---|
| `BAD_JSON` | `400` | Body JSON tidak dapat di-parse (`POST /api/auth/login`, `POST /api/customers`, seluruh endpoint JSON) |
| `UNAUTHENTICATED` | `401` | Cookie `session` tidak ada, tidak valid, atau kedaluwarsa (`GET /api/auth/me`, semua endpoint terlindungi) |
| `INVALID_CREDENTIALS` | `401` | Email atau kata sandi salah — pesan identik (`POST /api/auth/login`) |
| `NOT_FOUND` | `404` | Resource tidak ditemukan atau `:id` bukan UUID valid (`GET/PATCH/DELETE /api/customers/:id`, `/api/schedules/:id`, `/api/reminders/:id`, `/api/bookings/:id`) |
| `PHONE_TAKEN` | `409` | Nomor telepon setelah normalisasi sudah terdaftar (`POST /api/customers`, `PATCH /api/customers/:id`) |
| `ALREADY_PARTICIPANT` | `409` | Customer sudah terdaftar di jadwal tersebut (`POST /api/schedules/:id/participants`) |
| `CAPACITY_FULL` | `409` | Jumlah peserta mencapai `capacity` jadwal (`POST /api/schedules/:id/participants`) |
| `REMINDER_LOCKED` | `409` | Upaya mengubah/menghapus reminder atau menyimpan draft ketika status reminder bukan `SCHEDULED` (`PATCH/DELETE /api/reminders/:id`, `PUT /api/reminders/:id/draft`, `POST /api/reminders/:id/draft/generate`) |
| `SCHEDULE_LOCKED` | `409` | Jadwal sudah mulai dan memiliki kehadiran tercatat `ATTENDED`/`NO_SHOW` (`PATCH/DELETE /api/schedules/:id`) |
| `STATUS_CONFLICT` | `409` | Race condition saat transisi status atomik (`POST /api/reminders/:id/status`) |
| `PAYLOAD_TOO_LARGE` | `413` | Body request melebihi `100kb` (seluruh endpoint `POST`/`PUT`/`PATCH`) |
| `VALIDATION_ERROR` | `422` | Skema input zod gagal; memuat `details.fieldErrors` (seluruh endpoint dengan body/query tervalidasi, mis. `POST /api/customers`, `POST /api/schedules`) |
| `INVALID_TRANSITION` | `422` | Transisi status reminder di luar aturan (`POST /api/reminders/:id/status`) |
| `DRAFT_REQUIRED` | `422` | Transisi ke `SENT` ketika draft belum ada, kosong, atau `isStale=true` (`POST /api/reminders/:id/status`) |
| `DRAFT_EMPTY` | `422` | Konten draft kosong setelah trim (`PUT /api/reminders/:id/draft`) |
| `SCHEDULE_IN_PAST` | `422` | Tanggal/jam jadwal tidak lebih besar dari waktu sekarang, atau menambah peserta/reminder ke jadwal lampau (`POST/PATCH /api/schedules`, `POST /api/schedules/:id/participants`, `POST /api/reminders`, `POST /api/reminders/:id/draft/generate`) |
| `RATE_LIMITED` | `429` | Melebihi batas percobaan gagal login atau batas umum API (`POST /api/auth/login`, seluruh `/api/*`) |
| `AI_BAD_RESPONSE` | `502` | Respons `ai-service` gagal validasi zod atau 4xx selain 401 (`POST /api/priorities/refresh`, `POST /api/reminders/:id/draft/generate`) |
| `AI_SERVICE_UNAVAILABLE` | `503` | `ai-service` timeout, jaringan gagal, 5xx, atau 401 key salah (`POST /api/priorities/refresh`, `POST /api/reminders/:id/draft/generate`) |
| `INTERNAL` | `500` | Kesalahan tak terduga server tanpa membocorkan stack trace (seluruh endpoint) |

---

## 3. Konvensi Pagination

Query parameter standar untuk daftar: `?page=1&pageSize=20` (`page >= 1`, `pageSize` `1..100`).

```json
{
  "data": [],
  "pagination": {
    "page": 1,
    "pageSize": 20,
    "totalItems": 42,
    "totalPages": 3
  }
}
```

---

## 4. Daftar Endpoint

| Endpoint | Ringkasan | Auth |
|---|---|---|
| `GET /api/health` | Health check backend (`{status:"ok"}`) | Publik |
| `POST /api/auth/login` | Login admin + set cookie `session` | Publik |
| `POST /api/auth/logout` | Logout + hapus cookie `session` (`204`) | Wajib |
| `GET /api/auth/me` | Profil admin yang sedang login | Wajib |
| `GET /api/customers` | Daftar customer + filter/urut/pagination + prioritas | Wajib |
| `POST /api/customers` | Tambah customer baru | Wajib |
| `POST /api/customers/import` | Impor massal customer dari CSV (maks 500 baris, all-or-nothing) | Wajib |
| `GET /api/customers/:id` | Detail customer + prioritas + histori kehadiran & reminder | Wajib |
| `PATCH /api/customers/:id` | Ubah data customer parsial | Wajib |
| `DELETE /api/customers/:id` | Hapus customer (cascade) | Wajib |
| `GET /api/schedules` | Daftar jadwal (default mendatang) + `participantCount` | Wajib |
| `POST /api/schedules` | Buat jadwal sesi/group class baru | Wajib |
| `GET /api/schedules/:id` | Detail jadwal + daftar peserta, kehadiran & prioritas | Wajib |
| `PATCH /api/schedules/:id` | Ubah/reschedule jadwal (menandai draft `SCHEDULED` stale) | Wajib |
| `DELETE /api/schedules/:id` | Hapus jadwal (terlindung bila berkehadiran tercatat) | Wajib |
| `POST /api/schedules/:id/participants` | Tambah peserta + buat booking & reminder `SCHEDULED` | Wajib |
| `DELETE /api/schedules/:id/participants/:customerId` | Keluarkan peserta + hapus reminder `SCHEDULED` pasangan | Wajib |
| `PATCH /api/bookings/:id` | Catat/ubah kehadiran peserta | Wajib |
| `GET /api/reminders` | Daftar reminder + filter status/tipe/jadwal/customer/tanggal | Wajib |
| `POST /api/reminders` | Buat reminder baru (`SCHEDULED`) + event awal | Wajib |
| `GET /api/reminders/:id` | Detail reminder + customer + jadwal + draft + timeline event | Wajib |
| `PATCH /api/reminders/:id` | Ubah tipe atau jadwal reminder (`SCHEDULED` saja) | Wajib |
| `DELETE /api/reminders/:id` | Hapus reminder (`SCHEDULED` saja) | Wajib |
| `POST /api/reminders/:id/status` | Transisi status atomik + tulis event + set `historyChangedAt` | Wajib |
| `PUT /api/reminders/:id/draft` | Simpan draft manual/suntingan + hapus flag stale | Wajib |
| `POST /api/reminders/:id/draft/generate` | Panggil AI `/generate-draft` (tanpa menyimpan ke DB) | Wajib |
| `POST /api/priorities/refresh` | Hitung fitur SQL + panggil AI `/predict` + upsert prediksi | Wajib |
| `GET /api/dashboard/summary` | Ringkasan dashboard (Phase 7 tambahan) | Wajib |

---

## 5. Spesifikasi Detail per Modul

### 5.1 Health & Auth

#### `GET /api/health`
- Response `200`: `{"status": "ok"}`

#### `POST /api/auth/login`
- Body: `{"email": string (email valid), "password": string (1..200)}`
- Validasi kosong → `422 VALIDATION_ERROR` dengan `fieldErrors.email` / `fieldErrors.password` berbahasa Indonesia.
- Gagal kredensial → `401 INVALID_CREDENTIALS` (`"Email atau kata sandi salah."`).
- Sukses → `200` + `Set-Cookie: session=<jwt>; HttpOnly; SameSite=Lax; Path=/` (`; Secure` di prod):
  ```json
  {
    "admin": {
      "id": "00000000-0000-4000-8000-000000000001",
      "email": "admin@gymnasyum.local",
      "name": "Admin Gymnasyum"
    }
  }
  ```

#### `POST /api/auth/logout`
- Response `204 No Content` + hapus cookie `session`.

#### `GET /api/auth/me`
- Response `200`: `{"admin": {"id": "...", "email": "...", "name": "..."}}` (tidak pernah memuat `passwordHash`).

---

### 5.2 Customers (U-02, U-10)

#### Aturan Validasi Input Customer
- `name`: wajib, `trim()`, panjang `1..100` (kosong → `422` `fieldErrors.name`: `"Nama wajib diisi"`).
- `phone`: wajib, normalisasi (hapus spasi dan `-`, awalan `+62` atau `0` diubah menjadi `62`), harus cocok `^62\d{8,13}$` (10–15 digit). Jika ada huruf → `422` `fieldErrors.phone`: `"Nomor telepon hanya boleh berisi angka"`. Duplikat → `409 PHONE_TAKEN`.
- `segment`: enum `LANSIA | IBU | MENENGAH_ATAS | UMUM`.
- `remainingSessions`: integer `0..500` (default `0`).
- `joinedAt`: string tanggal `YYYY-MM-DD`, tidak melebihi hari ini WIB (default hari ini WIB).

#### `GET /api/customers`
- Query: `q?`, `segment?`, `priority?` (`HIGH|MEDIUM|LOW|NONE`), `needsFollowUp?` (`true|false`, filter customer yang reminder tertutup terakhirnya berstatus `NO_RESPONSE`), `sortBy?` (`priority|name|createdAt`, default `priority`), `sortOrder?` (`asc|desc`), `page?`, `pageSize?`.
- Pengurutan default `sortBy=priority`: `labelRank DESC, probHigh DESC, name ASC` (customer tanpa prediksi di urutan terbawah).
- Response `200`:
  ```json
  {
    "data": [
      {
        "id": "10000000-0000-4000-8000-000000000001",
        "name": "Siti Aminah",
        "phone": "6280000000001",
        "segment": "LANSIA",
        "remainingSessions": 4,
        "joinedAt": "2026-06-01",
        "lastVisitAt": "2026-11-25T00:00:00.000Z",
        "lastReminderStatus": "NO_RESPONSE",
        "priority": {
          "label": "HIGH",
          "probabilities": { "LOW": 0.05, "MEDIUM": 0.15, "HIGH": 0.8 },
          "predictedAt": "2026-12-06T01:00:00.000Z",
          "isStale": false
        }
      }
    ],
    "pagination": { "page": 1, "pageSize": 20, "totalItems": 1, "totalPages": 1 }
  }
  ```

#### `POST /api/customers`
- Body: `{name, phone, segment, remainingSessions?, joinedAt?}` → `201` `{customer}`.

#### `POST /api/customers/import` (Tambahan — T98)
- Body: `{"csv": string}` (di bawah batas body `100kb`, maksimal `500` baris data).
- Header CSV wajib persis: `name,phone,segment,remaining_sessions,joined_at`.
- Setiap baris divalidasi dengan aturan `POST /api/customers` (normalisasi telepon `62...`, enum segmen, sisa sesi `>= 0`, `joined_at` `YYYY-MM-DD`).
- Mode *all-or-nothing*: bila ada header salah, file kosong, `>500` baris, baris invalid, atau nomor telepon duplikat (di dalam file maupun sudah ada di DB), seluruh impor ditolak dengan `422 IMPORT_INVALID` dan `details.rows: [{ line, field, message }]` (header = baris 1), tanpa data tersimpan.
- Semua valid → satu transaksi `createMany`, response `201 {"created": n}`. Customer baru belum memiliki prediksi prioritas hingga admin memicu `POST /api/priorities/refresh`.

#### `GET /api/customers/:id`
- Response `200`:
  ```json
  {
    "customer": {
      "id": "10000000-0000-4000-8000-000000000001",
      "name": "Siti Aminah",
      "phone": "6280000000001",
      "segment": "LANSIA",
      "remainingSessions": 4,
      "joinedAt": "2026-06-01"
    },
    "priority": {
      "label": "HIGH",
      "probabilities": { "LOW": 0.05, "MEDIUM": 0.15, "HIGH": 0.8 },
      "predictedAt": "2026-12-06T01:00:00.000Z",
      "isStale": false,
      "features": {
        "days_since_last_visit": 45,
        "visits_30d": 0,
        "visits_90d": 1,
        "no_show_rate_90d": 0.5,
        "cancel_rate_90d": 0.0,
        "reminders_sent_90d": 3,
        "response_rate_90d": 0.0,
        "consecutive_no_response": 3,
        "tenure_days": 180
      },
      "topFactors": [
        {
          "feature": "days_since_last_visit",
          "value": 45,
          "direction": "up",
          "text": "Sudah 45 hari tidak datang"
        },
        {
          "feature": "consecutive_no_response",
          "value": 3,
          "direction": "up",
          "text": "3 reminder berturut-turut tidak direspons"
        }
      ]
    },
    "upcomingSchedules": [],
    "bookings": [],
    "reminders": []
  }
  ```
  (`bookings` dan `reminders` dibatasi ≤50 item terbaru).

#### `PATCH /api/customers/:id`
- Body: field customer parsial → `200` `{customer}`. Mengubah `joinedAt` memperbarui `historyChangedAt = now()`.

#### `DELETE /api/customers/:id`
- Response `204 No Content` (hard delete cascade).

---

### 5.3 Schedules & Bookings (U-03)

#### Aturan Validasi Input Jadwal
- `className`: wajib, `trim()`, `1..100`.
- `sessionType`: `GROUP_CLASS | PRIVATE`.
- `date`: wajib, `YYYY-MM-DD` valid.
- `time`: wajib, `HH:MM` valid (kosong → `422 VALIDATION_ERROR` dengan `fieldErrors.time`: `"Jam wajib diisi"`).
- Gabungan `date` + `time` WIB harus `> now()` saat membuat jadwal atau mengubah waktu (`PATCH`) → bila lewat `422 SCHEDULE_IN_PAST`.
- `durationMinutes`: int `15..240` (default `60`).
- `coachName?`, `location?`: string `<=100` atau `null`.
- `capacity?`: int `1..100` atau `null`.

#### `GET /api/schedules`
- Query: `from?` (ISO, default `now()`), `to?`, `page?`, `pageSize?`. Urut `startsAt asc`.
- Item memuat `{id, className, sessionType, date, time, startsAt, durationMinutes, coachName, location, capacity, participantCount}`.

#### `POST /api/schedules`
- Response `201` `{schedule}`.

#### `GET /api/schedules/:id`
- Response `200`:
  ```json
  {
    "schedule": {
      "id": "20000000-0000-4000-8000-000000000009",
      "className": "Senam Pagi",
      "sessionType": "GROUP_CLASS",
      "date": "2026-12-08",
      "time": "07:00",
      "startsAt": "2026-12-08T00:00:00.000Z",
      "durationMinutes": 60,
      "coachName": "Coach Sari",
      "location": "Studio A",
      "capacity": 15
    },
    "participants": [
      {
        "bookingId": "30000000-0000-4000-8000-000000000009",
        "attendance": "BOOKED",
        "customer": {
          "id": "10000000-0000-4000-8000-000000000001",
          "name": "Siti Aminah",
          "phone": "6280000000001",
          "segment": "LANSIA"
        },
        "priority": { "label": "HIGH", "probabilities": { "LOW": 0.05, "MEDIUM": 0.15, "HIGH": 0.8 }, "predictedAt": "...", "isStale": false },
        "reminders": [{ "id": "...", "type": "REMINDER", "status": "SCHEDULED" }]
      }
    ]
  }
  ```

#### `PATCH /api/schedules/:id`
- Body parsial field jadwal. Bila jadwal sudah mulai **dan** punya kehadiran `ATTENDED`/`NO_SHOW` → `409 SCHEDULE_LOCKED`.
- Bila `startsAt` berubah: jadwal baru harus `> now()` (`422 SCHEDULE_IN_PAST`), dan seluruh draft pada reminder `SCHEDULED` jadwal ini ditandai `isStale = true` dalam transaksi yang sama.

#### `DELETE /api/schedules/:id`
- Bila jadwal sudah mulai **dan** punya kehadiran `ATTENDED`/`NO_SHOW` → `409 SCHEDULE_LOCKED`.
- Menghapus jadwal (cascade) dan memperbarui `historyChangedAt = now()` untuk seluruh customer pesertanya dalam transaksi yang sama → `204 No Content`.

#### `POST /api/schedules/:id/participants`
- Body: `{"customerId": "<uuid>"}`.
- Cek: jadwal ada (`404`), jadwal belum lewat (`422 SCHEDULE_IN_PAST`), customer ada (`404`), belum terdaftar (`409 ALREADY_PARTICIPANT`), belum penuh (`409 CAPACITY_FULL`).
- Dalam 1 transaksi: buat `booking` (`BOOKED`), buat `reminder` (`REMINDER`, `SCHEDULED`), tulis event `null -> SCHEDULED`. Response `201`.

#### `DELETE /api/schedules/:id/participants/:customerId`
- Menghapus booking dan reminder `SCHEDULED` pasangan tersebut; set `historyChangedAt = now()`. Response `204`.

#### `PATCH /api/bookings/:id`
- Body: `{"attendance": "BOOKED" | "ATTENDED" | "NO_SHOW" | "CANCELLED"}`.
- `ATTENDED` / `NO_SHOW` hanya boleh bila `schedule.startsAt <= now()` (jika belum mulai → `422 VALIDATION_ERROR`).
- Mengubah kehadiran memperbarui `customers.historyChangedAt = now()`. Response `200` `{booking}`.

---

### 5.4 Reminders & Drafts (U-04, U-08, U-09)

#### Tabel Transisi Status Reminder (`POST /api/reminders/:id/status`)

| Dari \ Ke | `SCHEDULED` | `SENT` | `RESPONDED` | `NO_RESPONSE` |
|---|---|---|---|---|
| `SCHEDULED` | `422 INVALID_TRANSITION` | **200** (wajib draft valid & tidak stale, else `422 DRAFT_REQUIRED`) | `422 INVALID_TRANSITION` | `422 INVALID_TRANSITION` |
| `SENT` | `422 INVALID_TRANSITION` | `422 INVALID_TRANSITION` | **200** | **200** |
| `RESPONDED` | `422 INVALID_TRANSITION` | `422 INVALID_TRANSITION` | `422 INVALID_TRANSITION` | `422 INVALID_TRANSITION` |
| `NO_RESPONSE` | `422 INVALID_TRANSITION` | `422 INVALID_TRANSITION` | `422 INVALID_TRANSITION` | `422 INVALID_TRANSITION` |

#### `GET /api/reminders`
- Query: `status?`, `type?`, `scheduleId?`, `customerId?`, `from?`, `to?` (berdasarkan `schedule.startsAt`), `page?`, `pageSize?`.

#### `POST /api/reminders`
- Body: `{"customerId": "<uuid>", "scheduleId": "<uuid>", "type": "REMINDER" | "FOLLOW_UP"}` → jadwal lampau `422 SCHEDULE_IN_PAST` → `201` `{reminder}` + event awal `null -> SCHEDULED`.

#### `GET /api/reminders/:id`
- Response `200`: `{reminder, customer, schedule, draft, events}` (`events` terurut `changedAt asc`).

#### `PATCH /api/reminders/:id`
- Body: `{"type"?: "REMINDER"|"FOLLOW_UP", "scheduleId"?: "<uuid>"}`. Hanya boleh saat `SCHEDULED` (`409 REMINDER_LOCKED`). Mengganti `scheduleId` menandai draft `isStale = true`.

#### `DELETE /api/reminders/:id`
- Hanya boleh saat `SCHEDULED` (`409 REMINDER_LOCKED`). Response `204`.

#### `POST /api/reminders/:id/status`
- Body: `{"to": "SENT" | "RESPONDED" | "NO_RESPONSE"}`.
- Update atomik `WHERE id=$1 AND status=$from` (0 baris → `409 STATUS_CONFLICT`), tulis event, perbarui `customers.historyChangedAt = now()`.
- Response `200`: `{reminder, events}`.

#### `PUT /api/reminders/:id/draft`
- Body: `{"content": string, "source"?: "GEMINI" | "TEMPLATE" | "MANUAL"}`.
- `content` di-trim; kosong → `422 DRAFT_EMPTY`; >1000 karakter → `422 VALIDATION_ERROR`.
- Status reminder bukan `SCHEDULED` → `409 REMINDER_LOCKED`.
- Upsert `drafts` (1:1), set `isStale = false`. Response `200`: `{draft}`.

#### `POST /api/reminders/:id/draft/generate`
- Reminder harus `SCHEDULED` (`409 REMINDER_LOCKED`); jadwal harus `> now()` (`422 SCHEDULE_IN_PAST`).
- Memanggil `ai-service` `/generate-draft` (bila prioritas customer tidak ada/stale, refresh dulu) dan **tidak menyimpan ke database**.
- Response `200`:
  ```json
  {
    "content": "Halo Bapak/Ibu Siti Aminah...",
    "source": "GEMINI", // "GEMINI" | "TEMPLATE"
    "fallbackReason": null
  }
  ```
- Bila `ai-service` tidak tersedia → `503 AI_SERVICE_UNAVAILABLE` dengan pesan `"Layanan AI tidak tersedia. Tulis draft secara manual."`.

---

### 5.5 Priorities & Dashboard

#### `POST /api/priorities/refresh`
- Body: `{"customerIds"?: string[] (uuid <=500), "force"?: boolean}`.
- Tanpa `customerIds` (atau `force=false`): hanya memproses customer yang stale. Bila tidak ada yang stale → `200 {"updated": 0, "skipped": N, "modelVersion": null}` tanpa memanggil AI.
- Menghitung 9 fitur via SQL pada `asOf`, memanggil `ai-service` `/predict` per chunk 100 customer, upsert `priority_predictions` (`predictedAt = asOf`).
- Jika total customer yang diprediksi `<= 50`, backend mengirim `"explain": true` ke `/predict` dan menyimpan `topFactors` (2–3 butir `{feature, value, direction, text}`). Bila >50 customer, `explain` tidak dikirim dan `topFactors` diset `null`.
- Response `200`: `{"updated": 12, "skipped": 0, "modelVersion": "random_forest-v1.0.0"}`.
- Bila `top_factors` tidak sesuai kontrak saat `explain=true` → `502 AI_BAD_RESPONSE` dan prediksi lama tidak diubah; bila AI gagal → `503 AI_SERVICE_UNAVAILABLE` dan prediksi lama tidak diubah.

#### `GET /api/dashboard/summary` (Tambahan — Phase 7, diperluas T97)
- Query: `weeks?` (`1..26`, default `8`), `segment?` (`LANSIA | IBU | MENENGAH_ATAS | UMUM`; nilai lain → `422 VALIDATION_ERROR`).
- Bila `segment` diisi, seluruh agregat (`remindersByStatus`, `priorityDistribution`, `needsFollowUp`, `weeklyResponseRate`) hanya menghitung customer segmen tersebut.
- `needsFollowUp`: jumlah customer (pada segmen terpilih) yang reminder tertutup terakhirnya (`RESPONDED` / `NO_RESPONSE`) berstatus `NO_RESPONSE` (identik dengan filter `needsFollowUp=true` pada `GET /api/customers`).
- Minggu dihitung mulai Senin WIB (`Asia/Jakarta`) berdasarkan `closed_at` reminder berstatus `RESPONDED` atau `NO_RESPONSE`. Jika `responded + noResponse == 0`, `rate` bernilai `null`.
- Response `200`:
  ```json
  {
    "remindersByStatus": {
      "SCHEDULED": 12,
      "SENT": 4,
      "RESPONDED": 18,
      "NO_RESPONSE": 6
    },
    "priorityDistribution": {
      "HIGH": 150,
      "MEDIUM": 260,
      "LOW": 190,
      "NONE": 0
    },
    "needsFollowUp": 14,
    "weeklyResponseRate": [
      {
        "weekStart": "2026-11-30",
        "responded": 10,
        "noResponse": 5,
        "rate": 0.6667
      },
      {
        "weekStart": "2026-12-07",
        "responded": 0,
        "noResponse": 0,
        "rate": null
      }
    ]
  }
  ```
