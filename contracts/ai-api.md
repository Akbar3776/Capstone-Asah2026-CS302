# Kontrak AI Service API (`ai-service/`)

Semua payload JSON di `ai-service` menggunakan **`snake_case`**. Layanan berjalan dengan FastAPI + Uvicorn (port `7860` di Docker `127.0.0.1` pada mode demo lokal, `D-31`). Fixture contoh tersedia di `contracts/fixtures/`.

---

## 1. Autentikasi

- Header wajib untuk `POST /predict` dan `POST /generate-draft`:
  ```http
  X-API-Key: <AI_SERVICE_API_KEY>
  ```
- Endpoint publik (tanpa header): `GET /health`, `GET /docs`, `GET /openapi.json`.
- Perbandingan key menggunakan `secrets.compare_digest`.
- Jika `ENV=development` dan `AI_SERVICE_API_KEY` kosong, autentikasi dilewati khusus pengembangan lokal. Pada `ENV=production`, key kosong tetap ditolak `401`.

### Contoh Respons `401 Unauthorized`

```json
{
  "detail": "API key tidak valid atau tidak ditemukan."
}
```

---

## 2. `GET /health`

Endpoint publik untuk pengecekan kesiapan layanan dan status artefak model.

### Respons `200 OK`

Saat model sudah dimuat:
```json
{
  "status": "ok",
  "model_loaded": true,
  "model_version": "rf-v1.0.0"
}
```

Saat model belum tersedia (`MODEL_PATH` belum ada):
```json
{
  "status": "ok",
  "model_loaded": false,
  "model_version": null
}
```

---

## 3. `POST /predict`

Memprediksi label prioritas follow-up (`LOW`, `MEDIUM`, `HIGH`) beserta probabilitas untuk 1 hingga 500 customer sekaligus. Opsional menyertakan `"explain": true` (default `false`) untuk mengembalikan 2–3 faktor alasan utama (`top_factors`) berbasis SHAP `TreeExplainer` (model pohon) atau kontribusi `coef × nilai terstandar` (model linear).

- **Batas latensi:** `< 2 detik` untuk ≤500 customer pada instance hangat (baik dengan maupun tanpa `"explain": true`; cold start dikecualikan dan ditangani oleh skrip warm-up).
- **Validasi ketat:** `extra="forbid"`, `strict=True` (string di kolom angka ditolak), nilai negatif ditolak, seluruh fitur rasio dalam rentang `0.0..1.0`, `customer_id` panjang `1..64` karakter.
- **Urutan fitur wajib (§5.2 `contracts/domain.md`):**
  1. `days_since_last_visit` (`int`, `0..365`)
  2. `visits_30d` (`int`, `>= 0`)
  3. `visits_90d` (`int`, `>= 0`)
  4. `no_show_rate_90d` (`float`, `0.0..1.0`)
  5. `cancel_rate_90d` (`float`, `0.0..1.0`)
  6. `reminders_sent_90d` (`int`, `>= 0`)
  7. `response_rate_90d` (`float`, `0.0..1.0`)
  8. `consecutive_no_response` (`int`, `>= 0`)
  9. `tenure_days` (`int`, `>= 0`)

### Request `200` (lihat `contracts/fixtures/predict_request.json`)

```json
{
  "customers": [
    {
      "customer_id": "10000000-0000-4000-8000-000000000001",
      "features": {
        "days_since_last_visit": 45,
        "visits_30d": 0,
        "visits_90d": 1,
        "no_show_rate_90d": 0.5,
        "cancel_rate_90d": 0.0,
        "reminders_sent_90d": 3,
        "response_rate_90d": 0.0,
        "consecutive_no_response": 3,
        "tenure_days": 180
      }
    }
  ]
}
```

### Response `200 OK` (lihat `contracts/fixtures/predict_response.json`)

Urutan `predictions` wajib sama persis dengan urutan `customers` pada request, dan jumlah probabilitas `LOW + MEDIUM + HIGH` = `1.0 ± 1e-6`. Bila request tidak menyertakan `"explain": true`, field `top_factors` **tidak** disertakan pada respons.

```json
{
  "model_version": "random_forest-v1.0.0",
  "predictions": [
    {
      "customer_id": "10000000-0000-4000-8000-000000000001",
      "label": "HIGH",
      "probabilities": {
        "LOW": 0.05,
        "MEDIUM": 0.15,
        "HIGH": 0.8
      }
    }
  ]
}
```

Jika request menyertakan `"explain": true`, setiap item pada `predictions` menambahkan `top_factors` (2–3 faktor utama terhadap kelas terprediksi):

```json
{
  "customer_id": "10000000-0000-4000-8000-000000000001",
  "label": "HIGH",
  "probabilities": {
    "LOW": 0.05,
    "MEDIUM": 0.15,
    "HIGH": 0.8
  },
  "top_factors": [
    {
      "feature": "days_since_last_visit",
      "value": 45,
      "direction": "up",
      "text": "Sudah 45 hari tidak datang"
    },
    {
      "feature": "consecutive_no_response",
      "value": 3,
      "direction": "up",
      "text": "3 reminder berturut-turut tidak direspons"
    }
  ]
}
```

### Error `422 Unprocessable Entity` (format standar FastAPI)

```json
{
  "detail": [
    {
      "type": "int_type",
      "loc": ["body", "customers", 0, "features", "visits_30d"],
      "msg": "Input should be a valid integer",
      "input": "3"
    }
  ]
}
```

### Error `503 Service Unavailable` (model belum termuat)

```json
{
  "detail": "Model klasifikasi belum tersedia."
}
```

---

## 4. `POST /generate-draft`

Menghasilkan draft pesan Bahasa Indonesia untuk reminder jadwal atau follow-up menggunakan Gemini API, dengan fallback otomatis ke template lokal yang dijamin valid.

### Batas & Validasi Input

- `customer.name`: string non-blank, panjang `1..100`
- `customer.segment`: `LANSIA` | `IBU` | `MENENGAH_ATAS` | `UMUM`
- `schedule.class_name`: string non-blank, panjang `1..100`
- `schedule.date`: string `YYYY-MM-DD` valid
- `schedule.time`: string `HH:MM` valid (24 jam)
- `schedule.location`: string opsional `<= 100` atau `null`
- `schedule.coach_name`: string opsional `<= 100` atau `null`
- `priority`: `LOW` | `MEDIUM` | `HIGH`
- `message_type`: `REMINDER` | `FOLLOW_UP`
- Bila `schedule` hilang, `null`, atau salah satu dari `class_name` / `date` / `time` kosong/blank → **`422`** dengan pesan persis:
  **"Data jadwal belum lengkap: lengkapi nama kelas, tanggal, dan jam."**
  (ditangani `model_validator(mode="before")` memakai `PydanticCustomError` agar tanpa prefiks `"Value error, "`).

### Request `200` (lihat `contracts/fixtures/generate_draft_request.json`)

```json
{
  "customer": {
    "name": "Siti Aminah",
    "segment": "LANSIA"
  },
  "schedule": {
    "class_name": "Senam Sehat Pagi",
    "date": "2026-12-08",
    "time": "07:00",
    "location": "Studio A",
    "coach_name": "Coach Sari"
  },
  "priority": "HIGH",
  "message_type": "REMINDER"
}
```

### Response `200 OK` (lihat `contracts/fixtures/generate_draft_response.json`)

```json
{
  "draft": "Selamat pagi Bapak/Ibu Siti Aminah, kami dari Gymnasyum ingin mengingatkan jadwal kelas Senam Sehat Pagi pada Selasa, 8 Desember 2026 pukul 07.00 WIB di Studio A bersama Coach Sari. Kabari kami ya bila berhalangan hadir. Terima kasih.",
  "source": "gemini",
  "fallback_reason": null
}
```

### Nilai `source` dan `fallback_reason`

| Field | Nilai | Keterangan |
|---|---|---|
| `source` | `"gemini"` \| `"template"` | Sumber teks draft akhir |
| `fallback_reason` | `null` | Hanya saat `source == "gemini"` |
| `fallback_reason` | `"invalid_key"` | API key Gemini ditolak (401/403 — tanpa retry) |
| `fallback_reason` | `"quota"` | Limit/kuota Gemini (429 — setelah maksimal 1x retry bila anggaran waktu cukup) |
| `fallback_reason` | `"timeout"` | Timeout panggilan Gemini (`GEMINI_TIMEOUT_S=6` s) atau anggaran total habis |
| `fallback_reason` | `"api_error"` | Kesalahan 5xx / jaringan / respons kosong dari Gemini |
| `fallback_reason` | `"check_failed"` | Output Gemini tidak lolos aturan checker setelah retry |
| `fallback_reason` | `"disabled"` | `DRAFT_ENABLE_GEMINI=false` atau `GEMINI_API_KEY` kosong |

### Aturan Format Tanggal/Jam, Checker & Anggaran Waktu

1. **Format tanggal & jam wajib di draft:** `"Selasa, 8 Desember 2026"` dan `"07.00 WIB"` (nama hari & bulan Bahasa Indonesia ditulis eksplisit di kode tanpa bergantung locale OS).
2. **Aturan checker otomatis:**
   - Memuat nama customer (case-insensitive).
   - Memuat nama kelas (case-insensitive).
   - Memuat string tanggal terformat (mis. `"Selasa, 8 Desember 2026"`).
   - Memuat jam (`"07.00"` atau `"07:00"`).
   - Panjang teks antara **80–700 karakter**.
   - Tidak mengandung frasa waktu relatif atau salam berbasis jam di luar nilai jadwal (`besok`, `lusa`, `kemarin`, `hari ini`, `nanti malam`, `pagi/siang/sore/malam ini`, `minggu ini/depan`, `bulan depan`, `selamat pagi/siang/sore/malam` — `relative_time`).
3. **Timeout & anggaran waktu:**
   - Timeout per panggilan Gemini: `GEMINI_TIMEOUT_S = 6` detik.
   - Maksimal **1x retry** hanya untuk timeout / `429` / `5xx` (tidak retry untuk `401`/`403`).
   - Anggaran total endpoint `/generate-draft`: `DRAFT_TOTAL_BUDGET_S = 15` detik (harus lebih kecil dari `AI_DRAFT_TIMEOUT_MS = 25000` di backend agar admin tetap menerima template fallback, bukan `503`).
   - Model dikonfigurasi melalui env `GEMINI_MODEL` (default `gemini-3.5-flash-lite`).

### Contoh Respons `422 Unprocessable Entity` (jadwal tidak lengkap)

```json
{
  "detail": [
    {
      "type": "incomplete_schedule",
      "loc": ["body", "schedule"],
      "msg": "Data jadwal belum lengkap: lengkapi nama kelas, tanggal, dan jam.",
      "input": {
        "class_name": "Senam Sehat Pagi",
        "date": "2026-12-08",
        "time": ""
      }
    }
  ]
}
```
