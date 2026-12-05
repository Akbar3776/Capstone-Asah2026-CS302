# Kontrak Domain & Fitur Model — Gymnasyum Smart Reminder & Follow-up

Dokumen ini adalah sumber kebenaran bersama untuk seluruh lane (`ml/`, `ai-service/`, `backend/`, `web/`). Setiap perubahan kontrak wajib diperbarui di sini dan diuji ulang terhadap `contracts/fixtures/features_golden.json`.

---

## 1. Enum Domain

Semua nilai enum disimpan dan dipertukarkan dalam `UPPER_SNAKE_CASE`:

| Enum | Nilai | Keterangan |
|---|---|---|
| `Segment` | `LANSIA`, `IBU`, `MENENGAH_ATAS`, `UMUM` | 3 segmen awal = target customer utama (UC-B); `UMUM` untuk di luar ketiganya |
| `PriorityLabel` | `LOW`, `MEDIUM`, `HIGH` | Rank numerik: `LOW=1`, `MEDIUM=2`, `HIGH=3` |
| `SessionType` | `GROUP_CLASS`, `PRIVATE` | Jenis sesi latihan |
| `AttendanceStatus` | `BOOKED`, `ATTENDED`, `NO_SHOW`, `CANCELLED` | Status kehadiran peserta pada jadwal |
| `ReminderType` | `REMINDER`, `FOLLOW_UP` | `REMINDER` sebelum sesi; `FOLLOW_UP` ajak kembali / setelah tidak merespons |
| `ReminderStatus` | `SCHEDULED`, `SENT`, `RESPONDED`, `NO_RESPONSE` | Siklus hidup reminder |
| `DraftSource` | `GEMINI`, `TEMPLATE`, `MANUAL` | Sumber isi draft terakhir |

### Pemetaan Sapaan & Nada per Segmen (Q-05)

| Segmen | Sapaan | Gaya bahasa |
|---|---|---|
| `LANSIA` | `Bapak/Ibu` | Kalimat pendek, jelas, hangat, sangat sopan |
| `IBU` | `Ibu` | Hangat, ramah, suportif, sopan |
| `MENENGAH_ATAS` | `Kak` | Ringkas, profesional, sopan |
| `UMUM` | `Kak` | Ramah, ringkas, sopan |

---

## 2. Timezone & Format Waktu Bisnis

- **Timezone bisnis:** `Asia/Jakarta` (**WIB, UTC+7 tetap**, tanpa Daylight Saving Time).
- **Penyimpanan DB:** kolom timestamp menggunakan `timestamptz` (UTC). Kolom tanggal murni (mis. `joined_at`) menggunakan tipe `date`.
- **Konversi input jadwal:** `date: "YYYY-MM-DD"` + `time: "HH:MM"` dikonversi menjadi `new Date(\`${date}T${time}:00+07:00\`)` (contoh: `2026-12-08` + `07:00` = `2026-12-08T00:00:00.000Z`).

---

## 3. Aturan Status Reminder, Histori & Prediksi Stale

### 3.1 Mesin Status Reminder (Q-07)

- Transisi yang diizinkan hanya:
  - `SCHEDULED → SENT`
  - `SENT → RESPONDED`
  - `SENT → NO_RESPONSE`
- Semua transisi lain ditolak dengan HTTP `422 INVALID_TRANSITION` (termasuk `SCHEDULED → RESPONDED`, transisi mundur, atau dari status final `RESPONDED` / `NO_RESPONSE`). Jika customer membalas terlambat setelah `NO_RESPONSE`, buat reminder `FOLLOW_UP` baru.
- Transisi ke `SENT` **wajib** memiliki draft tersimpan pada reminder tersebut yang `content.trim()` tidak kosong dan `is_stale = false`; bila tidak → `422 DRAFT_REQUIRED`.
- Setiap pembuatan reminder (`null → SCHEDULED`) dan setiap perubahan status menulis baris baru di `reminder_status_events` (`from_status`, `to_status`, `changed_at`, `changed_by_admin_id`).

### 3.2 Perubahan Histori & Perlindungan Data (Q-13)

- Kolom `customers.history_changed_at` diperbarui ke `now()` **dalam transaksi yang sama** saat terjadi:
  1. Status reminder berubah ke `SENT`, `RESPONDED`, atau `NO_RESPONSE`.
  2. Kehadiran booking (`attendance`) berubah.
  3. Booking dihapus.
  4. `joined_at` customer diubah.
  5. Jadwal dihapus (diperbarui untuk seluruh customer yang memiliki booking pada jadwal tersebut).
- **Perlindungan histori model:**
  - Reminder dengan status selain `SCHEDULED` tidak dapat dihapus (`409 REMINDER_LOCKED`) maupun diubah detailnya (`PATCH`).
  - Jadwal yang sudah mulai (`starts_at <= now()`) **dan** memiliki minimal satu booking berstatus `ATTENDED` atau `NO_SHOW` tidak dapat di-reschedule maupun dihapus (`409 SCHEDULE_LOCKED`).
- **Reschedule jadwal (Q-08):** jika `starts_at` jadwal berubah, seluruh draft pada reminder berstatus `SCHEDULED` untuk jadwal tersebut ditandai `is_stale = true` dalam transaksi yang sama; reminder yang sudah `SENT`/`RESPONDED`/`NO_RESPONSE` tidak diubah.

### 3.3 Kondisi Prediksi Stale

Prediksi customer dianggap **stale** apabila salah satu terpenuhi:
1. Belum ada baris di `priority_predictions` untuk customer tersebut.
2. `predicted_at < customers.history_changed_at`.
3. `predicted_at < awal hari ini (00:00:00 WIB)` — karena fitur berbasis waktu (`days_since_last_visit`, window 30/90 hari, `tenure_days`) bergeser setiap hari walau tanpa event baru.

`predicted_at` diisi timestamp `as_of` pada saat fitur dihitung, bukan saat respons AI diterima.

---

## 4. Fitur Model Klasifikasi (9 Fitur — Urutan Kanonis)

Semua fitur dihitung terhadap timestamp referensi `as_of` (saat inference: `now()`; saat training: `cutoff`).

### 4.1 Aturan Umum Perhitungan Fitur

1. **Jendela fitur & anti-kebocoran:**
   - Hanya event dengan waktu `<= as_of` (inklusif) yang boleh dihitung.
   - Jendela 30 hari adalah `(as_of - 30 hari, as_of]` (batas bawah eksklusif, batas atas inklusif).
   - Jendela 90 hari adalah `(as_of - 90 hari, as_of]` (batas bawah eksklusif, batas atas inklusif).
   - Jendela label saat training adalah `(cutoff, cutoff + 30 hari]`.
2. **Booking:** hanya dihitung jika `schedules.starts_at <= as_of`. Booking lampau yang status kehadirannya masih `BOOKED` (belum dicatat admin) **diabaikan di seluruh fitur** (termasuk dari penyebut `cancel_rate_90d`).
3. **Reminder:**
   - Untuk hitungan pengiriman 90 hari (`reminders_sent_90d`), gunakan reminder dengan `sent_at` ∈ `(as_of - 90 hari, as_of]` (status `SENT`, `RESPONDED`, atau `NO_RESPONSE`).
   - Untuk status respons (`response_rate_90d` dan `consecutive_no_response`), reminder hanya dihitung tertutup jika `closed_at` ada dan `closed_at <= as_of`. Reminder yang dikirim sebelum `as_of` namun `closed_at > as_of` diperlakukan sebagai masih `SENT` (belum tertutup pada `as_of`).
4. **Penyebut nol:** apabila penyebut pembagian = 0, nilai rasio adalah `0.0`.
5. **Tipe JSON:** seluruh nilai dikirim sebagai JSON number (`int` untuk fitur hitungan/hari, `float` untuk rasio).
6. **`remaining_sessions` tidak dipakai sebagai fitur model** (tidak ada histori saldo paket per tanggal sehingga memicu kebocoran data masa depan saat training); nilai ini tetap disimpan di DB dan ditampilkan di UI.

### 4.2 Daftar 9 Fitur (Urutan Wajib Input Model)

| # | Nama (`snake_case`) | Tipe | Definisi Eksak |
|---|---|---|---|
| 1 | `days_since_last_visit` | `int` (`0..365`) | Jika ada booking `ATTENDED` dengan `starts_at <= as_of`: `min(365, max(0, floor((as_of - max(starts_at)) / 86400 detik)))`. Jika belum pernah hadir: `min(365, tenure_days)`. |
| 2 | `visits_30d` | `int` (`>=0`) | Jumlah booking `ATTENDED` dengan `starts_at` ∈ `(as_of - 30 hari, as_of]`. |
| 3 | `visits_90d` | `int` (`>=0`) | Jumlah booking `ATTENDED` dengan `starts_at` ∈ `(as_of - 90 hari, as_of]`. |
| 4 | `no_show_rate_90d` | `float` (`0.0..1.0`) | Dalam `(as_of - 90 hari, as_of]`: `NO_SHOW / (ATTENDED + NO_SHOW)`; `0.0` bila penyebut `0`. |
| 5 | `cancel_rate_90d` | `float` (`0.0..1.0`) | Dalam `(as_of - 90 hari, as_of]`: `CANCELLED / (ATTENDED + NO_SHOW + CANCELLED)`; `0.0` bila penyebut `0`. (Booking `BOOKED` diabaikan.) |
| 6 | `reminders_sent_90d` | `int` (`>=0`) | Jumlah reminder dengan `sent_at` ∈ `(as_of - 90 hari, as_of]` (status `SENT`, `RESPONDED`, atau `NO_RESPONSE`). |
| 7 | `response_rate_90d` | `float` (`0.0..1.0`) | Di antara reminder dengan `sent_at` ∈ `(as_of - 90 hari, as_of]` yang sudah tertutup pada `as_of` (`closed_at <= as_of`): `RESPONDED / (RESPONDED + NO_RESPONSE)`; `0.0` bila penyebut `0`. |
| 8 | `consecutive_no_response` | `int` (`>=0`) | Jumlah `NO_RESPONSE` berturut-turut dari awal daftar semua reminder tertutup pada `as_of` (`closed_at <= as_of`, status `RESPONDED` atau `NO_RESPONSE`, seluruh histori) yang diurutkan berdasarkan `closed_at DESC, reminder_id DESC`. |
| 9 | `tenure_days` | `int` (`>=0`) | Selisih hari penuh dari `joined_at` (00:00:00 WIB) hingga tanggal WIB pada `as_of`: `max(0, (tanggal_WIB(as_of) - joined_at).days)`. |

Urutan ke-9 nama fitur di atas disimpan di `metadata.json` (`feature_order`) dan wajib identik antara `ml/features.py` (Python) dan `backend/src/modules/priorities/features.ts` (SQL).

---

## 5. Aturan Pelabelan Prioritas (Training Offline — Q-06)

Pada timestamp cutoff `cutoff`, amati perilaku aktual customer selama horizon `(cutoff, cutoff + 30 hari]`:
- **`HIGH`:** `0` kunjungan `ATTENDED` pada horizon 30 hari berikutnya.
- **`MEDIUM`:** `1–2` kunjungan `ATTENDED` **atau** `>= 1` booking `NO_SHOW` **atau** `>= 1` reminder yang ditutup sebagai `NO_RESPONSE` (`closed_at` dalam horizon) pada 30 hari berikutnya.
- **`LOW`:** selain kondisi `HIGH` dan `MEDIUM` (mis. `>= 3` kunjungan `ATTENDED` tanpa `NO_SHOW` maupun `NO_RESPONSE`).
