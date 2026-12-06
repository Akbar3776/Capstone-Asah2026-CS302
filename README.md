# Gymnasyum Smart Reminder & Follow-up (A26-CS302)

Prototype web admin untuk membantu tim admin Gymnasyum mengelola customer, jadwal sesi/group class, peserta, reminder, dan status follow-up dalam satu tempat, dilengkapi klasifikasi prioritas follow-up (`Low`/`Medium`/`High`) berbasis machine learning beserta faktor alasannya, ringkasan dashboard, serta pembuatan draft pesan Bahasa Indonesia menggunakan Gemini API (dengan fallback template). Pengiriman pesan WhatsApp tetap dilakukan manual oleh admin (dibantu tombol **Salin** & tautan `wa.me`), dan seluruh data pada prototype ini menggunakan data synthetic (bukan implementasi produksi).

- **URL Demo (aktif saat laptop demo & tunnel menyala):** `https://gymnasyum.akbar3776.me`
- **Akun Demo:** kredensial admin demo dibagikan melalui kanal internal tim (tidak pernah disimpan di repositori).

---

## Arsitektur Runtime Final (`D-31`)

```text
[Browser: web admin React/Vite/Tailwind]
        │  HTTPS https://gymnasyum.akbar3776.me  (Cloudflare Tunnel bernama)
        ▼
[laptop demo] backend Node 22/Express 5 (127.0.0.1:3000) — /api/* + menyajikan web/dist (same-origin)
        │ ──── Prisma 7 (@prisma/adapter-pg) ────► [PostgreSQL 16, Docker, 127.0.0.1:5433]
        │  HTTP localhost + X-API-Key
        ▼
[laptop demo] ai-service FastAPI (Docker, 127.0.0.1:7860 — tidak diekspos ke internet)
   ├─ POST /predict         → model RandomForest (joblib + SHAP TreeExplainer)
   └─ POST /generate-draft  → Gemini API (gemini-3.5-flash-lite) ─(gagal/timeout)→ template cadangan
[ml/ + notebooks]  (offline: generator data synthetic, cleaning/validasi, EDA, fitur, label, baseline, training)
```

---

## Menjalankan Lokal (Dari Clone Bersih)

### Prasyarat
- **Node.js 22 LTS** & npm 10+
- **Python 3.12+** (lokal teruji 3.13.1)
- **Docker Desktop / Docker Compose**
- Opsional untuk mode demo tunnel: **cloudflared**

### 1. Setup Lingkungan & Dependensi (dari root repo)

```bash
# Python venv (ml + ai-service + dev tools)
python -m venv .venv
source .venv/Scripts/activate   # Windows Git Bash (Linux/macOS: source .venv/bin/activate)
pip install -r requirements-dev.txt -r ml/requirements.txt -r ai-service/requirements.txt
pip install -e .

# Dependensi Node (root commitlint + backend + web) & hook git
npm ci && npm ci --prefix backend && npm ci --prefix web
git config core.hooksPath .githooks
```

### 2. Konfigurasi `.env` Lokal (Jangan Di-commit)

Salin contoh file environment dan isi nilainya:

```bash
cp .env.example .env
cp backend/.env.example backend/.env
cp ai-service/.env.example ai-service/.env
```

Pastikan:
- `backend/.env`: `DATABASE_URL=postgresql://postgres:postgres@localhost:5433/gymnasyum`, `JWT_SECRET` (≥32 karakter acak), `AI_SERVICE_API_KEY` (sama dengan `ai-service/.env`), serta `ADMIN_EMAIL` / `ADMIN_PASSWORD` untuk seed.
- `ai-service/.env`: `AI_SERVICE_API_KEY` (sama dengan `backend/.env`) dan `GEMINI_API_KEY` (opsional; tanpa key valid, `/generate-draft` memakai template cadangan).

### 3. Database, Migrasi & Seed

```bash
docker compose up -d --wait db
npm --prefix backend run db:generate
npm --prefix backend run db:migrate
SEED_ALLOW_RESET=true npm --prefix backend run db:seed
```

### 4. Jalankan Layanan Lokal (Mode Development)

Jalankan masing-masing layanan pada terminal terpisah dari root repo:

```bash
# Terminal 1 — AI Service (FastAPI lokal di port 8000; atau gunakan mock: npm --prefix backend run mock:ai di port 8001)
uvicorn app.main:app --reload --port 8000 --app-dir ai-service

# Terminal 2 — Backend (port 3000; sesuaikan AI_SERVICE_URL di backend/.env ke http://localhost:8000 atau 8001)
npm --prefix backend run dev

# Terminal 3 — Web Frontend (port 5173, proxy /api -> http://localhost:3000)
npm --prefix web run dev
```

Buka `http://localhost:5173` di browser.

### 5. Jalankan Mode Demo Produksi + Cloudflare Tunnel

Lihat langkah lengkap di [docs/deploy.md](docs/deploy.md):

```bash
bash scripts/demo.sh
# Di terminal lain untuk memastikan semua endpoint siap (HTTP 200):
APP_URL=https://gymnasyum.akbar3776.me bash scripts/warmup.sh
```

### 6. Pengujian & Pemeriksaan Kualitas

```bash
bash scripts/floor-guard.sh
npm --prefix backend run lint && npm --prefix backend run typecheck && npm --prefix backend run test:coverage && npm --prefix backend run build
npm --prefix web run lint && npm --prefix web run typecheck && npm --prefix web test && npm --prefix web run build
ruff check ml ai-service && ruff format --check ml ai-service && mypy ai-service/app
pytest ml/tests --cov=ml --cov-fail-under=70 -q
pytest ai-service/tests --cov=ai-service/app --cov-fail-under=80 -q
npm --prefix web run e2e
```

---

## Struktur Direktori

```text
.
├─ ai-service/         # Layanan FastAPI (/health, /predict, /generate-draft) + Dockerfile + eval rubrik
├─ backend/            # REST API Express 5 + Prisma 7 + Vitest/Supertest
├─ contracts/          # Sumber kebenaran kontrak API & skema domain (domain, data-schema, backend-api, ai-api, ai-openapi.json)
├─ data/               # Dataset synthetic (CSV), raw/cleaned, data dictionary (README.md), dan asumsi (ASSUMPTIONS.md)
├─ docs/               # Dokumentasi arsitektur, DB, keamanan, deploy, model card, panduan penggunaan, keterbatasan, uji
├─ ml/                 # Pipeline data, validasi, cleaning, fitur, baseline, training, evaluasi & 4 notebook EDA/modeling
├─ scripts/            # floor-guard.sh, demo.sh, warmup.sh
├─ tasks/              # Rencana implementasi (plan.md) & checklist eksekusi (todo.md)
└─ web/                # Frontend React 19 + Vite + Tailwind CSS v4 + Vitest + Playwright E2E
```

---

## Tautan Dokumentasi

- **Panduan Penggunaan Admin:** [docs/user-guide.md](docs/user-guide.md)
- **Keterbatasan & Batas Cakupan:** [docs/limitations.md](docs/limitations.md)
- **Arsitektur Sistem:** [docs/architecture.md](docs/architecture.md)
- **Skema Database & ERD:** [docs/database.md](docs/database.md)
- **Keamanan & Threat Model:** [docs/security.md](docs/security.md)
- **Panduan Deployment & Demo Tunnel:** [docs/deploy.md](docs/deploy.md)
- **Kontrak API Backend & AI:** [contracts/backend-api.md](contracts/backend-api.md) · [contracts/ai-api.md](contracts/ai-api.md) · [contracts/ai-openapi.json](contracts/ai-openapi.json)
- **Data Dictionary & Asumsi:** [data/README.md](data/README.md) · [data/ASSUMPTIONS.md](data/ASSUMPTIONS.md) · [Preprocessing Data](docs/data/preprocessing.md) · [EDA Insights](docs/data/eda-insights.md)
- **Model Card, Evaluasi & Prompt AI:** [docs/ml/model-card.md](docs/ml/model-card.md) · [docs/ml/evaluation-report.md](docs/ml/evaluation-report.md) · [docs/ai/prompt.md](docs/ai/prompt.md)
- **Matriks & Template Pengujian:** [docs/testing/test-plan.md](docs/testing/test-plan.md) · [docs/testing/test-log-template.csv](docs/testing/test-log-template.csv)
- **Batasan Kualitas & Kontribusi:** [CONSTRAINTS.md](CONSTRAINTS.md) · [AGENTS.md](AGENTS.md)
