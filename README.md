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
