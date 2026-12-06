# Dokumentasi Keamanan & Threat Model — Gymnasyum Smart Reminder & Follow-up

> **Acuan:** `CONSTRAINTS.md` §3 (Security Baseline), `tasks/plan.md` §6.3, dan `docs/PP` (R-9, S-05, S-07, X-7).  
> **Catatan cakupan:** Aplikasi ini merupakan prototype (PP X-7) yang dijalankan dengan data synthetic (PP X-3), bukan implementasi produksi.

---

## 1. Kontrol Keamanan yang Diterapkan

| Area | Kontrol | Lokasi Implementasi |
|---|---|---|
| Trust boundary & validasi | Semua input HTTP divalidasi `zod` (`parse`, `parseId`) di backend dan Pydantic v2 strict (`extra="forbid"`) di `ai-service`. Respons `ai-service` juga divalidasi ulang dengan `zod` di `ai-client.ts`. Env divalidasi fail-fast saat startup tanpa membocorkan nilai secret. | `backend/src/lib/validate.ts`, `backend/src/config/env.ts`, `backend/src/lib/ai-client.ts`, `ai-service/app/schemas.py`, `ai-service/app/config.py` |
| Autentikasi & sesi | Password admin di-hash `bcryptjs` (cost 12); `JWT_SECRET` ≥32 karakter (HS256); cookie sesi `httpOnly; SameSite=Lax; Path=/` + `Secure` di `NODE_ENV=production`; pesan gagal login generik (`Email atau kata sandi salah.`). | `backend/src/modules/auth/auth.routes.ts`, `backend/src/modules/auth/auth.service.ts`, `backend/src/middleware/require-auth.ts` |
| Rate limiting & proxy | `app.set("trust proxy", env.TRUST_PROXY_HOPS)` (diset `1` di balik Cloudflare Tunnel); limiter login 10 percobaan **gagal**/15 menit per `ip:email` (`skipSuccessfulRequests: true`); limiter API umum 300 req/menit pada `/api`. | `backend/src/app.ts`, `backend/src/modules/auth/auth.routes.ts` |
| Network isolation (demo) | Backend mode demo (`scripts/demo.sh`) mendengar hanya di `HOST=127.0.0.1:3000`; `ai-service` Docker (`gai`) terikat ke `127.0.0.1:7860`; PostgreSQL Docker terikat ke `127.0.0.1:5433`; hanya backend yang diekspos lewat Cloudflare Tunnel. | `backend/src/server.ts`, `scripts/demo.sh`, `docker-compose.yml` |
| Keamanan data & query | Query hanya via Prisma ORM (parameterized) dan tagged template `$queryRaw` (tanpa `$queryRawUnsafe`); `passwordHash` tidak pernah dikembalikan di respons API; batas payload JSON `100kb` (`413 PAYLOAD_TOO_LARGE`). | `backend/src/app.ts`, `backend/prisma/schema.prisma`, `backend/src/modules/**` |
| Headers & output | `helmet()` aktif secara default; React auto-escape tanpa `dangerouslySetInnerHTML`; draft LLM diperlakukan sebagai teks tak tepercaya di `<textarea>` (panjang dibatasi). | `backend/src/app.ts`, `web/src/components/DraftEditor.tsx` |
| Proteksi LLM | Data customer & jadwal dikirim terstruktur di prompt dengan instruksi mengabaikan instruksi di dalam data; tanpa secret di prompt; batas token output & timeout per panggilan (`15 s` ai-service < `25 s` backend); fallback template cadangan; Gemini API key hanya di env `ai-service`. | `ai-service/app/draft/prompt.py`, `ai-service/app/draft/gemini_client.py`, `backend/src/lib/ai-client.ts` |
| Error handling | Global error handler mengembalikan `500 INTERNAL` dengan pesan generik ke klien; stack trace hanya dicatat ke log server. | `backend/src/app.ts` |
| Operasi destruktif | Helper reset test menolak DB yang tidak berakhiran `_test`; `seed.ts` menolak `TRUNCATE` di host non-lokal / `NODE_ENV=production` tanpa `SEED_ALLOW_RESET=true`; jadwal ber-histori dan reminder non-`SCHEDULED` dilindungi (`409`). | `backend/tests/helpers/db.ts`, `backend/prisma/seed.ts`, `backend/src/modules/schedules/schedules.service.ts`, `backend/src/modules/reminders/reminders.service.ts` |

Verifikasi otomatis kontrol backend tersedia di `backend/tests/security.test.ts` (25 endpoint terlindungi → `401 UNAUTHENTICATED`, error `500` tanpa bocoran detail, `passwordHash` tidak muncul di respons, payload >100 KB → `413 PAYLOAD_TOO_LARGE`, `helmet`, `trust proxy`, dan header `ratelimit`).

---

## 2. Threat Model STRIDE per Trust Boundary

| Trust Boundary | Aset / Aliran | Ancaman STRIDE Utama | Mitigasi |
|---|---|---|---|
| **1. Browser ↔ Backend** (via Cloudflare Tunnel `https://gymnasyum.akbar3776.me`) | Sesi admin, data customer/jadwal/reminder, endpoint `/api/*` | **S**poofing sesi/IP (`X-Forwarded-For`), **T**ampering payload HTTP, **I**nformation disclosure (`passwordHash`/stack), **D**oS brute-force / payload besar, **E**levation of privilege tanpa login | `HOST=127.0.0.1` pada mode demo (T85); `TRUST_PROXY_HOPS` sesuai Cloudflare; cookie `httpOnly; SameSite=Lax; Secure`; `requireAuth` pada seluruh 25 endpoint terlindungi; `zod` strict + batas JSON `100kb`; login rate limit 10 gagal/15 menit & API limit 300/menit; `helmet`; pesan error `500` generik. |
| **2. Backend ↔ AI Service** (`127.0.0.1:7860`) | Fitur prediksi, label prioritas, draft pesan | **S**poofing pemanggil internal, **T**ampering respons AI, **D**oS timeout berkepanjangan | Bind hanya ke `127.0.0.1:7860`; autentikasi header `X-API-Key` pada `/predict` & `/generate-draft`; validasi Pydantic strict (`extra="forbid"`) di sisi AI dan validasi ulang `zod` di `ai-client.ts`; timeout terukur (`5 s` predict, `25 s` draft) dengan fallback `503`/pesan manual di UI. |
| **3. AI Service ↔ Gemini API** (internet keluar) | `GEMINI_API_KEY`, konten prompt customer & jadwal | **T**ampering / prompt injection dari data customer, **I**nformation disclosure API key, **D**oS kuota habis / jaringan macet | Prompt memisahkan data terstruktur dan memerintahkan model mengabaikan instruksi di dalam data; checker tanggal/jam (`check_draft`); key hanya di `ai-service/.env` (gitignored); deadline per panggilan + fallback otomatis ke template Bahasa Indonesia. |
| **4. Seed / Scripts ↔ PostgreSQL** (`127.0.0.1:5433`) | Database `gymnasyum` (demo), `gymnasyum_test`, `gymnasyum_e2e` | **T**ampering / penghapusan data demo tidak sengaja, **I**nformation disclosure kredensial DB | Bind hanya `127.0.0.1:5433:5432`; guard `_test` pada helper reset; guard host & `SEED_ALLOW_RESET` pada `seed.ts`; proteksi aturan D-30 (larangan `migrate reset`/`db:seed` ke DB demo). |

---

## 3. Hasil Audit Dependency & Secret Scan (T63)

### 3.1 Secret Scan (`gitleaks`)
- Perintah: `docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:v8.30.1 git /repo --redact --no-banner`
- Hasil: **201 commit dipindai (~34,25 MB), 0 kebocoran (`no leaks found`).**
- `bash scripts/floor-guard.sh`: **exit 0** (0 file `.env` ter-track, 0 pola key `AIza…`, 0 suppression/skip).

### 3.2 Audit Dependency
| Paket | Perintah | Hasil | Tindak Lanjut |
|---|---|---|---|
| `backend` | `npm --prefix backend audit --omit=dev --audit-level=high` | Exit `1`: 3 temuan **high** pada satu rantai advisory `GHSA-7589-6fvf-x4pw` (`effect <=3.22.0` → `@prisma/config` → `prisma`) | **Ditunda (not reachable di runtime):** `prisma` hanya dipakai sebagai CLI migrasi/generate, tidak di-import oleh server Express runtime (`@prisma/client` & `@prisma/adapter-pg` tidak bergantung pada `effect`). `npm audit fix --force` menurunkan `prisma` ke `6.12.0` (breaking change terhadap Prisma 7). Dicatat di `CONSTRAINTS.md` tabel **Exceptions (`EX-01`)** dengan pemilik `Rifky / FS` dan kedaluwarsa `2027-01-31`. |
| `web` | `npm --prefix web audit --omit=dev --audit-level=high` | Exit `0`: **0 vulnerabilities** | Tidak ada tindakan tambahan. |
| `ai-service` | `pip-audit -r ai-service/requirements.txt` | Exit `0`: **No known vulnerabilities found** | Tidak ada tindakan tambahan. |
