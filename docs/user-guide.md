# Panduan Penggunaan — Gymnasyum Smart Reminder & Follow-up

Panduan langkah demi langkah untuk admin Gymnasyum menjalankan alur kerja harian melalui web admin (`https://gymnasyum.akbar3776.me` atau `http://localhost:3000` / `http://localhost:5173` saat lokal).

---

## 1. Login & Navigasi Utama

1. Buka halaman aplikasi; bila belum masuk, sistem otomatis mengarahkan ke **`/login`**.
2. Masukkan **Email** dan **Kata Sandi** akun admin (kredensial demo dibagikan melalui kanal internal tim, tidak disimpan di repositori), lalu klik **Masuk**.
3. Setelah masuk, bilah navigasi utama menyediakan empat menu:
   - **Jadwal** (`/`) — daftar jadwal kelas/sesi mendatang (halaman beranda).
   - **Customer** (`/customers`) — daftar customer beserta label prioritas follow-up.
   - **Reminder** (`/reminders`) — daftar pengingat kelas dan tindak lanjut.
   - **Dashboard** (`/dashboard`) — ringkasan status reminder, distribusi prioritas, dan tingkat respons mingguan.
4. Pada layar ponsel (`360 px`), menu navigasi tersedia di balik tombol **Menu** di kanan atas. Untuk mengakhiri sesi, klik **Keluar**.

---

## 2. Melihat Dashboard Ringkasan (`/dashboard`)

1. Buka menu **Dashboard** (`/dashboard`) untuk melihat gambaran umum operasional:
   - **Ringkasan Status Reminder** (*Semua waktu*): jumlah seluruh reminder berstatus **Terjadwal**, **Terkirim**, **Direspons**, dan **Tidak Merespons**.
   - **Perlu follow-up**: jumlah customer yang reminder selesai terakhirnya berstatus **Tidak Merespons**. Klik kartunya untuk membuka daftar customer tersebut di halaman Customer.
   - **Distribusi Prioritas Customer**: jumlah dan persentase customer untuk kategori **Tinggi**, **Sedang**, **Rendah**, dan **Belum ada**.
   - **Tingkat Respons per Minggu**: rasio keberhasilan respons per pekan (mis. `Pekan 12–18 Okt 2026`), dihitung mulai Senin WIB berdasarkan reminder yang sudah selesai. Nilai `—` menandakan belum ada reminder yang selesai pada pekan tersebut.
2. Gunakan pemilih **Rentang waktu** (`4 minggu`, `8 minggu`, `12 minggu`, `26 minggu`) di bagian **Tingkat Respons per Minggu** untuk mengatur jumlah pekan yang ditampilkan.
3. Gunakan pemilih **Segmen** di sebelahnya (`Semua segmen`, `Lansia`, `Ibu`, `Menengah Atas`, `Umum`) untuk melihat satu kelompok customer saja. Pilihan ini berlaku untuk semua angka di Dashboard, termasuk kartu **Perlu follow-up**.

---

## 3. Mengelola Jadwal Mendatang & Peserta (`/`)

1. Buka menu **Jadwal** (`/`). Secara default halaman menampilkan jadwal mendatang yang dikelompokkan per tanggal WIB dengan paginasi (`Halaman X dari Y (... jadwal)` — gunakan tombol **Sebelumnya** / **Berikutnya**).
2. Untuk mencari jadwal mulai tanggal tertentu (termasuk jadwal lampau), isi filter **Mulai tanggal**. Untuk melihat seluruh jadwal termasuk yang sudah lewat dari awal, centang **Tampilkan yang sudah lewat**. Mengubah filter otomatis mengembalikan posisi ke halaman 1.
3. Klik **Tambah jadwal** untuk membuat kelas baru (`Nama kelas`, `Tipe sesi`, `Tanggal`, `Jam (WIB)`, `Durasi`, `Pelatih`, `Lokasi`, `Kapasitas`). Jadwal dengan tanggal lewat atau jam kosong akan ditolak sistem.
4. Klik nama kelas untuk membuka halaman detail jadwal (`/schedules/:id`):
   - **Daftar Peserta** menampilkan seluruh customer terdaftar beserta label prioritas follow-up dan tautan ke reminder-nya.
   - Gunakan kolom **Cari customer untuk ditambahkan** untuk mencari customer berdasarkan nama atau nomor telepon lalu klik **Tambahkan**. Menambahkan peserta otomatis membuat reminder berstatus **Terjadwal**.
   - Catat kehadiran peserta (`Terdaftar`, `Hadir`, `Tidak Hadir`, `Dibatalkan`) setelah sesi berlangsung.
5. Untuk menjadwal ulang (**Reschedule**), klik **Ubah** pada jadwal dan perbarui tanggal/jam. Draft reminder berstatus **Terjadwal** yang terkait otomatis ditandai perlu diperbarui agar admin meninjau ulang tanggal dan jam pesan sebelum mengirim.

---

## 4. Meninjau Prioritas & Detail Customer (`/customers`)

1. Buka menu **Customer** (`/customers`). Saat halaman dibuka, sistem otomatis memperbarui prediksi prioritas customer yang belum diprediksi, sudah lewat pergantian hari WIB, atau baru berubah historinya.
   - Catatan di halaman menegaskan: *"Prioritas adalah rekomendasi model, bukan keputusan final."*
   - Jika layanan AI sedang tidak tersedia, sistem menampilkan banner peringatan dan tetap menampilkan label prioritas terakhir yang tersimpan.
2. Gunakan kotak **Cari nama atau telepon**, **Filter prioritas** (`Tinggi`, `Sedang`, `Rendah`, `Belum ada prediksi`), **Filter segmen** (`Lansia`, `Ibu`, `Menengah Atas`, `Umum`), **Urutkan berdasarkan**, serta centang **Perlu follow-up** untuk menyaring customer yang reminder terakhirnya berstatus **Tidak Merespons**.
3. Gunakan tombol **Tambah customer**, **Impor CSV**, **Ubah**, atau **Hapus** untuk mengelola data customer (nomor telepon dinormalisasi ke awalan `62...`).
   - Untuk impor massal lewat **Impor CSV**: klik **Unduh contoh** untuk melihat template kolom (`name,phone,segment,remaining_sessions,joined_at`), pilih file `.csv` (maksimal 500 baris), lalu klik **Impor**. Jika ada kesalahan format atau nomor telepon duplikat, daftar error per baris ditampilkan dan tidak ada data yang tersimpan. Customer yang berhasil diimpor berstatus prioritas **Belum ada** hingga admin menekan **Muat ulang prioritas**.
4. Klik nama customer untuk membuka **Detail Customer** (`/customers/:id`):
   - Lihat **Profil Customer**, **Prioritas Follow-up** (probabilitas Tinggi/Sedang/Rendah, ringkasan fitur histori, **Faktor alasan prioritas** dalam 2–3 poin Bahasa Indonesia, serta catatan *"Ini rekomendasi, bukan keputusan otomatis."*), **Jadwal Mendatang**, **Histori Kehadiran**, dan **Riwayat Reminder**.
   - Klik **Buat reminder follow-up** untuk langsung membuka dialog pembuatan reminder dengan customer tersebut sudah terpilih (berlaku untuk seluruh customer, tidak terbatas 100 teratas). Pilihan **Tipe** di dialog awalnya `Pengingat Kelas`, jadi ubah ke `Follow-up` sebelum menyimpan.

---

## 5. Mengelola Daftar & Form Reminder (`/reminders`)

1. Buka menu **Reminder** (`/reminders`). Gunakan tab status (**Semua**, **Terjadwal**, **Terkirim**, **Direspons**, **Tidak Merespons**), filter **Tipe reminder**, **Dari tanggal**, **Sampai tanggal**, serta **Tampilkan yang sudah lewat**.
   - Secara default, tab selain **Terkirim** menampilkan reminder untuk jadwal mulai hari ini WIB agar daftar tetap fokus.
   - Khusus tab **Terkirim**, batas tanggal default ditiadakan supaya reminder yang sudah dikirim namun belum mendapat respons pada kelas yang telah lewat tetap terlihat untuk dicatat status akhirnya.
2. Telusuri halaman daftar menggunakan kontrol paginasi **Sebelumnya** / **Berikutnya** di bagian bawah daftar.
3. Klik **Tambah reminder** (atau dari tombol di detail customer):
   - Cari customer lewat kolom **Cari customer** berdasarkan nama/telepon lalu klik **Pilih** (jika dibuka dari detail customer, nama customer otomatis terisi).
   - Pilih **Tanggal jadwal** terlebih dahulu, lalu pilih sesi dari daftar **Jadwal** pada tanggal tersebut (mendukung seluruh jadwal mendatang tanpa terpotong 20 jadwal pertama).
   - Pilih **Tipe** (`Pengingat Kelas` atau `Follow-up`) lalu klik **Simpan**.
4. Pada detail reminder berstatus **Terjadwal** (`/reminders/:id`), bagian **Ubah Reminder** memungkinkan mengganti tipe atau jadwal reminder sambil tetap mempertahankan jadwal saat ini sebagai pilihan terpilih hingga perubahan disimpan.

---

## 6. Membuat, Meninjau & Menyimpan Draft Pesan (`/reminders/:id`)

1. Buka salah satu reminder untuk masuk ke halaman **Detail Reminder** (`/reminders/:id`).
2. Di bagian **Draft Pesan**:
   - Klik **Buat Draft dengan AI** untuk menghasilkan pesan Bahasa Indonesia yang disesuaikan dengan nama, segmen, prioritas, nama kelas, tanggal, dan jam WIB.
   - Sistem menandai teks baru sebagai **Belum disimpan** dan menampilkan label sumber (**AI Gemini** atau **Template** bila Gemini sedang fallback).
   - Bila layanan AI tidak dapat dijangkau (`503`), pesan *"Tulis draft secara manual"* muncul dan kursor langsung fokus ke kotak pesan agar admin tetap dapat menulis sendiri (**Manual**).
3. Tinjau dan sunting isi pesan di kolom **Isi pesan reminder**, lalu klik **Simpan draft** hingga muncul status **Tersimpan**. Draft kosong tidak dapat disimpan.
4. Bila jadwal di-reschedule sehingga muncul peringatan **Jadwal berubah — tinjau & simpan ulang draft**, periksa ulang tanggal/jam di isi pesan lalu klik **Tinjau & simpan ulang** (atau **Simpan draft**).

---

## 7. Mengirim Manual via WhatsApp & Mencatat Status

1. Setelah draft berstatus **Tersimpan** dan tidak stale, tombol **Salin** dan tautan **Buka WhatsApp** muncul di bawah editor:
   - Klik **Salin** untuk menyalin teks pesan ke clipboard (muncul konfirmasi **Disalin**), atau
   - Klik **Buka WhatsApp** untuk membuka `https://wa.me/62...?text=...` di tab baru dengan pesan sudah terisi.
2. Kirim pesan secara manual melalui aplikasi WhatsApp Anda. Aplikasi tidak mengirim pesan otomatis dan tidak mengubah status reminder secara otomatis setelah tautan diklik.
3. Kembali ke halaman detail reminder, pada bagian **Aksi Status**:
   - Klik **Tandai Terkirim** → konfirmasi (**Ya, lanjutkan**). Status berubah menjadi **Terkirim** dan tercatat pada **Timeline Status** beserta waktu WIB dan nama admin.
   - Setelah pelanggan membalas atau melewati batas tunggu, klik **Tandai Direspons** atau **Tandai Tidak Merespons** → konfirmasi. Status akhir ini otomatis memengaruhi histori prediksi prioritas customer berikutnya.
4. Transisi langsung **Terjadwal → Direspons** atau perubahan ulang dari status akhir (**Direspons** maupun **Tidak Merespons**) tidak diperbolehkan oleh sistem.

---

## 8. Tindak Lanjut & Pemecahan Masalah Singkat

- **Customer tidak merespons (`NO_RESPONSE`):** Gunakan filter **Perlu follow-up** di halaman Customer atau tab **Tidak Merespons** di halaman Reminder, lalu buat reminder baru bertipe **Follow-up** untuk sesi penawaran berikutnya.
- **Layanan AI tidak merespons (`503`):** Daftar customer tetap menampilkan skor prioritas terakhir, dan admin tetap dapat mengetik draft secara manual pada editor reminder.
- **Halaman tidak dapat diakses di URL demo (`https://gymnasyum.akbar3776.me`):** Pastikan laptop demo menyala, tidak dalam mode sleep, dan `scripts/demo.sh` beserta Cloudflare Tunnel sedang aktif (lihat `docs/deploy.md`).
