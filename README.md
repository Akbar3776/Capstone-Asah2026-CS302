# Gymnasyum Smart Reminder & Follow-up (A26-CS302)

Prototype web admin untuk membantu tim admin Gymnasyum mengelola customer, jadwal sesi/group class, peserta, reminder, dan status follow-up dalam satu tempat, dilengkapi klasifikasi prioritas follow-up (`Low`/`Medium`/`High`) berbasis machine learning serta pembuatan draft pesan Bahasa Indonesia menggunakan Gemini API (dengan fallback template). Pengiriman pesan WhatsApp tetap dilakukan secara manual oleh admin, dan seluruh data pada prototype ini menggunakan data synthetic (bukan implementasi produksi).

## Arsitektur

```text
[Browser: web admin React/Vite/Tailwind]  (Vercel)
        │  same-origin /api/* (Vercel rewrite → Render)   cookie httpOnly
        ▼
[backend Node/Express/TS]  (Render) ──── Prisma ────► [PostgreSQL] (Neon)
        │  HTTPS + X-API-Key
        ▼
[ai-service FastAPI]  (Hugging Face Spaces, Docker)
   ├─ POST /predict         → model sklearn/XGBoost (joblib)
   └─ POST /generate-draft  → Gemini API ─(gagal)→ template cadangan
[ml/ + notebooks]  (offline: generator data, validasi, EDA, fitur, label, baseline, training)
```

## Dokumen Rencana

- Rencana implementasi lengkap: [tasks/plan.md](tasks/plan.md)
- Checklist pengerjaan: [tasks/todo.md](tasks/todo.md)

## Menjalankan lokal

> Bagian ini diisi bertahap seiring scaffold layanan (`ml/`, `ai-service/`, `backend/`, `web/`) dan database lokal selesai dibuat.

## Kontribusi

### Setup hook lokal (sekali per clone)

```bash
npm ci && git config core.hooksPath .githooks
```

### Aturan Git & Conventional Commits

- **Format pesan commit:** `<type>(<scope>): <deskripsi>` dengan footer wajib `Refs: Txx` (tambahkan `#<issue>` bila ada).
- **`type` yang diizinkan:** `feat`, `fix`, `test`, `docs`, `refactor`, `perf`, `build`, `ci`, `chore`, `style`, `revert`.
- **`scope` yang diizinkan (opsional):** `ml`, `data`, `ai`, `backend`, `web`, `contracts`, `scripts`, `ci`, `docs`, `tasks`, `repo`.
- **`deskripsi`:** Bahasa Indonesia, diawali huruf kecil, kalimat perintah (mis. "tambah", "perbaiki", "ubah"), tanpa titik di akhir, panjang header ≤72 karakter.
- **Branch & PR:** gunakan branch `<type>/<Txx>-<slug>` (satu PR per task). Judul PR **harus** sama dengan header Conventional Commit karena repo memakai squash merge dengan judul PR sebagai pesan commit.
- Jangan pernah menggunakan `git commit --no-verify`.

