# Panduan Deployment & Demo — Gymnasyum Smart Reminder & Follow-up

Sesuai keputusan arsitektur **D-31**, prototype demo dijalankan dari laptop dan diekspos ke internet melalui **Cloudflare Tunnel bernama**. Tidak ada layanan hosting cloud eksternal (Neon/Render/Vercel/HF tidak dipakai).

> **Pakai alamat Anda sendiri.** `https://gymnasyum.example.com` di panduan ini hanya contoh. Ganti dengan subdomain dan domain yang terdaftar di akun Cloudflare Anda, lalu gunakan alamat yang sama di dashboard Cloudflare (bagian 2), `APP_URL` pada `.env` root (bagian 3), dan `warmup.sh` (bagian 7). Tidak punya domain? Lewati bagian 2 dan pakai quick tunnel (bagian 6). Alamat demo tim A26-CS302 tercantum di [README.md](../README.md).

## 1. Arsitektur Runtime Demo

- **Cloudflare Tunnel (`cloudflared`)** meneruskan trafik HTTPS publik (`APP_URL`) ke `http://localhost:3000`.
- **Backend Node/Express (`:3000`, `NODE_ENV=production`)** melayani API `/api/*` sekaligus berkas statis frontend `web/dist` (`WEB_DIST_DIR`, same-origin sehingga tanpa CORS dan cookie `session` memakai `HttpOnly; SameSite=Lax; Secure`).
- **PostgreSQL 16 (layanan `db` di Docker Compose)** hanya diikat ke `127.0.0.1:5433` (`docker-compose.yml`).
- **AI Service FastAPI (Docker `gai`)** hanya diikat ke `127.0.0.1:7860` (`ENV=production`) dan dipanggil backend secara lokal menggunakan header `X-API-Key`.

## 2. Setup Sekali oleh Manusia di Cloudflare Dashboard

Prasyarat: akun Cloudflare dan domain milik Anda yang sudah aktif di akun tersebut.

1. Masuk ke **Cloudflare Zero Trust Dashboard** → **Networks** → **Tunnels** → **Create a tunnel** → pilih **Cloudflared** → beri nama `gymnasyum`.
2. Pada langkah instalasi konektor, **salin hanya nilai token**-nya saja (bagian setelah `--token`) lalu tempelkan ke `TUNNEL_TOKEN=` di `.env` root. **Jangan** menjalankan `cloudflared service install` agar tunnel tidak berjalan otomatis tanpa pengawasan di background.
3. Buka tab **Published application routes** → **Add a published application route**:
   - **Subdomain:** satu tingkat, misalnya `gymnasyum`.
   - **Domain:** pilih domain Anda dari daftar, misalnya `example.com`.
   - **Service Type:** `HTTP`.
   - **URL:** `localhost:3000`.
4. Simpan rute dan pastikan record DNS subdomain tersebut terbentuk. Gabungan subdomain dan domain ini menjadi nilai `APP_URL` (contoh: `https://gymnasyum.example.com`).

## 3. Konfigurasi Environment Lokal (Tidak Di-commit)

Pastikan ketiga berkas `.env` sudah ada (salin dari masing-masing `.env.example`):

1. **Root `.env`** (lihat `.env.example`):
   - `APP_URL=https://gymnasyum.example.com` (ganti dengan alamat Anda dari bagian 2)
   - `TUNNEL_TOKEN=<token tunnel dari dashboard Cloudflare>`
2. **`backend/.env`** (lihat `backend/.env.example`):
   - `DATABASE_URL=postgresql://postgres:postgres@localhost:5433/gymnasyum`
   - `JWT_SECRET` minimal 32 karakter acak (bukan placeholder).
   - `AI_SERVICE_API_KEY` harus **identik** dengan nilai di `ai-service/.env` (bukan placeholder).
   - `TRUST_PROXY_HOPS=1` — **hasil verifikasi empiris T55**: di belakang `cloudflared` → Express (`:3000`), Cloudflare mengisi satu hop pada `X-Forwarded-For` dan `CF-Connecting-IP`. Dengan `TRUST_PROXY_HOPS=1`, `req.ip` mengembalikan IP klien asli (bukan loopback `::1`/`127.0.0.1`), `req.protocol` bernilai `"https"`, dan rate limit login per `email + IP` bekerja akurat.
3. **`ai-service/.env`** (lihat `ai-service/.env.example`):
   - `AI_SERVICE_API_KEY` sama persis dengan `backend/.env`.
   - `GEMINI_API_KEY` valid untuk pembuatan draft pesan.

## 4. Seed Data Demo (Sekali oleh Manusia, D-30)

Database demo `gymnasyum` **tidak boleh** di-reset oleh agen AI (D-30). Jika perlu mengisi atau menyegarkan data demo di laptop presenter, jalankan **sekali oleh manusia**:

```bash
SEED_ALLOW_RESET=true npm --prefix backend run db:seed
```

## 5. Menjalankan & Menghentikan Demo

Pastikan port `3000` dan `7860` sedang tidak dipakai proses dev lain, lalu jalankan dari root repo (Git Bash):

```bash
bash scripts/demo.sh
```

Skrip `scripts/demo.sh` melakukan urutan berikut:
1. Memvalidasi prasyarat (`docker`, `node`, `npm`, `cloudflared`, `curl`), berkas `.env`, kekuatan `JWT_SECRET`, kecocokan `AI_SERVICE_API_KEY`, dan ketersediaan port backend.
2. Menyalakan PostgreSQL (`docker compose up -d --wait db`) dan menerapkan migrasi (`npm --prefix backend run db:deploy`).
3. Mem-build `web` (`web/dist`) dan `backend` (`backend/dist`).
4. Mem-build image `gymnasyum-ai` dan menjalankan container `gai` di `127.0.0.1:7860`.
5. Menyalakan backend produksi (`NODE_ENV=production`, `WEB_DIST_DIR=<abs>/web/dist`, log ke `logs/backend.log`).
6. Menjalankan `cloudflared tunnel` dengan berkas konfigurasi sementara terisolasi (`no-autoupdate: true`, `--metrics 127.0.0.1:0`) agar tidak bentrok dengan proses/konfigurasi `~/.cloudflared/config.yml` lain yang mungkin aktif di laptop, serta membaca `TUNNEL_TOKEN` dari environment (tidak pernah lewat argumen `--token`).

Untuk berhenti, tekan **`Ctrl+C`**. Trap di `scripts/demo.sh` otomatis menghentikan proses backend, menghapus container `gai`, dan menghapus file konfigurasi sementara `cloudflared`. Container PostgreSQL (`db`) dibiarkan berjalan agar data tetap utuh.

## 6. Keamanan & Batas Cadangan Quick Tunnel

- **Kerahasiaan token:** `TUNNEL_TOKEN`, `JWT_SECRET`, `AI_SERVICE_API_KEY`, `GEMINI_API_KEY`, dan `ADMIN_PASSWORD` tidak boleh dicetak ke terminal, log, atau di-commit. Jika `TUNNEL_TOKEN` bocor, segera cabut/putar ulang token di Cloudflare Dashboard.
- **Permukaan jaringan:** Hanya port backend (`3000`) yang diteruskan ke tunnel. PostgreSQL (`127.0.0.1:5433`) dan AI service (`127.0.0.1:7860`) hanya mendengarkan di loopback lokal dan tidak dapat diakses langsung dari jaringan luar.
- **Akses publik halaman login:** Karena `APP_URL` dapat dibuka oleh siapa saja yang mengetahui alamatnya, pastikan `ADMIN_PASSWORD` dan `JWT_SECRET` kuat serta rate limit login tetap aktif (`TRUST_PROXY_HOPS=1`).
- **Cadangan quick tunnel:** Jika `TUNNEL_TOKEN` kosong di `.env` root, `scripts/demo.sh` otomatis jatuh ke `cloudflared tunnel --url http://localhost:3000` (URL acak `*.trycloudflare.com` untuk pengujian darurat, tanpa SLA dan terbatas koneksi bersamaan). Salin URL yang muncul di terminal dan pakai sebagai `APP_URL` saat menjalankan `warmup.sh`; URL ini berubah setiap kali `demo.sh` dijalankan.

## 7. Sebelum Demo

Lakukan daftar periksa kesiapan ini sebelum sesi presentasi/demo dimulai:

1. **Daya & tidur laptop:** Colokkan laptop demo ke kabel listrik dan matikan mode sleep/hibernate selama sesi demo berlangsung.
2. **Koneksi internet:** Pastikan koneksi internet laptop stabil (atau siapkan tethering cadangan).
3. **Jalankan stack ≥10 menit lebih awal:**
   ```bash
   bash scripts/demo.sh
   ```
4. **Jalankan pengecekan kesiapan (`warmup.sh`):** Di terminal terpisah, pastikan seluruh komponen (`backend-health`, `web-root`, dan `ai-service-health`) membalas HTTP `200`. Ganti alamatnya dengan `APP_URL` Anda:
   ```bash
   APP_URL=https://gymnasyum.example.com bash scripts/warmup.sh
   ```
5. **Uji dari jaringan lain:** Buka `APP_URL` dari ponsel menggunakan **data seluler** (bukan Wi-Fi yang sama) untuk memastikan tunnel publik dapat diakses dari luar jaringan lokal.
6. **Rencana cadangan:** Jika koneksi internet atau tunnel terganggu di tengah demo, lanjutkan demo langsung lewat `http://localhost:3000` di laptop yang sama, atau putar video demo cadangan (T69).
