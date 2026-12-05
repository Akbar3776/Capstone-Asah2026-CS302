# Peta Layar & Wireframe Low-Fi — Gymnasyum Admin

Dokumen ini memetakan seluruh layar web admin (`web/`), keterhubungannya dengan alur utama **F-1**, empat state antarmuka wajib (`loading`, `empty`, `error`, `success`), serta perilaku responsif pada **360 px** (ponsel), **768 px** (tablet), dan **1366 px** (laptop).

---

## Pemetaan Alur Utama (F-1)

| Langkah F-1 | Layar | Aksi Utama Admin |
|---|---|---|
| 1. Login admin | `/login` | Isi email + kata sandi, submit → masuk ke `/` |
| 2. Buka jadwal mendatang | `/` | Lihat jadwal mendatang (atau buat jadwal baru) lalu pilih jadwal |
| 3. Lihat daftar customer + prioritas | `/schedules/:id` & `/customers` | Lihat peserta jadwal beserta badge prioritas H/M/L (dan tombol "Muat ulang prioritas") |
| 4. Pilih customer & buka detail | `/customers/:id` | Tinjau profil, prioritas, histori kehadiran & status follow-up |
| 5. Buka reminder & buat draft GenAI | `/reminders/:id` | Klik "Buat Draft dengan AI", tinjau & sunting pesan, lalu Simpan |
| 6. Kirim manual via WA & tandai Sent | `/reminders/:id` | Salin pesan & kirim manual di luar aplikasi, lalu klik "Tandai Terkirim" |
| 7. Catat Responded / No Response | `/reminders/:id` | Setelah ada respons/tenggat, klik "Tandai Direspons" atau "Tandai Tidak Merespons" |
| 8. Customer tak merespons tetap terpantau | `/customers` | Aktifkan filter "Perlu follow-up" dan muat ulang prioritas untuk melihat perubahan label |

---

## `/login` — Login Admin

- **Tujuan:** Autentikasi admin menggunakan email & kata sandi (tanpa registrasi publik).
- **Aksi utama:** Submit kredensial ke `POST /api/auth/login`.
- **Endpoint:** `POST /api/auth/login`, `GET /api/auth/me`.
- **State wajib:**
  - *Loading:* Tombol "Masuk" menampilkan status memproses dan dinonaktifkan (mencegah double-submit).
  - *Empty:* Form awal kosong dengan label eksplisit Email & Kata Sandi.
  - *Error:* Pesan kesalahan `role="alert"` (401 generik `"Email atau kata sandi salah."` / 422 `fieldErrors` per input / 429 rate limit).
  - *Success:* Redirect ke `/` (Jadwal Mendatang).
- **Responsif:** `360 px` kartu tunggal lebar penuh dengan padding 16 px; `768 px` & `1366 px` kartu terpusat maksimal `420 px` tanpa scroll horizontal.

```text
+------------------------------------------+
|         Gymnasyum Smart Reminder         |
|  Email:    [ admin@gymnasyum.local    ]  |
|  Sandi:    [ ••••••••••••             ]  |
|  [!] Email atau kata sandi salah.        |
|  [             Masuk                  ]  |
+------------------------------------------+
```

---

## `/` — Jadwal Mendatang (Beranda)

- **Tujuan:** Halaman beranda operasional setelah login (Q-17); menampilkan daftar sesi/group class mendatang yang dikelompokkan per tanggal WIB.
- **Aksi utama:** Buka detail jadwal, tambah jadwal baru, ubah/reschedule jadwal, hapus jadwal, toggle "Tampilkan yang sudah lewat".
- **Endpoint:** `GET /api/schedules`, `POST /api/schedules`, `PATCH /api/schedules/:id`, `DELETE /api/schedules/:id`.
- **State wajib:**
  - *Loading:* Skeleton kartu jadwal (3–4 baris placeholder).
  - *Empty:* `"Belum ada jadwal mendatang."` + tombol aksi utama `+ Tambah Jadwal`.
  - *Error:* Pesan kegagalan memuat + tombol `Coba lagi`.
  - *Success:* Kelompok tanggal WIB (`Selasa, 8 Desember 2026`), jam WIB (`07.00 WIB`), jenis sesi, pelatih/lokasi, jumlah peserta, aksi buka/ubah/hapus.
- **Responsif:** `360 px` navigasi hamburger (`aria-expanded`) + tumpukan kartu 1 kolom; `768 px` grid 2 kolom / baris ringkas; `1366 px` layout lebar maks `1200 px` dengan navigasi horizontal di header.

```text
+-------------------------------------------------------------------+
| Gymnasyum | [Jadwal] [Customer] [Reminder]             [Keluar]   |
+-------------------------------------------------------------------+
| Jadwal Mendatang    [ ] Tampilkan yg lewat      [+ Tambah Jadwal] |
|                                                                   |
| Selasa, 8 Desember 2026                                           |
| +---------------------------------------------------------------+ |
| | 07.00 WIB · Senam Sehat Pagi (Group) · Studio A · 12 peserta  | |
| |                                      [Detail] [Ubah] [Hapus]  | |
| +---------------------------------------------------------------+ |
+-------------------------------------------------------------------+
```

---

## `/schedules/:id` — Detail Jadwal & Peserta

- **Tujuan:** Melihat detail sesi, daftar peserta terurut berdasarkan prioritas follow-up, status reminder tiap peserta, serta mencatat kehadiran.
- **Aksi utama:** Tambah peserta (pencarian customer), catat kehadiran (`BOOKED` / `ATTENDED` / `NO_SHOW` / `CANCELLED` sesuai waktu sesi), buka reminder peserta (`/reminders/:id`), keluarkan peserta, klik "Muat ulang prioritas".
- **Endpoint:** `GET /api/schedules/:id`, `GET /api/customers?q=...`, `POST /api/schedules/:id/participants`, `DELETE /api/schedules/:id/participants/:customerId`, `PATCH /api/bookings/:id`, `POST /api/priorities/refresh`.
- **State wajib:**
  - *Loading:* Skeleton ringkasan jadwal & daftar peserta.
  - *Empty:* `"Belum ada peserta pada jadwal ini."` + input pencarian untuk menambahkan peserta pertama.
  - *Error:* 404 jadwal tidak ditemukan atau banner error API + tombol `Coba lagi`; banner non-blocking bila AI refresh 503.
  - *Success:* Peserta terurut prioritas (`Tinggi` di atas) dengan badge teks+ikon, status reminder, dropdown kehadiran, tautan ke `/reminders/:id`.
- **Responsif:** `360 px` daftar peserta dirender sebagai kartu bertumpuk (tanpa tabel melebar ke samping); `768 px` & `1366 px` tabel/baris penuh.

```text
+-------------------------------------------------------------------+
| <- Kembali ke Jadwal                                              |
| Senam Sehat Pagi · Selasa, 8 Desember 2026 · 07.00 WIB · Studio A |
|                                        [Muat ulang prioritas]     |
| Tambah Peserta: [ Cari nama / telepon...        ] [Tambahkan]     |
|                                                                   |
| Peserta (urut prioritas):                                         |
| 1. [Tinggi] Siti Aminah  | Reminder: SCHEDULED | [Buka Reminder]  |
|    Kehadiran: [BOOKED v] | [Keluarkan]                            |
+-------------------------------------------------------------------+
```

---

## `/customers` — Daftar Customer & Prioritas

- **Tujuan:** Meninjau seluruh customer, label prioritas follow-up (dengan catatan bahwa prioritas adalah rekomendasi model, bukan keputusan final), menyaring customer yang perlu follow-up, serta CRUD customer.
- **Aksi utama:** Cari nama/telepon (debounce), filter prioritas (`HIGH`/`MEDIUM`/`LOW`/`NONE`), filter segmen, toggle "Perlu follow-up", urutkan (`Prioritas`/`Nama`), pagination, tambah/ubah/hapus customer, "Muat ulang prioritas".
- **Endpoint:** `GET /api/customers`, `POST /api/customers`, `PATCH /api/customers/:id`, `DELETE /api/customers/:id`, `POST /api/priorities/refresh`.
- **State wajib:**
  - *Loading:* Skeleton baris tabel/kartu.
  - *Empty:* `"Belum ada customer"` (atau hasil filter kosong) + tombol `+ Tambah Customer`.
  - *Error:* Pesan gagal memuat + tombol `Coba lagi`; banner `role="status"` bila AI refresh `503`.
  - *Success:* Tabel (`>=768 px`) / kartu (`<768 px`) dengan kolom nama (link ke `/customers/:id`), segmen, badge prioritas (`Tinggi`/`Sedang`/`Rendah`/`Belum ada` + tanda stale bila perlu diperbarui), kunjungan terakhir, status reminder terakhir, sisa sesi.
- **Responsif:** `360 px` filter tersusun vertikal + tampilan kartu; `768 px` filter 2 baris + tabel ringkas; `1366 px` toolbar sebaris + tabel penuh.

```text
+-------------------------------------------------------------------+
| Daftar Customer                 [Muat ulang prioritas] [+ Tambah] |
| Catatan: Prioritas adalah rekomendasi model, bukan keputusan final|
| [Cari...] [Prioritas v] [Segmen v] [ ] Perlu follow-up [Urut v]   |
|-------------------------------------------------------------------|
| Nama          | Segmen | Prioritas | Kunjungan | Reminder | Sesi  |
| Siti Aminah   | LANSIA | [!] Tinggi| 15 Nov    | NO_RESP  |  4    |
+-------------------------------------------------------------------+
```

---

## `/customers/:id` — Detail Customer

- **Tujuan:** Menampilkan profil lengkap customer, kartu prioritas (beserta probabilitas dalam teks persen & metrik histori), jadwal mendatang, histori kehadiran, serta daftar reminder & timeline statusnya.
- **Aksi utama:** Buat reminder follow-up baru (prefill customer), buka detail reminder (`/reminders/:id`), kembali ke daftar.
- **Endpoint:** `GET /api/customers/:id`.
- **State wajib:**
  - *Loading:* Skeleton profil & kartu histori.
  - *Empty:* Empty state terpisah pada bagian jadwal mendatang, histori kehadiran, dan histori reminder.
  - *Error:* `"Customer tidak ditemukan"` (404) atau error umum + `Coba lagi`.
  - *Success:* Kartu profil, kartu prioritas dengan probabilitas (`Tinggi 80% · Sedang 15% · Rendah 5%`), angka statistik dari snapshot fitur, dan catatan X-6.
- **Responsif:** `360 px` & `768 px` layout 1 kolom; `1366 px` (`>=1024 px`) layout 2 kolom (kiri profil + prioritas, kanan jadwal & histori).

```text
+-------------------------------+-----------------------------------+
| Profil: Siti Aminah           | Jadwal Mendatang                  |
| 6280000000001 · LANSIA        | - 8 Des 2026 07.00 · Senam Pagi   |
| Sisa sesi: 4                  |                                   |
|-------------------------------| Histori Kehadiran (<=50)          |
| Prioritas: [!] Tinggi         | - 15 Nov 2026 · ATTENDED          |
| Tinggi 80% | Sedang 15% | 5%  |                                   |
| Rekomendasi, bukan otomatis.  | Daftar Reminder [+ Buat Follow-up]|
+-------------------------------+-----------------------------------+
```

---

## `/reminders` — Daftar Reminder

- **Tujuan:** Mengelola seluruh antrean reminder & follow-up lintas jadwal dan memantau draft yang perlu diperbarui akibat reschedule.
- **Aksi utama:** Filter tab status (`Semua`, `SCHEDULED`, `SENT`, `RESPONDED`, `NO_RESPONSE`), filter tipe, rentang tanggal, tambah reminder baru, hapus reminder `SCHEDULED`, buka `/reminders/:id`.
- **Endpoint:** `GET /api/reminders`, `POST /api/reminders`, `DELETE /api/reminders/:id`.
- **State wajib:**
  - *Loading:* Skeleton daftar reminder.
  - *Empty:* `"Belum ada reminder"` + tombol `+ Tambah Reminder`.
  - *Error:* Pesan error + `Coba lagi`.
  - *Success:* Tabel/kartu memuat customer, jadwal (WIB), tipe, badge status (teks + ikon), dan indikator `"Draft perlu diperbarui"` bila `draftIsStale`.
- **Responsif:** `360 px` tab filter horizontal wrap / select + kartu 1 kolom; `768 px` & `1366 px` tabel penuh.

```text
+-------------------------------------------------------------------+
| Daftar Reminder                               [+ Tambah Reminder] |
| [Semua] [Dijadwalkan] [Terkirim] [Direspons] [Tidak Merespons]    |
|-------------------------------------------------------------------|
| Siti Aminah · Senam Pagi (8 Des 07.00 WIB)                        |
| Tipe: REMINDER · Status: SCHEDULED · [!] Draft perlu diperbarui   |
|                                            [Buka Detail] [Hapus]  |
+-------------------------------------------------------------------+
```

---

## `/reminders/:id` — Detail Reminder, Editor Draft & Status

- **Tujuan:** Inti langkah peninjauan/penyuntingan draft GenAI, pengiriman manual di luar aplikasi, serta pencatatan status berurutan (`SCHEDULED → SENT → RESPONDED | NO_RESPONSE`).
- **Aksi utama:** Klik "Buat Draft dengan AI" (jika ingin menghasilkan draft baru), sunting teks di `<textarea>`, klik Simpan (`PUT /draft`), ubah tipe/jadwal reminder (`SCHEDULED`), jalankan transisi status dengan konfirmasi (`StatusActions`), tinjau timeline event (`StatusTimeline`).
- **Endpoint:** `GET /api/reminders/:id`, `PATCH /api/reminders/:id`, `PUT /api/reminders/:id/draft`, `POST /api/reminders/:id/draft/generate`, `POST /api/reminders/:id/status`.
- **State wajib:**
  - *Loading:* Skeleton ringkasan & editor; indikator `"Membuat draft…"` saat AI dipanggil.
  - *Empty:* Editor kosong siap ditulis manual atau diisi via AI; timeline menampilkan minimal event awal `SCHEDULED`.
  - *Error:* Pesan `422 DRAFT_REQUIRED` / `409 REMINDER_LOCKED` / `503` (mengarahkan admin menulis draft manual tanpa memblokir alur).
  - *Success:* Konten tersimpan, status & timeline langsung terbarui tanpa reload halaman, editor terkunci (read-only) setelah status bukan `SCHEDULED`.
- **Responsif:** `360 px` seluruh bagian menumpuk vertikal dengan tombol aksi lebar penuh; `768 px` & `1366 px` editor dan panel aksi/timeline tertata rapi tanpa scroll horizontal.

```text
+-------------------------------------------------------------------+
| Reminder: Siti Aminah -> Senam Sehat Pagi (8 Des 2026, 07.00 WIB) |
| Status saat ini: [SCHEDULED]                                      |
|-------------------------------------------------------------------|
| Editor Draft (Sumber: AI Gemini)        [Buat Draft dengan AI]    |
| [!] Jadwal berubah — tinjau & simpan ulang draft (bila stale)     |
| +---------------------------------------------------------------+ |
| | Selamat pagi Bapak/Ibu Siti Aminah, kami mengingatkan...      | |
| +---------------------------------------------------------------+ |
| 198/1000 karakter                                 [Simpan Draft]  |
|-------------------------------------------------------------------|
| Aksi Status: [Tandai Terkirim]                                    |
| Riwayat Status: 1. SCHEDULED — 6 Des 2026 09.00 WIB (Admin)       |
+-------------------------------------------------------------------+
```

---

## `/dashboard` — Dashboard Ringkasan (Tambahan, Phase 7)

- **Tujuan:** Menampilkan ringkasan eksekutif jumlah reminder per status, distribusi prioritas customer, dan tren response rate mingguan (hanya dikerjakan setelah Checkpoint Phase 6 hijau).
- **Aksi utama:** Pilih rentang minggu (`weeks`), tinjau angka & rasio respons.
- **Endpoint:** `GET /api/dashboard/summary`.
- **State wajib:**
  - *Loading:* Skeleton kartu metrik & grafik batang.
  - *Empty:* Minggu tanpa data menampilkan `"—"` (bukan `0%`).
  - *Error:* Pesan error + `Coba lagi`.
  - *Success:* Kartu angka per status, bar distribusi prioritas (dengan teks angka eksplisit), dan tabel/bar response rate mingguan.
- **Responsif:** `360 px` kartu 1 kolom + bar horizontal responsif; `768 px` grid 2 kolom; `1366 px` grid 3–4 kolom tanpa scroll horizontal.
