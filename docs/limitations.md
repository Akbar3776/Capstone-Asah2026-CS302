# Keterbatasan Prototype & Batas Cakupan — Gymnasyum Smart Reminder & Follow-up

> **Acuan:** `docs/PP` §2 (`X-1`..`X-7`), `docs/UC` (`UC-N2`..`UC-N6`), `tasks/plan.md` §2.4, §2.13, §7 (`D-21`, `D-31`).

---

## 1. Item Di Luar Cakupan (`X-1`..`X-7` & `UC-N2`..`UC-N6`)

| Kode | Batas Cakupan | Dampak pada Prototype Saat Ini |
|---|---|---|
| **X-1** / **UC-N2** | Tidak ada pengiriman WhatsApp otomatis atau integrasi WhatsApp Business API | Tombol **Salin** dan tautan **Buka WhatsApp** (`wa.me`) hanya menyiapkan pesan; pengiriman pesan dan pembaruan status (`Terkirim`, `Direspons`, `Tidak Merespons`) tetap dilakukan manual oleh admin. |
| **X-2** / **UC-N3** | Tidak ada integrasi ke Rezerv, Google Sheets/Forms operasional, website publik, atau aplikasi internal lain | Data jadwal, booking, kehadiran, dan customer dikelola mandiri di web admin prototype melalui PostgreSQL lokal. |
| **X-3** / **UC-N4** | Tidak menggunakan data operasional aktual Gymnasyum | Seluruh 600 customer, jadwal, booking, dan reminder pada prototype berasal dari generator data synthetic (`ml/generate.py`) dengan nomor telepon fiktif berawalan `6280000` dan asumsi terdokumentasi di `data/ASSUMPTIONS.md`. |
| **X-4** | Tidak ada fitur monitoring staf/OB maupun pencatatan transaksi pembelian paket | Sisa sesi (`remaining_sessions`) hanya berupa field angka yang disunting admin, bukan hasil sinkronisasi histori pembelian paket (`D-25`). |
| **X-5** | Tidak ada aplikasi khusus customer maupun aplikasi mobile native | Antarmuka hanya berupa web admin responsif (`360 / 768 / 1366 px`) untuk staf admin. |
| **X-6** / **UC-N5** | Tidak ada pengambilan keputusan otomatis atas customer | Label prioritas (`Tinggi`, `Sedang`, `Rendah`) dan 2–3 faktor alasan hanya **rekomendasi** pendukung keputusan prototype, bukan keputusan final tentang customer. |
| **X-7** / **UC-N6** | Bukan implementasi produksi | Keamanan tingkat produksi, skalabilitas multi-instance, dan otomasi operasional belum diterapkan. |

---

## 2. Keterbatasan Teknis & Operasional Lainnya

1. **Hosting Demo di Laptop Tim + Cloudflare Tunnel (`D-31`):**
   - Aplikasi demo di `https://gymnasyum.akbar3776.me` hanya dapat diakses selama laptop presenter menyala, terhubung ke internet, dan `scripts/demo.sh` berjalan. Jika tunnel terputus, presentasi memakai akses lokal (`http://localhost:3000`) atau video demo cadangan.
2. **Data Synthetic & Model Klasifikasi (`D-21`, `D-25`):**
   - Performa model (`RandomForest`, test F1-macro `0.7824` pada `data/synthetic`) merepresentasikan pola perilaku yang dibangkitkan secara synthetic dan belum terkalibrasi terhadap data historis nyata Gymnasyum.
   - Fitur `remaining_sessions` sengaja tidak dipakai dalam prediksi karena ketiadaan histori pembelian paket per tanggal historis (mencegah kebocoran label).
3. **Kuota & Ketersediaan Gemini API (`R-4`):**
   - Pembuatan draft menggunakan free tier Gemini (`GEMINI_MODEL=gemini-3.5-flash-lite`) dengan batas waktu `6 detik` per panggilan dan `15 detik` anggaran total. Saat kuota habis, jaringan lambat, atau output tidak lolos pemeriksaan tanggal/jam, sistem otomatis fallback ke template Bahasa Indonesia; bila `ai-service` mati (`503`), admin diarahkan menulis draft manual.
4. **Akun Admin Tunggal (`D-20`):**
   - Prototype hanya mendukung satu jenis peran admin dari seed environment (`ADMIN_EMAIL` / `ADMIN_PASSWORD`) tanpa manajemen multi-role atau registrasi publik.
5. **Prasyarat Sebelum Implementasi Produksi (`UC-N6`):**
   - Membutuhkan persetujuan resmi mitra UMKM (Gymnasyum), akses ke data historis nyata beserta persetujuan privasi/PDPA/UU PDP, integrasi terautentikasi dengan sistem booking (Rezerv) & WhatsApp Business API bila diperlukan, penyesuaian proses kerja admin, serta migrasi ke infrastruktur server cloud yang selalu aktif (*always-on*) dengan manajemen secret dan backup terkelola.
