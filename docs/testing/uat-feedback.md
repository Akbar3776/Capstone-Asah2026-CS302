# Catatan Umpan Balik UAT Internal — Gymnasyum Smart Reminder & Follow-up (`U-13` / `T68`)

> **Status:** Menunggu pelaksanaan oleh anggota tim non-pembangun (DS/AE non-frontend/backend).  
> **Aturan pelaksanaan:** Penguji menjalankan skenario harian pada versi deploy (`https://gymnasyum.akbar3776.me`) **hanya** menggunakan panduan [docs/user-guide.md](../user-guide.md) tanpa bantuan pembangun.  
> **Tindak lanjut:** Setiap temuan/hambatan/saran wajib dibuatkan **GitHub Issue** berlabel prioritas (`priority:high` / `priority:medium` / `priority:low`), catat nomor issue `#...` di tabel §3, dan issue berlabel `priority:high` wajib ditutup setelah uji ulang sebelum `T69`.

---

## 1. Identitas Penguji & Lingkungan

| Field | Diisi Penguji |
|---|---|
| Nama & Peran Anggota | `<Nama / Peran (non-pembangun)>` |
| Tanggal & Waktu Mulai–Selesai (WIB) | `<YYYY-MM-DD HH:MM – HH:MM WIB>` (total durasi: `<... menit>`) |
| URL Uji | `https://gymnasyum.akbar3776.me` |
| Perangkat & Browser | `<Laptop/Ponsel · Browser versi ...>` |
| Panduan Acuan | `docs/user-guide.md` |
| Bantuan dari Pembangun? | `Tidak / Ya (jelaskan jika ada)` |

---

## 2. Checklist Skenario Harian (`F-1` & Fitur Tambahan)

| No | Skenario | Selesai Tanpa Bantuan? | Waktu (menit) | Catatan Singkat |
|---|---|---|---|---|
| 1 | Login admin (`/login`) & melihat menu navigasi | `[ ] Ya / [ ] Terhambat` | | |
| 2 | Melihat Dashboard (`/dashboard`): status semua waktu, prioritas, tingkat respons per pekan & ubah rentang waktu | `[ ] Ya / [ ] Terhambat` | | |
| 3 | Membuka Jadwal Mendatang (`/`): paginasi, filter `Mulai tanggal`, buat jadwal baru / buka detail & tambah peserta | `[ ] Ya / [ ] Terhambat` | | |
| 4 | Membuka Daftar & Detail Customer (`/customers`, `/customers/:id`): cek prioritas, filter `Perlu follow-up`, faktor alasan prioritas | `[ ] Ya / [ ] Terhambat` | | |
| 5 | Membuka Daftar Reminder (`/reminders`): paginasi, tab `Terkirim`, tambah reminder (cari customer & pilih tanggal jadwal) | `[ ] Ya / [ ] Terhambat` | | |
| 6 | Membuat, meninjau, menyunting & menyimpan draft pesan AI (`/reminders/:id`) | `[ ] Ya / [ ] Terhambat` | | |
| 7 | Menggunakan `Salin` / `Buka WhatsApp`, menandai `Terkirim` → `Direspons` / `Tidak Merespons` & cek timeline | `[ ] Ya / [ ] Terhambat` | | |
| 8 | Menguji reschedule jadwal & meninjau ulang draft stale hingga siap dikirim | `[ ] Ya / [ ] Terhambat` | | |

---

## 3. Daftar Hambatan, Bug & Saran (Wajib Ditautkan ke GitHub Issue)

> Isi dengan nomor issue asli setelah dibuat di GitHub (contoh: `#99`), bukan placeholder.

| ID | Skenario | Jenis (`Bug` / `UX` / `Panduan` / `Saran`) | Deskripsi Hambatan / Masukan | GitHub Issue | Label Prioritas | Status & Hasil Uji Ulang |
|---|---|---|---|---|---|---|
| UAT-01 | `<No / Nama skenario>` | | | `#___` | `priority:...` | `Open / Closed (uji ulang ...)` |
| UAT-02 | `<No / Nama skenario>` | | | `#___` | `priority:...` | `Open / Closed (uji ulang ...)` |

---

## 4. Ringkasan Keputusan UAT

- **Keseluruhan alur dapat dijalankan dengan `docs/user-guide.md`:** `[ ] Ya` / `[ ] Ya dengan catatan` / `[ ] Belum`
- **Jumlah issue `priority:high` yang masih terbuka:** `<0>` (wajib `0` sebelum menutup T68 dan menjalankan T69)
- **Verifikasi setelah UAT selesai:** jalankan `grep -cE "#[0-9]+" docs/testing/uat-feedback.md` dan pastikan semua issue `priority:high` berstatus ditutup.
