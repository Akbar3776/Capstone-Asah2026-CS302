# Arsitektur Sistem — Gymnasyum Smart Reminder & Follow-up (A26-CS302)

> **Acuan:** `docs/PP` (`C-08`, `C-13`, `H-6`, `A-1`..`A-6`, `S-03`..`S-09`), `tasks/plan.md` §1, §5, §7 (`D-01`..`D-31`).

---

## 1. Gambaran Umum & Diagram Komponen

Prototype ini menggunakan pola **single-origin modular monolith** di laptop demo yang diekspos melalui **Cloudflare Tunnel bernama** (`https://gymnasyum.akbar3776.me`, keputusan `D-31`). Backend Express melayani API `/api/*` sekaligus menyajikan bundle statis React (`web/dist`) sehingga tidak memerlukan CORS dan cookie sesi `httpOnly; SameSite=Lax; Secure` berjalan same-origin.

```mermaid
flowchart TD
  Admin["Admin Gymnasyum (Browser 360/768/1366 px)"] -->|"HTTPS (same-origin)"| Tunnel["Cloudflare Tunnel (cloudflared)"]
  Tunnel -->|"HTTP 127.0.0.1:3000"| Backend["Backend Node 22 + Express 5 + Prisma 7"]

  subgraph Laptop["Laptop Demo (127.0.0.1 Only untuk DB & AI)"]
    Backend -->|"/api/* & web/dist"| Static["Frontend SPA React 19 + Vite + Tailwind v4"]
    Backend -->|"Prisma ORM + @prisma/adapter-pg (127.0.0.1:5433)"| DB[("PostgreSQL 16 (Docker: project-db-1)")]
    Backend -->|"HTTP + X-API-Key (127.0.0.1:7860)"| AIService["AI Service FastAPI + Uvicorn (Docker: gai)"]
    AIService -->|"joblib (RandomForest + SHAP TreeExplainer)"| Model["Artefak Model ML (model.joblib)"]
  end

  AIService -->|"google-genai SDK (timeout 15 s)"| Gemini["Google Gemini API"]
  ML["Pipeline Offline ml/ & Notebooks"] -->|"Evaluasi & Ekspor Artefak"| Model
  ML -->|"Data Synthetic (seed.ts)"| DB
```

### Peran Tiap Komponen
- **`web/` (React 19, Vite, TypeScript, Tailwind CSS v4, TanStack Query):** Antarmuka admin responsif (Dashboard Ringkasan, Jadwal Mendatang dengan paginasi & filter tanggal, Daftar & Detail Customer dengan prioritas + faktor alasan, Daftar & Detail Reminder dengan editor draft, salin/`wa.me`, dan aksi status).
- **`backend/` (Node 22, Express 5, TypeScript, Prisma 7, Zod):** Autentikasi admin JWT via cookie `httpOnly`, CRUD customer/jadwal/peserta/reminder/draft, mesin status atomik, perhitungan 9 fitur inference (`$queryRaw` dengan paritas ML), agregasi dashboard, serta penyajian aset statis `web/dist` saat `WEB_DIST_DIR` diset. Pada mode demo (`scripts/demo.sh`), proses hanya mengikat `HOST=127.0.0.1:3000` (T85).
- **`ai-service/` (Python 3.12, FastAPI, Pydantic v2, scikit-learn/XGBoost, SHAP, `google-genai`):** Menyediakan `/health`, `/predict` (klasifikasi `LOW`/`MEDIUM`/`HIGH` + `top_factors` opsional), dan `/generate-draft` (Gemini dengan fallback template Bahasa Indonesia dan validator tanggal/jam). Hanya terikat di `127.0.0.1:7860`.
- **`ml/` + `data/`:** Generator data synthetic (`600` customer, histori 6 bulan + 14 hari ke depan), pembersihan & validasi kualitas, feature engineering 9 fitur, pelabelan horizon 30 hari, baseline rule-based, dan training model `RandomForest` (`F1-macro = 0.7824`).

---

## 2. Alur Data & Sequence Diagram (`A-1`..`A-6`)

### 2.1 Refresh Prioritas & Penjelasan Faktor (`A-1`..`A-3`, termasuk Fallback AI 503)

```mermaid
sequenceDiagram
  autonumber
  actor Admin
  participant Web as Web Admin (React)
  participant BE as Backend (Express)
  participant DB as PostgreSQL
  participant AI as AI Service (/predict)

  Admin->>Web: Buka /customers, /schedules/:id, atau klik Muat ulang prioritas
  Web->>BE: POST /api/priorities/refresh (cookie session)
  BE->>DB: Cari customer tanpa prediksi / predicted_at < awal hari WIB / history_changed_at > predicted_at
  alt Tidak ada customer stale
    BE-->>Web: 200 {updated: 0, skipped: N}
  else Ada customer stale
    BE->>DB: Hitung 9 fitur per customer via $queryRaw (closed_at <= asOf)
    BE->>AI: POST /predict (X-API-Key, batch <=100, explain=true jika <=50)
    alt AI Service sehat (200)
      AI-->>BE: predictions[] (label, probabilities, top_factors)
      BE->>BE: Validasi respons dengan Zod
      BE->>DB: Upsert priority_predictions (predicted_at = asOf)
      BE-->>Web: 200 {updated, skipped, modelVersion}
    else AI Service gagal / timeout (503)
      AI-->>BE: Error / Timeout (> 5000 ms)
      BE-->>Web: 503 AI_SERVICE_UNAVAILABLE
      Web-->>Admin: Tampilkan banner peringatan & pertahankan label terakhir
    end
  end
```

### 2.2 Pembuatan, Fallback & Penyimpanan Draft Pesan (`A-4`..`A-5`)

```mermaid
sequenceDiagram
  autonumber
  actor Admin
  participant Web as DraftEditor (React)
  participant BE as Backend (Express)
  participant DB as PostgreSQL
  participant AI as AI Service (/generate-draft)
  participant Gemini as Gemini API

  Admin->>Web: Klik "Buat Draft dengan AI"
  Web->>BE: POST /api/reminders/:id/draft/generate
  BE->>DB: Ambil reminder, customer, schedule, dan refresh prioritas jika stale
  BE->>AI: POST /generate-draft (X-API-Key, data terstruktur)
  AI->>Gemini: Generate konten (timeout per panggilan, deadline <= 15 s)
  alt Gemini berhasil & lolos check_draft (tanggal/jam/tanpa waktu relatif)
    Gemini-->>AI: Teks draft
    AI-->>BE: 200 {content, source: "gemini", fallback_reason: null}
    BE-->>Web: 200 {content, source: "GEMINI"}
  else Gemini timeout / key invalid / gagal check_draft
    AI->>AI: Bangun pesan dari template segmen + jadwal eksak
    AI-->>BE: 200 {content, source: "template", fallback_reason}
    BE-->>Web: 200 {content, source: "TEMPLATE", fallbackReason}
  else AI Service tidak terjangkau (503)
    AI-->>BE: Koneksi gagal / timeout (> 25 s)
    BE-->>Web: 503 AI_SERVICE_UNAVAILABLE
    Web-->>Admin: Pesan "Tulis draft secara manual" + fokus ke textarea
  end
  Admin->>Web: Tinjau/sunting isi pesan, lalu klik "Simpan draft"
  Web->>BE: PUT /api/reminders/:id/draft {content, source}
  BE->>DB: Upsert drafts (is_stale = false)
  BE-->>Web: 200 {draft} (menampilkan Tersimpan + Salin / Buka WhatsApp)
```

### 2.3 Transisi Status & Reschedule (`A-6`, `U-03`, `U-04`)

```mermaid
sequenceDiagram
  autonumber
  actor Admin
  participant Web as Web Admin
  participant BE as Backend (Express)
  participant DB as PostgreSQL

  Note over Admin,DB: Reschedule jadwal (startsAt berubah)
  Admin->>Web: Ubah tanggal/jam jadwal
  Web->>BE: PATCH /api/schedules/:id
  BE->>DB: Update schedules + tandai drafts.is_stale=true untuk reminder SCHEDULED
  BE-->>Web: 200 {schedule}

  Note over Admin,DB: Pengiriman manual WhatsApp & pencatatan status
  Admin->>Web: Klik "Buka WhatsApp" (wa.me) & kirim manual di luar sistem
  Admin->>Web: Klik "Tandai Terkirim" -> Konfirmasi
  Web->>BE: POST /api/reminders/:id/status {to: "SENT"}
  BE->>DB: Cek draft tersimpan & !is_stale; UPDATE atomik WHERE status='SCHEDULED' + INSERT reminder_status_events
  BE-->>Web: 200 {reminder, events}

  Admin->>Web: Catat "Tandai Direspons" atau "Tandai Tidak Merespons"
  Web->>BE: POST /api/reminders/:id/status {to: "RESPONDED" | "NO_RESPONSE"}
  BE->>DB: UPDATE atomik WHERE status='SENT' + set closed_at + update customers.history_changed_at
  BE-->>Web: 200 {reminder, events}
```

---

## 3. Keputusan Arsitektur Utama

| ID | Keputusan | Ringkasan |
|---|---|---|
| D-01 | Monorepo tanpa npm/pnpm workspaces | Setiap folder (`ml/`, `ai-service/`, `backend/`, `web/`) berdiri sendiri dengan dependency terpisah; root `package.json` hanya untuk `commitlint`. |
| D-03 | Timezone bisnis WIB tetap (`UTC+7`) | Penyimpanan DB memakai `timestamptz` (UTC), sedangkan tampilan, batas hari refresh prioritas, filter tanggal, dan agregasi mingguan menggunakan `Asia/Jakarta`. |
| D-05 | Konvensi casing lintas layanan | Backend ↔ Web memakai `camelCase`; Backend ↔ AI Service memakai `snake_case` yang dipetakan di satu titik (`backend/src/lib/ai-client.ts`). |
| D-06 | Paritas fitur inference vs training | 9 fitur dihitung backend lewat `$queryRaw` dan diverifikasi terhadap implementasi Python (`ml/features.py`) melalui golden fixture & parity check penuh (`T75`). |
| D-08 | Transisi status atomik | `UPDATE ... WHERE id=$1 AND status=$expected` + insert event dalam satu transaksi database (`409 STATUS_CONFLICT` jika bentrok). |
| D-13 | Model portabel tanpa impor `ml` | Pipeline scikit-learn hanya memakai transformer bawaan sehingga `ai-service` dapat memuat `model.joblib` tanpa ketergantungan ke paket `ml`. |
| D-15 | Paginasi seragam & deterministik | Default `20` item/halaman (maks `100`); urutan customer default `label_rank desc, prob_high desc, name asc`. |
| D-17 | Degradasi anggun saat AI mati | Layanan AI tidak tersedia (`503`) tidak memblokir admin: daftar customer tetap menampilkan label terakhir + banner, dan editor mengarahkan admin menulis draft manual. |
| D-31 | Hosting demo di laptop tim + Cloudflare Tunnel | Backend menyajikan `web/dist` pada `127.0.0.1:3000` (satu origin via tunnel `https://gymnasyum.akbar3776.me`), sedangkan PostgreSQL (`127.0.0.1:5433`) dan `ai-service` (`127.0.0.1:7860`) tidak diekspos ke jaringan luar. |
