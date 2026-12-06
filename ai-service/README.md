# Gymnasyum AI Service

Layanan inference prioritas (`POST /predict`) dan pembuat draft pesan WhatsApp (`POST /generate-draft`) berbasis FastAPI.

Pada arsitektur demo tim (D-31), container ini dijalankan secara lokal di laptop demo pada `127.0.0.1:7860` dan diakses oleh backend Express melalui jaringan lokal (`X-API-Key`), tanpa platform hosting eksternal.

## Build Image Lokal

Dari root repositori:

```bash
docker build -t gymnasyum-ai ai-service
```

## Menjalankan Container Lokal

Siapkan `ai-service/.env` dari `ai-service/.env.example`, lalu jalankan:

```bash
docker run -d -p 127.0.0.1:7860:7860 --env-file ai-service/.env --name gai gymnasyum-ai
```

Untuk mengganti port di dalam container (mis. pengujian):

```bash
docker run -d -p 127.0.0.1:8080:8080 -e PORT=8080 -e AI_SERVICE_API_KEY=local --name gai-port gymnasyum-ai
```

## Endpoint

- `GET /health` (publik) — status layanan, `model_loaded`, dan `model_version`
- `POST /predict` (wajib header `X-API-Key`) — klasifikasi prioritas (`LOW`/`MEDIUM`/`HIGH`) untuk 1–500 customer
- `POST /generate-draft` (wajib header `X-API-Key`) — draft pesan Bahasa Indonesia via Gemini dengan fallback otomatis ke template lokal
- `GET /docs`, `GET /openapi.json` (publik) — dokumentasi OpenAPI

## Variabel Lingkungan (`ai-service/.env.example`)

| Variabel | Default | Keterangan |
|---|---|---|
| `ENV` | `development` | `development` atau `production` |
| `AI_SERVICE_API_KEY` | `""` | API key bersama backend ↔ ai-service (wajib saat `ENV=production`) |
| `MODEL_PATH` | `models/model.joblib` | Path artefak model relatif terhadap `ai-service/` |
| `GEMINI_API_KEY` | `""` | API key Gemini (jangan pernah di-commit) |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Model Gemini yang dipanggil |
| `GEMINI_TIMEOUT_S` | `6.0` | Timeout per panggilan Gemini (detik) |
| `DRAFT_TOTAL_BUDGET_S` | `15.0` | Anggaran waktu total endpoint `/generate-draft` (detik) |
| `DRAFT_ENABLE_GEMINI` | `true` | Nonaktifkan (`false`) untuk memaksa template cadangan |
