# Gymnasyum Smart Reminder & Follow-up (A26-CS302)

Prototype web admin untuk membantu tim admin Gymnasyum mengelola customer, jadwal sesi/group class, peserta, reminder, dan status follow-up dalam satu tempat, dilengkapi klasifikasi prioritas follow-up (`Low`/`Medium`/`High`) berbasis machine learning beserta faktor alasannya, ringkasan dashboard, serta pembuatan draft pesan Bahasa Indonesia menggunakan Gemini API (dengan fallback template). Pengiriman pesan WhatsApp tetap dilakukan manual oleh admin (dibantu tombol **Salin** & tautan `wa.me`), dan seluruh data pada prototype ini menggunakan data synthetic (bukan implementasi produksi).

- **URL Demo tim A26-CS302 (aktif saat laptop demo & tunnel menyala):** `https://gymnasyum.akbar3776.me`. Bila menjalankan aplikasi sendiri, pakai alamat Anda sendiri ([langkah 5](#5-jalankan-mode-demo-produksi--cloudflare-tunnel)).
- **Model AI (unduh):** [folder Google Drive](https://drive.google.com/drive/folders/1lsIGBlDb4urixb5K3-7Vbruj1-h99fQu?usp=sharing) berisi `model.joblib`, `metadata.json`, dan contoh kode. Cara memuatnya ada di [Unduh & Muat Model](#unduh--muat-model).
- **Akun Demo:** kredensial admin demo dibagikan melalui kanal internal tim (tidak pernah disimpan di repositori).

---

## Arsitektur Runtime Final (`D-31`)

```text
[Browser: web admin React/Vite/Tailwind]
        │  HTTPS APP_URL  (Cloudflare Tunnel bernama)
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

## Model AI & Generative AI

Dokumentasi ringkas model klasifikasi prioritas dan modul GenAI ([laporan evaluasi](docs/ml/evaluation-report.md) · [model card](docs/ml/model-card.md)).

### Permasalahan yang Diselesaikan

Admin Gymnasyum mengelola pengiriman reminder dan follow-up WhatsApp secara manual tanpa pengurutan risiko churn (`UC-P`). Model ML mengklasifikasikan customer ke 3 tingkat prioritas (`LOW`, `MEDIUM`, `HIGH`) dari 9 fitur histori perilaku (kehadiran & respons 30/90 hari) dengan target perilaku pada horizon 30 hari berikutnya (`Q-06`). Di aplikasi web, hasil prediksi tampil sebagai badge prioritas, urutan daftar peserta, dan 2–3 faktor pendorong SHAP (`top_factors`) sebagai **rekomendasi** pendukung keputusan admin (`X-6`), sementara modul GenAI menyusun draft pesan WhatsApp Bahasa Indonesia yang personal sesuai segmen, prioritas, dan tipe pesan.

### Data & Preprocessing

Karena data historis operasional Gymnasyum tidak tersedia, tim membangun dataset synthetic berlabel jelas melalui `ml/generate.py` (`seed=42`, `end_date=2026-11-30`, Faker `id_ID`: 600 customer, 1.581 jadwal, 15.281 booking, dan 14.826 reminder; `UC-N4`). Data kotor divalidasi (`ml/validate.py`), dibersihkan (`ml/clean.py`), lalu diubah menjadi 9 fitur bebas kebocoran waktu di `ml/features.py` (tanpa fitur `segment` maupun `remaining_sessions` karena keterbatasan histori paket per cutoff, `D-25`). Split dilakukan berbasis `customer_id` (80% train / 20% test, 0 overlap) pada 3 tanggal cutoff (`2026-09-01`, `2026-10-01`, `2026-10-31`). Rincian skema dan tahap pembersihan terdokumentasi di [data/README.md](data/README.md) dan [docs/data/preprocessing.md](docs/data/preprocessing.md).

### Perbandingan Model

Seleksi model memakai 5-fold `StratifiedGroupKFold` berbasis `customer_id` pada set train (`1316` baris), dibandingkan terhadap baseline rule-based pada set test (`329` baris):

| Model | Hyperparameter Terbaik | CV F1-macro | Test F1-macro |
|---|---|---:|---:|
| Baseline rule-based (`ml/baseline.py`) | Ambang aturan `Q-06` | — | `0.7012` |
| Logistic Regression | `C=0.1` | `0.7832` | — |
| **Random Forest (Terpilih)** | `n_estimators=100, max_depth=6, min_samples_leaf=5` | **`0.7902`** | **`0.7824`** |
| XGBoost | `n_estimators=100, max_depth=3, learning_rate=0.1` | `0.7875` | — |

**Alasan pemilihan:** `random_forest-v1.0.0` mencatat CV F1-macro tertinggi (`0.7902`), unggul `+0.0812` atas baseline (`0.7012`) dan lulus gate kualitas `0.75` (`test_f1_macro = 0.7824`), didukung `shap.TreeExplainer` untuk faktor alasan (`C-15`), serta memenuhi target latensi `/predict` `< 2` detik untuk ≤500 customer pada instance hangat (`Q-18`).

### Evaluasi pada Data Uji

Evaluasi dilakukan pada set test tersisih (`329` baris dari 20% customer, 0 overlap dengan train): **Accuracy = `0.7781`**, **Precision-macro = `0.7819`**, **Recall-macro = `0.7919`**, **F1-macro = `0.7824`** (vs baseline Accuracy `0.7021`, F1-macro `0.7012`).

| Kelas | Precision | Recall | F1-Score | Support |
|---|---:|---:|---:|---:|
| `LOW` | `0.7458` | `0.9263` | `0.8263` | `95` |
| `MEDIUM` | `0.7829` | `0.6966` | `0.7372` | `145` |
| `HIGH` | `0.8171` | `0.7528` | `0.7836` | `89` |

Confusion matrix (`[LOW, MEDIUM, HIGH]` aktual × prediksi): `[[88, 7, 0], [29, 101, 15], [1, 21, 67]]`. Lihat analisis kesalahan per segmen di [docs/ml/evaluation-report.md](docs/ml/evaluation-report.md).

### Penanganan Ketidakseimbangan Kelas

Pada set train (`1316` baris), distribusi kelas adalah `LOW = 380` (`28.8754%`), `MEDIUM = 579` (`43.9970%`), dan `HIGH = 357` (`27.1277%`) dengan `imbalance_ratio = 1.6218` (ketidakseimbangan ringan). Pipeline memakai `class_weight="balanced"` untuk Logistic Regression & Random Forest serta `sample_weight="balanced"` untuk XGBoost. Eksperimen (`ml/artifacts/experiments.json`): pada Random Forest, `class_weight="balanced"` menghasilkan CV F1-macro sedikit lebih rendah (`0.7902` vs `0.7936` tanpa bobot, `-0.0034`), namun pada data uji mencatat recall `HIGH` (`0.7528` vs `0.7303`) dan test F1-macro (`0.7824` vs `0.7792`) lebih tinggi; pada XGBoost, `sample_weight` meningkatkan CV (`0.7875` vs `0.7833`, `+0.0042`) dan test F1-macro (`0.7790` vs `0.7636`, recall `HIGH` `0.7416` vs `0.7079`).

### Tuning Hyperparameter

Grid search dievaluasi dengan 5-fold `StratifiedGroupKFold` (`customer_id`, `seed=42`) melawan parameter default pustaka:

| Keluarga Model | Grid | Default → Tuned Params | Default CV F1 | Tuned CV F1 | Delta |
|---|---:|---|---:|---:|---:|
| Logistic Regression | `3` | `C=1.0` → `C=0.1` | `0.7780` | `0.7832` | `+0.0052` |
| Random Forest | `12` | `n=100, depth=None, leaf=1` → `n=100, depth=6, leaf=5` | `0.7756` | `0.7902` | `+0.0146` |
| XGBoost | `8` | `n=100, depth=6, lr=0.3` → `n=100, depth=3, lr=0.1` | `0.7493` | `0.7875` | `+0.0382` |

### Pengaruh Feature Engineering

Ablasi satu kelompok fitur pada Random Forest terbaik (acuan 9 fitur: CV F1-macro `0.7902`, Test `0.7824`):

| Kelompok Fitur Dihapus | Sisa Fitur | CV F1-macro | Test F1-macro | Delta CV |
|---|---:|---:|---:|---:|
| `recency_frequency` (`days_since_last_visit`, `visits_30d`, `visits_90d`) | `6` | `0.7746` | `0.7627` | `-0.0156` |
| `reminder_engagement` (`reminders_sent_90d`, `response_rate_90d`, `consecutive_no_response`) | `6` | `0.7798` | `0.7729` | `-0.0104` |
| `reliability` (`no_show_rate_90d`, `cancel_rate_90d`) | `7` | `0.7882` | `0.7917` | `-0.0020` |
| `tenure` (`tenure_days`) | `8` | `0.7890` | `0.7856` | `-0.0012` |

Seluruh kelompok berkontribusi positif di CV, dengan penurunan terbesar dari `recency_frequency` (`-0.0156`) dan `reminder_engagement` (`-0.0104`), sementara efek `reliability` (`-0.0020`) dan `tenure` (`-0.0012`) sangat kecil.

### Unduh & Muat Model

Model terlatih `random_forest-v1.0.0` dapat diunduh dari [folder Google Drive](https://drive.google.com/drive/folders/1lsIGBlDb4urixb5K3-7Vbruj1-h99fQu?usp=sharing). Berkas yang sama sudah ada di `ai-service/models/`, jadi tidak perlu diunduh lagi untuk menjalankan aplikasi dari repositori ini.

```bash
pip install scikit-learn==1.9.1 joblib==1.6.0 numpy==2.5.5 pandas==3.1.2
```

Jalankan dari folder yang berisi `model.joblib` dan `metadata.json`:

```python
import json
import joblib
import pandas as pd

model = joblib.load("model.joblib")
meta = json.load(open("metadata.json", encoding="utf-8"))

# Nilai mengikuti urutan meta["feature_order"]
x = pd.DataFrame([[75, 0, 1, 0.5, 0.0, 4, 0.0, 4, 200]], columns=meta["feature_order"])
print(meta["classes"][int(model.predict(x)[0])])  # HIGH
```

### Generative AI (Gemini)

Endpoint `/generate-draft` memakai model `gemini-3.5-flash-lite` (env `GEMINI_MODEL`) dengan Prompt v2: system instruction aturan nada per segmen/prioritas + larangan waktu relatif/salam jam, diikuti payload JSON terstruktur yang tanggal & jamnya sudah diformat sistem. Setiap keluaran diperiksa checker otomatis (nama customer, nama kelas, tanggal/jam persis, panjang `80–700` karakter, bebas `relative_time`). Bila gagal, sistem otomatis jatuh ke template deterministik dengan salah satu alasan fallback: `disabled`, `invalid_key`, `quota`, `timeout`, `api_error`, atau `check_failed`. Evaluasi rubrik 30 sampel (`ai-service/eval/results.csv`) mencatat **30/30** dari Gemini dan **30/30 lulus** (melebihi ambang `>= 27/30`); detail lengkap ada di [docs/ai/prompt.md](docs/ai/prompt.md).

### Sumber Data, API & Library

| Item | Kegunaan | Versi | Sumber |
|---|---|---|---|
| Dataset synthetic | Data customer, jadwal, booking, reminder (`UC-N4`) | `seed=42` (`ml/generate.py`) | Buatan tim (`Faker id_ID`) |
| Gemini API | Generasi draft pesan WhatsApp Bahasa Indonesia | `gemini-3.5-flash-lite` | [Google AI for Developers](https://ai.google.dev/) |
| pandas | Manipulasi tabel, cleaning, fitur, dataset | `3.1.2` | [pandas](https://pandas.pydata.org/) |
| NumPy | Komputasi array numerik & metrik | `2.5.5` | [NumPy](https://numpy.org/) |
| scikit-learn | Pipeline, CV, Logistic Regression, Random Forest | `1.9.1` | [scikit-learn](https://scikit-learn.org/) |
| XGBoost | Kandidat model gradient boosting | `3.4.1` | [XGBoost](https://xgboost.readthedocs.io/) |
| SHAP | `TreeExplainer` faktor prioritas (`C-15`) | `0.54.1` | [SHAP](https://shap.readthedocs.io/) |
| Faker | Generator identitas fiktif `id_ID` | `40.69.0` | [Faker](https://faker.readthedocs.io/) |
| Matplotlib | Visualisasi EDA & confusion matrix | `3.11.2` | [Matplotlib](https://matplotlib.org/) |
| Seaborn | Grafik statistik notebook EDA/evaluasi | `0.13.2` | [Seaborn](https://seaborn.pydata.org/) |
| Jupyter | Eksekusi notebook EDA, modeling, error analysis | `1.1.1` | [Jupyter](https://jupyter.org/) |
| joblib | Serialisasi artefak `model.joblib` | `1.6.0` | [joblib](https://joblib.readthedocs.io/) |
| FastAPI | REST API layanan AI (`/health`, `/predict`, `/generate-draft`) | `0.165.2` | [FastAPI](https://fastapi.tiangolo.com/) |
| Pydantic | Validasi skema strict & settings (`pydantic-settings`) | `2.16.4` | [Pydantic](https://docs.pydantic.dev/) |
| google-genai | SDK resmi pemanggilan Gemini API | `3.7.0` | [Google Gen AI SDK](https://googleapis.github.io/python-genai/) |
| Express | REST API backend & static serving | `^5.3.0` | [Express](https://expressjs.com/) |
| Prisma | ORM & migrasi PostgreSQL (`@prisma/adapter-pg`) | `^7.10.1` | [Prisma](https://www.prisma.io/) |
| PostgreSQL | Penyimpanan relasional persisten (Docker) | `16` | [PostgreSQL](https://www.postgresql.org/) |
| zod | Validasi request/respons trust boundary backend | `^4.6.7` | [Zod](https://zod.dev/) |
| React | Antarmuka web admin (`react` & `react-dom`) | `^19.3.1` | [React](https://react.dev/) |
| Vite | Module bundler & dev server frontend | `^8.4.0` | [Vite](https://vite.dev/) |
| Tailwind CSS | Utilitas styling responsif (`@tailwindcss/vite`) | `^4.3.5` | [Tailwind CSS](https://tailwindcss.com/) |
| TanStack Query | Caching & sinkronisasi state data server | `^5.108.5` | [TanStack Query](https://tanstack.com/query) |
| React Router | Routing SPA & rute terlindungi (`react-router-dom`) | `^7.18.7` | [React Router](https://reactrouter.com/) |
| Vitest | Test runner unit/integrasi backend & web | `^5.1.2` | [Vitest](https://vitest.dev/) |
| Playwright | Uji E2E & responsivitas multi-viewport | `1.65.2` | [Playwright](https://playwright.dev/) |
| Cloudflare Tunnel | Ekspos demo lokal via HTTPS (`cloudflared`, `D-31`) | Lokal (`D-31`) | [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) |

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
- `.env` (root, hanya untuk mode demo di langkah 5): `APP_URL` (alamat publik milik Anda, bukan nilai contoh) dan `TUNNEL_TOKEN` dari akun Cloudflare Anda.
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

Lihat langkah lengkap di [docs/deploy.md](docs/deploy.md), termasuk cara menyiapkan tunnel di akun Cloudflare Anda:

```bash
bash scripts/demo.sh
# Di terminal lain untuk memastikan semua endpoint siap (HTTP 200).
# Ganti dengan alamat Anda sendiri (sama dengan APP_URL di .env root):
APP_URL=https://gymnasyum.example.com bash scripts/warmup.sh
```

Tidak punya domain? Kosongkan `TUNNEL_TOKEN`. `demo.sh` akan menampilkan alamat acak `https://….trycloudflare.com` di terminal; pakai alamat itu sebagai `APP_URL` saat menjalankan `warmup.sh`.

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
- **Checklist Bukti Worksheet Capstone:** [docs/capstone-checklist.md](docs/capstone-checklist.md)
- **Batasan Kualitas & Kontribusi:** [CONSTRAINTS.md](CONSTRAINTS.md) · [AGENTS.md](AGENTS.md)
