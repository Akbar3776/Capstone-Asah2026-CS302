# AGENTS.md — Panduan Kerja Agen & Kontributor (A26-CS302)

> **Baca `CONSTRAINTS.md` sebelum menulis kode. Jangan melemahkannya.**

## 1. Tech Stack

- **Data & ML (`ml/`, `data/`):** Python ≥3.12 (lokal 3.13.1), `pandas`, `numpy`, `Faker`, `scikit-learn`, `xgboost`, `joblib`, `matplotlib`, `seaborn`, Jupyter.
- **AI Service (`ai-service/`):** FastAPI + Uvicorn, Pydantic v2 + `pydantic-settings`, `google-genai` SDK, Docker (`python:3.12-slim`, port 7860, Hugging Face Spaces).
- **Backend (`backend/`):** Node 22 LTS, Express 5, TypeScript, Prisma 7 (`prisma.config.ts` + `@prisma/adapter-pg`), PostgreSQL 16 (lokal Docker, deploy Neon non-pooled), `zod`, `jsonwebtoken`, `bcryptjs`, `helmet`, `express-rate-limit`, `cookie-parser`, `csv-parse`, Vitest + Supertest.
- **Frontend (`web/`):** React 19, Vite, TypeScript, Tailwind CSS v4 (`@tailwindcss/vite`), React Router, TanStack Query, Vitest + React Testing Library + `jsdom`, Playwright.
- **Tooling & CI:** ESLint (flat config, `typescript-eslint`, `jsx-a11y`), `tsc --noEmit`, `ruff` (lint + format), `mypy` (`ai-service/app`), `commitlint` + `.githooks/commit-msg`, GitHub Actions.

---

## 2. Struktur Folder & Konvensi

- Monorepo satu repo, folder per layanan, **tanpa** npm/pnpm workspaces (`package.json` root hanya untuk `commitlint`).
- **`contracts/`** = sumber kebenaran lintas lane (`domain.md`, `data-schema.md`, `ai-api.md`, `backend-api.md`, `fixtures/`).
- **Backend:** `src/modules/<fitur>/<fitur>.routes.ts` (router + zod) dan `<fitur>.service.ts`; test di `backend/tests/<fitur>*.test.ts`. Respons JSON **camelCase**; nama tabel/kolom DB **snake_case** (`@@map`/`@map`).
- **AI Service:** JSON **snake_case**. Backend memetakan camelCase ↔ snake_case di `ai-client.ts`.
- **Web:** halaman di `src/pages/<Nama>Page.tsx`, komponen di `src/components/`, API client di `src/api/<resource>.ts`, test kolokasi `*.test.tsx`, E2E di `web/e2e/`.
- **Timezone:** bisnis = **Asia/Jakarta (WIB, UTC+7 tetap)**; DB menyimpan `timestamptz` (UTC).
- **Hotspot bersama:** `backend/src/app.ts`, `web/src/App.tsx`, `ai-service/app/main.py`, `backend/prisma/schema.prisma` (task yang menyentuh hotspot sama tidak boleh paralel).

---

## 3. Perintah Eksekusi (dari root repo, venv aktif)

Aktivasi venv: Git Bash `source .venv/Scripts/activate` · PowerShell `.venv\Scripts\Activate.ps1` · Linux `source .venv/bin/activate`.

| Tujuan | Perintah |
|---|---|
| Install Python | `python -m venv .venv && source .venv/Scripts/activate && pip install -r requirements-dev.txt -r ml/requirements.txt -r ai-service/requirements.txt && pip install -e .` |
| Install Node | `npm ci && npm ci --prefix backend && npm ci --prefix web && git config core.hooksPath .githooks` |
| DB lokal | `docker compose up -d db` |
| Migrasi + seed | `npm --prefix backend run db:migrate && npm --prefix backend run db:seed` |
| Dev AI service | `uvicorn app.main:app --reload --port 8000 --app-dir ai-service` |
| Dev mock AI (tanpa Python) | `npm --prefix backend run mock:ai` (port 8001; set `AI_SERVICE_URL=http://localhost:8001`) |
| Dev backend | `npm --prefix backend run dev` (port 3000) |
| Dev web | `npm --prefix web run dev` (port 5173, proxy `/api` → `http://localhost:3000`) |
| Build | `npm --prefix backend run build && npm --prefix web run build && docker build -t gymnasyum-ai ai-service` |
| Lint | `npm --prefix backend run lint && npm --prefix web run lint && ruff check ml ai-service && ruff format --check ml ai-service` |
| Typecheck | `npm --prefix backend run typecheck && npm --prefix web run typecheck && mypy ai-service/app` |
| Test fokus | `npm --prefix backend test -- tests/auth.test.ts` · `npm --prefix web test -- src/pages/LoginPage.test.tsx` · `pytest ai-service/tests/test_predict.py -q` · `pytest ml/tests/test_features.py -q` |
| Test penuh | `npm --prefix backend run test:coverage && npm --prefix web test && pytest ml/tests --cov=ml --cov-fail-under=70 -q && pytest ai-service/tests --cov=ai-service/app --cov-fail-under=80 -q` |
| E2E lokal | `E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... npm --prefix web run e2e` |
| E2E deploy | `E2E_BASE_URL=https://<app>.vercel.app E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... npm --prefix web run e2e` |
| Floor guard | `bash scripts/floor-guard.sh` |
| Secret scan | `docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:<pin> git /repo --redact --no-banner` |
| Audit dependency | `npm --prefix backend audit --omit=dev --audit-level=high && npm --prefix web audit --omit=dev --audit-level=high && pip-audit -r ai-service/requirements.txt` |
| Pipeline ML | `python -m ml.generate && python -m ml.validate data/synthetic && python -m ml.dataset && python -m ml.baseline && python -m ml.train && python -m ml.evaluate --min-f1 0.75` |
| Eksekusi notebook | `jupyter nbconvert --to notebook --execute --inplace ml/notebooks/<nama>.ipynb` |

---

## 4. Alur Git & Conventional Commits

- **Format pesan commit:**
  ```text
  <type>(<scope>): <deskripsi>

  [body opsional: apa & mengapa, baris ≤100 karakter]

  Refs: Txx
  ```
- **`type` wajib:** `feat`, `fix`, `test`, `docs`, `refactor`, `perf`, `build`, `ci`, `chore`, `style`, `revert`.
- **`scope` yang diizinkan (opsional):** `ml`, `data`, `ai`, `backend`, `web`, `contracts`, `scripts`, `ci`, `docs`, `tasks`, `repo`.
- **`deskripsi`:** Bahasa Indonesia, diawali huruf kecil, kalimat perintah ("tambah", "perbaiki", "ubah"), tanpa titik di akhir, panjang header ≤72 karakter.
- **Footer `Refs: Txx` wajib** pada setiap commit.
- **Contoh:**
  - `chore(repo): tambah gitignore, editorconfig, dan readme awal` + `Refs: T01`
  - `docs(contracts): definisikan kontrak /predict dan /generate-draft` + `Refs: T04`
  - `feat(backend): tambah api login/logout/me dengan rate limit` + `Refs: T29`
  - `fix(web): perbaiki format jam WIB di editor draft` + `Refs: T44`
- **Branch & PR (setelah T13):** gunakan branch `<type>/<Txx>-<slug>`; satu PR per task; **judul PR = header Conventional Commit** karena repo hanya mengizinkan squash merge dengan judul PR sebagai pesan commit di `main`.

---

## 5. Batas Kerja (Always / Ask first / Never)

### Always
- Baca `CONSTRAINTS.md`, `tasks/plan.md`, dan `tasks/todo.md` sebelum mulai mengerjakan task.
- Ikuti dokumentasi resmi versi library yang di-pin (Prisma 7, Express 5, Tailwind v4, Pydantic v2, `google-genai`).
- Tulis test yang gagal terlebih dahulu untuk logika non-trivial, lalu implementasi hingga hijau.
- Jalankan perintah **Verify** persis seperti di kartu tugas dan `bash scripts/floor-guard.sh` sebelum menandai `[x]` di `tasks/todo.md`.
- Pastikan `.env.example` selalu sinkron dengan env yang dibaca kode.

### Ask first
- Menambah file di luar daftar `Files` pada kartu tugas atau menyentuh lebih dari 5 file non-generator dalam satu task.
- Mengubah `tasks/plan.md`, `CONSTRAINTS.md`, atau kriteria `Verify`/`AC` bila ditemukan ketidaksesuaian.
- Membutuhkan akun, secret, atau akses eksternal (Gemini API key, Hugging Face, Render, Neon, Vercel, pengaturan repo GitHub).

### Never
- Commit `.env` atau secret apa pun ke repositori.
- Skip, hapus, atau melemahkan test (`.skip`, `.only`, `xit`, `xdescribe`, `pytest.mark.skip`, menghapus assertion).
- Menambah komentar suppression (`@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `eslint-disable`, `# noqa`, `# type: ignore`, `istanbul ignore`, `pragma: no cover`).
- Menulis stub `Not implemented` / `NotImplementedError`, `catch {}` kosong, atau `TODO` sebagai pengganti implementasi.
- Menggunakan `dangerouslySetInnerHTML` di frontend atau `$queryRawUnsafe` di backend.
- Menggunakan `git commit --no-verify` atau `git push --force`.
- Melemahkan `CONSTRAINTS.md` atau mengubah `docs/*.docx`.
