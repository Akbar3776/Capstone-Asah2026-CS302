# Implementation Plan — Gymnasyum Smart Reminder & Follow-up (A26-CS302)

> **Status dokumen:** v1.17 · disusun 2026-12-06 (riwayat revisi §12) · sumber: `docs/[Asah 2026] Project Plan - A26-CS302.docx` (selanjutnya **PP**) + `docs/[Asah 2026] Use Case UMKM - Gymnasyum_ Smart Reminder & Follow-up.docx` (selanjutnya **UC**, §2.13).
> **Pembaca:** eksekutor (Antigravity / agen lain / anggota tim). Dokumen ini *self-contained*: semua kontrak penting dari PP & UC sudah disalin ke sini, jadi `.docx` hanya perlu dibuka untuk konfirmasi.
> **Checklist eksekusi:** `tasks/todo.md`. **Keputusan terbuka:** §9 (Q-01..Q-21 terjawab/pakai default per v1.7) — jawab "pakai default" bila setuju.

---

## 0. Kondisi Repo Saat Ini (hasil scan 2026-12-06)

| Item | Kondisi |
|---|---|
| Isi repo | `docs/` berisi 2 `.docx`: **PP** (5,5 MB) dan **UC** (5,6 MB, ditambahkan 2026-12-06). Semua gambar di keduanya dekoratif (sampul, latar, footer) — **tidak ada diagram arsitektur/ERD/wireframe** |
| Git | Folder lokal **belum repo git**. Remote tim: **https://github.com/Akbar3776/Capstone-Asah2026-CS302** — publik, **kosong** (0 commit; dicek `git ls-remote` + GitHub API 2026-12-06), branch default `main`, milik akun pribadi `Akbar3776` (bukan organisasi) |
| Kode / config / skema / test | **Tidak ada** → proyek **greenfield**. Semua kapabilitas berstatus `[BELUM DIBUAT]` |
| `tasks/` lama | Tidak ada → tidak ada yang diarsipkan |
| Tooling lokal terdeteksi | Node v22.13.1, npm 10.9.2, git 2.46 (Windows), Docker 28.0.4 + Compose v2.34, Python 3.13.1, pip 24.3 |
| Dokumen eksternal | Use case UMKM yang dirujuk PP **sudah ada** di `docs/` (UC, §2.13; Q-16 terjawab) |

⚠️ **Risiko jadwal:** PP menargetkan alur end-to-end jalan pada **6 Des 2026 (hari ini)** dan Minggu 4 (**7–13 Des 2026**) untuk pengujian & dokumentasi. Repo ini masih kosong. Repo tim di GitHub juga masih kosong (Q-01), jadi **seluruh fitur wajib harus dibangun dalam ±7 hari** → jalankan 3 jalur paralel (DS / AE / FS) sejak hari pertama, kerjakan fitur Tambahan (Phase 7) **hanya** jika Checkpoint Phase 6 hijau.

---

## 1. Ringkasan Proyek

Gymnasyum (gym & private coaching, ±15 staf; segmen ibu-ibu, lansia, menengah ke atas) memakai Rezerv untuk booking, tetapi reminder group class & follow-up dilakukan admin manual via WhatsApp. Proyek ini membangun **prototype web admin** yang:

1. Mengelola customer, jadwal (group class / sesi), peserta, reminder, dan status follow-up di satu tempat.
2. Menampilkan **label prioritas follow-up Low/Medium/High** per customer dari model ML (inference API FastAPI `/predict`) berdasarkan histori kehadiran, pembatalan, dan respons reminder.
3. Membuat **draft pesan** reminder/follow-up Bahasa Indonesia dengan Gemini (`/generate-draft`) + template cadangan; admin meninjau, menyunting, menyimpan.
4. Admin **mengirim manual** di luar sistem, lalu mencatat status `SCHEDULED → SENT → RESPONDED | NO_RESPONSE` (tercatat beserta waktu). Status menjadi histori untuk prediksi berikutnya.

Data aktual tidak tersedia → **data synthetic** (≥500 customer, 6 bulan). Bukan produksi; tanpa integrasi WhatsApp/Rezerv.

**Arsitektur (PP §Sumber Daya → "Alur kerja aplikasi"):**

```
[Browser: web admin React/Vite/Tailwind]
        │  HTTPS https://gymnasyum.akbar3776.me  (Cloudflare Tunnel bernama di domain tim; cadangan quick tunnel — D-31)
        ▼
[laptop demo] backend Node/Express/TS :3000 — /api/* + menyajikan web/dist (same-origin, cookie httpOnly)
        │ ──── Prisma ────► [PostgreSQL 16, Docker, 127.0.0.1:5433]
        │  HTTP localhost + X-API-Key
        ▼
[laptop demo] ai-service FastAPI, Docker, 127.0.0.1:7860 (tidak diekspos ke internet)
   ├─ POST /predict         → model sklearn/XGBoost (joblib)
   └─ POST /generate-draft  → Gemini API ─(gagal)→ template cadangan
[ml/ + notebooks]  (offline: generator data, validasi, EDA, fitur, label, baseline, training)
```

---

## 2. Indeks Rujukan `docs/` (ID baris stabil)

`docs/` berisi dua `.docx` tanpa nomor baris: PP (rencana tim) dan UC (brief use case dari program; §2.13). Rencana ini memberi **ID stabil per baris tabel/butir** supaya kartu tugas bisa merujuk tepat. Kutipan diringkas setia ke teks asli.

### 2.1 Peta section PP
| Section PP | Peran | ID yang dipakai |
|---|---|---|
| Halaman identitas | Tim A26-CS302, UMKM Gymnasyum (Kesehatan), use case "Smart Reminder & Follow-up", 5 anggota | — |
| §1 Ringkasan Eksekutif | Masalah, solusi, peran DS/AE/FS, target MVP akhir Minggu 3 | `PP§1` |
| §2 Cakupan Proyek dan Hasil Kerja | Alur utama, tabel fitur (wajib/tambahan), out-of-scope, deliverable | `F-1`, `C-01..C-16`, `X-1..X-7`, `H-1..H-6` |
| §3 Jadwal Pengerjaan | 4 minggu (16 Nov–13 Des 2026) | `J-W1..J-W4` |
| §4 Sumber Daya Proyek | Tech stack, layanan, batas pemakaian; alur kerja aplikasi | `S-01..S-13`, `A-1..A-6` |
| §5 Risiko | 9 risiko + mitigasi | `R-1..R-9` |
| §6 Rencana Pengujian | 13 skenario uji + aturan pencatatan | `U-01..U-13`, `U-LOG` |

### 2.2 Alur utama (`F-1`, PP §2 paragraf 1)
Login → buka jadwal mendatang → lihat daftar customer + label prioritas → pilih customer, buka detail (jadwal, histori, status) → buat draft GenAI → tinjau & sunting → kirim manual via WhatsApp, tandai **Sent** → catat **Responded / No Response** → customer tak merespons tetap muncul di daftar prioritas; respons jadi histori prediksi berikutnya.

### 2.3 Tabel fitur (`C-xx`, PP §2)
| ID | Fitur | Wajib? | Indikator keberhasilan (ringkas) | PJ |
|---|---|---|---|---|
| C-01 | Dataset synthetic | Wajib | ≥500 customer, histori 6 bulan, CSV, bisa dimuat ke DB; data dictionary + asumsi; tanpa data pribadi asli | Gabriel/DS |
| C-02 | Pembersihan, validasi, EDA | Wajib | Laporan kualitas (missing, duplikat, outlier, konsistensi status) & isu tertangani; ≥5 insight + visualisasi | Rival/DS |
| C-03 | Feature engineering & label | Wajib | Fitur histori (hari sejak kunjungan terakhir, frekuensi hadir, rasio no-show, response rate, sisa sesi paket); **label dari perilaku periode berikutnya**; aturan & distribusi kelas terdokumentasi | Gabriel/DS |
| C-04 | Baseline & evaluasi | Wajib | Baseline rule-based vs model pada test set sama (accuracy, precision, recall, F1-macro, confusion matrix) | Rival/DS, Fauzan/AE |
| C-05 | Model klasifikasi | Wajib | RF/XGBoost/TF + pipeline preprocessing tersimpan; **F1-macro ≥ 0,75 dan > baseline** | Fauzan/AE |
| C-06 | Inference API `/predict` | Wajib | 1 atau banyak customer → label + probabilitas **< 2 detik**; input tidak valid **422**; Swagger; ter-deploy & diakses backend | Fauzan/AE |
| C-07 | GenAI `/generate-draft` | Wajib | Draft B. Indonesia memuat **nama, kelas, tanggal, jam benar**; nada sesuai prioritas & segmen; **≥90% dari 30 sampel lolos rubrik**; prompt & template cadangan terdokumentasi | Ibnu/AE |
| C-08 | Backend REST API & DB | Wajib | ERD customer, jadwal, reminder, draft, status follow-up; CRUD + autentikasi admin; terhubung ke `/predict` & `/generate-draft` | Rifky/FS |
| C-09 | Web admin CRUD | Wajib | Tambah/lihat/ubah/hapus customer, jadwal, reminder; responsif ponsel/tablet/laptop | Rifky/FS |
| C-10 | Daftar prioritas & detail customer | Wajib | Label H/M/L dari inference API; **filter & urut**; detail: jadwal, histori, status follow-up | Rifky/FS, Fauzan/AE |
| C-11 | Review/edit draft & status | Wajib | Buat, tinjau, sunting, simpan draft; alur Scheduled→Sent→Responded/No Response E2E; **setiap perubahan status tercatat + waktu** | Rifky/FS, Ibnu/AE |
| C-12 | Pengujian | Wajib | Semua skenario §6 dijalankan & dicatat; bug prioritas tinggi diperbaiki & lolos uji ulang | Semua (koord. Gabriel) |
| C-13 | Dokumentasi teknis & panduan | Wajib | Arsitektur, skema DB, sumber & asumsi data, preprocessing, hasil analisis, evaluasi vs baseline, dokumentasi API & prompt, panduan penggunaan, keterbatasan | Semua (koord. Gabriel) |
| C-14 | Dashboard ringkasan | Tambahan | Jumlah reminder per status, distribusi prioritas, response rate per minggu | Rifky/FS, Rival/DS |
| C-15 | Penjelasan alasan prioritas | Tambahan | 2–3 faktor utama (feature importance/SHAP), bahasa mudah | Fauzan/AE |
| C-16 | Salin draft & wa.me | Tambahan | Salin draft / buka `wa.me` dengan pesan terisi; tanpa integrasi akun WA; kirim tetap manual | Rifky/FS |

### 2.4 Di luar cakupan (`X-x`, PP §2 "Yang tidak dikerjakan")
X-1 kirim WA otomatis / WhatsApp Business API · X-2 integrasi Rezerv, Google Sheets/Forms, website, internal apps · X-3 data aktual Gymnasyum · X-4 monitoring staf/OB, pencatatan pembelian · X-5 aplikasi customer & mobile native · X-6 keputusan otomatis (klasifikasi hanya rekomendasi) · X-7 implementasi produksi (keamanan tingkat produksi, skalabilitas, integrasi nyata).

### 2.5 Deliverable akhir (`H-x`, PP §2 "Hasil akhir")
H-1 prototype ter-deploy via URL · H-2 kode di GitHub (frontend, backend, layanan AI, notebook) · H-3 dataset + data dictionary + asumsi · H-4 notebook pembersihan/validasi/EDA/pemodelan + laporan evaluasi vs baseline · H-5 artefak model, Swagger/OpenAPI, dokumentasi prompt · H-6 dokumentasi arsitektur & skema DB, panduan, catatan hasil uji, keterbatasan.

### 2.6 Jadwal (`J-Wx`, PP §3)
J-W1 16–22 Nov: repo, papan tugas, kontrak API `/predict` & `/generate-draft`, skema data; generator data v1 + dictionary; kerangka FastAPI; uji Gemini (prompt awal 5 kasus); ERD + wireframe; skema DB, auth admin, kerangka BE/FE.
J-W2 23–29 Nov: cleaning/validasi/EDA/fitur/label/baseline; model v1 > baseline; `/predict` & `/generate-draft` lokal + unit test; CRUD customer/jadwal/reminder, list & detail customer, alur status, seed data, unit test backend.
J-W3 30 Nov–6 Des: tuning & evaluasi akhir; deploy layanan AI; perbaikan prompt via rubrik; integrasi BE↔AI; label prioritas, filter, editor draft, status; deploy FE & BE → **E2E di versi deploy**; error analysis; data uji & skenario; draf dokumentasi data.
J-W4 7–13 Des: pengujian menyeluruh (termasuk input salah), UAT internal, perbaikan & uji ulang; dokumentasi lengkap; fitur tambahan jika stabil; finalisasi.

### 2.7 Sumber daya & stack (`S-xx`, PP §4)
S-01 data synthetic: Python (pandas, NumPy, Faker), fiktif, tanpa identitas/nomor asli · S-02 hasil wawancara (proses bisnis saja) · S-03 Python, Jupyter, Colab, pandas, scikit-learn, XGBoost, TensorFlow, Matplotlib, Seaborn · S-04 FastAPI + Uvicorn (alt. Flask) · S-05 Gemini API, **API key di environment variable, bukan di repo**; kuota gratis terbatas (alt. Groq/Llama atau template) · S-06 React (Vite) + Tailwind (alt. Next.js) · S-07 Node.js + Express + **JWT** (alt. Hapi) · S-08 PostgreSQL Supabase/Neon (±500 MB; proyek tidak aktif bisa dijeda; alt. lokal/Railway) · S-09 Vercel (FE), Render/Railway (BE), Hugging Face Spaces (AI); bisa "tidur" (alt. Cloud Run, demo lokal + video) · S-10 GitHub + Projects · S-11 Figma (wireframe) · S-12 Postman, pytest, **Jest** (alt. Swagger UI, Thunder Client) · S-13 Google Sheets (hasil uji).

### 2.8 Alur kerja aplikasi (`A-x`, PP §4 paragraf akhir)
A-1 admin login; backend baca/simpan data di PostgreSQL · A-2 saat daftar prioritas dibuka **atau histori berubah**, backend merangkum histori jadi fitur (hari sejak kunjungan terakhir, rasio no-show, response rate, …) → `/predict` · A-3 AI mengembalikan label + probabilitas; **backend menyimpan**, web menampilkan · A-4 "Buat Draft" → backend kirim jadwal, info customer, label ke `/generate-draft`; AI menyusun prompt → Gemini; **gagal → template cadangan** · A-5 draft ditampilkan untuk ditinjau & disunting, lalu **disimpan bersama reminder terkait** · A-6 admin kirim manual, update status; status & respons jadi histori prediksi berikutnya.

### 2.9 Risiko (`R-x`, PP §5)
R-1 data synthetic kurang realistis → asumsi terdokumentasi, cek distribusi via EDA · R-2 label meniru aturan generator → **label dari periode berikutnya, fitur dari histori sebelumnya, noise, split per customer/waktu**, bandingkan baseline, error analysis · R-3 kelas tidak seimbang → stratified split, class weight, F1-macro (cadangan SMOTE/threshold) · R-4 kuota Gemini habis → draft hanya saat diminta, prompt dibatasi, **retry & timeout**, fallback template · R-5 draft salah jadwal/nada → **data jadwal terstruktur, aturan bahasa di prompt, cek otomatis tanggal/jam terhadap DB**, admin wajib tinjau (cadangan: detail jadwal diisi template, AI hanya pembuka/penutup) · R-6 integrasi telat (1 FS) → **kontrak API Minggu 1, mock API**, AE bantu · R-7 cold start hosting → **bangunkan layanan sebelum demo**, region terdekat, demo lokal + video · R-8 anggota berhalangan → progress check, GitHub Projects · R-9 API key/data sensitif ter-commit → **`.env` + `.gitignore`**, data fiktif; cadangan: cabut & buat ulang key, hapus dari riwayat.

### 2.10 Rencana pengujian (`U-xx`, PP §6)
| ID | Fitur | Cara uji | Hasil diharapkan |
|---|---|---|---|
| U-01 | Login admin | akun benar; kata sandi salah; kolom kosong | benar → masuk dashboard; salah/kosong ditolak + pesan |
| U-02 | Kelola customer | tambah lengkap; nama kosong; telepon berisi huruf; ubah; hapus | valid tersimpan & muncul; invalid ditolak + pesan validasi; ubah & hapus tersimpan |
| U-03 | Jadwal & reminder | jadwal besok + tambah customer; tanggal lewat; jam kosong; reschedule | jadwal & reminder **Scheduled** tersimpan; lampau/jam kosong ditolak; **reminder terkait ikut diperbarui** saat jadwal berubah |
| U-04 | Alur status | Scheduled→Sent→Responded; Sent→No Response; Scheduled→Responded langsung | berurutan & tercatat + waktu; transisi tidak valid ditolak |
| U-05 | Validasi kualitas data | skrip validasi (missing, duplikat, tipe, rentang, konsistensi status); data sengaja dirusak | bersih lolos; rusak terdeteksi & dilaporkan per jenis |
| U-06 | Model | evaluasi model & baseline pada test set terpisah | F1-macro ≥ 0,75 & > baseline; CM + classification report |
| U-07 | `/predict` | valid 1 & banyak; field hilang, teks di kolom angka, nilai negatif | label + probabilitas < 2 s; invalid → 422 + pesan jelas |
| U-08 | Draft GenAI | 30 draft (segmen × prioritas) dinilai rubrik; jadwal kosong; API key tidak valid | ≥90% lolos (jadwal benar, sopan, ringkas); jadwal kosong ditolak + minta lengkapi; API gagal → template |
| U-09 | Review & edit draft | buat, sunting, simpan; hapus seluruh isi lalu simpan | suntingan tersimpan di reminder terkait; draft kosong tidak bisa disimpan |
| U-10 | Daftar prioritas | filter High; tambah histori No Response pada 1 customer, muat ulang | label sesuai API; filter & urut berfungsi; **prioritas diperbarui setelah histori berubah** |
| U-11 | E2E | di versi deploy: jadwal → prioritas → draft & sunting → Sent → Responded/No Response | tanpa error; data konsisten di DB |
| U-12 | Responsif | 360 px, 768 px, 1366 px | rapi, terbaca, tombol utama dapat dipakai **tanpa scroll horizontal** |
| U-13 | UAT internal | anggota non-pembangun jalankan skenario harian dengan panduan; isi umpan balik | selesai tanpa bantuan; masukan dicatat & ditindaklanjuti |
| U-LOG | Pencatatan | Google Sheets: ID skenario, fitur, langkah, data uji, hasil diharapkan, hasil aktual, lulus/gagal, tanggal, penguji; bug → GitHub Issues + Projects; issue ditutup setelah uji ulang | — |

### 2.11 Status kapabilitas vs kode
Semua `C-01..C-16` = **`[BELUM DIBUAT]`** (repo greenfield). Tidak ada `[SUDAH ADA DI KODE]` / `[PARSIAL]`. Jika Q-01 menemukan kode tim di repo lain, tandai ulang di `tasks/todo.md` sebelum mulai.

### 2.12 Kontradiksi & celah spesifikasi yang ditemukan
| # | Temuan | Ditangani di |
|---|---|---|
| G-1 | U-01 "masuk ke **dashboard**", tetapi dashboard ringkasan (C-14) hanya Tambahan | Q-17 |
| G-2 | S-12 menyebut **Jest**; stack Vite/TS lebih cocok Vitest (API kompatibel Jest) | Q-02 |
| G-3 | S-07 menyebut JWT tanpa mekanisme penyimpanan token | Q-03 |
| G-4 | C-03 memberi contoh fitur, bukan daftar final; backend (inference) & DS (training) harus menghitung fitur **identik** | Q-04, T03, T49 |
| G-5 | Segmen customer hanya disebut naratif (ibu-ibu, lansia, menengah ke atas); C-07 butuh nada per segmen | Q-05 |
| G-6 | Aturan label H/M/L tidak didefinisikan (hanya "dari perilaku periode berikutnya") | Q-06 |
| G-7 | U-04 tidak menyebut apakah No Response → Responded boleh, dan apakah Sent butuh draft | Q-07 |
| G-8 | U-03 "reminder terkait ikut diperbarui" saat reschedule tidak dijelaskan maknanya | Q-08 |
| G-9 | Kehadiran adalah input model (C-03) tapi pencatatan kehadiran tidak tercantum sebagai fitur web | Q-09 |
| G-10 | Format/keunikan nomor telepon tidak ditentukan (U-02 hanya "berisi huruf ditolak") | Q-10 |
| G-11 | Layanan AI publik (v1.7: ai-service tidak diekspos, D-31) membakar kuota Gemini tanpa proteksi | Q-11 |
| G-12 | "< 2 detik" tidak menyebut ukuran batch & kondisi cold start | Q-18 |
| G-13 | Hapus data (customer/jadwal) berdampak ke histori model — perilaku tidak dijelaskan | Q-13 |
| G-14 | Dokumen use case (Google Docs) dirujuk tapi tidak ada di repo | ✅ Selesai: UC ditambahkan ke `docs/` dan dipetakan di §2.13 (Q-16) |
| G-15 | Data synthetic punya rentang tanggal tetap; app berjalan "hari ini" → tanpa penggeseran tanggal semua customer tampak tidak aktif | D-14 (T28) |
| G-16 | Wireframe & ERD disebut (J-W1) tapi tidak ada di `docs/` | T06, T11, T65 |

### 2.13 Use Case UMKM (`UC-xx`; `docs/[Asah 2026] Use Case UMKM - Gymnasyum_ Smart Reminder & Follow-up.docx`)
Dibaca penuh 2026-12-06. UC adalah brief kebutuhan dari program/mitra; PP adalah rencana tim yang diturunkan darinya. Bila bertentangan, **UC menentukan *apa* yang dibutuhkan, PP menentukan *bagaimana***. Hasil pencocokan: **tidak ada kontradiksi dengan PP**; setiap butir UC sudah punya task. UC **tidak** memuat aturan label prioritas, contoh pesan, maupun catatan wawancara (Q-06 & Q-19 tetap terbuka). Satu koreksi: enum segmen disamakan dengan target customer UC (Q-05).

| ID | Isi UC (diringkas setia) | Dipenuhi oleh |
|---|---|---|
| UC-B | Latar: gym & private coaching, ±15 anggota tim; target customer **ibu-ibu, lansia, menengah ke atas**; journey medsos → admin → booking → assessment/trial → paket latihan; tools Rezerv, WhatsApp, spreadsheet, website, internal apps | Q-05 (segmen), T14, T15 |
| UC-P | Masalah: reminder group class & follow-up masih manual via WhatsApp; admin cek jadwal, pilih customer, kirim, pantau respons tanpa mekanisme prioritas; makin berat saat customer tidak responsif atau jadwal berubah | F-1, T40, T42, T50 |
| UC-G | Tujuan: bantu admin mengelola reminder jadwal & menentukan prioritas follow-up dari histori aktivitas customer | seluruh rencana |
| UC-I1 | Admin mengelola customer, jadwal, reminder, dan status follow-up melalui web | T32–T45, T76 |
| UC-I2 | Admin melihat daftar customer + prioritas hasil klasifikasi, memilih customer, membuka info jadwal & status follow-up | T33, T38, T47, T51 |
| UC-I3 | Data histori aktivitas & respons **dibersihkan, divalidasi, dan dianalisis** | T16, T74, T17 |
| UC-I4 | Model mengklasifikasikan customer ke Low/Medium/High dari histori aktivitas | T18, T19, T20 |
| UC-I5 | Hasil klasifikasi diakses aplikasi melalui inference API | T22, T23, T48, T50 |
| UC-I6 | GenAI membuat draft dari jadwal, info customer, **dan hasil klasifikasi prioritas** | §5.4 (`priority` di request), T24, T25, T52 |
| UC-I7 | Admin meninjau & menyunting draft sebelum dipakai | T41, T44, T53 |
| UC-I8 | Evaluasi model terukur di test set & dibandingkan baseline sederhana | T19, T20, T21 |
| UC-I9 | Scheduled → Sent → Responded / No Response end-to-end lewat pencatatan admin | T40, T45, T81, T82, T56 |
| UC-H1 | MVP: prototype web (customer, jadwal, reminder, status) + dataset terproses + model via inference API + draft GenAI yang bisa ditinjau & disunting | Checkpoint Phase 6 |
| UC-H2 | Dokumentasi: arsitektur · skema DB · struktur & sumber data · asumsi data · preprocessing · hasil analisis histori · evaluasi vs baseline · API & prompt · cara penggunaan · keterbatasan | T65 · T65 · T15 · T15 · T74 · T17 · T21 · T66 & T26 · T67 · T67 |
| UC-D | Sumber data: dummy/synthetic yang mewakili customer, jadwal latihan, kehadiran, riwayat reminder, respons, status follow-up | T14, T15 |
| UC-N1 | Fokus satu alur: identifikasi customer → draft pesan → admin memperbarui status follow-up | F-1 |
| UC-N2 | Tidak wajib kirim WhatsApp otomatis; pengiriman boleh disimulasikan & tetap di kendali admin | X-1, T45, T62 |
| UC-N3 | Tidak terintegrasi langsung dengan WhatsApp, Rezerv, atau sistem operasional aktual | X-2 |
| UC-N4 | Data aktual tidak disediakan → data dummy/synthetic + asumsi terdokumentasi | X-3, T15 |
| UC-N5 | Prioritas adalah keluaran prototype, **bukan keputusan final** tentang customer | X-6, T33, T47, T67 |
| UC-N6 | Implementasi produksi butuh persetujuan mitra, akses sistem, pengamanan data, penyesuaian proses, integrasi lanjutan | X-7, T67 |

### 2.14 Worksheet Capstone — sheet "Tech Stack" (`WS-xx`; `docs/[Asah 2026] Worksheet Capstone - A26-CS302.xlsx`)
Checklist penilaian program per lane. **M** = Main Quest (wajib), **S** = Side Quest (nilai tambah). Status = hasil audit repo 2026-12-09 (✅ terpenuhi · ⚠️ sebagian · ❌ belum). Baris "Note" (SLM/LLM lokal) bukan butir checklist. Bukti akhir per butir ditulis di `docs/capstone-checklist.md` (T101).

| ID | Butir (diringkas) | M/S | Status 2026-12-09 | Ditangani oleh |
|---|---|---|---|---|
| WS-FS01 | Menyelesaikan satu masalah UMKM yang jelas | M | ✅ README, PP | — |
| WS-FS02 | Minimal 2 fitur utama | M | ✅ prioritas ML, draft GenAI, kelola reminder & status | — |
| WS-FS03 | Hasil sesuai aksi/input pengguna | M | ✅ test backend/web/E2E | — |
| WS-FS04 | Tanda jelas saat berhasil/gagal/diproses | M | ✅ 4 state per layar (`docs/ui/screens.md`) | — |
| WS-FS05 | Mudah dipakai UMKM + panduan jelas | M | ✅ `docs/user-guide.md` | — |
| WS-FS06 | Dapat diakses publik online lewat browser, termasuk ponsel | M | ⚠️ hanya selama laptop demo + tunnel menyala (D-31) | Q-22, T101 |
| WS-FS07 | Front-end & back-end decoupled, terhubung lewat networking call | S | ✅ `web/` ↔ `backend/` via `/api` | — |
| WS-FS08 | Front-end memakai module bundler (Vite/Webpack) | S | ✅ Vite | — |
| WS-FS09 | Back-end Express + URL API sesuai konvensi (mis. `/api/v1/resource`) | S | ⚠️ `/api/<resource>` tanpa versi — tidak diubah (churn kontrak, 8 klien API, E2E; contoh di worksheet bersifat "misal") | T101 (catat alasan) |
| WS-FS10 | CSS framework + UI component modern | S | ⚠️ Tailwind v4 ✅; komponen dibuat sendiri (§3.1 "tanpa component library") — tidak diubah | T101 (catat alasan) |
| WS-FS11 | Networking call memakai Axios | S | ❌ `fetch` di `web/src/lib/api.ts` | T100 (opsional) |
| WS-FS12 | Data tersimpan persisten | S | ✅ PostgreSQL | — |
| WS-FS13 | Layanan Gen AI diakses lewat backend | S | ✅ | — |
| WS-FS14 | Hasil tim DS tampil di fitur relevan | S | ✅ badge prioritas, faktor SHAP, dashboard | — |
| WS-FS15 | Riwayat hasil layanan Gen AI tersimpan di DB | S | ⚠️ 1 draft per reminder (upsert); hasil generate tidak disimpan (D-07) | T99 (opsional) |
| WS-FS16 | Backend memvalidasi data dengan schema validation | S | ✅ zod | — |
| WS-FS17 | Kegagalan aplikasi, Gen AI & DS ditangani dengan pesan jelas | S | ✅ fallback template, banner 503, `ai-down.spec.ts` | — |
| WS-FS18 | Mockup dibuat sebelum pengembangan | S | ✅ T06 (commit sebelum kode web) | — |
| WS-FS19 | Antarmuka responsif dengan keputusan desain jelas | S | ✅ `responsive.spec.ts`, `docs/ui/screens.md` | — |
| WS-FS20 | Kode dikelola dengan Git & GitHub | S | ✅ | — |
| WS-FS21 | Kontrak API/format data disepakati sebelum pengembangan | S | ✅ T03–T05 | — |
| WS-FS22 | Deploy ke layanan gratis/free tier | S | ❌ laptop + Cloudflare Tunnel (Q-21: hosting gratis tanpa kartu kredit tidak tersedia; D-31) | T101 (catat alasan) |
| WS-AI01 | Permasalahan yang diselesaikan model dijelaskan **di README** | M | ⚠️ hanya 1 kalimat; detail di `docs/ml/model-card.md` | T95 |
| WS-AI02 | Model AI disesuaikan dengan data tim DS | M | ✅ T20 | — |
| WS-AI03 | Tahap preprocessing sebelum dipakai model | M | ✅ T74, T18 | — |
| WS-AI04 | Sumber setiap data/API/library/dataset dicantumkan **di README** | M | ⚠️ belum ada daftar sumber | T95 |
| WS-AI05 | Fitur tambahan GenAI memakai API model proprietary | M | ✅ Gemini (T25) | — |
| WS-AI06 | Bandingkan ≥2 model/konfigurasi dengan metrik sama + tabel & alasan **di README** | M | ⚠️ ada di `docs/ml/evaluation-report.md`, bukan README | T95 |
| WS-AI07 | REST API FastAPI/Flask serving model, dapat diakses online oleh backend | M | ⚠️ FastAPI ✅; hanya `127.0.0.1` di laptop demo (D-31) | Q-22, T101 |
| WS-AI08 | Cek keseimbangan kelas, tangani bila tidak seimbang, jelaskan **di README** | S | ⚠️ `class_weight="balanced"` ada, tidak dijelaskan | T93, T95 |
| WS-AI09 | Teknik peningkatan kinerja (tuning/augmentasi) + pengaruhnya **di README** | S | ⚠️ grid search ada; pengaruh tidak diukur/ditulis | T93, T95 |
| WS-AI10 | Uji pada data uji yang disisihkan + metrik sesuai tugas **di README** | S | ⚠️ ada di docs, bukan README | T95 |
| WS-AI11 | Model tambahan pelengkap (mis. sentimen ≥2 kelas) | S | ❌ di luar cakupan (tidak ada data ulasan; PP §2) | T101 (catat alasan) |
| WS-AI12 | Sistem RAG (generation + embedding + vector DB) | S | ❌ di luar cakupan (F-1 tidak memuat tanya-jawab) | T101 (catat alasan) |
| WS-AI13 | Model Main Quest dijadikan klasifikasi intent ≥4 intent | S | ❌ di luar cakupan (model = prioritas follow-up) | T101 (catat alasan) |
| WS-AI14 | Prompt terstruktur (template, few-shot) | S | ⚠️ system instruction + JSON terstruktur; tanpa few-shot | T96 (opsional) |
| WS-AI15 | Chatbot menolak pertanyaan di luar konteks, diuji ≥10 pertanyaan | S | ❌ tidak ada chatbot (di luar cakupan) | T101 (catat alasan) |
| WS-AI16 | Kontrak API disepakati dengan Full-stack sebelum pengembangan | S | ✅ T04 | — |
| WS-AI17 | Tangani input tidak valid & kegagalan AI (lambat, kuota) dengan pesan jelas | S | ✅ Pydantic strict 422, fallback `quota`/`timeout` | — |
| WS-AI18 | Integrasi ke kanal UMKM (Telegram/WhatsApp) | S | ⚠️ tautan `wa.me` + salin saja (X-1, T62) | T101 (catat alasan) |
| WS-AI19 | Dokumentasi API yang bisa dicoba (Swagger/OpenAPI) | S | ✅ `/docs`, `contracts/ai-openapi.json` | — |
| WS-DS01 | Identifikasi masalah UMKM & peran data | M | ✅ PP, README | — |
| WS-DS02 | Merumuskan pertanyaan bisnis | M | ⚠️ tidak ada rumusan eksplisit | T94 |
| WS-DS03 | Seluruh tahap data wrangling | M | ✅ T16, T74 | — |
| WS-DS04 | Analisis menjawab pertanyaan bisnis + penjelasan proses & hasil | M | ✅ T17 (kaitan ke pertanyaan: T94) | T94 |
| WS-DS05 | Temuan & rekomendasi mudah dipahami | M | ✅ "Implikasi follow-up" per insight | — |
| WS-DS06 | Data/hasil analisis siap dipakai tim + cara pakai | M | ✅ T15, `contracts/data-schema.md` | — |
| WS-DS07 | Ketepatan data & analisis diperiksa | M | ✅ T16, T75 | — |
| WS-DS08 | Dasbor interaktif (Streamlit atau teknologi lain) | S | ✅ `/dashboard` (T59) | — |
| WS-DS09 | Indikator bisnis + filter relevan | S | ⚠️ filter hanya rentang minggu | T97 (opsional) |
| WS-DS10 | Pembaruan data lewat unggah file / koneksi sumber data | S | ❌ data masuk lewat form atau script seed | T98 (opsional) |
| WS-DS11 | Utamakan data primer; bila tidak ada, dummy sesuai karakteristik | S | ✅ synthetic berlabel (UC-N4) | — |
| WS-DS12 | Dasbor terintegrasi ke aplikasi web | S | ✅ | — |
| WS-DS13 | Format data disepakati dengan Gen AI; data dummy berlabel + sumber + keterbatasan | S | ✅ T03, T15 | — |
| WS-DS14 | Pelabelan, transformasi, feature engineering | S | ✅ T18 | — |
| WS-DS15 | Data dictionary | S | ✅ `data/README.md` | — |
| WS-DS16 | Split train/test tanpa kebocoran | S | ✅ split per customer + cutoff (T19) | — |
| WS-DS17 | Model classification/regression/forecasting sesuai fitur | S | ✅ T20 | — |
| WS-DS18 | Feature engineering + evaluasi pengaruhnya ke kinerja | S | ⚠️ belum ada ablasi fitur | T93 |
| WS-DS19 | Uji model pada data non-training dengan metrik sesuai | S | ✅ T20 | — |
| WS-DS20 | Bandingkan model + jelaskan keterbatasan | S | ✅ T21 | — |
| WS-DS21 | Integrasi hasil prediksi ke web | S | ✅ T50, T51 | — |

---

## 3. Tech Stack, Konvensi Path & Perintah Eksekusi

### 3.1 Stack (PP S-03..S-12 + default Q-02/Q-03/Q-12)
| Lapisan | Pilihan | Catatan |
|---|---|---|
| Data & ML | Python ≥3.12 (lokal 3.13.1), pandas, NumPy, Faker, scikit-learn, XGBoost, Matplotlib, Seaborn, Jupyter; joblib untuk artefak | TensorFlow opsional (hanya bila dipilih sebagai kandidat model) |
| AI service | FastAPI + Uvicorn, Pydantic v2 + pydantic-settings, `google-genai` SDK | Docker (port `$PORT`, default 7860; dijalankan di laptop demo, D-31) |
| Backend | Node 22 LTS, Express 5, **TypeScript**, Prisma (PostgreSQL), zod, jsonwebtoken, bcryptjs, helmet, express-rate-limit, cookie-parser, csv-parse | Dev: `tsx watch`; build: `tsc` |
| Frontend | React 19 + Vite + **TypeScript**, Tailwind CSS v4 (`@tailwindcss/vite`), React Router, TanStack Query | Tanpa component library; elemen native + Tailwind |
| DB | PostgreSQL 16 (Docker Compose di laptop, bind `127.0.0.1`; dipakai juga untuk demo — D-31) | Test memakai database terpisah `gymnasyum_test` (D-22) |
| Test | Vitest (+ Supertest untuk API, React Testing Library + jsdom untuk UI), pytest (+ pytest-cov), Playwright (E2E) | Vitest = API kompatibel Jest (Q-02) |
| Lint/format/type | ESLint (flat config, typescript-eslint), `tsc --noEmit`; ruff (lint+format), mypy (ai-service) | |
| CI | GitHub Actions | Job python, backend (service postgres), web, guards |

> **Versi:** pin versi mayor saat scaffold dan **ikuti dokumentasi resmi versi tersebut** (gunakan skill `context7-mcp`/`source-driven-development`). Contoh: Prisma 7 mewajibkan `prisma.config.ts` + driver adapter; Tailwind v4 tanpa `tailwind.config.js`; Express 5 menangani error async otomatis. Jangan menyalin pola dari versi lama.

### 3.2 Struktur folder target (monorepo, tanpa npm workspaces)
```
/
├─ docs/                      PP (.docx, read-only) + dokumentasi hasil (architecture.md, database.md, user-guide.md, ...)
├─ tasks/                     plan.md, todo.md, arsip/
├─ contracts/                 SUMBER KEBENARAN lintas tim
│  ├─ domain.md               enum, timezone, definisi fitur model
│  ├─ data-schema.md          kolom CSV synthetic ↔ tabel DB
│  ├─ ai-api.md               kontrak /health, /predict, /generate-draft
│  ├─ backend-api.md          kontrak REST /api/*
│  └─ fixtures/               features_golden.json, predict_request.json, predict_response.json,
│                             generate_draft_request.json, generate_draft_response.json
├─ data/synthetic/*.csv       dataset (di-commit, fiktif) + data/README.md (dictionary) + data/ASSUMPTIONS.md
├─ ml/                        paket Python: generate, validate, features, labeling, dataset, baseline, train, evaluate
│  ├─ notebooks/              01_data_quality, 02_eda, 03_modeling, 04_error_analysis (.ipynb)
│  ├─ artifacts/              model.joblib, metadata.json, metrics.json (hasil training)
│  └─ tests/
├─ ai-service/                FastAPI: app/{main,config,schemas,predictor}.py, app/draft/*, models/, eval/, tests/, Dockerfile
├─ backend/                   Express TS: src/{app,server}.ts, src/config, src/lib, src/middleware, src/modules/<fitur>/, prisma/, scripts/, tests/
├─ web/                       Vite React TS: src/{main,App}.tsx, src/lib, src/auth, src/api, src/pages, src/components, e2e/
├─ scripts/                   floor-guard.sh, warmup.sh
├─ .github/workflows/ci.yml
├─ docker-compose.yml         postgres lokal
├─ pyproject.toml             konfigurasi ruff/pytest/mypy untuk ml & ai-service
├─ requirements-dev.txt       pytest, pytest-cov, ruff, mypy, httpx, nbconvert/jupyter, pip-audit
├─ CONSTRAINTS.md · AGENTS.md · CLAUDE.md · README.md · .gitignore · .editorconfig
├─ package.json · commitlint.config.mjs · .githooks/commit-msg   tooling repo saja (commitlint, D-28) — bukan workspaces
```
**Konvensi:**
- Backend modul per fitur: `src/modules/<fitur>/<fitur>.routes.ts` (router + skema zod) dan `<fitur>.service.ts` (akses DB/logika). Test di `backend/tests/<fitur>*.test.ts`.
- Web: halaman di `src/pages/<Nama>Page.tsx`, komponen di `src/components/`, fungsi fetch per resource di `src/api/<resource>.ts`; test kolokasi `*.test.tsx`.
- JSON backend **camelCase**; JSON ai-service **snake_case** (Python-native, didokumentasikan di `contracts/ai-api.md`); backend memetakan.
- DB: nama tabel/kolom snake_case via `@@map/@map`; model Prisma PascalCase.
- Enum nilai UPPER_SNAKE (lihat §5.1).
- Hotspot file bersama (sumber konflik paralel): `backend/src/app.ts`, `web/src/App.tsx`, `ai-service/app/main.py`, `backend/prisma/schema.prisma`. Task yang menyentuh hotspot yang sama **tidak boleh** berjalan bersamaan.
- **Aturan hitung file (≤5 per task):** lockfile, perubahan `package.json`/`requirements*.txt` akibat instal dependency, file hasil generator (`npm create vite`, `prisma migrate`), dan output data/artefak tidak dihitung.

### 3.3 Perintah (Git Bash di Windows; sama di Linux CI kecuali path venv)
Aktivasi venv: Git Bash `source .venv/Scripts/activate` · PowerShell `.venv\Scripts\Activate.ps1` · Linux `source .venv/bin/activate`. Semua perintah Python di bawah mengasumsikan venv aktif dan dijalankan dari **root repo**.

| Tujuan | Perintah |
|---|---|
| Install Python | `python -m venv .venv && source .venv/Scripts/activate && pip install -r requirements-dev.txt -r ml/requirements.txt -r ai-service/requirements.txt && pip install -e .` |
| Install Node | `npm ci && npm ci --prefix backend && npm ci --prefix web && git config core.hooksPath .githooks` (root = commitlint; `core.hooksPath` sekali per clone) |
| DB lokal | `docker compose up -d db` → Postgres di **`localhost:5433`** (port host 5433, D-29) |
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
| E2E lokal | `npm --prefix web run e2e` (menyiapkan DB `gymnasyum_e2e` & menjalankan backend :3100 + web :5174 sendiri; cukup Postgres compose berjalan — T80); layanan AI: `E2E_AI=mock` (default) atau `E2E_AI=real` (ai-service lokal + key Gemini asli — T82) |
| E2E tunnel | `E2E_BASE_URL=https://gymnasyum.akbar3776.me E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... npm --prefix web run e2e` (instal browser sekali: `npm --prefix web exec -- playwright install chromium`) |
| Floor guard | `bash scripts/floor-guard.sh` |
| Secret scan | `docker run --rm -v "$PWD:/repo" ghcr.io/gitleaks/gitleaks:<pin> git /repo --redact --no-banner` (mode `git` = memindai **riwayat**; Git Bash: awali `MSYS_NO_PATHCONV=1` dan ganti `$PWD` dengan `$(pwd -W)`) |
| Audit dependency | `npm --prefix backend audit --omit=dev --audit-level=high && npm --prefix web audit --omit=dev --audit-level=high && pip-audit -r ai-service/requirements.txt` |
| Pipeline ML | `python -m ml.generate && python -m ml.validate data/synthetic && python -m ml.dataset && python -m ml.baseline && python -m ml.train && python -m ml.evaluate --min-f1 0.75` |
| Eksekusi notebook | `jupyter nbconvert --to notebook --execute --inplace ml/notebooks/<nama>.ipynb` |

**Skrip npm wajib** — backend: `dev, build, start, lint, typecheck, test` (`vitest run`), `test:coverage`, `db:migrate` (`prisma migrate dev`), `db:deploy` (`prisma migrate deploy`), `db:generate` (`prisma generate`), `db:seed`, `db:reset` (hanya dijalankan manusia — D-30), `mock:ai`, `export:features` — **semua dibuat sekaligus di T09** agar task lain tidak mengubah bagian `scripts`. Web: `dev, build` (`tsc -b && vite build`), `preview, lint, typecheck, test` (`vitest run`), `e2e` (`playwright test`).

**pytest:** `pyproject.toml` → `[tool.pytest.ini_options] pythonpath = [".", "ai-service"]` agar `import ml` dan `import app` bekerja dari root. Paket `ml` juga di-install editable (`pip install -e .`) sehingga notebook & skrip bisa `import ml` dari folder mana pun; path data di-resolve dari `ml.REPO_ROOT`. mypy: `mypy_path="ai-service"`, `explicit_package_bases=true`, override `ignore_missing_imports` untuk `joblib`, `sklearn.*`, `xgboost.*`, `shap` (bukan komentar suppression).

### 3.4 Alur Git & Konvensi Commit (Conventional Commits 1.0.0 — D-28)
- **Remote:** `origin` = `https://github.com/Akbar3776/Capstone-Asah2026-CS302.git`, branch utama `main`. Repo **publik**: apa pun yang di-push langsung terbaca publik (lihat §6.3 Secrets).
- **Format pesan commit:**
  ```
  <type>(<scope>): <deskripsi>

  [body opsional: apa & mengapa, baris ≤100 karakter]

  Refs: T29
  ```
- **`type` (wajib):** `feat` perilaku baru · `fix` perbaikan bug · `test` hanya test · `docs` dokumen/kontrak/notebook laporan · `refactor` tanpa ubah perilaku · `perf` · `build` dependency/scaffold/Dockerfile · `ci` workflow · `chore` konfigurasi repo lain · `style` format saja · `revert`.
- **`scope` (opsional, harus dari daftar; = folder utama yang diubah):** `ml`, `data`, `ai` (ai-service), `backend`, `web`, `contracts`, `scripts`, `ci`, `docs`, `tasks`, `repo` (file di root). Perubahan lintas lane → scope lane dominan, atau tanpa scope.
- **`deskripsi`:** bahasa Indonesia, diawali huruf kecil, kalimat perintah ("tambah", "perbaiki", "ubah"), tanpa titik di akhir; header ≤72 karakter (commitlint menolak >100).
- **Breaking change** pada kontrak (`contracts/*`, API publik): `feat(contracts)!: …` + footer `BREAKING CHANGE: <dampak & langkah migrasi>`.
- **Footer `Refs: Txx` wajib** (ID task dari `todo.md`; tambahkan `#<issue>` bila ada). Commit oleh agen AI menaruh trailer `Co-Authored-By: …` di footer setelah `Refs`.
- **Contoh:** `chore(repo): tambah gitignore, editorconfig, dan readme awal` · `docs(contracts): definisikan kontrak /predict dan /generate-draft` · `feat(backend): tambah api login/logout/me dengan rate limit` · `test(ml): tambah uji kebocoran fitur window 90 hari` · `build(ai): tambah dockerfile untuk hugging face spaces` · `ci: tambah job guards dengan commitlint dan gitleaks` · `fix(web): perbaiki format jam WIB di editor draft`.
- **Pemetaan task → type:** kartu yang menambah perilaku = `feat`; scaffold/dependency/Docker = `build`; workflow CI = `ci`; kontrak/dokumen = `docs`; temuan uji (T68/T69) = `fix`. Satu task boleh beberapa commit; semuanya ber-footer `Refs: Txx` yang sama.
- **Branch & PR:** branch `<type>/<Txx>-<slug>` (mis. `feat/T29-auth-api`); satu PR per task; **judul PR = header Conventional Commit**, karena repo hanya mengizinkan **squash merge** dengan judul PR sebagai pesan commit (T70); branch dihapus otomatis setelah merge. Sebelum branch protection aktif (setelah T13), T01/T78/T70/T02 boleh push langsung ke `main` dengan pesan yang tetap konvensional.
- **Penegakan:** hook lokal `.githooks/commit-msg` (T78; aktifkan sekali per clone dengan `git config core.hooksPath .githooks`) + job CI `guards` (T13) memeriksa setiap commit PR **dan** judul PR dengan commitlint (`@commitlint/config-conventional` + `scope-enum` di atas). Dilarang melewati hook dengan `--no-verify`.

---

## 4. Capability Map, Dependency Graph & Paralelisasi

### 4.1 Capability map (id modul stabil)
| Modul | Tanggung jawab | Bergantung pada | Track |
|---|---|---|---|
| `contracts` | Enum, skema CSV, definisi fitur, kontrak API AI & backend, fixture golden | — | Semua |
| `data` | Generator synthetic, dictionary, asumsi, validasi, EDA | contracts | DS |
| `model` | Fitur, label, split, baseline, training, evaluasi, error analysis | data, contracts | DS+AE |
| `ai-predict` | `/predict` + artefak model | contracts, model (artefak final) | AE |
| `ai-draft` | `/generate-draft`, prompt, template, checker, rubrik | contracts | AE |
| `db` | Skema Prisma, migrasi, seed | contracts, data (CSV) | FS |
| `auth` | Login/logout/me, cookie JWT, rate limit | db | FS |
| `customers` | CRUD + list (filter/urut/pagination) + detail | auth, db | FS |
| `schedules` | CRUD jadwal, reschedule, peserta, kehadiran | auth, customers | FS |
| `reminders` | CRUD reminder, mesin status + event log, draft simpan | schedules | FS |
| `priorities` | Hitung fitur (SQL), refresh prediksi via `/predict`, simpan | reminders, ai-predict (kontrak) | FS+AE |
| `drafts-gen` | Generate draft via `/generate-draft` | reminders, priorities, ai-draft (kontrak) | FS+AE |
| `web` | Semua layar admin | API per modul | FS |
| `deploy` | Demo laptop + Cloudflare Tunnel (D-31) | semua wajib | FS+AE |
| `extras` | Dashboard, faktor prioritas, wa.me | deploy hijau | FS+AE+DS |
| `quality` | Hardening, test matrix, UAT, dokumentasi | semua | Semua |

**Urutan bangun:** contracts → {data→model→ai-predict(final)} ∥ {ai-predict(stub), ai-draft} ∥ {db→auth→customers→schedules→reminders} → priorities, drafts-gen → web per slice → deploy → extras → quality.

### 4.2 Dependency graph (ringkas per task; detail di `Depends on` tiap kartu)
```
Phase 1  T01 ─┬─ T78 ─ T70 ─────────────────────────┐
              ├─ T02                                 │
              ├─ T03 ─┬─ T04 ─ T08 (+T07)            │
              │       ├─ T05 ─ T06                   │
              │       └─ T73                         │
              ├─ T07                                 │
              ├─ T09 ─ T10 ─ T11 ─ T71               │
              └─ T12 ─ T72                           │
              T13 ⇐ T07,T08,T09,T11,T70,T71,T72,T78 ─┘
Phase 2  T14(T03,T07) ─┬─ T15
                       ├─ T16 ─ T74 ─ T17
                       └─ T18 ─ T19 ─ T20 ─ T21
Phase 3  T08 ─ T22 ─ T23(T20 artefak) ─ T27(T25) ;  T08 ─ T24 ─ T25(T22) ─ T26
Phase 4  T71+T73 ─ T28 ;  T10+T71 ─ T29 ─ T30(T72) ─ T31 ─ T77
         T29 ─ T32 ─ T33 ─ T34 ;  T29 ─ T35 ─ T36(T31,T77) ;  T35+T32 ─ T37 ─ T38(T33,T36)
         T37 ─ T39 ─┬─ T40 ─┬─ T42(T35,T41) ; T46(T32) ─ T47(T33,T76)
                    ├─ T41 ─┘
                    └─ T43(T31,T33) ─ T44(T41) ─ T45(T40,T77) ─ T76
         T80(T28,T30) ─ T81(T34,T36,T38,T42,T45,T47,T76)
Phase 5  T48(T04,T10) ─ T49(T03,T11,T40) ─ T50 ─┬─ T51(T33,T38)
                                                ├─ T52(T41) ─ T53(T44)
         T75 ⇐ T18,T28,T49 (label: T23)         
         T82 ⇐ T81,T50,T51,T52,T53 ;  T83(T43)
Phase 6  T54(T53,T27) ─ T55 ─ T56(T82) ; T57(T55) ; T84(T83,T76)
Phase 7  [Checkpoint 6] ─ T58 ─ T59 ; T60(T23) ─ T61(T47,T48,T50) ; T62(T45) ; T86(T59,T61,T62)
Phase 8  T63..T69, T85(T55), T87(T59), T88(T36,T81) ─ T89(T83,T84) ─ T90 ─ T91, T92(T33,T34) (T66 ⇐ Checkpoint 7 atau keputusan skip)
   8W    T93(T20,T21) ∥ T94(T17) ─ T95 ; T96(T26, opsional) ; T97(T59,T87) ─ T98(T32,T34) ─ T99(T41,T45,T52) ─ T100(T30) (opsional)
         T101 ⇐ T93,T94,T95 (+ T96..T100 yang dikerjakan) ─ T69
```

### 4.3 Strategi paralelisasi
- **3 lane paralel sejak Phase 1 selesai:** Lane DS (`ml/`, `data/`), Lane AE (`ai-service/`), Lane FS (`backend/`, `web/`). Lane tidak berbagi file → aman paralel.
- **Di dalam lane FS** hampir semua task `[Sequential]` karena hotspot `backend/src/app.ts` dan `web/src/App.tsx`. Pengecualian ditandai `[Parallel-Safe]` (mis. T73 fixture, T75 cek kecocokan).
- **Mock-first:** FS memakai `mock:ai` (T48) & fixture kontrak sampai `ai-service` ter-deploy (R-6).
- `[Parallel-Safe]` = boleh dikerjakan bersamaan dengan task lain yang dependensinya terpenuhi, karena **tidak menyentuh file yang sama**. `[Sequential]` = harus menunggu task sebelumnya di lane yang sama / menyentuh hotspot.
- Prioritas critical path: T03 → T09 → T10 → T11 → T71 → T29 → T32 → T35 → T37 → T39 → T40 → T48 → T49 → T50 → T52 → T53 → T54 → T55 → T56. Jalur AE paralel: T08 → T22 → T24 → T25 → T27 (model stub dulu, artefak final menyusul via T23).

---

## 5. Kontrak Inti (disalin ke `contracts/` oleh T03–T05; di sini sebagai acuan tunggal)

### 5.1 Enum & aturan domain (`contracts/domain.md`)
| Enum | Nilai |
|---|---|
| `Segment` (Q-05) | `LANSIA`, `IBU`, `MENENGAH_ATAS` (3 target customer UC-B), `UMUM` (di luar ketiganya) |
| `PriorityLabel` | `LOW`, `MEDIUM`, `HIGH` (rank 1/2/3) |
| `SessionType` | `GROUP_CLASS`, `PRIVATE` |
| `AttendanceStatus` | `BOOKED`, `ATTENDED`, `NO_SHOW`, `CANCELLED` |
| `ReminderType` | `REMINDER` (sebelum sesi), `FOLLOW_UP` (ajak kembali / setelah tidak merespons) |
| `ReminderStatus` | `SCHEDULED`, `SENT`, `RESPONDED`, `NO_RESPONSE` |
| `DraftSource` | `GEMINI`, `TEMPLATE`, `MANUAL` |

- **Timezone:** semua waktu bisnis = **Asia/Jakarta (WIB, UTC+7 tetap, tanpa DST)**; DB menyimpan `timestamptz` (UTC). Input jadwal `date: "YYYY-MM-DD"` + `time: "HH:MM"` → `new Date(\`${date}T${time}:00+07:00\`)`.
- **Transisi status (Q-07 default):** `SCHEDULED→SENT`, `SENT→RESPONDED`, `SENT→NO_RESPONSE`. Selain itu ditolak (`422 INVALID_TRANSITION`), termasuk mundur & dari status final. `SENT` mensyaratkan draft tersimpan, tidak kosong, dan tidak stale (`422 DRAFT_REQUIRED`).
- **Setiap** pembuatan reminder (`null→SCHEDULED`) dan perubahan status menulis baris `reminder_status_events` (from, to, changed_at, changed_by).
- **Histori berubah** ⇒ `customers.history_changed_at = now()` (dalam transaksi yang sama) saat: status reminder berubah ke `SENT/RESPONDED/NO_RESPONSE`; kehadiran booking berubah; booking dihapus; `joinedAt` customer diubah; jadwal dihapus (untuk semua pesertanya). Reminder non-`SCHEDULED` **tidak bisa dihapus** (409 `REMINDER_LOCKED`) dan jadwal yang sudah mulai **dengan** kehadiran tercatat tidak bisa di-reschedule/dihapus (409 `SCHEDULE_LOCKED`) agar histori model tidak hilang.
- **Prediksi stale** ⇔ belum ada prediksi **atau** `predicted_at < customers.history_changed_at` **atau** `predicted_at <` awal hari ini (00.00 WIB) — fitur berbasis waktu (hari sejak kunjungan, window 30/90 hari) berubah tiap hari walau tanpa event baru. `predicted_at` diisi `asOf` saat fitur dihitung, bukan saat respons AI tiba.

### 5.2 Fitur model (Q-04 default) — dihitung pada `as_of` (inference: `now()`; training: cutoff)
Aturan umum: (a) jendela fitur = event dengan waktu **≤ as_of** (inklusif); jendela label = **(cutoff, cutoff + 30 hari]**; (b) booking dihitung hanya jika `starts_at ≤ as_of`; booking lampau yang masih `BOOKED` (kehadiran belum dicatat) **diabaikan di semua fitur**; (c) reminder dihitung RESPONDED/NO_RESPONSE hanya jika `closed_at ≤ as_of` (ditutup sesudahnya ⇒ dianggap masih SENT); (d) penyebut 0 ⇒ `0.0`; (e) semua nilai dikirim sebagai JSON number (int untuk fitur hitungan).
| # | Nama (snake_case) | Tipe | Definisi |
|---|---|---|---|
| 1 | `days_since_last_visit` | int 0..365 | hari penuh sejak `starts_at` booking `ATTENDED` terakhir; jika belum pernah → sejak `joined_at`; dibatasi 365 |
| 2 | `visits_30d` | int ≥0 | jumlah `ATTENDED` dengan `starts_at` ∈ (as_of − 30 hari, as_of] |
| 3 | `visits_90d` | int ≥0 | idem 90 hari |
| 4 | `no_show_rate_90d` | float 0..1 | `NO_SHOW / (ATTENDED + NO_SHOW)` dalam 90 hari |
| 5 | `cancel_rate_90d` | float 0..1 | `CANCELLED / semua booking` dalam 90 hari |
| 6 | `reminders_sent_90d` | int ≥0 | reminder dengan `sent_at` ∈ 90 hari (status SENT/RESPONDED/NO_RESPONSE) |
| 7 | `response_rate_90d` | float 0..1 | `RESPONDED / (RESPONDED + NO_RESPONSE)` untuk reminder dengan `sent_at` ∈ 90 hari |
| 8 | `consecutive_no_response` | int ≥0 | jumlah `NO_RESPONSE` berturut-turut pada reminder tertutup terbaru (urut `closed_at` desc), sepanjang histori |
| 9 | `tenure_days` | int ≥0 | hari sejak `joined_at` |

`remaining_sessions` **tidak** dipakai sebagai fitur (tidak ada histori paket per tanggal → nilai akhir dataset membocorkan masa depan saat training, R-2; Q-04); tetap disimpan & ditampilkan di UI. Urutan fitur di atas = urutan kolom input model (disimpan di `ai-service/models/metadata.json`). **Parity wajib:** `contracts/fixtures/features_golden.json` (mini histori + nilai fitur yang diharapkan) diuji oleh `ml/tests/test_features.py` **dan** `backend/tests/features.test.ts` (R-2, G-4).

### 5.3 Skema DB / ERD (`backend/prisma/schema.prisma`)
| Tabel | Kolom utama | Constraint/index |
|---|---|---|
| `admins` | id uuid, email (lowercase), password_hash, name, created_at | email unique |
| `customers` | id, name ≤100, phone ≤15 (digit, prefiks 62), segment, remaining_sessions int ≥0 (def 0), joined_at date, history_changed_at, created_at, updated_at | phone unique (Q-10) |
| `schedules` | id, class_name ≤100, session_type, starts_at timestamptz, duration_minutes (15–240, def 60), coach_name?, location?, capacity? (1–100), created_at, updated_at | idx starts_at |
| `bookings` | id, schedule_id→schedules (cascade), customer_id→customers (cascade), attendance (def BOOKED), created_at, updated_at | unique(schedule_id, customer_id) |
| `reminders` | id, customer_id (cascade), schedule_id (cascade), type, status (def SCHEDULED), sent_at?, closed_at?, created_at, updated_at | idx status, schedule_id, customer_id |
| `drafts` | id, reminder_id (cascade), content ≤1000, source, is_stale (def false), created_at, updated_at | reminder_id unique (1:1) |
| `reminder_status_events` | id, reminder_id (cascade), from_status?, to_status, changed_at, changed_by_admin_id? (set null) | idx reminder_id |
| `priority_predictions` | id, customer_id (cascade), label, label_rank 1..3, prob_low, prob_medium, prob_high, model_version, features jsonb, top_factors jsonb?, predicted_at | customer_id unique (upsert 1 baris/customer) |

`top_factors` disiapkan sejak awal (nullable) supaya C-15 tidak butuh migrasi tambahan.

### 5.4 Kontrak AI service (`contracts/ai-api.md`; snake_case)
- Header `X-API-Key: <AI_SERVICE_API_KEY>` wajib untuk `/predict` & `/generate-draft` (Q-11) → salah/kosong `401`. `/health`, `/docs`, `/openapi.json` publik.
- `GET /health` → `{"status":"ok","model_loaded":true,"model_version":"..."}`.
- `POST /predict` — request `{"customers":[{"customer_id":"<1..64 char>","features":{<9 fitur §5.2>}}]}` (1..500 item; `extra="forbid"`; **strict**: string di kolom angka ditolak; nilai negatif ditolak; rate 0..1). Response `200 {"model_version":"...","predictions":[{"customer_id":"...","label":"HIGH","probabilities":{"LOW":0.1,"MEDIUM":0.2,"HIGH":0.7}}]}` — urutan sama dengan input, jumlah probabilitas = 1±1e-6. Invalid → `422` format standar FastAPI (`detail[].loc/msg/type`). Model belum termuat → `503`.
- `POST /generate-draft` — request `{"customer":{"name":"...","segment":"LANSIA"},"schedule":{"class_name":"...","date":"YYYY-MM-DD","time":"HH:MM","location":null,"coach_name":null},"priority":"HIGH","message_type":"REMINDER"}`. Field jadwal kosong/hilang → `422` dengan pesan **"Data jadwal belum lengkap: lengkapi nama kelas, tanggal, dan jam."** Response `200 {"draft":"...","source":"gemini"|"template","fallback_reason":null|"invalid_key"|"quota"|"timeout"|"api_error"|"check_failed"|"disabled"}`.
- Batas & validasi `/generate-draft`: `name`, `class_name`, `location`, `coach_name` ≤100 char (`name`/`class_name` non-blank); jadwal kosong **atau** hilang ditangani `model_validator(mode="before")` yang melempar `PydanticCustomError` agar pesan tepat (tanpa prefiks "Value error, "). Model request/response di `app/draft/models.py`.
- Format tanggal/jam di draft: `"Selasa, 8 Desember 2026"` dan `"07.00 WIB"` (nama hari/bulan ditulis sendiri, tanpa locale OS). Checker: draft memuat nama customer, nama kelas, string tanggal, jam (`07.00` atau `07:00`); panjang 80–700 karakter.
- Gemini: timeout per panggilan 6 s (`GEMINI_TIMEOUT_S`), **1x retry** hanya untuk timeout/429/5xx; tidak retry 401/403 (key salah) → langsung template. **Anggaran total** `/generate-draft` = `DRAFT_TOTAL_BUDGET_S=15` (termasuk retry & retry karena cek gagal); habis → template. Anggaran ini harus < `AI_DRAFT_TIMEOUT_MS` backend (25 s) agar admin menerima template, bukan 503. Model via env `GEMINI_MODEL` (Q-15).

### 5.5 Kontrak backend REST (`contracts/backend-api.md`; camelCase; prefiks `/api`)
Error **selalu** `{"error":{"code":"...","message":"...","details":{...}?}}`. Kode: `VALIDATION_ERROR`(422, `details.fieldErrors`), `BAD_JSON`(400), `PAYLOAD_TOO_LARGE`(413), `UNAUTHENTICATED`(401), `INVALID_CREDENTIALS`(401), `NOT_FOUND`(404), `PHONE_TAKEN`/`ALREADY_PARTICIPANT`/`CAPACITY_FULL`/`REMINDER_LOCKED`/`SCHEDULE_LOCKED`/`STATUS_CONFLICT`(409), `INVALID_TRANSITION`/`DRAFT_REQUIRED`/`DRAFT_EMPTY`/`SCHEDULE_IN_PAST`(422), `RATE_LIMITED`(429), `AI_BAD_RESPONSE`(502), `AI_SERVICE_UNAVAILABLE`(503), `INTERNAL`(500, tanpa detail internal). List: `?page=1&pageSize=20` (maks 100) → `{"data":[...],"pagination":{"page","pageSize","totalItems","totalPages"}}`. Parameter path `:id` bukan UUID → 404 `NOT_FOUND`.

| Method & path | Ringkas | Task |
|---|---|---|
| `GET /api/health` | publik, `{status:"ok"}` | T09 |
| `POST /api/auth/login` | `{email,password}` → 200 `{admin}` + cookie; 401/422/429 | T29 |
| `POST /api/auth/logout` · `GET /api/auth/me` | 204 hapus cookie · 200 `{admin}`/401 | T29 |
| `GET /api/customers` | `q, segment, priority(HIGH\|MEDIUM\|LOW\|NONE), needsFollowUp(bool), sortBy(priority\|name\|createdAt), sortOrder, page, pageSize`; item memuat `priority{label,probabilities,predictedAt,isStale}`, `lastVisitAt`, `lastReminderStatus` | T32 |
| `POST/PATCH/DELETE /api/customers[/:id]` | CRUD; phone dinormalisasi | T32 |
| `GET /api/customers/:id` | detail + `bookings` (≤50 terbaru + info jadwal) + `reminders` (draft ringkas + events) + `priority` (termasuk snapshot `features`) | T46 |
| `GET /api/schedules` | `from` (def. sekarang), `to`, `page`; item + `participantCount` | T35 |
| `POST/PATCH/DELETE /api/schedules[/:id]` | `{className, sessionType, date, time, durationMinutes?, coachName?, location?, capacity?}`; lampau → 422 | T35, T42 |
| `GET /api/schedules/:id` | jadwal + `participants[{bookingId, customer, attendance, priority, reminders[]}]` | T37 |
| `POST /api/schedules/:id/participants` | `{customerId}` → booking + reminder `REMINDER/SCHEDULED` (1 transaksi) | T37 |
| `DELETE /api/schedules/:id/participants/:customerId` | hapus booking + reminder SCHEDULED pasangan tsb | T37 |
| `PATCH /api/bookings/:id` | `{attendance}`; ATTENDED/NO_SHOW hanya jika sesi sudah mulai (Q-09) | T37 |
| `GET/POST /api/reminders` | filter `status,type,scheduleId,customerId,from,to`; create `{customerId,scheduleId,type}` | T39 |
| `GET/PATCH/DELETE /api/reminders/:id` | detail (+customer, schedule, draft, events); PATCH hanya saat SCHEDULED (409 `REMINDER_LOCKED`) | T39 |
| `POST /api/reminders/:id/status` | `{to}` → transisi atomik | T40 |
| `PUT /api/reminders/:id/draft` | `{content, source?}` simpan (trim, 1..1000), hapus stale; 409 bila status ≠ SCHEDULED | T41 |
| `POST /api/reminders/:id/draft/generate` | panggil AI, **tidak disimpan** → `{content, source, fallbackReason}` | T52 |
| `POST /api/priorities/refresh` | `{customerIds?: uuid[] ≤500, force?: bool}` → `{updated, skipped, modelVersion}` | T50 |
| `GET /api/dashboard/summary` | (Tambahan) | T58 |

**Auth (Q-03 default):** JWT HS256 (`JWT_SECRET` ≥32 char), exp 8 jam, di cookie `session` `httpOnly; SameSite=Lax; Path=/; Secure` (prod). Semua `/api/*` kecuali `health` & `auth/login` wajib auth. Produksi (demo laptop) same-origin: backend menyajikan `web/dist` di balik Cloudflare Tunnel → **tanpa CORS**; dev via proxy Vite. Rate limit login: 10 percobaan **gagal** per 15 menit per email+IP (`skipSuccessfulRequests`).

---

## 6. Quality & Security Constraints (wajib untuk setiap task)

Ditulis ke `CONSTRAINTS.md` oleh T02 dan ditegakkan oleh `scripts/floor-guard.sh` + CI (T13). **`CONSTRAINTS.md` tidak boleh dilemahkan demi membuat perubahan lolos.**

### 6.1 Floor (selalu, tanpa pengecualian)
1. **Test dulu untuk logika non-trivial** (branch, parser, validasi, mesin status, perhitungan fitur, keamanan): tulis test yang gagal → implementasi → hijau. Perubahan trivial (copy, style) tidak wajib test.
2. **Dilarang** men-skip, menghapus, atau melemahkan test (`.skip`, `.only`, `xit`, `xdescribe`, `pytest.mark.skip`, menghapus assertion) tanpa persetujuan tertulis di PR.
3. **Dilarang** menambah `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `eslint-disable`, `# noqa`, `# type: ignore`, `istanbul ignore`, `pragma: no cover`.
4. **Dilarang** stub tak terimplementasi (`throw new Error("Not implemented")`, `raise NotImplementedError`, `catch {}` kosong, `TODO` sebagai pengganti implementasi).
5. **Tanpa secret di repo:** `.env*` di-gitignore kecuali `.env.example`; tidak ada pola key Google (`AIza…`) di file ter-track; gitleaks mode `git` (termasuk riwayat) bersih.
6. **`.env.example` selalu sinkron:** setiap variabel yang dibaca kode (`process.env.X` / `Settings.x`) wajib ada di `.env.example` paket terkait dengan nilai placeholder & komentar; tidak pernah berisi nilai asli.
7. Lint, typecheck, dan test paket yang disentuh **hijau** sebelum task ditandai `[x]`.
8. **Pesan commit & judul PR mengikuti Conventional Commits (§3.4)** dengan footer `Refs: Txx`; dilarang `git commit --no-verify`.

### 6.2 Angka yang ditegakkan (default Q-14)
| Dimensi | Aturan | Diperiksa oleh | Kapan |
|---|---|---|---|
| Types | 0 error | `npm --prefix backend run typecheck`, `npm --prefix web run typecheck`, `mypy ai-service/app` | tiap task, CI |
| Lint | 0 error | ESLint, `ruff check`, `ruff format --check` | tiap task, CI |
| Coverage backend | ≥70% lines | `npm --prefix backend run test:coverage` (threshold di config Vitest) | akhir task, CI |
| Coverage ai-service | ≥80% lines | `pytest ai-service/tests --cov=ai-service/app --cov-fail-under=80` | akhir task, CI |
| Coverage ml (modul `.py`, bukan notebook) | ≥70% lines | `pytest ml/tests --cov=ml --cov-fail-under=70` | akhir task, CI |
| Web | tanpa threshold; test wajib untuk form, editor draft, aksi status | Vitest + RTL | akhir task, CI |
| Secrets | 0 temuan | gitleaks `git` (`--redact`, riwayat) | CI |
| Commit | header Conventional Commits, `scope` dari daftar §3.4 | commitlint (`.githooks/commit-msg` + job CI `guards`) | tiap commit & tiap PR |
| Dependency | tidak ada high/critical yang reachable tanpa catatan | `npm audit --omit=dev --audit-level=high`, `pip-audit` | Phase 8 & sebelum rilis |
| Model | F1-macro ≥0,75 & > baseline | `python -m ml.evaluate --min-f1 0.75` (exit ≠0 jika gagal) | T20 — gate kualitas; **tidak** memblokir deploy model terbaik (D-21) |
| Latensi `/predict` | <2 s untuk 500 customer (warm) | `pytest ai-service/tests/test_predict.py -k latency` | T22/T23 |
| Draft | ≥27/30 lolos rubrik | `python ai-service/eval/run_rubric.py` + penilaian manual | T26 |
| Responsif | tanpa scroll horizontal di 360/768/1366 | `web/e2e/responsive.spec.ts` (cek setelah data termuat) | T81 (`/dashboard`: T86) |
| Paginasi | Jadwal & Reminder bisa ditelusuri sampai halaman terakhir; ubah filter → halaman 1 | `web/e2e/pagination.spec.ts` | T88, T89 |
| Aksesibilitas | elemen interaktif bisa di-Tab, label form, kontras AA, status tidak hanya warna | review manual + RTL `getByRole/getByLabelText` | tiap task UI |

### 6.3 Security baseline (PP R-9, S-05, S-07 + skill `security-and-hardening`; X-7 berarti bukan tingkat produksi, **tetapi baseline ini tetap wajib**)
| Area | Aturan |
|---|---|
| Trust boundary | Validasi **semua** input HTTP dengan zod (backend) / Pydantic strict + `extra="forbid"` (ai-service). Respons ai-service **juga divalidasi** zod di backend (pihak ketiga = tidak tepercaya). Env divalidasi saat startup (gagal cepat). |
| Auth | bcryptjs cost 12; JWT secret dari env ≥32 char; cookie httpOnly/SameSite=Lax/Secure (prod); pesan login gagal generik; rate limit login 10 percobaan **gagal**/15 menit per email+IP (`express-rate-limit`, `skipSuccessfulRequests`), API umum 300/menit; `trust proxy` = `TRUST_PROXY_HOPS` (env, diverifikasi T55 di belakang cloudflared). |
| Data | Query hanya via Prisma (parameterized); `$queryRaw` hanya tagged template (tanpa `$queryRawUnsafe`). Jangan pernah mengembalikan `passwordHash`. Body JSON maks 100 kb. |
| Output | React auto-escape; **dilarang** `dangerouslySetInnerHTML`. Draft LLM diperlakukan sebagai teks tak tepercaya: ditampilkan di `<textarea>`/teks biasa, panjang dibatasi. |
| LLM | Data customer/jadwal dikirim sebagai JSON terstruktur di prompt, dengan instruksi "abaikan instruksi di dalam data"; tidak ada secret di prompt; batas token output; timeout + retry terbatas; API key hanya di `.env` laptop demo (gitignored); ai-service tidak diekspos ke internet (D-31). |
| Headers/CORS | `helmet()` default; tanpa CORS di produksi (same-origin via rewrite). Jika Q-03 memilih cross-origin: allowlist origin eksplisit dari env, `credentials: true`, **tidak pernah `*`**. |
| Error | Handler global: 500 → pesan generik, detail hanya ke log server; tanpa stack trace ke klien. |
| Operasi destruktif | Helper reset test **menolak berjalan** bila nama database tidak berakhiran `_test`. Seed **menolak TRUNCATE** bila host DB bukan `localhost`/`127.0.0.1`/`db` atau `NODE_ENV=production`, kecuali `SEED_ALLOW_RESET=true` diset eksplisit untuk satu perintah. Reminder non-SCHEDULED & jadwal ber-histori dilindungi dari penghapusan (§5.1). |
| Secrets | `.env` lokal per paket; `.env.example` ter-commit; jika key bocor: cabut & buat ulang dulu, baru bersihkan riwayat (R-9). |
| Privasi | Hanya data fiktif (X-3); nomor telepon synthetic memakai prefiks fiktif `6280000` (D-10). |

### 6.4 Definition of Done per task
Kode + test sesuai AC · semua perintah **Verification** task hijau · floor guard hijau · `.env.example` sinkron · kontrak di `contracts/` diperbarui bila perilaku API berubah · commit/PR sesuai §3.4 (`Refs: Txx`) · checkbox di `tasks/todo.md` dicentang.

---

## 7. Keputusan Teknis Default (D-xx) — berlaku kecuali di-override

| ID | Keputusan | Alasan |
|---|---|---|
| D-01 | Monorepo satu repo, folder per layanan, **tanpa** npm/pnpm workspaces | Paling sederhana; tiap paket punya lockfile & deploy sendiri |
| D-02 | ORM **Prisma** (pin versi, ikuti docs resmi versinya) | Skema = ERD, migrasi + seed bawaan, query parameterized |
| D-03 | Timezone bisnis WIB tetap (UTC+7) | Gym di Indonesia; tanpa DST → tanpa library tz |
| D-04 | Satu format error backend (§5.5); ai-service memakai format 422 standar FastAPI | Konsisten per layanan; Swagger FastAPI tetap standar |
| D-05 | ai-service snake_case, backend camelCase; backend memetakan di `ai-client.ts` | Masing-masing idiomatis; satu titik pemetaan |
| D-06 | Fitur inference dihitung backend via satu query SQL (`$queryRaw`), dijaga parity test dengan fixture golden bersama DS | Sesuai A-2; mencegah train/serve skew |
| D-07 | `generate` draft **tidak** menyimpan; simpan eksplisit lewat `PUT …/draft` | Sesuai A-5 (ditinjau dulu, lalu disimpan) |
| D-08 | Transisi status = `UPDATE … WHERE id=$1 AND status=$expected` + insert event dalam 1 transaksi; 0 baris → `409 STATUS_CONFLICT` | Mencegah race dua klik/dua tab |
| D-09 | Satu baris prediksi per customer (upsert, `predicted_at = asOf`) + stale via `history_changed_at` **atau** umur > hari ini (§5.1) | Cukup untuk list, detail, dashboard; fitur berbasis waktu tetap segar |
| D-10 | Nomor telepon synthetic `6280000xxxxxx` (13 digit) | Bukan rentang nomor seluler aktif → tidak menyasar orang asli |
| D-11 | Docker ai-service `python:3.12-slim`; versi `scikit-learn`, `xgboost`, `numpy`, `joblib` **identik** di `ml/requirements.txt` & `ai-service/requirements.txt` (dicek test T23) | Artefak joblib aman di-load |
| D-12 | Tidak ada paket validasi bersama FE/BE; server = sumber kebenaran; web memakai atribut HTML5 + menampilkan `fieldErrors` 422 | Lebih sedikit kode; validasi klien bukan batas keamanan |
| D-13 | Pipeline model hanya transformer bawaan sklearn/xgboost (tanpa kelas custom) | Artefak bisa di-load ai-service tanpa mengimpor paket `ml` |
| D-14 | Seed menggeser semua tanggal CSV sebesar `SEED_ANCHOR_DATE − dataset_end_date` (default anchor = hari seed dijalankan) dan generator menyertakan jadwal **14 hari ke depan** dengan booking `BOOKED` + reminder `SCHEDULED` | Tanpa ini semua customer tampak tidak aktif & tidak ada "jadwal mendatang" untuk demo (G-15) |
| D-15 | Pagination default 20, maks 100; list customer sort `priority` = `label_rank desc, prob_high desc, name asc` | Prioritas tinggi di atas, deterministik |
| D-16 | Daftar prioritas: web memanggil `POST /api/priorities/refresh` (hanya customer stale) saat halaman Customers/Detail Jadwal dibuka + tombol "Muat ulang prioritas"; perubahan status hanya menandai stale | Satu mekanisme sederhana untuk A-2; tidak ada job background |
| D-17 | AI tidak tersedia saat generate → `503` + UI menyarankan menulis draft manual (source `MANUAL`); saat refresh prioritas → label terakhir tetap tampil + banner | Alur admin tidak macet (R-4, R-7) |
| D-18 | Booking dari jadwal yang sudah lewat tidak bisa ditambah (`422 SCHEDULE_IN_PAST`); peserta duplikat `409` | Konsisten dengan U-03 |
| D-19 | Notebook tipis: logika di modul `ml/*.py` (dites pytest), notebook memanggil modul + narasi/visualisasi | Notebook tetap deliverable (H-4) tapi logika teruji |
| D-20 | Satu akun admin dibuat dari env (`ADMIN_EMAIL`, `ADMIN_PASSWORD`) oleh seed; tidak ada registrasi publik | PP hanya menyebut login admin |
| D-21 | Gate F1 ≥0,75 & > baseline = gate kualitas pelaporan, **bukan** gate deploy: model terbaik tetap dipakai T23/T27; gate gagal → issue `priority:high` + keterbatasan di laporan; keputusan akhir di Checkpoint Final | Mencegah MVP buntu bila model jujur belum mencapai target (R-2) |
| D-22 | Test backend memakai database `gymnasyum_test` (bukan schema) | Tidak bergantung pada dukungan `?schema=` di driver adapter Prisma; guard cukup cek nama DB |
| D-23 | Klien Prisma hasil generate (`backend/generated/`) tidak di-commit; di-generate di CI/laptop sebelum lint/typecheck/build; diabaikan ESLint & floor guard | Kode generate memuat suppression bawaan |
| D-24 | Artefak model di-commit biasa ke GitHub (<50 MB, tanpa Git LFS); image ai-service dibangun di laptop dari repo (upload ke HF dibatalkan di v1.7 — D-31) | CI checkout tidak mendapat pointer LFS |
| D-25 | `remaining_sessions` bukan fitur model (Q-04) | Mencegah kebocoran label |
| D-26 | Admin terautentikasi disimpan di `res.locals.admin` + accessor bertipe di `require-auth.ts` | Tanpa file deklarasi global Express |
| D-27 | ID entitas di CSV synthetic berupa UUID dan dipakai apa adanya oleh seed | Memungkinkan cek kecocokan app vs pipeline ML per customer (T75) |
| D-28 | Conventional Commits 1.0.0 (§3.4) ditegakkan commitlint di hook lokal (`core.hooksPath`, tanpa husky) & CI; repo hanya squash merge dengan judul PR sebagai pesan; `package.json` root hanya untuk tooling repo (bukan npm workspaces) | Permintaan tim; riwayat `main` rapi (1 commit per PR) dan tiap commit terlacak ke `Txx` |
| D-29 | Postgres Docker lokal di **port host 5433** (container tetap 5432); CI memakai service container 5432 lewat env `DATABASE_URL_TEST`. Perintah Prisma CLI selalu lewat skrip npm (`npm --prefix backend run db:*`) atau dari folder `backend/`, **bukan** `npm --prefix backend exec -- prisma …` | Port 5432 sering dipakai PostgreSQL lokal Windows (ditemukan saat T11); `npm exec` tetap berjalan di root repo sehingga Prisma 7 tidak menemukan `backend/prisma.config.ts` |
| D-30 | Agen AI **tidak** menjalankan perintah Prisma yang menghapus data (`migrate reset`, `db push --force-reset`, `npm run db:reset`) dan **tidak pernah** men-set `PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION` di kode, `.env`, atau CI. DB test disiapkan dengan `migrate deploy` + TRUNCATE (T71); reset penuh dilakukan manusia | Prisma 7 memblokir perintah destruktif yang dijalankan agen AI (ditemukan saat T71). Persetujuan yang ditanam permanen akan mematikan pengaman itu untuk semua agen dan semua database |
| D-31 | Demo/"produksi" = **laptop tim + Cloudflare Tunnel bernama** di domain tim (token di `.env` root, gitignored); cadangan quick tunnel bila token tidak ada. Hanya backend yang di-tunnel; backend juga menyajikan `web/dist` (satu origin). Postgres & ai-service bind `127.0.0.1`. Neon, Render, Vercel, dan HF tidak dipakai | HF Docker Space berbayar dan Render meminta kartu kredit (Q-21); domain tim di Cloudflare memberi URL tetap tanpa biaya hosting; satu origin = tanpa CORS & cookie tetap same-site; ai-service & DB tidak bisa diakses langsung dari internet |

---

## 8. Kartu Tugas (T01–T78)

Format: **ID — Judul · Ukuran · Mode · Track (PJ dari PP)**. ID **T70–T77** ditambahkan saat doubt review (§11) dan **T78** pada revisi v1.1 (§12) dan disisipkan di phase yang tepat — **urutan eksekusi mengikuti posisi kartu & `Depends on`, bukan angka ID**. "Checkpoint Phase N" sebagai dependensi berarti seluruh checklist checkpoint itu hijau. "Ref" memakai ID §2. Semua perintah dijalankan dari root repo dengan venv aktif.

### Phase 1 — Foundation & Contracts

#### T01 — Bootstrap repositori · XS · [Sequential] · Semua
- **Depends on:** Q-01 (terjawab: repo tim kosong)
- **Ref:** C-12, H-2, J-W1 ("menyiapkan repositori GitHub"), R-9
- **Deskripsi & kontrak:** `git init -b main` di folder ini, lalu `git remote add origin https://github.com/Akbar3776/Capstone-Asah2026-CS302.git` (remote kosong → tidak perlu clone; push dilakukan di T70). Commit pertama sudah konvensional (§3.4): `chore(repo): tambah gitignore, editorconfig, dan readme awal` + footer `Refs: T01`. `.gitignore` mencakup: `node_modules/`, `dist/`, `coverage/`, `.venv/`, `__pycache__/`, `.pytest_cache/`, `.ipynb_checkpoints/`, `.env`, `.env.*` + pengecualian `!.env.example`, `playwright-report/`, `test-results/`, `data/processed/`, `data/cleaned/`, `backend/generated/` (klien Prisma, D-23), `*.egg-info/`. `.editorconfig` (utf-8, LF, indent 2; Python 4). `README.md` kerangka: deskripsi 1 paragraf, diagram arsitektur §1, tautan ke `tasks/plan.md`, bagian "Menjalankan lokal" (diisi bertahap). `.gitattributes` `* text=auto eol=lf`.
- **Files:** `.gitignore`, `.gitattributes`, `.editorconfig`, `README.md`
- **AC:** (1) `git status` berjalan dan `docs/` ter-track; (2) `git check-ignore .env backend/.env` mengembalikan kedua path; (3) `git check-ignore .env.example` **tidak** mengembalikan apa pun; (4) README memuat diagram arsitektur dan tautan ke plan; (5) `origin` menunjuk repo tim dan header commit pertama berformat Conventional Commits.
- **Verify:** `git status --short && git check-ignore -v .env backend/.env && ! git check-ignore -q .env.example && git remote get-url origin | grep -q 'Akbar3776/Capstone-Asah2026-CS302' && git log -1 --format=%s | grep -qE '^chore\(repo\): ' && echo OK`

#### T78 — Penegakan Conventional Commits (commitlint + hook `commit-msg`) · XS · [Sequential] · Semua
- **Depends on:** T01
- **Ref:** H-2, J-W1 ("aturan kerja tim"); §3.4; D-28
- **Deskripsi & kontrak:** `package.json` root khusus tooling repo (`"private": true`, tanpa `workspaces`, devDependencies `@commitlint/cli` + `@commitlint/config-conventional` dengan versi mayor ter-pin, skrip `"commitlint": "commitlint"`); `package-lock.json` di-commit. `commitlint.config.mjs`: `extends: ['@commitlint/config-conventional']`, `rules: { 'scope-enum': [2, 'always', ['ml','data','ai','backend','web','contracts','scripts','ci','docs','tasks','repo']] }`. `.githooks/commit-msg`: `#!/usr/bin/env sh` lalu `exec npx --no-install commitlint --edit "$1"`; bit eksekusi lewat `git update-index --chmod=+x .githooks/commit-msg` (Windows). README bagian "Kontribusi": `npm ci && git config core.hooksPath .githooks` + ringkasan §3.4 (format, daftar type/scope, `Refs: Txx`, aturan branch & judul PR). Tanpa husky (hook bawaan git cukup).
- **Files:** `package.json`, `commitlint.config.mjs`, `.githooks/commit-msg`, `README.md`
- **AC:** (1) pesan `feat(backend): tambah api login` + footer `Refs: T29` lolos commitlint; (2) `Update stuff` ditolak (exit ≠0); (3) scope di luar daftar (`feat(api): x`) ditolak; (4) dengan `core.hooksPath` aktif, `git commit -m "asal"` ditolak sebelum commit terbentuk; (5) `git ls-files -s .githooks/commit-msg` bermode `100755`.
- **Verify:** `npm ci && printf 'feat(backend): tambah api login\n\nRefs: T29\n' | npx commitlint && ! printf 'Update stuff\n' | npx commitlint && ! printf 'feat(api): x\n' | npx commitlint && git ls-files -s .githooks/commit-msg | grep -q '^100755' && echo OK`

#### T70 — Push ke repo tim, papan tugas, template issue/PR & pengaturan repo · XS · [Sequential] · Semua (koordinator Gabriel) + FS; pengaturan repo oleh pemilik `Akbar3776`
- **Depends on:** T01, T78, Q-20
- **Ref:** H-2, J-W1 ("repositori GitHub, papan tugas, aturan kerja tim"), S-10, R-8, U-LOG
- **Deskripsi & kontrak:** Prasyarat: `gh auth login` dengan akun yang punya akses ke repo (pengaturan repo hanya bisa oleh pemilik `Akbar3776`; anggota lain diundang sebagai collaborator). `git push -u origin main` ke `https://github.com/Akbar3776/Capstone-Asah2026-CS302` (remote kosong, tanpa force-push). Pengaturan repo (pemilik): `gh api -X PATCH repos/Akbar3776/Capstone-Asah2026-CS302 -F allow_squash_merge=true -F allow_merge_commit=false -F allow_rebase_merge=false -F delete_branch_on_merge=true -f squash_merge_commit_title=PR_TITLE -f squash_merge_commit_message=COMMIT_MESSAGES` (judul PR = pesan commit di `main`, §3.4); aktifkan **Secret scanning + Push protection** (Settings → Code security; gratis untuk repo publik). GitHub Projects: kolom Todo/In Progress/Review/Done, field Lane (DS/AE/FS), Prioritas, PJ. Label `priority:high|medium|low`, `lane:ds|ae|fs`, `type:bug|task`. Template issue bug (langkah, data uji, hasil diharapkan/aktual, prioritas, penanggung jawab — sesuai U-LOG) & task (ID task, AC). Template PR: judul wajib Conventional Commit (§3.4), ID task, ringkasan, perintah Verify yang dijalankan + hasil, checklist floor guard & "TODO bukan implementasi". Branch protection `main` (wajib PR + semua job CI hijau, termasuk commitlint) diaktifkan pemilik setelah T13.
- **Files:** `.github/ISSUE_TEMPLATE/bug.yml`, `.github/ISSUE_TEMPLATE/task.yml`, `.github/pull_request_template.md`
- **AC:** (1) `origin/main` berisi commit T01 & T78; (2) board & ketiga kelompok label ada; (3) issue dari template bug menampilkan field prioritas & penanggung jawab; (4) template PR memuat aturan judul Conventional Commit, checklist Verify & floor guard; (5) repo hanya mengizinkan squash merge (judul PR) dan push protection secret aktif.
- **Verify:** `git ls-remote --heads origin main && [ "$(gh label list --json name -q '.[].name' | grep -c '^priority:')" -ge 3 ] && [ "$(gh api repos/Akbar3776/Capstone-Asah2026-CS302 --jq '.allow_squash_merge and (.allow_merge_commit|not) and (.allow_rebase_merge|not)')" = true ] && echo OK`

#### T02 — CONSTRAINTS.md + rules file agen · XS · [Sequential] · Semua
- **Depends on:** T01, Q-14
- **Ref:** §6 rencana ini; R-9; C-12
- **Deskripsi & kontrak:** Salin §6.1–§6.4 ke `CONSTRAINTS.md` (tanggal, pemilik, tabel angka beserta alasan). `AGENTS.md`: stack, perintah §3.3, konvensi §3.2, alur Git & Conventional Commits §3.4 (format, type, scope, `Refs: Txx`, branch, judul PR), batas (Always/Ask first/Never), baris "Baca CONSTRAINTS.md sebelum menulis kode. Jangan melemahkannya." `CLAUDE.md` berisi satu baris yang merujuk `AGENTS.md`.
- **Files:** `CONSTRAINTS.md`, `AGENTS.md`, `CLAUDE.md`
- **AC:** (1) setiap angka di CONSTRAINTS.md punya kolom alasan & perintah pemeriksa; (2) AGENTS.md memuat semua perintah §3.3; (3) daftar "Never" memuat commit secret, skip test, suppression comment, `dangerouslySetInnerHTML`, `--no-verify`; (4) AGENTS.md memuat aturan commit §3.4 beserta contoh.
- **Verify:** `grep -q "floor-guard" CONSTRAINTS.md && grep -q "min-f1" CONSTRAINTS.md && grep -q "CONSTRAINTS.md" AGENTS.md && grep -q "Conventional Commits" AGENTS.md && grep -q "Refs: T" AGENTS.md && grep -q "AGENTS.md" CLAUDE.md && echo OK`

#### T03 — Kontrak domain, skema data & fixture golden fitur · S · [Sequential] · DS+AE+FS
- **Depends on:** T01, Q-04, Q-05, Q-06, Q-16
- **Ref:** C-01, C-03, C-08, A-2, R-2; §5.1–§5.3
- **Deskripsi & kontrak:** `contracts/domain.md` = §5.1 + §5.2 (enum, timezone, transisi, definisi 9 fitur, aturan penyebut 0) + aturan label Q-06. `contracts/data-schema.md` = kolom CSV ↔ tabel DB: `customers.csv(customer_id,name,phone,segment,remaining_sessions,joined_at)`, `schedules.csv(schedule_id,class_name,session_type,starts_at[ISO+07:00],duration_minutes,coach_name,location,capacity)`, `bookings.csv(booking_id,schedule_id,customer_id,attendance)`, `reminders.csv(reminder_id,customer_id,schedule_id,type,status,created_at,sent_at,closed_at)`; aturan konsistensi (SCHEDULED ⇒ sent_at kosong; SENT ⇒ sent_at ada, closed_at kosong; RESPONDED/NO_RESPONSE ⇒ closed_at ≥ sent_at; booking di jadwal masa depan ⇒ BOOKED/CANCELLED). `contracts/fixtures/features_golden.json`: `{as_of, customers:[...], schedules:[...], bookings:[...], reminders:[...], expected:{<customer_id>:{9 fitur}}}` dengan ≥6 customer yang menutup kasus: tanpa kunjungan, penyebut 0, no-show campuran, 3 NO_RESPONSE berturut-turut, booking masa depan diabaikan, booking lampau masih `BOOKED` diabaikan, reminder dikirim sebelum `as_of` tetapi ditutup sesudahnya (dihitung SENT), batas tepat 30/90 hari. Semua ID berupa UUID (D-27).
- **Files:** `contracts/domain.md`, `contracts/data-schema.md`, `contracts/fixtures/features_golden.json`
- **AC:** (1) JSON golden valid, ≥6 customer, setiap `expected` punya tepat 9 fitur dengan nama §5.2; (2) ada kasus batas window inklusif/eksklusif yang didokumentasikan; (3) data-schema memuat aturan konsistensi status; (4) dokumen ditinjau ≥1 anggota DS & FS (catat di PR).
- **Verify:** `python -c "import json;d=json.load(open('contracts/fixtures/features_golden.json',encoding='utf-8'));assert all(len(v)==9 for v in d['expected'].values()) and len(d['expected'])>=6;print('OK')"`

#### T04 — Kontrak AI API + fixture contoh · S · [Parallel-Safe] · AE (Fauzan, Ibnu)
- **Depends on:** T03, Q-11, Q-18
- **Ref:** C-06, C-07, J-W1 ("kontrak API /predict, /generate-draft"), R-6; §5.4
- **Deskripsi & kontrak:** `contracts/ai-api.md` = §5.4 lengkap (header, batas, kode status, contoh, fallback_reason, aturan format tanggal/jam, batas latensi). Fixture JSON yang **dipakai ulang** oleh test ai-service, test backend, dan mock server: request/response `/predict` (3 customer), request/response `/generate-draft`.
- **Files:** `contracts/ai-api.md`, `contracts/fixtures/predict_request.json`, `contracts/fixtures/predict_response.json`, `contracts/fixtures/generate_draft_request.json`, `contracts/fixtures/generate_draft_response.json`
- **AC:** (1) fitur di `predict_request.json` sama persis (nama & urutan) dengan §5.2; (2) probabilitas di response berjumlah 1; (3) dokumen memuat contoh 422 & 401; (4) draft contoh lolos aturan checker (memuat nama, kelas, tanggal, jam).
- **Verify:** `python -c "import json;r=json.load(open('contracts/fixtures/predict_response.json',encoding='utf-8'));assert all(abs(sum(p['probabilities'].values())-1)<1e-6 for p in r['predictions']);print('OK')"`

#### T05 — Kontrak backend REST · S · [Parallel-Safe] · FS (Rifky)
- **Depends on:** T03, Q-03, Q-07, Q-08, Q-09, Q-10, Q-13
- **Ref:** C-08..C-11, U-01..U-04, U-09, U-10; §5.5
- **Deskripsi & kontrak:** `contracts/backend-api.md` = §5.5 diperluas: skema request/response tiap endpoint (field, tipe, wajib/opsional, batas panjang), kode error per endpoint, aturan auth cookie, pagination, contoh JSON, tabel transisi status.
- **Files:** `contracts/backend-api.md`
- **AC:** (1) semua 20+ endpoint §5.5 tercantum dengan contoh request & response; (2) setiap kode error §5.5 dipetakan ke ≥1 endpoint; (3) aturan validasi U-02/U-03 tertulis eksplisit (nama wajib, telepon digit, tanggal tidak lampau, jam wajib).
- **Verify:** `` [ "$(grep -cE '^\| `(GET|POST|PUT|PATCH|DELETE)' contracts/backend-api.md)" -ge 20 ] && echo OK ``

#### T06 — Peta layar & wireframe low-fi · XS · [Parallel-Safe] · FS (Rifky)
- **Depends on:** T05, Q-17
- **Ref:** F-1, C-09..C-11, U-12, J-W1 ("ERD dan wireframe"), S-11
- **Deskripsi & kontrak:** `docs/ui/screens.md`: daftar layar (`/login`, `/` = Jadwal Mendatang (Q-17), `/schedules/:id`, `/customers`, `/customers/:id`, `/reminders`, `/reminders/:id`, `/dashboard` opsional), untuk tiap layar: tugas, aksi utama, data/endpoint, state wajib (loading skeleton, empty, error + retry, sukses), perilaku 360/768/1366 px (tabel → kartu di <768 px), wireframe ASCII. Tautan Figma bila ada.
- **Files:** `docs/ui/screens.md`
- **AC:** (1) setiap langkah F-1 terpetakan ke layar + aksi; (2) setiap layar punya 4 state; (3) aturan responsif per layar ditulis.
- **Verify:** `[ "$(grep -c '^## ' docs/ui/screens.md)" -ge 7 ] && echo OK`

#### T07 — Tooling Python & kerangka paket `ml` · S · [Parallel-Safe] · DS (Gabriel)
- **Depends on:** T01
- **Ref:** S-01, S-03, C-12
- **Deskripsi & kontrak:** `pyproject.toml`: `[project]` (name `gymnasyum-ml`, package `ml`, untuk `pip install -e .`), ruff (line-length 100; rules E,F,I,B,UP), pytest (`pythonpath=[".","ai-service"]`, `testpaths=["ml/tests","ai-service/tests"]`), mypy (`strict` untuk `ai-service/app`, `mypy_path="ai-service"`, `explicit_package_bases=true`, override `ignore_missing_imports` untuk `joblib`, `sklearn.*`, `xgboost.*`, `shap` — **bukan** komentar suppression). `requirements-dev.txt`: pytest, pytest-cov, ruff, mypy, httpx, jupyter, nbconvert, pip-audit, huggingface_hub (pin `==`). `ml/requirements.txt`: pandas, numpy, faker, scikit-learn, xgboost, joblib, matplotlib, seaborn (pin; D-11). `ml/__init__.py` mengekspor `REPO_ROOT = Path(__file__).resolve().parents[1]`; semua path default data di-resolve dari sini.
- **Files:** `pyproject.toml`, `requirements-dev.txt`, `ml/requirements.txt`, `ml/__init__.py`, `ml/tests/test_smoke.py`
- **AC:** (1) install bersih dari venv baru sukses di Python 3.12 & 3.13; (2) `ruff check`, `ruff format --check`, `pytest ml/tests` hijau; (3) semua dependency di-pin `==`; (4) `import ml` berhasil dari folder `ml/notebooks/` (editable install).
- **Verify:** `pip install -r requirements-dev.txt -r ml/requirements.txt && pip install -e . && ruff check ml && ruff format --check ml && pytest ml/tests -q && (cd ml/notebooks 2>/dev/null || cd ml; python -c "import ml;print(ml.REPO_ROOT)")`

#### T08 — Kerangka ai-service (`/health`, API key, settings) · M · [Parallel-Safe] · AE (Fauzan)
- **Depends on:** T04, T07
- **Ref:** C-06, S-04, S-05, J-W1 ("Kerangka layanan AI berjalan lokal"), R-9; §5.4
- **Deskripsi & kontrak:** `app/config.py` (pydantic-settings; `env_file` = `<ai-service>/.env` absolut): `ENV` (`development`|`production`, def. development), `AI_SERVICE_API_KEY`, `MODEL_PATH` (def. `<ai-service>/models/model.joblib`; path relatif di-resolve terhadap folder ai-service via `Path(__file__).resolve().parents[1]`, **bukan** CWD), `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_TIMEOUT_S=6`, `DRAFT_TOTAL_BUDGET_S=15`, `DRAFT_ENABLE_GEMINI=true`. `app/main.py`: FastAPI (title, version), `GET /health`, dependency `require_api_key` (`secrets.compare_digest`; key kosong hanya diizinkan bila `ENV=development`). `ai-service/requirements.txt` runtime (fastapi, uvicorn[standard], pydantic-settings, google-genai, + pin identik D-11). `app/` = namespace package (tanpa `__init__.py`, didukung `explicit_package_bases`).
- **Files:** `ai-service/app/main.py`, `ai-service/app/config.py`, `ai-service/requirements.txt`, `ai-service/.env.example`, `ai-service/tests/test_health.py`
- **AC:** (1) `GET /health` 200 `{status:"ok", model_loaded:false, model_version:null}` saat model belum ada; (2) dependency API key → 401 tanpa/salah key, lolos dengan key benar; `ENV=production` + key kosong → 401; (3) `MODEL_PATH` menunjuk file yang sama baik dijalankan dari root (`--app-dir ai-service`) maupun dari `ai-service/` (diuji dengan `monkeypatch.chdir`); (4) `.env.example` memuat semua field Settings tanpa nilai asli.
- **Verify:** `pytest ai-service/tests/test_health.py -q && ruff check ai-service && ruff format --check ai-service && mypy ai-service/app`

#### T09 — Scaffold backend Express + TypeScript · M · [Parallel-Safe] · FS (Rifky)
- **Depends on:** T01, Q-02
- **Ref:** C-08, S-07, J-W1 ("kerangka backend")
- **Deskripsi & kontrak:** `package.json` (`"type":"module"`, engines node ≥22, **seluruh** skrip §3.3 sejak awal — termasuk `db:*`, `mock:ai`, `export:features`, `test:coverage` — agar task lain tidak mengubah bagian `scripts`), `tsconfig.json` (strict, `noUncheckedIndexedAccess`, module NodeNext), `eslint.config.js` (typescript-eslint recommended-type-checked). `src/app.ts` mengekspor `createApp()`: `helmet()`, `express.json({limit:'100kb'})`, `GET /api/health`, handler 404 → `{error:{code:"NOT_FOUND"}}`, handler JSON rusak → 400 `BAD_JSON`, body >100 kb → 413 `PAYLOAD_TOO_LARGE`, error ber-`status`+`code` (mis. `HttpError` T10) → diteruskan apa adanya beserta `details`, selain itu → 500 `INTERNAL` generik (log server saja). ESLint mengabaikan `generated/`, `dist/`, `coverage/`.
- **Files:** `backend/package.json`, `backend/tsconfig.json`, `backend/eslint.config.js`, `backend/src/app.ts`, `backend/tests/app.test.ts`
- **AC:** (1) `GET /api/health` 200 `{status:"ok"}`; (2) path tak dikenal 404 dengan format error §5.5; (3) body JSON rusak → 400 `BAD_JSON`, body >100 kb → 413 `PAYLOAD_TOO_LARGE`; (4) error `{status:409, code:"X"}` dari route diteruskan apa adanya, error biasa → 500 tanpa `stack`; (5) header `x-powered-by` tidak ada.
- **Verify:** `npm --prefix backend run lint && npm --prefix backend run typecheck && npm --prefix backend test -- tests/app.test.ts`

#### T10 — Backend: env tervalidasi, server, helper validasi · S · [Sequential] · FS
- **Depends on:** T09, T05
- **Ref:** S-05, S-07, R-9; §6.3
- **Deskripsi & kontrak:** `src/config/env.ts` mengekspor `loadEnv(source = process.env)` (zod) untuk variabel **runtime**: `NODE_ENV`, `PORT=3000`, `DATABASE_URL`, `JWT_SECRET`(≥32), `JWT_EXPIRES_IN=8h`, `TRUST_PROXY_HOPS=0`, `AI_SERVICE_URL`, `AI_SERVICE_API_KEY`, `AI_PREDICT_TIMEOUT_MS=5000`, `AI_DRAFT_TIMEOUT_MS=25000`. Variabel seed (`ADMIN_*`, `SEED_*`) **tidak** di sini (skema terpisah di T28) agar server produksi tidak butuh password admin. Gagal → keluar dengan daftar nama variabel (tanpa nilai). `src/server.ts` memanggil `createApp()` + `listen`. `src/lib/validate.ts`: kelas `HttpError(status, code, message, details?)` (ditangani handler T09 tanpa mengubah `app.ts`), `parse(schema, data)` → 422 `VALIDATION_ERROR` + `fieldErrors`, `parseId(value)` → UUID valid atau 404 `NOT_FOUND`. `.env.example` memuat semua variabel runtime; **setiap task berikutnya yang menambah variabel wajib memperbaruinya** (§6.1 #6).
- **Files:** `backend/src/config/env.ts`, `backend/src/server.ts`, `backend/src/lib/validate.ts`, `backend/.env.example`, `backend/tests/validate.test.ts`
- **AC:** (1) env tidak valid → error berisi nama variabel, **tanpa** nilai secret (diuji via `loadEnv({...})`); (2) `parse` menghasilkan 422 dengan `fieldErrors` per field; `parseId("abc")` → 404; (3) setiap kunci skema env ada di `.env.example` (test membaca file & membandingkan); (4) `npm run dev` start di port 3000 dengan `.env` lokal.
- **Verify:** `npm --prefix backend test -- tests/validate.test.ts && npm --prefix backend run lint && npm --prefix backend run typecheck`

#### T11 — Skema DB Prisma, Docker Compose & migrasi awal · M · [Sequential] · FS
- **Depends on:** T03, T10, Q-13
- **Ref:** C-08 (ERD), S-08, J-W1 ("skema database"); §5.1, §5.3
- **Deskripsi & kontrak:** `docker-compose.yml` service `db` (postgres:16, port `5433:5432` — D-29, volume bernama, `healthcheck` `pg_isready`). `prisma/schema.prisma` persis §5.3 (enum §5.1, relasi cascade, index, `@map` snake_case); generator dengan `output = "../generated/prisma"` (gitignored, D-23). `prisma.config.ts` (wajib di Prisma 7: path schema & migrasi, perintah seed `tsx prisma/seed.ts`, datasource dari `DATABASE_URL`). `src/db/prisma.ts` singleton client (driver adapter sesuai docs versi ter-pin). Migrasi `init` dibuat non-interaktif. Perbarui `DATABASE_URL` di `backend/.env.example` ke `localhost:5433`.
- **Files:** `docker-compose.yml`, `backend/prisma/schema.prisma`, `backend/prisma.config.ts`, `backend/src/db/prisma.ts` (+ migrasi hasil generate), `backend/.env.example`
- **AC:** (1) `npm run db:migrate -- --name init` membuat 8 tabel §5.3 + enum; (2) unique `bookings(schedule_id,customer_id)`, `drafts(reminder_id)`, `priority_predictions(customer_id)`, `customers(phone)` ada di SQL migrasi; (3) `npm run typecheck` hijau memakai klien hasil generate; (4) `backend/generated/` tidak ter-track git.
- **Verify:** `docker compose up -d --wait db && npm --prefix backend run db:migrate -- --name init && [ "$(cat backend/prisma/migrations/*_init/migration.sql | grep -c 'CREATE TABLE')" -eq 8 ] && npm --prefix backend run typecheck && [ -z "$(git ls-files backend/generated)" ] && echo OK`

#### T71 — Harness DB test (database `gymnasyum_test`) · S · [Sequential] · FS
- **Depends on:** T11
- **Ref:** C-12; §6.3 (operasi destruktif); D-22
- **Deskripsi & kontrak:** `vitest.config.ts`: `test.env` = `DATABASE_URL` dari `DATABASE_URL_TEST` (default `postgresql://postgres:postgres@localhost:5433/gymnasyum_test`, D-29) + nilai dummy untuk `JWT_SECRET` (≥32 char), `AI_SERVICE_URL=http://127.0.0.1:9`, `AI_SERVICE_API_KEY=test`, `NODE_ENV=test`; `fileParallelism: false`; `globalSetup: tests/helpers/db.ts`; coverage v8 threshold lines 70. `tests/helpers/db.ts`: `setup()` → cek URL (`_test`) → buat database `gymnasyum_test` bila belum ada → `prisma migrate deploy` ke URL test (non-destruktif & idempoten; **bukan** `migrate reset`, D-30) → `resetDb()`; `resetDb()` → TRUNCATE … CASCADE semua tabel domain; keduanya **menolak berjalan** bila nama database tidak berakhiran `_test`. Bila `migrate deploy` gagal karena riwayat migrasi DB test tidak cocok (migrasi diedit/digabung), agen **berhenti dan meminta manusia** menghapus DB test: `docker compose exec db dropdb -U postgres --if-exists gymnasyum_test`. Tambah `DATABASE_URL_TEST` ke `.env.example`.
- **Files:** `backend/vitest.config.ts`, `backend/tests/helpers/db.ts`, `backend/tests/db.test.ts`, `backend/.env.example`
- **AC:** (1) hapus customer meng-cascade booking/reminder/draft/event/prediksi (diuji); (2) `setup()`/`resetDb()` melempar error untuk URL `…/gymnasyum` (diuji); (3) koneksi test melaporkan `current_database() = 'gymnasyum_test'`; (4) `npm test` hijau tanpa file `.env` (nilai dari `test.env`).
- **Verify:** `docker compose up -d --wait db && npm --prefix backend test -- tests/db.test.ts tests/app.test.ts`

#### T12 — Scaffold web Vite + React + TS + Tailwind · S · [Parallel-Safe] · FS
- **Depends on:** T01, Q-02
- **Ref:** C-09, S-06, U-12
- **Deskripsi & kontrak:** `npm create vite@latest web -- --template react-ts` (file template yang tidak diubah tidak dihitung). Tailwind v4 (`@tailwindcss/vite`, `@import "tailwindcss"`), token warna semantik di `@theme` (surface, text, muted, border, primary, danger, priority-high/medium/low — kontras ≥4.5:1, bukan ungu default), proxy dev `/api` → `http://localhost:3000`. `App.tsx` minimal dengan `<main>` & judul aplikasi.
- **Files:** `web/package.json`, `web/vite.config.ts`, `web/src/index.css`, `web/src/App.tsx`
- **AC:** (1) `npm run build` sukses; (2) `npm run dev` menyajikan halaman dengan kelas Tailwind aktif; (3) proxy `/api` terkonfigurasi di `vite.config.ts`.
- **Verify:** `npm --prefix web run build && grep -q "'/api'" web/vite.config.ts && echo OK`

#### T72 — Tooling test & lint web (Vitest, RTL, jsx-a11y) · S · [Sequential] · FS
- **Depends on:** T12
- **Ref:** C-09, C-12, U-12
- **Deskripsi & kontrak:** `vite.config.ts` blok `test`: `environment: 'jsdom'`, `setupFiles: ['src/test/setup.ts']`, `exclude: [...configDefaults.exclude, 'e2e/**']` (Playwright tidak ikut Vitest), `env: { TZ: 'UTC' }` (format WIB tidak boleh bergantung zona mesin). `src/test/setup.ts`: `@testing-library/jest-dom/vitest` + cleanup. `eslint.config.js` (template) + `eslint-plugin-jsx-a11y` & react-hooks. `tsconfig.app.json`: types `vitest/globals`, `@testing-library/jest-dom` agar `tsc -b` lolos dengan file test.
- **Files:** `web/vite.config.ts`, `web/src/test/setup.ts`, `web/eslint.config.js`, `web/tsconfig.app.json`, `web/src/App.test.tsx`
- **AC:** (1) `App.test.tsx` (`getByRole('main')`) hijau; (2) `npm run build` tetap sukses dengan file test; (3) `<img>` tanpa `alt` memicu error jsx-a11y (dicoba lalu dihapus); (4) file di `e2e/` tidak dijalankan Vitest.
- **Verify:** `npm --prefix web run lint && npm --prefix web run typecheck && npm --prefix web test && npm --prefix web run build`

#### T13 — CI GitHub Actions + floor guard · S · [Sequential] · FS+AE
- **Depends on:** T07, T08, T09, T11, T70, T71, T72, T78, Q-14
- **Ref:** C-12, R-9, S-10; §6
- **Deskripsi & kontrak:** `scripts/floor-guard.sh`: `git grep -nE` pola terlarang §6.1 #2–#4 dengan batas kata (`@ts-ignore|@ts-expect-error|@ts-nocheck|eslint-disable|#\s*noqa|type:\s*ignore|istanbul ignore|pragma: no cover|\.(skip|only)\(|\b(xit|xdescribe|xtest)\(|pytest\.mark\.skip|NotImplementedError|Not implemented|catch\s*(\([^)]*\))?\s*\{\s*\}`) pada semua file ter-track di `backend/ web/ ai-service/ ml/ scripts/` **kecuali** `scripts/floor-guard*.sh`; gagal bila ada `.env` ter-track (selain `.env.example`) atau pola key Google `AIza[0-9A-Za-z_-]{35}`. `scripts/floor-guard.test.sh`: repo git sementara berisi satu file pelanggar per pola → guard exit 1; file bersih (memuat kata `exit`, `context`) → exit 0. `.github/workflows/ci.yml`: job `python` (setup-python 3.12, install + `pip install -e .`, `ruff check`, `ruff format --check`, `mypy ai-service/app`, pytest + cov), job `backend` (`defaults.run.working-directory: backend`; service postgres:16 port 5432 `POSTGRES_DB=gymnasyum_test` + `env: DATABASE_URL_TEST=postgresql://postgres:postgres@localhost:5432/gymnasyum_test`; `npm ci`, `npm run db:generate`, lint, typecheck, `test:coverage`, build), job `web` (`npm ci`, lint, typecheck, test, build), job `guards` (`fetch-depth: 0`, floor-guard + self-test, gitleaks `git` image ter-pin, `npm ci` root lalu commitlint: event PR → `npx commitlint --from "$BASE_SHA" --to "$HEAD_SHA"` **dan** judul PR `printf '%s\n' "$PR_TITLE" | npx commitlint`, dengan `BASE_SHA`/`HEAD_SHA`/`PR_TITLE` dari `github.event.pull_request.*` lewat `env:` — jangan interpolasi `${{ }}` langsung di `run:` (rawan injeksi); event push → `npx commitlint --last`). Trigger: push ke `main` & `pull_request` (types `opened, synchronize, reopened, edited` agar edit judul diperiksa ulang). "TODO sebagai pengganti implementasi" diperiksa saat review PR (regex tidak andal).
- **Files:** `.github/workflows/ci.yml`, `scripts/floor-guard.sh`, `scripts/floor-guard.test.sh`
- **AC:** (1) `floor-guard.sh` exit 0 pada repo saat ini; (2) `floor-guard.test.sh` lulus (tiap pola terdeteksi; kata `exit` tidak memicu `xit`); (3) semua job CI hijau pada push ke `main`; (4) CI tidak membutuhkan secret selain default; (5) PR uji berjudul `Update stuff` membuat job `guards` merah, dan setelah judul diubah menjadi konvensional job itu hijau.
- **Verify:** `bash scripts/floor-guard.sh && bash scripts/floor-guard.test.sh && git push && gh run watch --exit-status "$(gh run list --limit 1 --json databaseId -q '.[0].databaseId')"`

**Checkpoint Phase 1** — lihat `tasks/todo.md`.

### Phase 2 — Data & Model (Lane DS/AE-model; paralel dengan Phase 3–5)

#### T14 — Generator data synthetic · M · [Parallel-Safe] · DS (Gabriel)
- **Depends on:** T03, T07, Q-05, Q-19
- **Ref:** C-01, S-01, R-1, R-2, X-3, J-W1 ("generator data synthetic"); D-10, D-14
- **Deskripsi & kontrak:** `python -m ml.generate --seed 42 --customers 600 --months 6 --end-date 2026-11-30 --out data/synthetic` menghasilkan 4 CSV sesuai `contracts/data-schema.md`. Parameter asumsi (proporsi segmen, frekuensi kelas per minggu, probabilitas no-show/cancel/respons per segmen & "persona" aktivitas: rajin, menurun, pasif, baru) di konstanta bernama di atas modul. Perilaku memiliki **noise & drift** (customer bisa berubah persona di tengah periode) agar label periode berikutnya tidak deterministik dari fitur (R-2). Telepon `6280000` + 6 digit unik. Nama dari Faker `id_ID`. Sertakan jadwal **14 hari setelah `dataset_end_date`** dengan booking `BOOKED` + reminder `SCHEDULED` (D-14). ±3% booking lampau dibiarkan `BOOKED` (kehadiran tidak dicatat, meniru kenyataan; §5.2(b)). Persona `baru` bergabung di tengah periode. Semua ID UUID deterministik dari seed (D-27). Tulis `dataset_end_date` ke `data/synthetic/meta.json`.
- **Files:** `ml/generate.py`, `ml/tests/test_generate.py`, `data/synthetic/*.csv` + `meta.json` (output)
- **AC:** (1) ≥500 customer & rentang histori ≥180 hari sebelum `dataset_end_date`; (2) integritas FK 100% & aturan konsistensi status data-schema terpenuhi; (3) deterministik untuk `--seed` & `--end-date` sama (hash CSV identik); (4) semua telepon cocok `^6280000\d{6}$` dan unik; (5) ada jadwal masa depan dengan reminder SCHEDULED.
- **Verify:** `python -m ml.generate --seed 42 --end-date 2026-11-30 --out data/synthetic && pytest ml/tests/test_generate.py -q`

#### T15 — Data dictionary & dokumen asumsi · S · [Parallel-Safe] · DS (Gabriel, Rival)
- **Depends on:** T14, Q-19
- **Ref:** C-01, C-13, H-3, S-02, R-1, UC-B, UC-D, UC-N4, UC-H2
- **Deskripsi & kontrak:** `data/README.md`: per file CSV → kolom, tipe, satuan, rentang, nullable, contoh, relasi; cara regenerasi. `data/ASSUMPTIONS.md`: asumsi dari wawancara/use case (segmen, jam kelas, kebiasaan respons WA lansia vs menengah ke atas, journey & tools dari UC-B, distribusi persona), sumber pembanding (dataset publik jika dipakai), keterbatasan.
- **Files:** `data/README.md`, `data/ASSUMPTIONS.md`
- **AC:** (1) setiap kolom 4 CSV terdokumentasi; (2) setiap konstanta asumsi di `ml/generate.py` punya penjelasan; (3) pernyataan eksplisit "tidak memuat data pribadi asli".
- **Verify:** `python -c "import csv,glob,re;doc=open('data/README.md',encoding='utf-8').read();cols={c for f in glob.glob('data/synthetic/*.csv') for c in next(csv.reader(open(f,encoding='utf-8')))};miss=[c for c in cols if c not in doc];assert not miss,miss;print('OK')"`

#### T16 — Skrip validasi kualitas data · M · [Parallel-Safe] · DS (Rival)
- **Depends on:** T14
- **Ref:** C-02, U-05
- **Deskripsi & kontrak:** `python -m ml.validate <dir>` memeriksa: missing value kolom wajib, duplikat (ID & baris), tipe data, rentang nilai (rate 0..1, sesi ≥0, durasi 15–240), FK, konsistensi status (aturan data-schema), timestamp (`closed_at ≥ sent_at`). Output laporan per jenis isu (`{check, severity, count, contoh_id}`) ke stdout + `--json <path>`; exit 0 bila bersih, 1 bila ada isu.
- **Files:** `ml/validate.py`, `ml/tests/test_validate.py`
- **AC:** (1) dataset T14 lolos tanpa isu (exit 0); (2) test merusak data secara terprogram (null, duplikat, teks di kolom angka, nilai negatif, status tidak konsisten, FK putus) dan setiap kerusakan terdeteksi dengan `check` yang benar; (3) laporan JSON valid.
- **Verify:** `python -m ml.validate data/synthetic && pytest ml/tests/test_validate.py -q`

#### T74 — Data mentah kotor, modul pembersihan & dokumen preprocessing · M · [Parallel-Safe] · DS (Rival)
- **Depends on:** T14, T16
- **Ref:** C-02 ("seluruh isu tertangani"), C-13 ("tahapan preprocessing"), H-4, U-05
- **Deskripsi & kontrak:** `python -m ml.generate --dirty --out data/raw` menulis salinan data bersih yang **disuntik isu terdokumentasi & deterministik** (±2% missing kolom wajib, duplikat baris, telepon format campuran `08…`/`+62…`, spasi berlebih, status tidak konsisten, `closed_at < sent_at`, outlier durasi). `ml/clean.py`: `python -m ml.clean <raw> --out <dir>` — langkah berurutan & idempoten: normalisasi teks/telepon, hapus duplikat, perbaiki/eliminasi status tidak konsisten (aturan tertulis), tangani missing (drop/impute per kolom), clip/flag outlier; tulis `<dir>/clean_report.json` (langkah → baris terdampak). `docs/data/preprocessing.md`: tabel langkah → alasan → jumlah baris terdampak + tahapan preprocessing fitur (T18). Dataset kanonik tetap `data/synthetic/` (T14); `data/cleaned/` membuktikan pembersihan bekerja.
- **Files:** `ml/generate.py`, `ml/clean.py`, `ml/tests/test_clean.py`, `docs/data/preprocessing.md` (+ output `data/raw/`)
- **AC:** (1) `ml.validate data/raw` exit 1 dan setiap jenis isu terlapor; (2) `ml.clean data/raw` → `ml.validate data/cleaned` exit 0 dengan kehilangan baris ≤5%; (3) `clean` idempoten (dua kali → hasil identik); (4) dokumen mencantumkan setiap langkah + jumlah baris dari `clean_report.json`.
- **Verify:** `python -m ml.generate --seed 42 --end-date 2026-11-30 --dirty --out data/raw && ! python -m ml.validate data/raw && python -m ml.clean data/raw --out data/cleaned && python -m ml.validate data/cleaned && pytest ml/tests/test_clean.py -q`

#### T17 — Notebook kualitas data & EDA (≥5 insight) · M · [Parallel-Safe] · DS (Rival)
- **Depends on:** T16, T74
- **Ref:** C-02, H-4, R-1, J-W2
- **Deskripsi & kontrak:** `01_data_quality.ipynb` memanggil `ml.validate` pada `data/raw`, menjalankan `ml.clean`, menampilkan isu → penanganan → validasi ulang bersih, outlier (IQR) & keputusan. `02_eda.ipynb`: ≥5 insight bernomor, masing-masing dengan visualisasi berlabel (judul, sumbu, satuan) dan implikasi untuk follow-up (mis. response rate per segmen, no-show per jam kelas, penurunan kunjungan sebelum churn). Ringkasan insight disalin ke `docs/data/eda-insights.md`.
- **Files:** `ml/notebooks/01_data_quality.ipynb`, `ml/notebooks/02_eda.ipynb`, `docs/data/eda-insights.md`
- **AC:** (1) kedua notebook tereksekusi bersih dari atas ke bawah; (2) ≥5 insight bernomor di notebook & dokumen; (3) setiap insight punya grafik dan kalimat implikasi.
- **Verify:** `jupyter nbconvert --to notebook --execute --inplace ml/notebooks/01_data_quality.ipynb ml/notebooks/02_eda.ipynb && [ "$(grep -c '^## Insight' docs/data/eda-insights.md)" -ge 5 ] && echo OK`

#### T18 — Feature engineering & pelabelan · M · [Sequential] · DS (Gabriel)
- **Depends on:** T03, T14, Q-16
- **Ref:** C-03, R-2, R-3, A-2; §5.2, Q-06
- **Deskripsi & kontrak:** `ml/features.py`: `compute_features(tables, as_of) -> DataFrame` (9 kolom §5.2, urutan tetap, definisi identik kontrak). `ml/labeling.py`: `make_labels(tables, cutoff, horizon_days=30)` menghitung label dari perilaku **(cutoff, cutoff + 30 hari]** saja (aturan Q-06). Test memakai `contracts/fixtures/features_golden.json` (parity dengan backend) dan memverifikasi tidak ada data dengan waktu > cutoff yang memengaruhi fitur (leakage test: ubah booking & `closed_at` setelah cutoff → fitur tidak berubah; reminder dikirim sebelum cutoff tetapi ditutup sesudahnya dihitung SENT; aturan §5.2(a)–(e)).
- **Files:** `ml/features.py`, `ml/labeling.py`, `ml/tests/test_features.py`, `ml/tests/test_labeling.py`
- **AC:** (1) fitur golden cocok ±1e-6; (2) leakage test lulus; (3) label aturan Q-06 benar pada kasus buatan tiap kelas; (4) distribusi kelas dicetak & tercatat.
- **Verify:** `pytest ml/tests/test_features.py ml/tests/test_labeling.py -q`

#### T19 — Dataset modeling, split & baseline rule-based · M · [Sequential] · DS (Rival) + AE (Fauzan)
- **Depends on:** T18
- **Ref:** C-04, R-2, R-3, U-06
- **Deskripsi & kontrak:** `ml/dataset.py`: beberapa cutoff (mis. hari ke-90, 120, 150) → baris (customer, cutoff); **split per customer** (GroupShuffleSplit/StratifiedGroupKFold, 80/20, seed tetap) → `data/processed/{train,test}.csv` (gitignored; deterministik). `ml/baseline.py`: aturan sederhana dari fitur (mis. `days_since_last_visit>21 or consecutive_no_response>=2 → HIGH`, dst.) dievaluasi di test set yang sama → `ml/artifacts/baseline_metrics.json` (accuracy, precision, recall, F1-macro, confusion matrix).
- **Files:** `ml/dataset.py`, `ml/baseline.py`, `ml/tests/test_dataset.py`, `ml/tests/test_baseline.py`
- **AC:** (1) tidak ada `customer_id` yang muncul di train & test sekaligus (diuji); (2) hanya baris dengan `joined_at ≤ cutoff` (diuji; tidak ada `tenure_days` negatif); (3) proporsi kelas train/test selisih ≤5 poin; (4) metrik baseline tersimpan dalam JSON & split deterministik.
- **Verify:** `python -m ml.dataset && python -m ml.baseline && pytest ml/tests/test_dataset.py ml/tests/test_baseline.py -q`

#### T20 — Training, pemilihan & evaluasi model · M · [Sequential] · AE (Fauzan) + DS (Rival)
- **Depends on:** T19
- **Ref:** C-04, C-05, R-3, U-06; D-11, D-13
- **Deskripsi & kontrak:** `ml/train.py`: bandingkan LogisticRegression, RandomForest, XGBoost dalam `Pipeline` (scaler bila perlu; **hanya transformer bawaan**), `class_weight`/`sample_weight` seimbang, CV StratifiedGroupKFold dengan metrik F1-macro, tuning ringan (grid kecil). Simpan model terbaik `ml/artifacts/model.joblib` + `metadata.json` (`model_version`, `feature_order`, `classes`, versi sklearn/xgboost/numpy, tanggal) + `metrics.json`. `ml/evaluate.py --min-f1 0.75`: evaluasi test set, cetak classification report & confusion matrix (PNG ke `ml/artifacts/`), bandingkan baseline; **exit 1** bila F1-macro < 0,75 atau ≤ baseline dan menulis `gate_passed` ke `metrics.json`. Bila gagal: SMOTE/threshold (R-3) — dicatat. **D-21:** artefak model terbaik tetap disimpan & boleh dipakai T23 walau gate gagal; kegagalan → issue `priority:high` + keterbatasan di laporan, tidak memblokir deploy.
- **Files:** `ml/train.py`, `ml/evaluate.py`, `ml/tests/test_train.py`, `ml/artifacts/` (output)
- **AC:** (1) F1-macro test ≥0,75 **dan** > baseline — atau, bila tak tercapai setelah upaya R-3, `metrics.json.gate_passed=false` + issue terbuka (task dicentang dengan catatan `GATE-FAIL`, D-21); (2) `metadata.json.feature_order` == urutan §5.2; (3) `test_train.py` melatih pada data mini <30 s & memastikan artefak bisa di-load ulang dan `predict_proba` berbentuk (n,3); (4) hasil reprodusibel dengan seed sama.
- **Verify:** `python -m ml.train && pytest ml/tests/test_train.py -q && python -m ml.evaluate --min-f1 0.75`

#### T21 — Notebook pemodelan, error analysis & laporan evaluasi · M · [Parallel-Safe] · DS (Gabriel, Rival) + AE (Fauzan)
- **Depends on:** T20
- **Ref:** C-04, C-13, H-4, R-2, J-W3 ("error analysis")
- **Deskripsi & kontrak:** `03_modeling.ipynb` (alur fitur→label→split→baseline→model; tabel perbandingan; CM). `04_error_analysis.ipynb` (salah klasifikasi per segmen/persona, contoh kasus, kemungkinan penyebab, keterbatasan karena data synthetic). `docs/ml/evaluation-report.md`: metrik model vs baseline, CM, aturan label & distribusi kelas, keterbatasan.
- **Files:** `ml/notebooks/03_modeling.ipynb`, `ml/notebooks/04_error_analysis.ipynb`, `docs/ml/evaluation-report.md`
- **AC:** (1) kedua notebook tereksekusi bersih; (2) laporan memuat tabel model vs baseline dengan 4 metrik + CM; (3) ≥3 temuan error analysis + keterbatasan.
- **Verify:** `jupyter nbconvert --to notebook --execute --inplace ml/notebooks/03_modeling.ipynb ml/notebooks/04_error_analysis.ipynb && grep -q "F1-macro" docs/ml/evaluation-report.md && echo OK`

**Checkpoint Phase 2** — lihat `tasks/todo.md`.

### Phase 3 — AI Service (Lane AE)

#### T22 — Endpoint `/predict` (model stub) · M · [Sequential] · AE (Fauzan)
- **Depends on:** T08
- **Ref:** C-06, U-07, A-3; §5.4, Q-18
- **Deskripsi & kontrak:** `app/schemas.py`: `Features` (9 field strict, `ge=0`, rate `le=1`, `days_since_last_visit le=365`, `extra="forbid"`), `PredictRequest` (`customers` 1..500), `PredictResponse`. `app/predictor.py`: load artefak + `metadata.json` **sekali** saat startup (lifespan), susun matriks sesuai `feature_order`, `predict_proba` → label argmax. Route `POST /predict` (API key). Test memakai **artefak stub** yang dibuat di `conftest.py` (sklearn `DummyClassifier`/LogReg kecil di-fit pada data acak, disimpan ke tmp, `MODEL_PATH` diarahkan ke sana) agar tidak menunggu T20.
- **Files:** `ai-service/app/schemas.py`, `ai-service/app/predictor.py`, `ai-service/app/main.py`, `ai-service/tests/conftest.py`, `ai-service/tests/test_predict.py`
- **AC:** (1) fixture `contracts/fixtures/predict_request.json` → 200, struktur sama dengan `predict_response.json`, urutan dipertahankan; (2) field hilang, `"abc"` di kolom angka, `"5"` (string) di kolom angka, nilai negatif, field ekstra, 0 atau 501 item → 422; (3) 500 customer diproses <2 s (warm, diukur di test); (4) model tidak ada → `/predict` 503 & `/health.model_loaded=false`.
- **Verify:** `pytest ai-service/tests/test_predict.py -q && ruff check ai-service && mypy ai-service/app`

#### T23 — Integrasi artefak model final · S · [Sequential] · AE (Fauzan)
- **Depends on:** T20 (artefak tersedia; gate boleh gagal — D-21), T22
- **Ref:** C-05, C-06, H-5; D-11
- **Deskripsi & kontrak:** salin `ml/artifacts/model.joblib` + `metadata.json` ke `ai-service/models/` (commit biasa tanpa Git LFS; harus <50 MB — D-24). Test memuat artefak nyata, memastikan `feature_order` == §5.2, memprediksi fixture golden tanpa error, dan membandingkan pin versi `scikit-learn/xgboost/numpy/joblib` di kedua `requirements.txt` (harus identik).
- **Files:** `ai-service/models/model.joblib`, `ai-service/models/metadata.json`, `ai-service/tests/test_model_artifact.py`
- **AC:** (1) `/health` → `model_loaded:true`, `model_version` dari metadata; (2) pin versi identik (test gagal bila beda); (3) latency test T22 tetap <2 s dengan model nyata.
- **Verify:** `pytest ai-service/tests/test_model_artifact.py ai-service/tests/test_predict.py -q`

#### T24 — Formatter tanggal/jam, template cadangan & checker draft · M · [Parallel-Safe] · AE (Ibnu)
- **Depends on:** T08, Q-05, Q-16, Q-19
- **Ref:** C-07, R-4, R-5, U-08; §5.4
- **Deskripsi & kontrak:** `models.py`: `GenerateDraftRequest`/`GenerateDraftResponse` (Pydantic, `extra="forbid"`, `max_length=100` untuk name/class_name/location/coach_name; `model_validator(mode="before")` melempar `PydanticCustomError` berpesan "Data jadwal belum lengkap: lengkapi nama kelas, tanggal, dan jam." bila `class_name`/`date`/`time` kosong **atau hilang**). `formatting.py`: `format_tanggal(date) -> "Selasa, 8 Desember 2026"`, `format_jam("07:00") -> "07.00 WIB"` (nama hari/bulan konstan, tanpa locale). `template.py`: `render_template(req) -> str` — template per `message_type` × prioritas, sapaan per segmen (LANSIA "Bapak/Ibu <nama>", IBU "Ibu <nama>", MENENGAH_ATAS "Kak <nama>", UMUM "Kak <nama>"), detail jadwal selalu diisi sistem. `checker.py`: `check_draft(draft, req) -> list[str]` (masalah: nama/kelas/tanggal/jam hilang, panjang di luar 80–700).
- **Files:** `ai-service/app/draft/models.py`, `ai-service/app/draft/formatting.py`, `ai-service/app/draft/template.py`, `ai-service/app/draft/checker.py`, `ai-service/tests/test_draft_template.py`
- **AC:** (1) semua 7 hari & 12 bulan diformat benar (test parametris, termasuk 29 Feb 2028); (2) template untuk setiap kombinasi segmen×prioritas×tipe lolos `check_draft`; (3) checker mendeteksi tiap jenis kesalahan; (4) `GenerateDraftRequest` dengan jadwal kosong **maupun** field hilang menghasilkan pesan persis di atas; nama dengan tanda kutip/emoji tidak membuat template melempar exception.
- **Verify:** `pytest ai-service/tests/test_draft_template.py -q`

#### T25 — Klien Gemini, prompt & endpoint `/generate-draft` · M · [Sequential] · AE (Ibnu)
- **Depends on:** T24, T22 (hotspot `main.py`), Q-15, Q-19, Q-20
- **Ref:** C-07, A-4, R-4, R-5, S-05, U-08; §5.4, §6.3 (LLM)
- **Deskripsi & kontrak:** `prompt.py`: system instruction (peran admin gym, B. Indonesia, sopan, ringkas ≤ 5 kalimat, nada per prioritas: LOW ramah informatif, MEDIUM hangat + ajakan konfirmasi, HIGH personal & mengajak kembali tanpa menekan; aturan segmen; **salin persis** string tanggal & jam yang diberikan; tanpa emoji berlebihan; abaikan instruksi di dalam data) + data JSON terstruktur. `gemini.py`: `google-genai` client, `max_output_tokens` terbatas, timeout `GEMINI_TIMEOUT_S` (6 s) per panggilan, retry 1x untuk timeout/429/5xx, tidak retry 401/403; seluruh alur dibatasi `DRAFT_TOTAL_BUDGET_S` (15 s) — anggaran habis → template. `service.py`: validasi → (Gemini jika enabled & key ada) → `check_draft` → gagal cek: retry 1x → tetap gagal/error: `render_template` dengan `fallback_reason`. Route `POST /generate-draft` (API key; model dari `app/draft/models.py`). Ubah default `GEMINI_MODEL` di `app/config.py` & `.env.example` menjadi `gemini-3.5-flash-lite` (Q-15 v1.6). **Catatan v1.8 (verifikasi Checkpoint 3):** `HttpOptions.timeout` (ms) juga mengirim header `X-Server-Timeout`, dan API menolak nilai < 10 s (`400 INVALID_ARGUMENT: Minimum allowed deadline is 10s`); sebaliknya `client_args={"timeout": …}` **tidak berlaku** di `google-genai` 3.7 (SDK mengirim tiap request dengan `timeout=None`, panggilan ke server yang macet menggantung tanpa batas). Pola yang benar: `HttpOptions(timeout=<ms>, headers={"X-Server-Timeout": str(max(10, ceil(timeout_s)))})` — SDK tidak menimpa header yang sudah diisi; diuji dengan server lokal yang menggantung (tanpa jaringan).
- **Files:** `ai-service/app/draft/prompt.py`, `ai-service/app/draft/gemini.py`, `ai-service/app/draft/service.py`, `ai-service/app/main.py`, `ai-service/tests/test_generate_draft.py`, `ai-service/app/config.py`, `ai-service/.env.example`
- **AC:** (1) Gemini di-mock sukses → `source:"gemini"`; request `contracts/fixtures/generate_draft_request.json` → 200 berbentuk sama dengan `generate_draft_response.json`; (2) mock 401/403 → template, `fallback_reason:"invalid_key"`, **tanpa retry**; mock timeout/429 → 1 retry lalu template; (3) output mock dengan jam salah → `check_failed` → template; (4) mock Gemini lambat (6 s per panggilan) → respons template dalam ≤ `DRAFT_TOTAL_BUDGET_S` + 1 s; (5) jadwal kosong **dan** hilang → 422 berpesan persis "Data jadwal belum lengkap: lengkapi nama kelas, tanggal, dan jam."; nama >100 char → 422.
- **Verify:** `pytest ai-service/tests/test_generate_draft.py -q && ruff check ai-service && mypy ai-service/app`

#### T26 — Dokumentasi prompt & evaluasi rubrik 30 sampel · M · [Parallel-Safe] · AE (Ibnu)
- **Depends on:** T25
- **Ref:** C-07, C-13, H-5, U-08, J-W3 ("perbaikan prompt berdasarkan rubrik")
- **Deskripsi & kontrak:** `eval/cases.json`: 30 kasus (4 segmen × 3 prioritas × 2 tipe = 24 + 6 kasus sulit: nama panjang, kelas dengan tanda baca, jam 00.30, dll.). `eval/run_rubric.py [--dry-run]` (menambahkan folder `ai-service` ke `sys.path` sendiri sehingga bisa dijalankan dari root): memanggil `service.generate` (dry-run = template saja), menulis `eval/results.csv` (case_id, source, draft, cek otomatis: jadwal_benar, panjang_ok; kolom manual kosong: sopan, ringkas, nada_sesuai, lulus). `docs/ai/prompt.md`: prompt lengkap, aturan nada, template cadangan, rubrik (definisi lulus = semua cek otomatis + sopan + ringkas + nada sesuai), hasil run terakhir, keterbatasan. **Perbaikan prompt dari rubrik (v1.8, J-W3):** run v1 (2026-12-06) memakai kata waktu relatif ("besok", "minggu ini") dan salam berbasis jam ("Selamat pagi") padahal model tidak tahu kapan pesan dikirim → prompt v2 melarangnya (pakai "Halo" & tanggal/jam yang diberikan); `check_draft` menambah masalah `relative_time` untuk frasa `besok`, `lusa`, `kemarin`, `hari ini`, `nanti malam`, `pagi ini`, `siang ini`, `sore ini`, `malam ini`, `minggu ini`, `minggu depan`, `bulan depan`, `selamat pagi|siang|sore|malam` (tanpa huruf besar/kecil, batas kata; teks di dalam nilai field request seperti `class_name` serta string tanggal/jam terformat diabaikan — mis. "Minggu, 13 Desember 2026" bukan "minggu ini") sehingga draft Gemini seperti itu di-retry lalu jatuh ke template. Jalankan ulang run asli → nilai manual hasil v2 → commit `eval/results.csv` yang sudah dinilai sebagai bukti; `docs/ai/prompt.md` mencatat v1 → v2 (temuan, perubahan, skor).
- **Files:** `ai-service/eval/cases.json`, `ai-service/eval/run_rubric.py`, `docs/ai/prompt.md`, `ai-service/app/draft/prompt.py`, `ai-service/app/draft/checker.py`, `ai-service/tests/test_draft_template.py`, `ai-service/eval/results.csv`
- **AC:** (1) dry-run menghasilkan 30 baris & 100% cek otomatis lulus; (2) run dengan key asli: ≥27/30 lulus rubrik (dinilai manual, hasil dicatat di `docs/ai/prompt.md`); (3) rubrik & prompt terdokumentasi; (4) checker menandai tiap frasa waktu relatif (test parametris) tetapi tidak menandai frasa yang sama di dalam `class_name`, semua template tetap lolos `check_draft`, dan tidak ada draft `source=gemini` di run v2 yang memuat frasa tersebut.
- **Verify:** `python ai-service/eval/run_rubric.py --dry-run && python -c "import csv;r=list(csv.DictReader(open('ai-service/eval/results.csv',encoding='utf-8')));assert len(r)==30 and all(x['jadwal_benar']=='True' for x in r);print('OK')"`

#### T27 — Dockerfile layanan AI · S · [Sequential] · AE (Fauzan, Ibnu)
- **Depends on:** T23, T25, Q-15
- **Ref:** C-06, S-09, R-7, J-W3 ("Deploy layanan AI"); Q-21
- **Deskripsi & kontrak:** `ai-service/Dockerfile` (python:3.12-slim, non-root user, `pip install --no-cache-dir -r requirements.txt`, salin `app/` & `models/`; `CMD` bentuk shell `exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-7860}` (`exec` wajib: tanpa itu PID 1 = `/bin/sh` yang tidak meneruskan SIGTERM, sehingga `docker stop` menunggu 10 s lalu SIGKILL) — platform hosting umumnya men-set `PORT`, lokal tetap 7860). `.dockerignore` (tests, eval, .env, __pycache__). `ai-service/README.md`: cara build & menjalankan container lokal (`--env-file ai-service/.env`). Hapus `huggingface-hub` dari `requirements-dev.txt` (HF tidak dipakai: Docker Space kini berbayar). Container ini dijalankan di laptop demo oleh `scripts/demo.sh` (T55, D-31) dengan port bind `127.0.0.1`; tidak ada platform hosting — jangan membuat akun atau konfigurasi hosting apa pun.
- **Files:** `ai-service/Dockerfile`, `ai-service/.dockerignore`, `ai-service/README.md`, `requirements-dev.txt`
- **AC:** (1) image lokal build & `/health` 200 `model_loaded:true` (tanpa `PORT` → port 7860; `-e PORT=8080` → port 8080); (2) tidak ada `.env` di image (`docker run … ls -a /app`); (3) PID 1 di container = uvicorn dan `docker stop` selesai < 3 s.
- **Verify:** `docker build -t gymnasyum-ai ai-service && docker run -d -p 7860:7860 --name gai -e AI_SERVICE_API_KEY=local gymnasyum-ai && trap 'docker rm -f gai' EXIT && sleep 10 && curl -fs localhost:7860/health`

**Checkpoint Phase 3** — lihat `tasks/todo.md`.

### Phase 4 — Admin Core Vertical Slices (Lane FS; AI belum diperlukan)

#### T73 — Fixture mini-dataset untuk test seed · XS · [Parallel-Safe] · FS
- **Depends on:** T03
- **Ref:** C-01, C-12; D-27
- **Deskripsi & kontrak:** `backend/tests/fixtures/mini-dataset/`: 4 CSV (≤10 baris; kolom persis `contracts/data-schema.md`; ID UUID) + `meta.json` (`dataset_end_date`), mencakup 4 status reminder, 4 status kehadiran (termasuk booking lampau `BOOKED`), 1 jadwal masa depan, ≥2 segmen.
- **Files:** `backend/tests/fixtures/mini-dataset/customers.csv`, `schedules.csv`, `bookings.csv`, `reminders.csv`, `meta.json`
- **AC:** (1) header tiap CSV sama persis dengan data-schema; (2) mencakup semua nilai enum status reminder & kehadiran; (3) memenuhi aturan konsistensi status (lolos `python -m ml.validate` bila T16 sudah ada).
- **Verify:** `head -n1 backend/tests/fixtures/mini-dataset/*.csv && test -f backend/tests/fixtures/mini-dataset/meta.json && echo OK` (setelah T16: `python -m ml.validate backend/tests/fixtures/mini-dataset`)

#### T28 — Seed: admin + data CSV dengan penggeseran tanggal · M · [Sequential] · FS (Rifky)
- **Depends on:** T71, T73 (CSV T14 opsional — verifikasi memakai mini-dataset)
- **Ref:** C-01 ("dapat dimuat ke database"), C-08, J-W2 ("Seed data synthetic"); D-14, D-20, §6.3 (operasi destruktif)
- **Deskripsi & kontrak:** `prisma/seed.ts` (perintah seed di `prisma.config.ts`; skrip `db:seed`) dengan skema env **sendiri** (zod): `DATABASE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (≥10), `SEED_DATA_DIR` (def. `<repo>/data/synthetic`), `SEED_ANCHOR_DATE` (def. hari ini WIB), `SEED_ALLOW_RESET`. Langkah: (a) upsert admin (bcryptjs cost 12); (b) baca CSV (`csv-parse`) + `meta.json`, `shift = anchor − dataset_end_date`, geser semua tanggal; (c) **guard**: TRUNCATE hanya bila host DB ∈ {localhost, 127.0.0.1, db} dan `NODE_ENV≠production`, atau `SEED_ALLOW_RESET=true`; (d) insert `createMany` per ≤1000 baris dalam transaksi ber-`timeout` 120 s; ID CSV dipakai apa adanya (D-27); (e) buat `reminder_status_events` dari timestamp (created→SCHEDULED, sent_at→SENT, closed_at→RESPONDED/NO_RESPONSE); set `history_changed_at`. Tambah variabel seed ke `.env.example`.
- **Files:** `backend/prisma/seed.ts`, `backend/tests/seed.test.ts`, `backend/.env.example`
- **AC:** (1) jumlah baris DB = jumlah baris CSV per tabel (mini-dataset) & ID sama dengan CSV; (2) tanggal tergeser tepat `shift` hari; (3) password admin tersimpan sebagai hash bcrypt; seed dua kali → hasil identik; (4) host DB non-lokal tanpa `SEED_ALLOW_RESET` → seed menolak sebelum menyentuh data; (5) server (`env.ts`) tetap start tanpa variabel `ADMIN_*`.
- **Verify:** `npm --prefix backend test -- tests/seed.test.ts && SEED_DATA_DIR=tests/fixtures/mini-dataset npm --prefix backend run db:seed`

#### T29 — API autentikasi (login/logout/me) + rate limit · M · [Sequential] · FS
- **Depends on:** T10, T71, Q-03
- **Ref:** C-08, S-07, U-01; §5.5 (Auth), §6.3
- **Deskripsi & kontrak:** `auth.service.ts`: cari admin by email (lowercase), `bcrypt.compare` (tetap jalankan compare dengan hash dummy saat email tidak ada → waktu respons seragam), `signSession(admin)` (`jwt.sign({sub, email})`; juga dipakai test lain untuk membuat cookie tanpa login berulang). `auth.routes.ts`: `POST /login` (zod: email valid, password 1..200; kosong → 422 dengan `fieldErrors` berbahasa Indonesia), set cookie §5.5; `POST /logout` → 204 + clear cookie; `GET /me`. `require-auth.ts`: verifikasi cookie → `res.locals.admin` + accessor bertipe `getAdmin(res)` (D-26); gagal → 401 `UNAUTHENTICATED`. Rate limiter login: 10 percobaan **gagal** per 15 menit per email+IP (`skipSuccessfulRequests: true`) → 429 `RATE_LIMITED`; `app.set('trust proxy', env.TRUST_PROXY_HOPS)`. Pasang `cookie-parser`, router auth, dan `requireAuth` untuk seluruh `/api` kecuali `health`/`auth/login` di `app.ts`.
- **Files:** `backend/src/modules/auth/auth.routes.ts`, `backend/src/modules/auth/auth.service.ts`, `backend/src/middleware/require-auth.ts`, `backend/src/app.ts`, `backend/tests/auth.test.ts`
- **AC:** (1) kredensial benar → 200 `{admin:{id,email,name}}` + `Set-Cookie` berisi `HttpOnly` & `SameSite=Lax` (dan `Secure` saat `NODE_ENV=production`); (2) password salah & email tak terdaftar → 401 dengan pesan **identik**; (3) field kosong → 422 `fieldErrors.email/password`; (4) percobaan **gagal** ke-11 untuk email yang sama dalam 15 menit → 429 (login sukses tidak dihitung); (5) `GET /api/auth/me` tanpa cookie / token kedaluwarsa / tanda tangan salah → 401; respons tidak pernah memuat `passwordHash`.
- **Verify:** `npm --prefix backend test -- tests/auth.test.ts`

#### T30 — Web: API client, AuthProvider, halaman Login & routing terlindungi · M · [Sequential] · FS
- **Depends on:** T72, T29, Q-03, Q-17
- **Ref:** C-09, U-01, F-1; Q-17; `docs/ui/screens.md`
- **Deskripsi & kontrak:** `lib/api.ts`: `apiFetch<T>(path, init)` (JSON, `credentials:'same-origin'`, parse error §5.5 → `ApiError{status,code,message,fieldErrors}`; 401 global → event logout). `auth/AuthProvider.tsx`: `useAuth()` (`admin`, `login`, `logout`, status loading) via `GET /api/auth/me`. `pages/LoginPage.tsx`: form email+password berlabel, tombol submit disabled saat loading, pesan error ramah (`role="alert"`), redirect ke `/` setelah sukses. `App.tsx`: `QueryClientProvider`, `BrowserRouter`, route publik `/login`, route terlindungi (redirect ke `/login` bila belum login).
- **Files:** `web/src/lib/api.ts`, `web/src/auth/AuthProvider.tsx`, `web/src/pages/LoginPage.tsx`, `web/src/App.tsx`, `web/src/pages/LoginPage.test.tsx`
- **AC:** (1) login sukses (fetch di-mock) → navigasi ke `/`; (2) 401 → pesan "Email atau kata sandi salah" terlihat di `role="alert"`; (3) field kosong → pesan validasi per field (dari HTML5 `required` dan dari 422); (4) akses route terlindungi tanpa sesi → `/login`.
- **Verify:** `npm --prefix web test -- src/pages/LoginPage.test.tsx && npm --prefix web run typecheck`

#### T31 — Web: App shell responsif & primitif UI · S · [Sequential] · FS
- **Depends on:** T30
- **Ref:** C-09, U-12; skill `frontend-ui-engineering`
- **Deskripsi & kontrak:** `AppShell.tsx`: skip link, header (nama app, nav: Jadwal, Customer, Reminder, [Dashboard bila ada], tombol Keluar), nav menjadi menu tombol `aria-expanded` di <768 px, `<main>` landmark. `ui.tsx`: `Button` (variant primary/secondary/danger, state disabled/loading), `Field` (label + input/select/textarea + pesan error `aria-describedby`), `Skeleton`, `EmptyState`, `ErrorState` (pesan + tombol Coba lagi), `ConfirmDialog` (native `<dialog>`, fokus awal di tombol batal, Esc menutup). Halaman `/` = Jadwal Mendatang (diisi T36); sampai T36 route `/` menampilkan shell + `EmptyState` (bukan stub kode — komponen nyata).
- **Files:** `web/src/components/AppShell.tsx`, `web/src/components/ui.tsx`, `web/src/components/ui.test.tsx`, `web/src/App.tsx`
- **AC:** (1) semua kontrol dapat dijangkau dengan Tab & label terbaca (`getByRole`/`getByLabelText`); (2) `ConfirmDialog` memanggil `onConfirm` hanya pada tombol konfirmasi & menutup dengan Esc; (3) `Field` menampilkan error & menghubungkannya via `aria-describedby`; (4) tombol Keluar memanggil logout.
- **Verify:** `npm --prefix web test -- src/components/ui.test.tsx`

#### T77 — Web: helper format tanggal/jam WIB · XS · [Sequential] · FS
- **Depends on:** T72
- **Ref:** D-03, U-03, C-11
- **Deskripsi & kontrak:** `src/lib/format.ts`: `formatTanggal(iso)`, `formatJam(iso)` ("07.00"), `formatTanggalJam(iso)`, `toDateKeyWib(iso)` (YYYY-MM-DD untuk pengelompokan) — semuanya lewat `Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta' })`; input tidak valid → "—". Dipakai T36, T45, T76, T47.
- **Files:** `web/src/lib/format.ts`, `web/src/lib/format.test.ts`
- **AC:** (1) `2026-12-08T00:00:00Z` → tanggal 8 Desember 2026 (Selasa) & jam "07.00" walau `TZ=UTC` (T72); (2) `2026-12-07T17:30:00Z` dikelompokkan ke `2026-12-08`; (3) input tidak valid → "—" tanpa exception.
- **Verify:** `npm --prefix web test -- src/lib/format.test.ts`

#### T32 — API customers: CRUD + list filter/urut/pagination · M · [Sequential] · FS
- **Depends on:** T29, Q-05, Q-10, Q-13
- **Ref:** C-08, C-09, C-10, U-02, U-10; §5.5; D-15
- **Deskripsi & kontrak:** Skema zod: `name` trim 1..100 wajib; `phone` wajib → normalisasi (hapus spasi/`-`, `+62`/`0` → `62`), harus `^62\d{8,13}$` (huruf → 422 "Nomor telepon hanya boleh berisi angka"); `segment` enum; `remainingSessions` int 0..500 (def 0); `joinedAt` tanggal ≤ hari ini (def hari ini). List: `q` (ILIKE nama atau telepon), `segment`, `priority` (`NONE` = belum ada prediksi), `needsFollowUp=true` (reminder tertutup terakhir = `NO_RESPONSE`; F-1), `sortBy` priority|name|createdAt, `sortOrder`, pagination. Item list: `id, name, phone, segment, remainingSessions, lastVisitAt, lastReminderStatus, priority{label, probabilities, predictedAt, isStale (aturan §5.1)}|null`. PATCH parsial (ubah `joinedAt` → set `history_changed_at`); DELETE 204 (cascade); `:id` via `parseId` (bukan UUID → 404). Telepon duplikat → 409 `PHONE_TAKEN`. `lib/pagination.ts` (parse & bentuk respons).
- **Files:** `backend/src/modules/customers/customers.routes.ts`, `backend/src/modules/customers/customers.service.ts`, `backend/src/lib/pagination.ts`, `backend/src/app.ts`, `backend/tests/customers.test.ts`
- **AC:** (1) data lengkap → 201 & muncul di list; (2) nama kosong / telepon berisi huruf → 422 dengan `fieldErrors` field terkait; (3) `0812-3456-7890` tersimpan sebagai `6281234567890`; (4) `priority=HIGH&sortBy=name` hanya mengembalikan HIGH terurut nama; `sortBy=priority` mengikuti D-15; (5) PATCH & DELETE tersimpan; id tidak ada/bukan UUID → 404; tanpa cookie → 401; `needsFollowUp=true` hanya mengembalikan customer dengan reminder tertutup terakhir `NO_RESPONSE`.
- **Verify:** `npm --prefix backend test -- tests/customers.test.ts`

#### T33 — Web: halaman daftar customer (prioritas) · M · [Sequential] · FS
- **Depends on:** T31, T32
- **Ref:** C-09, C-10, U-10, U-12, F-1, UC-I2, UC-N5
- **Deskripsi & kontrak:** `CustomersPage.tsx`: filter (prioritas, segmen, toggle "Perlu follow-up"), pencarian (debounce 300 ms), urut (Prioritas/Nama), pagination — semua di URL search params. Tabel (≥768 px) / daftar kartu (<768 px): nama (link ke detail), segmen, label prioritas, kunjungan terakhir, status reminder terakhir, sisa sesi. `PriorityBadge.tsx`: teks "Tinggi/Sedang/Rendah/Belum ada" + warna token + ikon/bentuk (tidak hanya warna); indikator "perlu diperbarui" bila `isStale`. Di atas daftar: catatan singkat "Prioritas adalah rekomendasi model, bukan keputusan final" (X-6, UC-N5). `api/customers.ts`: fungsi query/mutasi. State: skeleton, empty ("Belum ada customer" + tombol Tambah), error + Coba lagi.
- **Files:** `web/src/pages/CustomersPage.tsx`, `web/src/components/PriorityBadge.tsx`, `web/src/api/customers.ts`, `web/src/App.tsx`, `web/src/pages/CustomersPage.test.tsx`
- **AC:** (1) memilih filter High mengubah URL `?priority=HIGH` dan memanggil API dengan parameter itu; (2) badge memuat teks label (bisa ditemukan `getByText('Tinggi')`); (3) empty & error state tampil sesuai respons mock; (4) pagination next/prev mengubah `page`; (5) catatan "bukan keputusan final" tampil di halaman.
- **Verify:** `npm --prefix web test -- src/pages/CustomersPage.test.tsx`

#### T34 — Web: form customer tambah/ubah/hapus · M · [Sequential] · FS
- **Depends on:** T33, Q-10
- **Ref:** C-09, U-02
- **Deskripsi & kontrak:** `CustomerForm.tsx` (dialog/halaman): field nama, telepon (`inputMode="tel"`, hint format), segmen (select), sisa sesi, tanggal bergabung; validasi HTML5 dasar + tampilkan `fieldErrors` 422 per field; submit → invalidate query list. Aksi ubah & hapus (dengan `ConfirmDialog` "Hapus customer akan menghapus histori jadwal & reminder-nya") dari daftar.
- **Files:** `web/src/components/CustomerForm.tsx`, `web/src/components/CustomerForm.test.tsx`, `web/src/pages/CustomersPage.tsx`, `web/src/api/customers.ts`
- **AC:** (1) submit valid memanggil POST & menutup form; (2) 422 telepon → pesan tampil di bawah field telepon & fokus ke field pertama yang error; (3) hapus hanya terjadi setelah konfirmasi; (4) edit memprefill nilai lama.
- **Verify:** `npm --prefix web test -- src/components/CustomerForm.test.tsx`

#### T35 — API jadwal: CRUD + validasi waktu WIB · M · [Sequential] · FS
- **Depends on:** T29, Q-13
- **Ref:** C-08, C-09, U-03; D-03, D-18
- **Deskripsi & kontrak:** `lib/time.ts`: `toInstant(date,time)` (WIB), `toWibParts(Date) -> {date,time}`, `isPast(instant, now)`. Skema: `className` 1..100, `sessionType`, `date` `YYYY-MM-DD` valid, `time` `HH:MM` **wajib** (kosong → 422 "Jam wajib diisi"), `durationMinutes` 15..240, `coachName?`/`location?` ≤100, `capacity?` 1..100. Gabungan tanggal+jam ≤ sekarang → 422 `SCHEDULE_IN_PAST` (create & PATCH yang mengubah waktu). List: default `from=now`, `to?`, urut `startsAt asc`, `participantCount`. DELETE 204 (cascade) + set `history_changed_at` semua peserta dalam transaksi yang sama; jadwal yang sudah mulai **dan** punya kehadiran ATTENDED/NO_SHOW → reschedule/hapus 409 `SCHEDULE_LOCKED` (Q-13); `:id` via `parseId`. Respons memuat `date`, `time` (WIB) & `startsAt` (ISO).
- **Files:** `backend/src/lib/time.ts`, `backend/src/modules/schedules/schedules.routes.ts`, `backend/src/modules/schedules/schedules.service.ts`, `backend/src/app.ts`, `backend/tests/schedules.test.ts`
- **AC:** (1) jadwal besok 07:00 → 201, `startsAt` = `…T00:00:00.000Z`; (2) tanggal kemarin, atau hari ini dengan jam yang sudah lewat → 422; (3) jam kosong → 422 `fieldErrors.time`; (4) list default hanya jadwal mendatang, urut waktu; (5) PATCH ke waktu lampau → 422; hapus/reschedule jadwal lampau berkehadiran tercatat → 409 `SCHEDULE_LOCKED`.
- **Verify:** `npm --prefix backend test -- tests/schedules.test.ts`

#### T36 — Web: halaman Jadwal Mendatang + form jadwal · M · [Sequential] · FS
- **Depends on:** T31, T35, T77, Q-17
- **Ref:** C-09, U-03, F-1 ("membuka jadwal group class/sesi mendatang"), Q-17
- **Deskripsi & kontrak:** `SchedulesPage.tsx` (route `/`): daftar jadwal dikelompokkan per tanggal (WIB), toggle "tampilkan yang sudah lewat", tombol Tambah jadwal; tiap item → link detail, jumlah peserta. `ScheduleForm.tsx`: kelas, tipe sesi, tanggal (`min` = hari ini), jam (wajib), durasi, pelatih, lokasi, kapasitas; tampilkan 422 per field; mode edit = reschedule (peringatan: "Draft reminder yang belum dikirim akan ditandai perlu diperbarui"). Hapus via `ConfirmDialog`.
- **Files:** `web/src/pages/SchedulesPage.tsx`, `web/src/components/ScheduleForm.tsx`, `web/src/pages/SchedulesPage.test.tsx`, `web/src/api/schedules.ts`, `web/src/App.tsx`
- **AC:** (1) submit tanpa jam diblokir & menampilkan pesan; (2) 422 `SCHEDULE_IN_PAST` tampil sebagai pesan di field tanggal; (3) mode edit menampilkan peringatan reschedule; (4) daftar kosong → empty state dengan aksi Tambah.
- **Verify:** `npm --prefix web test -- src/pages/SchedulesPage.test.tsx`

#### T37 — API peserta jadwal & kehadiran · M · [Sequential] · FS
- **Depends on:** T35, T32, Q-09
- **Ref:** C-08, U-03 ("tambahkan customer" → reminder Scheduled), A-2, C-03 (kehadiran); D-18
- **Deskripsi & kontrak:** `POST /api/schedules/:id/participants {customerId}`: satu transaksi → booking `BOOKED` + reminder `REMINDER/SCHEDULED` + event `null→SCHEDULED`; duplikat 409 `ALREADY_PARTICIPANT`; kapasitas penuh 409 `CAPACITY_FULL`; jadwal lampau 422 `SCHEDULE_IN_PAST`. `DELETE …/participants/:customerId`: hapus booking + reminder SCHEDULED pasangan tsb. `PATCH /api/bookings/:id {attendance}`: `ATTENDED`/`NO_SHOW` hanya bila `startsAt ≤ now` (else 422), `CANCELLED`/`BOOKED` kapan saja; set `customers.history_changed_at`. `GET /api/schedules/:id` diperluas: `participants[{bookingId, customer{id,name,segment,phone}, attendance, priority, reminders[{id,type,status}]}]`.
- **Files:** `backend/src/modules/bookings/bookings.routes.ts`, `backend/src/modules/bookings/bookings.service.ts`, `backend/src/modules/schedules/schedules.service.ts`, `backend/src/app.ts`, `backend/tests/bookings.test.ts`
- **AC:** (1) tambah peserta → 201, reminder berstatus SCHEDULED & ada 1 event; (2) duplikat → 409, kapasitas → 409; (3) ATTENDED untuk sesi masa depan → 422; ATTENDED untuk sesi lampau → 200 & `history_changed_at` berubah; (4) detail jadwal memuat peserta beserta prioritas & reminder; (5) kegagalan di tengah transaksi tidak meninggalkan booking tanpa reminder.
- **Verify:** `npm --prefix backend test -- tests/bookings.test.ts`

#### T38 — Web: halaman detail jadwal (peserta, prioritas, kehadiran) · M · [Sequential] · FS
- **Depends on:** T33, T36, T37, Q-09
- **Ref:** F-1 ("melihat daftar customer beserta label prioritas"), C-09, C-10, U-03
- **Deskripsi & kontrak:** `ScheduleDetailPage.tsx` (`/schedules/:id`): info jadwal (tanggal/jam WIB, kelas, lokasi, pelatih, kapasitas), daftar peserta diurutkan prioritas (badge), status reminder per peserta, select kehadiran (hanya opsi valid), aksi "Buka reminder" (link `/reminders/:id`), "Keluarkan" (konfirmasi). `AddParticipant.tsx`: input pencarian customer (memanggil `GET /api/customers?q=`), pilih → POST; tampilkan 409 sebagai pesan.
- **Files:** `web/src/pages/ScheduleDetailPage.tsx`, `web/src/components/AddParticipant.tsx`, `web/src/pages/ScheduleDetailPage.test.tsx`, `web/src/api/schedules.ts`, `web/src/App.tsx`
- **AC:** (1) peserta HIGH tampil di atas; (2) menambah peserta duplikat menampilkan pesan 409; (3) select kehadiran untuk sesi mendatang hanya menawarkan BOOKED/CANCELLED; (4) link reminder menuju `/reminders/:id`.
- **Verify:** `npm --prefix web test -- src/pages/ScheduleDetailPage.test.tsx`

#### T39 — API reminder: CRUD · M · [Sequential] · FS
- **Depends on:** T37
- **Ref:** C-08, C-09 ("kelola reminder"), U-03
- **Deskripsi & kontrak:** `GET /api/reminders` (filter `status,type,scheduleId,customerId,from,to` atas `schedule.startsAt`; pagination; item: id, type, status, customer{id,name}, schedule{id,className,date,time}, hasDraft, draftIsStale, sentAt, closedAt). `POST {customerId, scheduleId, type}` → 201 SCHEDULED + event `null→SCHEDULED` (customer/jadwal tidak ada → 404; jadwal lampau → 422). `GET /:id` → reminder + customer + schedule + draft|null + events (urut waktu). `PATCH /:id {type?, scheduleId?}` hanya saat SCHEDULED (else 409 `REMINDER_LOCKED`); ganti jadwal → draft ditandai stale. `DELETE /:id` → 204 hanya untuk `SCHEDULED`; status lain → 409 `REMINDER_LOCKED` (log status dilindungi, C-11); `:id` via `parseId`.
- **Files:** `backend/src/modules/reminders/reminders.routes.ts`, `backend/src/modules/reminders/reminders.service.ts`, `backend/src/app.ts`, `backend/tests/reminders.test.ts`
- **AC:** (1) create → 201 + 1 event SCHEDULED; (2) filter `status=SCHEDULED&scheduleId=…` benar; (3) PATCH saat SENT → 409; (4) GET detail memuat events terurut & draft; (5) DELETE reminder SCHEDULED → 204 & GET berikutnya 404; DELETE reminder SENT → 409.
- **Verify:** `npm --prefix backend test -- tests/reminders.test.ts`

#### T40 — Mesin status reminder + endpoint transisi atomik · M · [Sequential] · FS
- **Depends on:** T39, Q-07
- **Ref:** C-11, U-04, A-6; §5.1; D-08
- **Deskripsi & kontrak:** `status-machine.ts` (murni): `ALLOWED: Record<Status, Status[]>`, `assertTransition(from,to)` → `INVALID_TRANSITION`. `POST /api/reminders/:id/status {to}`: dalam transaksi → (bila `to=SENT`) pastikan draft ada, `content.trim()` tidak kosong, `isStale=false`, else 422 `DRAFT_REQUIRED`; `UPDATE reminders SET status=to, sent_at|closed_at=now() WHERE id=? AND status=from`; 0 baris → 409 `STATUS_CONFLICT`; insert event (`changedByAdminId`); `customers.history_changed_at=now()`. Respons: reminder + events.
- **Files:** `backend/src/modules/reminders/status-machine.ts`, `backend/src/modules/reminders/reminders.routes.ts`, `backend/src/modules/reminders/reminders.service.ts`, `backend/tests/status-machine.test.ts`, `backend/tests/reminders.status.test.ts`
- **AC:** (1) SCHEDULED→SENT→RESPONDED sukses, `sent_at`/`closed_at` terisi, 3 event tercatat dengan waktu; (2) SENT→NO_RESPONSE sukses; (3) SCHEDULED→RESPONDED, RESPONDED→SENT, NO_RESPONSE→RESPONDED → 422 `INVALID_TRANSITION` (tabel lengkap 4×4 diuji di unit test); (4) SENT tanpa draft / draft stale → 422 `DRAFT_REQUIRED`; (5) dua permintaan SENT paralel → tepat satu 200, satu 409.
- **Verify:** `npm --prefix backend test -- tests/status-machine.test.ts tests/reminders.status.test.ts`

#### T41 — API simpan draft · S · [Sequential] · FS
- **Depends on:** T39
- **Ref:** C-11, U-09, A-5; D-07
- **Deskripsi & kontrak:** `PUT /api/reminders/:id/draft {content, source?}`: `content` di-trim; kosong → 422 `DRAFT_EMPTY` ("Draft tidak boleh kosong"); >1000 → 422; `source` default `MANUAL`; upsert 1:1; set `isStale=false`; reminder ≠ SCHEDULED → 409 `REMINDER_LOCKED` (draft yang sudah dikirim dibekukan sebagai catatan).
- **Files:** `backend/src/modules/drafts/drafts.routes.ts`, `backend/src/modules/drafts/drafts.service.ts`, `backend/src/app.ts`, `backend/tests/drafts.test.ts`
- **AC:** (1) simpan → 200 & `GET /api/reminders/:id` memuat konten baru; (2) `"   "` → 422 `DRAFT_EMPTY` dan draft lama tidak berubah; (3) simpan ulang menghapus status stale; (4) setelah SENT → 409.
- **Verify:** `npm --prefix backend test -- tests/drafts.test.ts`

#### T42 — Reschedule: reminder terkait ikut diperbarui · S · [Sequential] · FS
- **Depends on:** T35, T40, T41, Q-08
- **Ref:** U-03 ("reminder terkait ikut diperbarui saat jadwal berubah"), R-5
- **Deskripsi & kontrak:** di `schedules.service.update`: bila `startsAt` berubah → dalam transaksi yang sama set `drafts.is_stale=true` untuk semua reminder `SCHEDULED` jadwal tsb. Reminder mengacu jadwal by reference sehingga tanggal/jam baru langsung terlihat; reminder `SENT/RESPONDED/NO_RESPONSE` tidak diubah (histori).
- **Files:** `backend/src/modules/schedules/schedules.service.ts`, `backend/tests/schedules.reschedule.test.ts`
- **AC:** (1) setelah reschedule, `GET /api/reminders?scheduleId=` menampilkan tanggal/jam baru; (2) draft reminder SCHEDULED → `isStale=true`, SENT tidak tersentuh; (3) mengubah hanya lokasi/pelatih tidak menandai stale; (4) SENT ditolak (DRAFT_REQUIRED) sampai draft disimpan ulang.
- **Verify:** `npm --prefix backend test -- tests/schedules.reschedule.test.ts`

#### T43 — Web: halaman daftar reminder · M · [Sequential] · FS
- **Depends on:** T31, T33, T39
- **Ref:** C-09, C-11
- **Deskripsi & kontrak:** `RemindersPage.tsx` (`/reminders`): filter status (tab/segmented control berlabel teks), tipe, rentang tanggal; daftar (tabel/kartu) dengan badge status (teks + ikon), indikator "Draft perlu diperbarui"; tombol Tambah reminder (pilih customer via pencarian + pilih jadwal mendatang + tipe); hapus dengan konfirmasi. `api/reminders.ts`.
- **Files:** `web/src/pages/RemindersPage.tsx`, `web/src/api/reminders.ts`, `web/src/pages/RemindersPage.test.tsx`, `web/src/App.tsx`
- **AC:** (1) filter status mengubah query & URL; (2) indikator stale tampil sebagai teks; (3) form tambah mengirim `{customerId, scheduleId, type}` dan menampilkan 422/404 dengan pesan; (4) empty/error state ada.
- **Verify:** `npm --prefix web test -- src/pages/RemindersPage.test.tsx`

#### T44 — Web: komponen editor draft (tinjau, sunting, simpan) · S · [Sequential] · FS
- **Depends on:** T31, T41
- **Ref:** C-11, U-09, A-5
- **Deskripsi & kontrak:** `DraftEditor.tsx` props `{reminderId, draft, locked}`: `<textarea>` berlabel, penghitung karakter (maks 1000), badge sumber (AI Gemini / Template / Manual), banner stale ("Jadwal berubah — tinjau & simpan ulang draft"), tombol Simpan **disabled** bila `content.trim()===''` atau (tidak ada perubahan **dan** draft tidak stale) — draft stale bisa disimpan ulang apa adanya ("Tinjau & simpan ulang"); tampilkan 422/409; mode `locked` (status ≠ SCHEDULED) read-only. (Tombol "Buat Draft" ditambahkan di T53.) `api/drafts.ts`.
- **Files:** `web/src/components/DraftEditor.tsx`, `web/src/components/DraftEditor.test.tsx`, `web/src/api/drafts.ts`
- **AC:** (1) mengosongkan isi menonaktifkan Simpan; draft stale dapat disimpan ulang tanpa mengubah teks; (2) simpan memanggil `PUT` dengan konten ter-edit & menampilkan "Tersimpan"; (3) banner stale tampil bila `isStale`; (4) mode locked tidak bisa diedit.
- **Verify:** `npm --prefix web test -- src/components/DraftEditor.test.tsx`

#### T45 — Web: halaman detail reminder + aksi status + timeline · M · [Sequential] · FS
- **Depends on:** T40, T43, T44, T77, Q-07
- **Ref:** C-11, U-04, U-09, F-1, A-6
- **Deskripsi & kontrak:** `ReminderDetailPage.tsx` (`/reminders/:id`): ringkasan customer (link) & jadwal (format WIB, T77), `DraftEditor`, `StatusActions` (timeline & form ubah ditambahkan T76). `StatusActions.tsx`: hanya menampilkan transisi valid dari status saat ini (SCHEDULED: "Tandai Terkirim"; SENT: "Tandai Direspons" / "Tandai Tidak Merespons"), konfirmasi sebelum aksi, pesan 422 `DRAFT_REQUIRED`/409. `api/reminders.ts` ditambah `getReminder`, `changeStatus`.
- **Files:** `web/src/pages/ReminderDetailPage.tsx`, `web/src/components/StatusActions.tsx`, `web/src/components/StatusActions.test.tsx`, `web/src/api/reminders.ts`, `web/src/App.tsx`
- **AC:** (1) pada SCHEDULED tidak ada tombol Responded (U-04); (2) DRAFT_REQUIRED menampilkan "Simpan draft terlebih dahulu"; (3) setelah aksi sukses, status di halaman berubah tanpa reload; (4) status final (RESPONDED/NO_RESPONSE) tidak menampilkan aksi.
- **Verify:** `npm --prefix web test -- src/components/StatusActions.test.tsx`

#### T76 — Web: timeline status & form ubah reminder · S · [Sequential] · FS
- **Depends on:** T45, T77
- **Ref:** C-09 ("mengubah" reminder), C-11 ("tercatat beserta waktunya"), U-04
- **Deskripsi & kontrak:** `StatusTimeline.tsx`: `<ol>` event (status + waktu WIB via `formatTanggalJam` + admin). `ReminderEditForm.tsx`: ubah tipe & jadwal (pilih jadwal mendatang) untuk reminder `SCHEDULED` → `PATCH /api/reminders/:id` (`updateReminder` di `api/reminders.ts`); tampilkan 409 `REMINDER_LOCKED`; peringatan bahwa mengganti jadwal menandai draft perlu ditinjau. Keduanya dipasang di `ReminderDetailPage`.
- **Files:** `web/src/components/StatusTimeline.tsx`, `web/src/components/ReminderEditForm.tsx`, `web/src/components/ReminderEditForm.test.tsx`, `web/src/pages/ReminderDetailPage.tsx`, `web/src/api/reminders.ts`
- **AC:** (1) timeline menampilkan setiap event dengan waktu WIB terurut; (2) form ubah hanya tersedia saat SCHEDULED; (3) submit mengirim PATCH dan 409 tampil sebagai pesan; (4) setelah ganti jadwal, editor menampilkan banner stale.
- **Verify:** `npm --prefix web test -- src/components/ReminderEditForm.test.tsx`

#### T46 — API detail customer (histori lengkap) · S · [Sequential] · FS
- **Depends on:** T32, T40
- **Ref:** C-10 ("informasi jadwal, histori, dan status follow-up"), F-1
- **Deskripsi & kontrak:** `GET /api/customers/:id` diperluas: `customer`, `priority` (label, probabilitas, predictedAt, isStale, topFactors|null), `priority.features` (snapshot fitur prediksi terakhir — satu-satunya sumber angka statistik, tanpa perhitungan kedua), `upcomingSchedules` (booking mendatang), `bookings` (≤50 terbaru: tanggal, kelas, kehadiran), `reminders` (≤50 terbaru: type, status, jadwal, hasDraft, events).
- **Files:** `backend/src/modules/customers/customers.service.ts`, `backend/src/modules/customers/customers.routes.ts`, `backend/tests/customers.detail.test.ts`
- **AC:** (1) respons memuat 5 bagian di atas dengan urutan terbaru dulu; (2) maksimal 50 item per daftar; (3) customer tak ada → 404; (4) query tidak N+1 (≤5 query; diuji dengan menghitung log query Prisma).
- **Verify:** `npm --prefix backend test -- tests/customers.detail.test.ts`

#### T47 — Web: halaman detail customer · M · [Sequential] · FS
- **Depends on:** T33, T46, T76
- **Ref:** C-10, F-1, U-10
- **Deskripsi & kontrak:** `CustomerDetailPage.tsx` (`/customers/:id`): kartu profil (nama, segmen, telepon, sisa sesi), kartu prioritas (badge, probabilitas tiap kelas dalam teks %, angka statistik dari `priority.features`, waktu prediksi, indikator stale, slot faktor untuk C-15), jadwal mendatang, histori kehadiran, daftar reminder + `StatusTimeline`, aksi "Buat reminder follow-up" (prefill customer). Layout satu kolom <768 px, dua kolom ≥1024 px.
- **Files:** `web/src/pages/CustomerDetailPage.tsx`, `web/src/pages/CustomerDetailPage.test.tsx`, `web/src/api/customers.ts`, `web/src/App.tsx`
- **AC:** (1) probabilitas tampil sebagai teks persen (bukan hanya grafik/warna); (2) histori & reminder tampil dengan empty state masing-masing; (3) link reminder menuju detail reminder; (4) 404 → halaman "Customer tidak ditemukan"; kartu prioritas memuat catatan "Rekomendasi, bukan keputusan otomatis" (X-6).
- **Verify:** `npm --prefix web test -- src/pages/CustomerDetailPage.test.tsx`

#### T80 — Harness E2E Playwright terisolasi · M · [Sequential] · FS
- **Depends on:** T28, T30
- **Ref:** C-12, U-11, U-12; §3.3, D-30
- **Deskripsi & kontrak:** Pasang `@playwright/test` (devDependency `web`, versi di-pin) dan `playwright.config.ts` dengan dua mode. **Mode lokal** (default, `E2E_BASE_URL` kosong) = stack E2E yang terpisah dari stack dev manusia: DB `gymnasyum_e2e` di Postgres compose (`localhost:5433`; dibuat bila belum ada dengan `CREATE DATABASE`, lalu `prisma migrate deploy` + seed `data/synthetic` dengan anchor hari ini WIB; DB harus siap sebelum backend start — verifikasi urutan `webServer` vs `globalSetup`), backend `:3100` & web `:5174 --strictPort` lewat `webServer` (`reuseExistingServer: false`; port terpakai → gagal cepat dengan pesan jelas). **Semua** env backend & Prisma diberikan eksplisit (`DATABASE_URL=…/gymnasyum_e2e`, `JWT_SECRET` & `AI_SERVICE_API_KEY` acak per run, `AI_SERVICE_URL=http://127.0.0.1:8001`) — `dotenv` tidak menimpa env yang sudah ada, jadi `backend/.env` milik manusia tidak terpakai. Admin E2E (`e2e-admin@gymnasyum.local`, password acak per run) dibagikan ke worker lewat `process.env` dan tidak pernah dicetak/di-log/di-commit. `vite.config.ts`: target proxy `/api` dari `E2E_API_TARGET` (default `http://localhost:3000`). **Mode remote** (`E2E_BASE_URL` diisi): tanpa `webServer` & tanpa seed; `E2E_ADMIN_EMAIL`/`E2E_ADMIN_PASSWORD` wajib (gagal cepat); `trace: 'off'` agar password admin asli tidak terekam. Umum: chromium, `trace: 'on-first-retry'` (mode lokal), `screenshot: 'only-on-failure'`, timeout 60 s; `web/playwright-report/` & `web/test-results/` di-`.gitignore`; `web/.env.example` menjelaskan variabel E2E. `e2e/auth.spec.ts` (smoke): kunjungan tanpa sesi → `/login`; password salah → pesan galat; login benar → app shell; logout → `/login`. Tanpa `waitForTimeout`, `test.only`, atau `test.skip`.
- **Files:** `web/playwright.config.ts`, `web/e2e/global-setup.ts`, `web/e2e/auth.spec.ts`, `web/vite.config.ts`, `web/package.json`, `web/.env.example`, `.gitignore`
- **AC:** (1) `npm --prefix web run e2e -- e2e/auth.spec.ts` hijau dari keadaan bersih (DB `gymnasyum_e2e` belum ada) dan hijau lagi pada run kedua; (2) jumlah baris tiap tabel di DB `gymnasyum` & `gymnasyum_test` sama sebelum dan sesudah run (dicek & dilaporkan); (3) password admin tidak tercetak di output terminal; mode remote men-set `trace: 'off'`; (4) mode remote tanpa kredensial → exit ≠ 0 dengan pesan jelas; (5) `npm --prefix web test` (Vitest) tetap hijau dan tidak menjalankan `e2e/**`.
- **Verify:** `npm --prefix web exec -- playwright install chromium && npm --prefix web run e2e -- e2e/auth.spec.ts && npm --prefix web test`

#### T81 — E2E alur admin Phase 4 & responsif · M · [Sequential] · FS
- **Depends on:** T80, T34, T36, T38, T42, T45, T47, T76
- **Ref:** C-08..C-11, U-01..U-04, U-09, U-11, U-12, F-1, UC-I9
- **Deskripsi & kontrak:** `e2e/admin-flow.spec.ts` — satu `test` per butir alur Checkpoint Phase 4, bernama sama dengan butirnya agar laporan bisa dipetakan 1:1: (a) buat jadwal besok (nama berawalan "E2E ") → tambah peserta → reminder `SCHEDULED`; (b) buka reminder → tulis & simpan draft → Tandai Terkirim → Tandai Direspons, timeline memuat 3 status berwaktu; (c) reminder lain → Terkirim → Tidak Merespons; (d) di `SCHEDULED` tombol Direspons tidak ada **dan** `page.request.post('/api/reminders/:id/status', {data:{to:'RESPONDED'}})` → 422 `INVALID_TRANSITION`; (e) ubah jam jadwal → draft ditandai kedaluwarsa → Tandai Terkirim ditolak/nonaktif → simpan ulang → Terkirim berhasil; (f) ubah tipe reminder `SCHEDULED`; (g) form customer: nama kosong & telepon berhuruf ditolak dengan pesan galat; tambah/ubah/hapus customer "E2E " berhasil; (h) filter "Perlu follow-up" hanya menampilkan customer yang memenuhi kriteria. Data uji dibuat lewat UI dan dibersihkan lewat API di `afterAll` (penting untuk mode remote T56). `e2e/responsive.spec.ts` — untuk 360×740, 768×1024, 1366×768 di semua route yang ada (`/login`, `/`, `/schedules/:id`, `/customers`, `/customers/:id`, `/reminders`, `/reminders/:id`): `document.documentElement.scrollWidth ≤ innerWidth`, navigasi & tombol aksi utama terlihat, screenshot satu halaman penuh ke `web/test-results/screens/<route>-<lebar>.png` untuk ditinjau. Bug yang ditemukan diperbaiki lewat PR `fix` terpisah (Refs task asal) sebelum spec dibuat hijau — **jangan** melemahkan assertion. **Catatan v1.10 (verifikasi Checkpoint 4):** `responsive.spec.ts` mengecek scroll & mengambil screenshot sebelum data route termuat — screenshot `/customers` & `/reminders` setinggi viewport, sehingga cek tanpa-scroll berjalan pada skeleton (dicek ulang verifikator dengan data termuat: 18 kombinasi route × lebar tanpa scroll horizontal). Perbaikan (PR `test(web)`, Refs: T81): tunggu konten route termuat (tidak ada skeleton `.animate-pulse` dan elemen konten pertama tampil) sebelum cek & screenshot; cek aksi utama tiap route terlihat (mis. Tambah jadwal, Tambah customer, Tambah reminder, Buat reminder follow-up); `admin-flow.spec.ts`: pastikan `PUT …/draft` membalas 200 di test reschedule dan tipe tetap `FOLLOW_UP` setelah reload di test ubah tipe.
- **Files:** `web/e2e/admin-flow.spec.ts`, `web/e2e/responsive.spec.ts`, `web/e2e/helpers.ts`
- **AC:** (1) `npm --prefix web run e2e` hijau dua kali berturut-turut; (2) tiap butir alur Checkpoint Phase 4 punya test bernama sama dan lulus; (3) 21 screenshot (7 route × 3 lebar) tersimpan, tanpa scroll horizontal; (4) tidak tersisa data berawalan "E2E " setelah run.
- **Verify:** `npm --prefix web run e2e && npm --prefix web run e2e && npm --prefix web test`

**Checkpoint Phase 4** — lihat `tasks/todo.md`.

### Phase 5 — Integrasi Backend ↔ AI (Lane FS + pendamping AE)

#### T48 — Klien AI di backend + mock AI server · S · [Sequential] · FS + AE (pendamping)
- **Depends on:** T04, T10
- **Ref:** C-08 ("terhubung ke inference API dan modul GenAI"), R-6 (mock API), §5.4; D-05
- **Deskripsi & kontrak:** `lib/ai-client.ts`: `predict(items)` dan `generateDraft(req)`; `fetch` + `AbortSignal.timeout` (`AI_PREDICT_TIMEOUT_MS`, `AI_DRAFT_TIMEOUT_MS`), header `X-API-Key`; pemetaan camelCase↔snake_case; **validasi respons dengan zod** (gagal → `HttpError(502,'AI_BAD_RESPONSE')`); jaringan/timeout/5xx → `HttpError(503,'AI_SERVICE_UNAVAILABLE')`; 401 dari AI → 503 + log "AI key salah" (tanpa nilai key); 4xx lain (mis. 422) → 502 `AI_BAD_RESPONSE` + log detail. `scripts/mock-ai-server.ts` (skrip `mock:ai`, port 8001): melayani `/health`, `/predict` (label deterministik dari fitur, mis. `consecutive_no_response≥2 || days_since_last_visit>21 → HIGH`), `/generate-draft` (memakai template sederhana dengan nama/kelas/tanggal/jam) — bentuk sesuai fixture kontrak.
- **Files:** `backend/src/lib/ai-client.ts`, `backend/tests/ai-client.test.ts`, `backend/scripts/mock-ai-server.ts`
- **AC:** (1) respons fixture `predict_response.json` di-parse sukses; (2) respons cacat (label "URGENT", prob string) → 502; (3) timeout → 503 dalam ≤ timeout+100 ms; (4) mock server menjawab request fixture dengan bentuk yang lolos validasi klien (test integrasi menjalankan mock di port acak).
- **Verify:** `npm --prefix backend test -- tests/ai-client.test.ts`

#### T49 — Perhitungan fitur di backend (parity golden) · M · [Sequential] · FS + DS (review)
- **Depends on:** T03, T11, T40, T48
- **Ref:** A-2, C-03, R-2; §5.2; D-06
- **Deskripsi & kontrak:** `modules/priorities/features.ts`: `computeFeatures(customerIds | 'stale', asOf = new Date())` → satu `prisma.$queryRaw` (tagged template, CTE per fitur, `WHERE starts_at <= asOf`) → `Map<customerId, Features>` dengan nama **snake_case persis kontrak**. Test memuat `contracts/fixtures/features_golden.json` ke DB test lalu membandingkan semua nilai (±1e-6).
- **Files:** `backend/src/modules/priorities/features.ts`, `backend/tests/features.test.ts`
- **AC:** (1) semua customer golden cocok untuk ke-9 fitur (±1e-6); (2) booking masa depan, booking lampau `BOOKED`, reminder SCHEDULED, dan penutupan setelah `asOf` tidak memengaruhi fitur; (3) semua nilai bertipe JS `number` (bukan `BigInt`/`Decimal`/string) dan lolos skema request `/predict` di `ai-client.ts`; (4) 600 customer dihitung < 1 s pada DB lokal; penyebut 0 → 0.0.
- **Verify:** `npm --prefix backend test -- tests/features.test.ts`

#### T50 — API refresh prioritas · M · [Sequential] · FS
- **Depends on:** T48, T49
- **Ref:** A-2, A-3, C-10, U-10, R-7; D-09, D-16, D-17
- **Deskripsi & kontrak:** `priorities.service.ts`: `refresh({customerIds?, force?})` → target = ids yang diberikan, atau semua yang stale (§5.1); kosong → `{updated:0}` tanpa memanggil AI; hitung fitur → `aiClient.predict` per chunk 100 → upsert `priority_predictions` (label, `label_rank`, 3 probabilitas, `model_version`, `features` snapshot, `predicted_at = asOf` — waktu fitur dihitung). `POST /api/priorities/refresh` (zod: `customerIds` uuid[] ≤500, `force` bool). AI gagal → 503 dan prediksi lama **tidak** diubah.
- **Files:** `backend/src/modules/priorities/priorities.service.ts`, `backend/src/modules/priorities/priorities.routes.ts`, `backend/src/app.ts`, `backend/tests/priorities.test.ts`
- **AC:** (1) hanya customer stale yang dikirim ke AI, termasuk prediksi dari hari sebelumnya walau histori tidak berubah; (2) setelah status reminder → NO_RESPONSE, refresh memperbarui `predicted_at` dan snapshot `response_rate_90d`/`consecutive_no_response` (U-10); (3) AI 503 → respons 503 & label lama utuh; (4) 600 customer stale → ≤6 panggilan `/predict`; (5) perubahan histori selama refresh berjalan membuat customer tetap stale sesudahnya.
- **Verify:** `npm --prefix backend test -- tests/priorities.test.ts`

#### T51 — Web: UX refresh prioritas · S · [Sequential] · FS
- **Depends on:** T50, T33, T38
- **Ref:** C-10, U-10, A-2; D-16, D-17
- **Deskripsi & kontrak:** `api/priorities.ts` (`refreshPriorities`). Di `CustomersPage` & `ScheduleDetailPage`: saat mount panggil refresh (non-blocking; list tampil dulu), setelah sukses invalidate query list; tombol "Muat ulang prioritas" (loading state, `aria-live="polite"` "Prioritas diperbarui (N customer)"); 503 → banner `role="status"` "Prioritas belum diperbarui karena layanan AI tidak tersedia. Label terakhir ditampilkan."
- **Files:** `web/src/api/priorities.ts`, `web/src/pages/CustomersPage.tsx`, `web/src/pages/ScheduleDetailPage.tsx`, `web/src/pages/CustomersPage.test.tsx`, `web/src/pages/ScheduleDetailPage.test.tsx`
- **AC:** (1) mount memanggil refresh sekali (tidak berulang per render); (2) 503 menampilkan banner & daftar tetap tampil; (3) tombol muat ulang menampilkan jumlah yang diperbarui.
- **Verify:** `npm --prefix web test -- src/pages/CustomersPage.test.tsx src/pages/ScheduleDetailPage.test.tsx`

#### T52 — API generate draft · S · [Sequential] · FS + AE (pendamping)
- **Depends on:** T48, T50, T41
- **Ref:** A-4, C-07, C-11, U-08; D-07, D-17
- **Deskripsi & kontrak:** `POST /api/reminders/:id/draft/generate`: reminder harus SCHEDULED (else 409); jadwal tidak boleh lampau (422); ambil prioritas — bila tidak ada/stale panggil `refresh({customerIds:[id]})` dulu; bentuk payload `/generate-draft` (nama, segmen, `class_name`, `date`/`time` WIB, lokasi, pelatih, prioritas, `message_type`); kembalikan `{content, source: 'GEMINI'|'TEMPLATE', fallbackReason}` — **tidak disimpan**. AI tidak tersedia → 503 `AI_SERVICE_UNAVAILABLE` dengan pesan "Layanan AI tidak tersedia. Tulis draft secara manual." Perbarui bentuk respons di `contracts/backend-api.md` (§6.4).
- **Files:** `backend/src/modules/drafts/drafts.routes.ts`, `backend/src/modules/drafts/drafts.service.ts`, `backend/tests/drafts.generate.test.ts`, `contracts/backend-api.md`
- **AC:** (1) payload yang dikirim ke AI memuat tanggal & jam WIB yang sama dengan DB (diuji via mock: jadwal 07:00 WIB → `"07:00"`); (2) tidak ada baris `drafts` yang dibuat oleh endpoint ini; (3) reminder SENT → 409; (4) AI down → 503 dengan pesan di atas.
- **Verify:** `npm --prefix backend test -- tests/drafts.generate.test.ts`

#### T53 — Web: tombol "Buat Draft" di editor · S · [Sequential] · FS
- **Depends on:** T52, T44
- **Ref:** F-1, A-4, A-5, C-11, R-4 (draft hanya saat diminta)
- **Deskripsi & kontrak:** Di `DraftEditor`: tombol "Buat Draft dengan AI" (bila sudah ada isi → konfirmasi timpa), loading dengan teks "Membuat draft…" (bisa ≥10 s saat cold start), hasil masuk ke textarea **belum tersimpan** (indikator "Belum disimpan" + sumber), 503 → pesan & fokus ke textarea untuk menulis manual. Tidak ada generate otomatis.
- **Files:** `web/src/components/DraftEditor.tsx`, `web/src/components/DraftEditor.test.tsx`, `web/src/api/drafts.ts`
- **AC:** (1) klik generate mengisi textarea dan menandai "Belum disimpan"; (2) menimpa isi yang ada butuh konfirmasi; (3) 503 menampilkan pesan & textarea tetap bisa diisi lalu disimpan sebagai MANUAL; (4) tombol disabled selama request berjalan (tidak bisa double-submit).
- **Verify:** `npm --prefix web test -- src/components/DraftEditor.test.tsx`

#### T75 — Cek kecocokan fitur & label aplikasi vs pipeline ML pada seluruh dataset · S · [Parallel-Safe] · DS (Gabriel, Rival) + FS
- **Depends on:** T18, T28, T49 (label: T23)
- **Ref:** J-W3 ("Mencocokkan hasil prioritas di aplikasi dengan data"), R-2, C-10
- **Deskripsi & kontrak:** `backend/scripts/export-features.ts` (skrip `export:features`): `computeFeatures('all', asOf)` pada DB hasil seed data penuh → JSON `{as_of, features:{customer_id:{…}}, labels:{customer_id:label}}`. `ml/parity_check.py`: muat CSV yang sama dengan pergeseran tanggal seed yang sama (`SEED_ANCHOR_DATE`, `meta.json`), hitung `ml.features.compute_features` pada `as_of` yang sama, bandingkan per customer per fitur (±1e-6); bila artefak model ada, bandingkan label model offline vs label tersimpan. `docs/data/parity-report.md`: `as_of`, jumlah customer, selisih & penjelasan.
- **Files:** `backend/scripts/export-features.ts`, `ml/parity_check.py`, `docs/data/parity-report.md`
- **AC:** (1) 100% customer cocok untuk 9 fitur, atau setiap selisih dijelaskan & dibuat issue; (2) label DB == label model offline untuk input yang sama; (3) laporan memuat `as_of`, jumlah customer, jumlah selisih.
- **Verify:** `npm --prefix backend run export:features -- --out ../data/processed/app_features.json && python -m ml.parity_check data/processed/app_features.json`

#### T82 — E2E Phase 5: alur AI (mock & ai-service lokal) · M · [Sequential] · FS
- **Depends on:** T81, T50, T51, T52, T53
- **Ref:** F-1, U-04, U-09, U-10, U-11, U-12, C-08, C-10, C-11, A-4; D-17
- **Deskripsi & kontrak:** Mengganti uji manual Checkpoint Phase 5 (keputusan tim v1.10). (1) `backend/scripts/mock-ai-server.ts`: mode kontrol hanya bila `MOCK_AI_CONTROL=1` — `POST /__mode {"mode":"ok"|"down"}` (wajib `X-API-Key`); mode `down` membuat `/predict` & `/generate-draft` membalas 503; tanpa `MOCK_AI_CONTROL=1` endpoint ini 404. (2) `web/playwright.config.ts`: `webServer` ketiga di `127.0.0.1:8001` menurut `E2E_AI` — `mock` (default): `mock:ai` dengan `MOCK_AI_PORT=8001`, `MOCK_AI_CONTROL=1`, `AI_SERVICE_API_KEY` = key acak E2E; `real`: `uvicorn app.main:app --host 127.0.0.1 --port 8001 --app-dir ai-service` dengan interpreter `.venv` repo dan `AI_SERVICE_API_KEY` = key acak E2E (env menimpa `ai-service/.env`; `GEMINI_API_KEY` tetap dibaca dari `ai-service/.env` dan tidak pernah dicetak), `url` `/health`. `ai-down.spec.ts` masuk `testIgnore` pada mode `real` dan mode remote (tanpa `test.skip`). (3) `e2e/ai-flow.spec.ts` — satu `test` per butir Checkpoint Phase 5, bernama sama: (a) setelah refresh otomatis, badge prioritas (bukan "Belum ada") tampil di daftar customer & detail jadwal "E2E "; (b) reminder `SCHEDULED` jadwal besok: "Buat Draft dengan AI" → editor terisi + "Belum disimpan" + label sumber → sunting → Simpan → Terkirim → Direspons; (c) U-10: reminder lain Terkirim → Tidak Merespons → "Muat ulang prioritas" → `predictedAt` customer itu (dibaca lewat API) lebih baru dari sebelumnya. (4) `e2e/ai-down.spec.ts`: set mock `down` → `/customers` menampilkan banner `role="status"` dan daftar tetap tampil; di editor "Buat Draft dengan AI" → pesan "Tulis draft secara manual", fokus ke textarea, draft manual tersimpan; `afterAll` mengembalikan mode `ok` & membersihkan data "E2E ". Bug aplikasi yang ditemukan → PR `fix(...)` terpisah; assertion tidak dilemahkan.
- **Files:** `backend/scripts/mock-ai-server.ts`, `backend/tests/ai-client.test.ts`, `web/playwright.config.ts`, `web/e2e/ai-flow.spec.ts`, `web/e2e/ai-down.spec.ts`
- **AC:** (1) `npm --prefix web run e2e` (mock) hijau dua kali berturut-turut; (2) `E2E_AI=real` + `ai-flow.spec.ts` hijau sekali — laporan mencatat sumber draft (`GEMINI`/`TEMPLATE` + `fallback_reason`) beserta isinya, nilai key tidak muncul di output; (3) jumlah baris tiap tabel `gymnasyum` & `gymnasyum_test` tidak berubah; (4) test: tanpa `MOCK_AI_CONTROL=1` `POST /__mode` → 404; mode `down` → klien AI melempar 503.
- **Verify:** `npm --prefix backend test -- tests/ai-client.test.ts && npm --prefix web run e2e && npm --prefix web run e2e && E2E_AI=real npm --prefix web run e2e -- e2e/ai-flow.spec.ts && npm --prefix web test`

#### T83 — Web: daftar reminder default jadwal mendatang & format tanggal · S · [Parallel-Safe] · FS
- **Depends on:** T43
- **Ref:** C-09, C-11
- **Deskripsi & kontrak:** Temuan verifikasi Checkpoint 4: `/reminders` tanpa filter menampilkan reminder jadwal terlama (Mei 2026) di halaman 1 dari ±740, dan tanggal tampil mentah (`2026-05-30 07:00 WIB`). Ubah: bila admin tidak mengisi "Dari tanggal", query memakai `from` = awal hari ini WIB; checkbox "Tampilkan yang sudah lewat" (pola halaman Jadwal) menghapus batas itu; "Dari tanggal" yang diisi admin tetap dipakai. Tanggal/jam di daftar dan di pilihan jadwal form Tambah reminder memakai formatter `web/src/lib/format.ts` (mis. "Sabtu, 30 Mei 2026, 07.00 WIB"). API tidak berubah.
- **Files:** `web/src/pages/RemindersPage.tsx`, `web/src/pages/RemindersPage.test.tsx`
- **AC:** (1) tanpa filter, request daftar memuat `from` = awal hari ini WIB dan reminder jadwal lampau tidak tampil; (2) mencentang "Tampilkan yang sudah lewat" → request tanpa `from`; (3) tanggal tampil dalam format Indonesia; (4) E2E tetap hijau.
- **Verify:** `npm --prefix web test -- src/pages/RemindersPage.test.tsx && npm --prefix web run e2e`

**Checkpoint Phase 5** — lihat `tasks/todo.md` (alur F-1 penuh diuji E2E otomatis dengan mock AI **dan** ai-service lokal — T82).

### Phase 6 — Deployment & Verifikasi E2E (target MVP)

#### T54 — Mode produksi lokal: backend menyajikan web build · M · [Sequential] · FS (Rifky)
- **Depends on:** T53, T27, Q-21
- **Ref:** S-08, S-09, C-08, H-1, J-W3 ("Deploy frontend dan backend"), R-7, R-9; Q-21, D-31
- **Deskripsi & kontrak:** `backend/src/app.ts`: bila env `WEB_DIST_DIR` (path absolut) diisi, **setelah** semua route `/api` pasang `express.static(WEB_DIST_DIR)` + SPA fallback (GET non-`/api` yang tidak cocok file → `index.html`); `/api/*` yang tidak dikenal tetap 404 JSON. `src/config/env.ts`: `WEB_DIST_DIR` opsional — bila diisi wajib berisi `index.html` (gagal start dengan pesan jelas). Helmet tetap berlaku untuk aset statis; build Vite harus termuat tanpa pelanggaran CSP. `docker-compose.yml`: port Postgres `127.0.0.1:5433:5432` (tidak terbuka ke jaringan Wi-Fi). `backend/.env.example`: tambah `WEB_DIST_DIR`, komentar `TRUST_PROXY_HOPS` (≥1 di belakang cloudflared, diverifikasi T55), hapus komentar Neon/Render. Tanpa `WEB_DIST_DIR`, perilaku dev tidak berubah (web via proxy Vite).
- **Files:** `backend/src/app.ts`, `backend/src/config/env.ts`, `backend/tests/static.test.ts`, `backend/.env.example`, `docker-compose.yml`
- **AC:** (1) dengan `WEB_DIST_DIR` ke folder fixture berisi `index.html`: `GET /` dan `GET /customers/abc` → 200 HTML, `GET /api/health` → JSON, `GET /api/tidak-ada` → 404 JSON (bukan HTML); (2) tanpa `WEB_DIST_DIR` → `GET /` 404 JSON (dev tidak berubah); (3) respons HTML membawa header helmet; (4) `WEB_DIST_DIR` tanpa `index.html` → start gagal dengan pesan jelas.
- **Verify:** `npm --prefix backend run test -- tests/static.test.ts && npm --prefix backend run typecheck && grep -q "127.0.0.1:5433:5432" docker-compose.yml && bash scripts/floor-guard.sh`

#### T55 — Skrip demo laptop + Cloudflare Tunnel · M · [Sequential] · FS + AE
- **Depends on:** T54, T27
- **Ref:** S-06, S-09, H-1, U-12, R-7; Q-21, D-31
- **Deskripsi & kontrak:** `scripts/demo.sh` (Git Bash): (a) cek prasyarat — `docker`, `node`, `cloudflared` ada; `backend/.env`, `ai-service/.env`, dan `.env` root ada; `JWT_SECRET` & `AI_SERVICE_API_KEY` bukan placeholder dan `AI_SERVICE_API_KEY` sama di kedua file (dibandingkan tanpa dicetak) — gagal cepat dengan pesan jelas; (b) `docker compose up -d --wait db` → `npm --prefix backend run db:deploy`; (c) `npm --prefix web run build` & `npm --prefix backend run build`; (d) `docker build -t gymnasyum-ai ai-service` lalu `docker run -d --rm --name gai -p 127.0.0.1:7860:7860 --env-file ai-service/.env -e ENV=production gymnasyum-ai`; (e) backend di background dengan `NODE_ENV=production`, `WEB_DIST_DIR=<abs>/web/dist`, `AI_SERVICE_URL=http://localhost:7860` (log ke `logs/backend.log`) → tunggu `/api/health` 200; (f) baca `TUNNEL_TOKEN` & `APP_URL` dari `.env` root **tanpa mencetaknya**: bila ada → `cloudflared tunnel run` dengan token lewat env `TUNNEL_TOKEN` (bukan argumen `--token`, agar tidak terlihat di daftar proses) dan cetak `APP_URL`; bila tidak ada → cadangan `cloudflared tunnel --url http://localhost:3000` (quick tunnel, URL acak) + peringatan; `trap` menghentikan backend & container saat Ctrl+C. `.env.example` root: `APP_URL=https://gymnasyum.akbar3776.me`, `TUNNEL_TOKEN=` (kosong). Tambah `logs/` ke `.gitignore`. Verifikasi `req.ip` = IP klien asli (Cloudflare mengirim `CF-Connecting-IP` & `X-Forwarded-For`) lalu tetapkan `TRUST_PROXY_HOPS` di `backend/.env`. `docs/deploy.md`: langkah sekali jalan oleh **manusia** di dashboard Cloudflare (Networking → Tunnels → Create Tunnel `gymnasyum`; salin **hanya token** dari perintah instalasi ke `TUNNEL_TOKEN` di `.env` root — jangan jalankan `service install`; Routes → Add route → Published application: subdomain satu tingkat, mis. `gymnasyum`, Service URL `http://localhost:3000`), seed data demo sekali oleh **manusia** (`SEED_ALLOW_RESET=true npm --prefix backend run db:seed`, D-30), langkah menjalankan, keamanan (token = rahasia, buat ulang bila bocor; hanya port backend yang diekspos; siapa pun yang tahu URL bisa membuka halaman login), batas quick tunnel cadangan.
- **Files:** `scripts/demo.sh`, `docs/deploy.md`, `.gitignore`, `.env.example`
- **AC:** (1) dengan `TUNNEL_TOKEN`: `bash scripts/demo.sh` menjalankan tunnel bernama; dari jaringan lain (mis. ponsel dengan data seluler) `APP_URL/api/health` 200 dan `APP_URL/customers/…` tidak 404; tanpa token: jatuh ke quick tunnel dengan peringatan; (2) login di browser lewat `APP_URL` berhasil, cookie `Secure; HttpOnly`; (3) `req.ip` = IP klien asli (rate limit login per IP bekerja), nilai `TRUST_PROXY_HOPS` tercatat di `docs/deploy.md`; (4) `docker ps`: Postgres & `gai` hanya `127.0.0.1`, Ctrl+C menghentikan backend & container, token tidak pernah tercetak di output/log; (5) prasyarat yang hilang → exit 1 dengan pesan jelas.
- **Verify:** `bash scripts/demo.sh` (biarkan berjalan), lalu di terminal lain: `curl -fsS https://gymnasyum.akbar3776.me/api/health && curl -fsS -o /dev/null -w "%{http_code}\n" https://gymnasyum.akbar3776.me/customers` (200) `&& docker ps --format "{{.Names}} {{.Ports}}"` (Postgres & `gai` hanya 127.0.0.1)

#### T56 — E2E lewat URL tunnel (mode remote) · XS · [Sequential] · FS + Semua (review)
- **Depends on:** T82, T55
- **Ref:** U-11, U-12, F-1, C-12
- **Deskripsi & kontrak:** Jalankan seluruh spec dalam mode remote terhadap `APP_URL` saat `scripts/demo.sh` berjalan (layanan AI nyata; `ai-down.spec.ts` otomatis diabaikan di mode remote). Mode remote menulis data uji berawalan "E2E " ke DB demo `gymnasyum` → **jalankan hanya dengan izin manusia** (✅ izin diberikan 2026-12-06 untuk satu kali run setelah T55 & T57 hijau), sebelum seed ulang data demo; kredensial admin dibaca dari env shell dan tidak dicetak; `trace:'off'`. Bila `/dashboard` sudah ada (T61), tambahkan ke `responsive.spec.ts`. Bug yang ditemukan → PR `fix(...)` terpisah.
- **Files:** `web/e2e/responsive.spec.ts` (hanya bila `/dashboard` sudah ada)
- **AC:** (1) semua spec (kecuali `ai-down`) hijau terhadap URL tunnel; (2) tidak tersisa customer/jadwal berawalan "E2E " di DB demo; (3) kredensial tidak muncul di output/laporan.
- **Verify:** `E2E_BASE_URL=https://gymnasyum.akbar3776.me E2E_ADMIN_EMAIL=… E2E_ADMIN_PASSWORD=… npm --prefix web run e2e`

#### T57 — Skrip cek & kesiapan demo · XS · [Parallel-Safe] · FS + AE
- **Depends on:** T55
- **Ref:** R-7, S-09; D-31
- **Deskripsi & kontrak:** `scripts/warmup.sh`: `curl` berulang (maks 2 menit) ke `$APP_URL/api/health`, `$APP_URL/`, dan `http://localhost:7860/health` sampai 200; cetak waktu respons. Bagian "Sebelum demo" di `docs/deploy.md`: laptop dicolok listrik, sleep/hibernate dimatikan selama demo, koneksi internet stabil, jalankan `scripts/demo.sh` ≥10 menit sebelum demo lalu `warmup.sh`, pastikan `APP_URL` bisa dibuka dari jaringan lain; rencana cadangan: demo langsung dari laptop (`localhost:3000`) + video demo (T69).
- **Files:** `scripts/warmup.sh`, `docs/deploy.md`
- **AC:** (1) exit 0 bila ketiga cek 200; (2) exit 1 dengan nama cek yang gagal setelah batas waktu; (3) URL dibaca dari env `APP_URL`, tanpa hardcode.
- **Verify:** `APP_URL=https://gymnasyum.akbar3776.me bash scripts/warmup.sh`

#### T84 — Web: tab Terkirim tanpa batas tanggal & format tanggal di form ubah reminder · S · [Parallel-Safe] · FS
- **Depends on:** T83, T76
- **Ref:** C-09, C-11, F-1
- **Deskripsi & kontrak:** Temuan verifikasi Checkpoint 5. (1) `/reminders` tab "Terkirim": jangan terapkan batas default `from` = awal hari ini WIB (T83) — reminder `SENT` yang belum dicatat Direspons/Tidak Merespons tetap perlu ditindak walau kelasnya sudah lewat, jadi harus terlihat tanpa mencentang "Tampilkan yang sudah lewat"; "Dari tanggal" yang diisi admin tetap dipakai; tab lain tidak berubah. (2) `ReminderEditForm.tsx`: pilihan "Ubah jadwal reminder" masih menampilkan tanggal mentah (`Pilates Dasar — 2026-12-07 07:00 WIB`) → pakai `formatTanggalJam` dari `web/src/lib/format.ts` seperti T83.
- **Files:** `web/src/pages/RemindersPage.tsx`, `web/src/pages/RemindersPage.test.tsx`, `web/src/components/ReminderEditForm.tsx`, `web/src/components/ReminderEditForm.test.tsx`
- **AC:** (1) tab Terkirim tanpa "Dari tanggal" → request daftar tanpa `from`; tab lain tetap memakai `from` = awal hari ini WIB; (2) opsi jadwal di form ubah reminder berformat Indonesia; (3) E2E tetap hijau.
- **Verify:** `npm --prefix web test -- src/pages/RemindersPage.test.tsx src/components/ReminderEditForm.test.tsx && npm --prefix web run e2e`

**Checkpoint Phase 6 (MVP)** — lihat `tasks/todo.md`.

### Phase 7 — Fitur Tambahan (HANYA jika Checkpoint Phase 6 hijau; PP §2 "dikerjakan setelah fitur wajib selesai")

#### T58 — API ringkasan dashboard · S · [Sequential] · FS + DS (Rival)
- **Depends on:** Checkpoint Phase 6
- **Ref:** C-14
- **Deskripsi & kontrak:** `GET /api/dashboard/summary?weeks=8` → `{remindersByStatus:{SCHEDULED,SENT,RESPONDED,NO_RESPONSE}, priorityDistribution:{HIGH,MEDIUM,LOW,NONE}, weeklyResponseRate:[{weekStart:"YYYY-MM-DD", responded, noResponse, rate|null}]}` — minggu mulai Senin WIB, berdasarkan `closed_at`; `rate=null` bila penyebut 0. `weeks` 1..26.
- **Files:** `backend/src/modules/dashboard/dashboard.routes.ts`, `backend/src/modules/dashboard/dashboard.service.ts`, `backend/src/app.ts`, `backend/tests/dashboard.test.ts`, `contracts/backend-api.md`
- **AC:** (1) hitungan cocok dengan data fixture; (2) minggu tanpa data → `rate:null` (bukan 0); (3) batas minggu memakai WIB (event Senin 00.30 WIB masuk minggu itu).
- **Verify:** `npm --prefix backend test -- tests/dashboard.test.ts`

#### T59 — Web: halaman dashboard ringkasan · M · [Sequential] · FS
- **Depends on:** T58
- **Ref:** C-14, U-01 ("masuk ke dashboard", Q-17)
- **Deskripsi & kontrak:** `DashboardPage.tsx`: kartu angka per status, bar horizontal distribusi prioritas (CSS, angka sebagai teks), tabel/bar response rate per minggu (persen + n). Ikuti skill `dataviz` untuk warna & label. Tambah item nav; bila Q-17 memilih dashboard sebagai landing, arahkan `/` ke dashboard dan pindahkan Jadwal ke `/schedules`.
- **Files:** `web/src/pages/DashboardPage.tsx`, `web/src/pages/DashboardPage.test.tsx`, `web/src/api/dashboard.ts`, `web/src/App.tsx`
- **AC:** (1) setiap nilai tersedia sebagai teks (bukan hanya grafik); (2) `rate:null` tampil "—"; (3) tanpa scroll horizontal di 360 px.
- **Verify:** `npm --prefix web test -- src/pages/DashboardPage.test.tsx`

#### T60 — ai-service: faktor alasan prioritas · M · [Parallel-Safe] · AE (Fauzan)
- **Depends on:** T23, Checkpoint Phase 6
- **Ref:** C-15
- **Deskripsi & kontrak:** `app/explain.py`: untuk model pohon gunakan `shap.TreeExplainer` (tambahkan `shap` ter-pin); untuk model lain gunakan kontribusi `coef × nilai terstandar`. Ambil 2–3 fitur dengan kontribusi terbesar ke kelas terprediksi → `top_factors:[{feature, value, direction:"up"|"down", text}]`; `text` Bahasa Indonesia dari kamus (mis. `days_since_last_visit` → "Sudah 24 hari tidak datang"). Aktif bila request `"explain": true` (opsional, default false → kontrak lama tetap valid).
- **Files:** `ai-service/app/explain.py`, `ai-service/app/predictor.py`, `ai-service/app/schemas.py`, `ai-service/tests/test_explain.py`, `contracts/ai-api.md`
- **AC:** (1) `explain:true` → 2–3 faktor per customer dengan teks tidak kosong; (2) tanpa `explain` respons identik dengan kontrak T04 (test kontrak lama tetap hijau); (3) 500 customer dengan explain < 2 s, atau dokumentasikan batas batch untuk explain.
- **Verify:** `pytest ai-service/tests/test_explain.py ai-service/tests/test_predict.py -q`

#### T61 — Backend + web: tampilkan faktor prioritas · S · [Sequential] · FS
- **Depends on:** T60, T47, T48, T50, Checkpoint Phase 6
- **Ref:** C-15
- **Deskripsi & kontrak:** refresh mengirim `explain:true` hanya untuk ≤50 customer (detail/jadwal) dan menyimpan `top_factors`; validasi zod untuk `top_factors`. Detail customer menampilkan daftar faktor (teks) + catatan "Ini rekomendasi, bukan keputusan otomatis" (X-6).
- **Files:** `backend/src/modules/priorities/priorities.service.ts`, `backend/src/lib/ai-client.ts`, `backend/tests/priorities.test.ts`, `web/src/pages/CustomerDetailPage.tsx`, `web/src/pages/CustomerDetailPage.test.tsx`
- **AC:** (1) `top_factors` tersimpan & tampil 2–3 butir; (2) faktor tidak valid dari AI → 502, data lama utuh; (3) catatan X-6 tampil.
- **Verify:** `npm --prefix backend test -- tests/priorities.test.ts && npm --prefix web test -- src/pages/CustomerDetailPage.test.tsx`

#### T62 — Web: salin draft & tautan wa.me · S · [Parallel-Safe] · FS
- **Depends on:** T45, Checkpoint Phase 6, Q-10
- **Ref:** C-16, X-1
- **Deskripsi & kontrak:** `ShareDraft.tsx` (hanya untuk draft **tersimpan** & tidak stale): tombol "Salin" (`navigator.clipboard.writeText`, fallback seleksi teks; umumkan "Disalin" via `aria-live`), tautan "Buka WhatsApp" → `https://wa.me/${phone}?text=${encodeURIComponent(content)}` dengan `target="_blank" rel="noopener noreferrer"`. Tidak mengubah status otomatis — admin tetap klik "Tandai Terkirim".
- **Files:** `web/src/components/ShareDraft.tsx`, `web/src/components/ShareDraft.test.tsx`, `web/src/pages/ReminderDetailPage.tsx`
- **AC:** (1) URL wa.me ter-encode benar untuk teks dengan baris baru, `&`, `?`, emoji; (2) tombol tersembunyi bila draft belum tersimpan/stale; (3) salin memanggil clipboard & menampilkan konfirmasi.
- **Verify:** `npm --prefix web test -- src/components/ShareDraft.test.tsx`

#### T86 — E2E fitur tambahan Phase 7 & `/dashboard` responsif · S · [Sequential] · FS
- **Depends on:** T59, T61, T62
- **Ref:** C-12, C-16, U-11, U-12, X-1, X-6
- **Deskripsi & kontrak:** Mengganti uji manual "fitur tambahan dicoba di 360 px & 1366 px" di Checkpoint Phase 7 (keputusan tim: pengecekan dikerjakan agen lewat Playwright). `e2e/extras.spec.ts` — satu `test` per fitur, data berawalan "E2E " & dibersihkan di `afterAll`: (a) `/dashboard` menampilkan setiap nilai ringkasan sebagai teks (nilai `null` tampil "—"); (b) detail customer menampilkan 2–3 faktor prioritas (teks) + catatan "Ini rekomendasi, bukan keputusan otomatis" (pakai mock AI yang mengembalikan `top_factors`); (c) editor reminder: tombol "Salin" & tautan "Buka WhatsApp" tersembunyi sebelum draft disimpan, tampil setelah disimpan, dan `href` wa.me berisi teks ter-encode benar (baris baru, `&`, `?`). `responsive.spec.ts`: tambah route `/dashboard` (24 screenshot, tunggu data termuat seperti v1.10). Bug aplikasi → PR `fix(...)` terpisah; assertion tidak dilemahkan.
- **Files:** `web/e2e/extras.spec.ts`, `web/e2e/responsive.spec.ts`, `backend/scripts/mock-ai-server.ts`
- **AC:** (1) `npm --prefix web run e2e` hijau dua kali berturut-turut; (2) tiap fitur Phase 7 punya test bernama sama & lulus; (3) 24 screenshot tanpa scroll horizontal; (4) jumlah baris DB `gymnasyum` & `gymnasyum_test` tidak berubah.
- **Verify:** `npm --prefix web run e2e && npm --prefix web run e2e && npm --prefix web test`

**Checkpoint Phase 7** — lihat `tasks/todo.md`.

### Phase 8 — Hardening, Pengujian Menyeluruh & Sinkronisasi Dokumentasi (J-W4)

#### T63 — Hardening keamanan & audit dependency · S · [Sequential] · FS + AE
- **Depends on:** Checkpoint Phase 6 (dan Phase 7 bila dikerjakan)
- **Ref:** R-9, S-05, S-07, §6.3; skill `security-and-hardening`
- **Deskripsi & kontrak:** Pastikan di `app.ts`: `trust proxy` sesuai `TRUST_PROXY_HOPS` (T29/T55), limiter umum 300/menit, `helmet`, body limit. `tests/security.test.ts`: iterasi daftar semua endpoint terlindungi (dari `contracts/backend-api.md`) → tanpa cookie 401; respons error 500 tanpa stack; `passwordHash` tidak muncul di respons mana pun (grep JSON); payload >100 kb → 413 `PAYLOAD_TOO_LARGE`. Jalankan audit npm & pip-audit; triase high/critical (reachability), catat penundaan + alasan di `docs/security.md` beserta threat model STRIDE ringkas per trust boundary (browser→backend, backend→AI, AI→Gemini, seed→DB).
- **Files:** `backend/src/app.ts`, `backend/tests/security.test.ts`, `docs/security.md`
- **AC:** (1) semua endpoint terlindungi → 401 tanpa cookie (test); (2) audit tanpa high/critical reachable yang tidak tercatat; (3) gitleaks bersih; (4) `docs/security.md` memuat threat model & daftar kontrol.
- **Verify:** `npm --prefix backend test -- tests/security.test.ts && npm --prefix backend audit --omit=dev --audit-level=high && npm --prefix web audit --omit=dev --audit-level=high && pip-audit -r ai-service/requirements.txt` (exit ≠0 hanya boleh bila setiap advisory tercatat di tabel Exceptions `CONSTRAINTS.md` dengan pemilik & tanggal kedaluwarsa)

#### T85 — Backend mode demo hanya mendengar di 127.0.0.1 · XS · [Parallel-Safe] · FS
- **Depends on:** T55
- **Ref:** R-9, S-07; D-31
- **Deskripsi & kontrak:** Temuan verifikasi Checkpoint 6: `app.listen(env.PORT)` mendengar di semua interface (`0.0.0.0`/`::`) sementara `TRUST_PROXY_HOPS=1` — klien di jaringan lokal yang bisa menjangkau port 3000 dapat memalsukan `X-Forwarded-For` (mengakali rate limit login) dan login lewat HTTP polos. Saat ini termitigasi Windows Firewall (profil Public aktif, tanpa aturan allow masuk untuk `node.exe`), tetapi satu klik "Allow" membukanya. `src/config/env.ts`: `HOST` opsional (kosong → perilaku sekarang, dev tidak berubah); `src/server.ts`: `app.listen(env.PORT, env.HOST, …)` bila diisi; `scripts/demo.sh`: jalankan backend dengan `HOST=127.0.0.1`; `backend/.env.example`: dokumentasikan `HOST`.
- **Files:** `backend/src/config/env.ts`, `backend/src/server.ts`, `scripts/demo.sh`, `backend/.env.example`
- **AC:** (1) saat `demo.sh` berjalan, port 3000 hanya terikat ke `127.0.0.1` (`netstat`); (2) `APP_URL/api/health` tetap 200 lewat tunnel (route `localhost:3000`); (3) tanpa `HOST`, dev & test tidak berubah.
- **Verify:** `npm --prefix backend run typecheck && npm --prefix backend test && bash scripts/floor-guard.sh` · manual: `bash scripts/demo.sh` lalu `netstat -ano | grep ":3000 .*LISTEN"` & `APP_URL=https://gymnasyum.akbar3776.me bash scripts/warmup.sh`

#### T87 — Web: perjelas label rentang waktu & minggu di dashboard · XS · [Parallel-Safe] · FS
- **Depends on:** T59
- **Ref:** C-14
- **Deskripsi & kontrak:** Temuan verifikasi Checkpoint 7. (1) Pilihan "Rentang waktu" berada di kepala halaman sehingga terkesan menyaring semua bagian, padahal hanya memengaruhi "Tingkat Respons per Minggu" (`remindersByStatus` & `priorityDistribution` adalah kondisi seluruh data) → pindahkan pilihan itu ke dalam bagian Tingkat Respons per Minggu dan beri keterangan "semua waktu" pada Ringkasan Status Reminder. (2) Label "Minggu Senin, 12 Oktober 2026" ambigu ("Minggu" juga berarti hari Minggu) → tampilkan rentang pekan, mis. "Pekan 12–18 Okt 2026". API tidak berubah.
- **Files:** `web/src/pages/DashboardPage.tsx`, `web/src/pages/DashboardPage.test.tsx`, `web/e2e/extras.spec.ts`
- **AC:** (1) pilihan rentang waktu berada di bagian Tingkat Respons per Minggu; (2) Ringkasan Status Reminder berketerangan "semua waktu"; (3) label pekan berbentuk rentang tanggal tanpa kata "Minggu"; (4) E2E tetap hijau.
- **Verify:** `npm --prefix web test -- src/pages/DashboardPage.test.tsx && npm --prefix web run e2e`

#### T88 — Web: komponen paginasi bersama + paginasi & filter tanggal di halaman Jadwal · M · [Sequential] · FS
- **Depends on:** T36, T81
- **Ref:** C-09, U-03, U-12; D-15
- **Deskripsi & kontrak:** Permintaan tim 2026-12-06. `SchedulesPage` (route `/`) hanya memuat halaman 1 `listSchedules` (default 20) tanpa kontrol halaman → di DB demo hanya 20 dari 109 jadwal mendatang yang terlihat, dan "Tampilkan yang sudah lewat" (`from` 1970, urut `startsAt asc`) hanya menampilkan 20 jadwal tertua dari 1.582. Backend sudah mendukung `page`, `pageSize`, `from`, `to` (D-15) → **API & kontrak tidak berubah**. (1) Pindahkan kontrol paginasi yang kini ditulis langsung di `CustomersPage` ke komponen `Pagination` di `components/ui.tsx` (props `page`, `totalPages`, `totalItems`, `itemLabel`, `onPageChange`; teks "Halaman X dari Y (N <itemLabel>)"; tombol Sebelumnya/Berikutnya; tidak dirender bila `totalItems` = 0) lalu pakai di `CustomersPage` (tampilan & perilaku tidak berubah). (2) `SchedulesPage`: `page` di URL search params (pola `CustomersPage`/`RemindersPage`) + `Pagination` di bawah daftar; filter baru "Mulai tanggal" (`fromDate` di URL → `from` = tanggal itu 00:00 WIB, mengalahkan toggle) agar jadwal lampau tertentu bisa dicapai tanpa menelusuri puluhan halaman; mengubah toggle atau filter mana pun → kembali ke halaman 1; `page` > `totalPages` (mis. setelah menghapus item terakhir di halaman terakhir, atau URL lama) → pindah ke halaman terakhir yang ada (`replace`, tanpa entri riwayat baru). Pengelompokan per tanggal tetap; satu tanggal boleh terpotong ke halaman berikutnya.
- **Files:** `web/src/components/ui.tsx`, `web/src/components/ui.test.tsx`, `web/src/pages/CustomersPage.tsx`, `web/src/pages/SchedulesPage.tsx`, `web/src/pages/SchedulesPage.test.tsx`
- **AC:** (1) halaman Jadwal menampilkan "Halaman 1 dari N"; Berikutnya → URL `?page=2` dan 20 jadwal berikutnya; Sebelumnya nonaktif di halaman 1, Berikutnya nonaktif di halaman terakhir; (2) ubah toggle atau "Mulai tanggal" → halaman 1, dan "Mulai tanggal" lampau menampilkan jadwal mulai tanggal itu; (3) `page` > `totalPages` → halaman terakhir; (4) test `CustomersPage` hijau tanpa mengubah assertion-nya; (5) 360 px tanpa scroll horizontal (`responsive.spec.ts`).
- **Verify:** `npm --prefix web test -- src/components/ui.test.tsx src/pages/SchedulesPage.test.tsx src/pages/CustomersPage.test.tsx && npm --prefix web run e2e`

#### T89 — Web: paginasi daftar Reminder + E2E paginasi · S · [Sequential] · FS
- **Depends on:** T88, T83, T84
- **Ref:** C-09, C-11, U-12; D-15
- **Deskripsi & kontrak:** `RemindersPage` sudah membaca `?page=` dari URL tetapi tidak punya kontrol halaman → hanya 20 dari ±1.000 reminder mendatang di DB demo yang bisa dilihat. Pasang `Pagination` (T88, `itemLabel` "reminder") di bawah daftar; toggle "Tampilkan yang sudah lewat" (state lokal) juga menghapus `page`; `page` > `totalPages` → halaman terakhir. `web/e2e/pagination.spec.ts` baru (file sendiri agar tidak bentrok dengan T87): untuk `/` dan `/reminders` — halaman 1 → Berikutnya → URL `page=2`, teks "Halaman 2 dari N", item pertama berbeda dari halaman 1 → Sebelumnya kembali ke halaman 1; mengubah filter → halaman 1. Jangan hard-code N (jumlah data mendatang bergantung tanggal hari ini); bila N < 2 → `test.skip` dengan alasan. Spec hanya membaca, tidak membuat data (aman untuk mode remote T69).
- **Files:** `web/src/pages/RemindersPage.tsx`, `web/src/pages/RemindersPage.test.tsx`, `web/e2e/pagination.spec.ts`
- **AC:** (1) `/reminders` menampilkan "Halaman 1 dari N (… reminder)" dan bisa pindah halaman maju/mundur; (2) ubah status, tipe, tanggal, atau toggle → halaman 1; (3) `page` > `totalPages` → halaman terakhir; (4) `pagination.spec.ts` hijau 2× lokal dan jumlah baris `gymnasyum_e2e` tidak berubah oleh spec itu.
- **Verify:** `npm --prefix web test -- src/pages/RemindersPage.test.tsx && npm --prefix web run e2e && npm --prefix web run e2e`

#### T90 — Web: pemilih customer & jadwal di form reminder tidak terpotong · M · [Sequential] · FS
- **Depends on:** T89
- **Ref:** C-08, C-09, U-03, U-04; D-15
- **Deskripsi & kontrak:** Temuan saat menyusun T88/T89 (akar masalah sama: hanya halaman pertama yang dimuat). Dialog "Buat reminder" (`RemindersPage`) mengisi pilihan customer dari `listCustomers({ pageSize: 100 })` (100 customer prioritas teratas dari 600) dan pilihan jadwal dari `listSchedules({ page: 1 })` (20 dari 109 jadwal mendatang); `ReminderEditForm` juga hanya memuat 20 jadwal pertama. Akibatnya sebagian besar customer & jadwal tidak bisa dipilih, termasuk saat dialog dibuka dari detail customer (`/reminders?new=1&customerId=…`) untuk customer di luar 100 teratas. Perbaikan: (1) customer → kotak cari (`q`, `pageSize: 10`, pola `AddParticipant`); customer terpilih selalu tampil, termasuk yang datang dari `customerId` di URL (nama diambil lewat `getCustomerDetail`); (2) jadwal → komponen baru `SchedulePicker` yang dipakai dialog & `ReminderEditForm`: pilih tanggal (default hari ini WIB, `min` hari ini) lalu jadwal pada tanggal itu (`listSchedules({ from, to, pageSize: 100 })`); di form ubah, jadwal saat ini tetap tampil sebagai pilihan terpilih walau tanggalnya berbeda. `api/schedules.ts`: `listSchedules` menerima `to` & `pageSize`. API backend tidak berubah.
- **Files:** `web/src/components/SchedulePicker.tsx`, `web/src/components/ReminderEditForm.tsx`, `web/src/components/ReminderEditForm.test.tsx`, `web/src/pages/RemindersPage.tsx`, `web/src/pages/RemindersPage.test.tsx`, `web/src/api/schedules.ts`
- **AC:** (1) dialog yang dibuka dari detail customer di luar 100 teratas menampilkan nama customer itu dan reminder berhasil dibuat; (2) jadwal ke-21 atau lebih (urutan waktu) bisa dipilih di dialog & di form ubah; (3) form ubah reminder menampilkan jadwal saat ini sebagai pilihan terpilih; (4) E2E tetap hijau.
- **Verify:** `npm --prefix web test -- src/pages/RemindersPage.test.tsx src/components/ReminderEditForm.test.tsx && npm --prefix web run e2e`

#### T91 — Web: pilihan jadwal ikut direset saat tanggal di SchedulePicker diganti · XS · [Sequential] · FS
- **Depends on:** T90
- **Ref:** C-08, C-09, U-04
- **Deskripsi & kontrak:** Temuan verifikasi T90 (2026-12-07). `SchedulePicker` hanya mengganti `dateOverride` saat tanggal diubah; `value` (jadwal terpilih) tetap. Bila jadwal itu tidak ada di daftar tanggal baru, React otomatis menampilkan opsi pertama yang tidak disabled, sedangkan state tetap menyimpan jadwal lama. Akibatnya di `ReminderEditForm` (tanpa placeholder): pilih jadwal Y di tanggal B → ganti tanggal ke C → layar menampilkan jadwal saat ini/opsi pertama, tetapi "Simpan perubahan reminder" mengirim `scheduleId` = Y. Di dialog Tambah Reminder tidak terjadi karena ada placeholder + `required`. Perbaikan: saat tanggal diganti, panggil `onChange(currentSchedule?.id ?? "")` sehingga yang tampil = yang dikirim. Sekalian: untuk tanggal hari ini, `from` = waktu sekarang (bukan 00:00 WIB) agar jadwal yang sudah mulai tidak ditawarkan (backend akan menolaknya dengan 422 `SCHEDULE_IN_PAST`).
- **Files:** `web/src/components/SchedulePicker.tsx`, `web/src/components/ReminderEditForm.test.tsx`
- **AC:** (1) test regresi: di form ubah, pilih jadwal di tanggal B → ganti ke tanggal C → simpan → payload `PATCH` berisi `scheduleId` jadwal saat ini (bukan jadwal dari tanggal B) dan opsi yang terpilih di layar sama dengan payload; (2) di dialog Tambah Reminder, mengganti tanggal mengembalikan pilihan ke placeholder; (3) untuk tanggal hari ini, request daftar jadwal memakai `from` ≥ waktu sekarang; (4) E2E tetap hijau.
- **Verify:** `npm --prefix web test -- src/components/ReminderEditForm.test.tsx src/pages/RemindersPage.test.tsx && npm --prefix web run e2e`

#### T92 — Web: stabilkan unit test yang gagal saat suite penuh berjalan paralel · S · [Parallel-Safe] · FS
- **Depends on:** T33, T34
- **Ref:** C-12; plan §3.3
- **Deskripsi & kontrak:** Temuan verifikasi Checkpoint 8 (2026-12-07): `npm --prefix web test` gagal 3 dari 3 run penuh di laptop demo (Windows), padahal file yang sama lulus 3× bila dijalankan sendiri. (1) `CustomersPage.test.tsx` › "preserves both search query and Perlu follow-up toggle…" → `?needsFollowUp=true` tanpa `q=Budi`. Penyebab di aplikasi: `handleSearchChange` (debounce 300 ms) dan `updateFilter` membaca `searchParamsRef.current`, yang baru diperbarui di `useEffect` setelah render. Bila debounce menulis `q` lalu toggle diklik sebelum effect berjalan, toggle membaca params lama dan menimpa `q` (jendela sempit di browser asli, lebar saat CPU sibuk). Perbaikan: set `searchParamsRef.current = next` tepat sebelum setiap `setSearchParams` (tulis-langsung), tanpa mengubah test. (2) `CustomerForm.test.tsx` › "submits valid customer data…" timeout 5.116–5.162 ms (batas 5.000 ms) karena mengetik ±30 karakter dengan `userEvent`. Percepat input yang panjang (mis. `user.paste` / `user.type` dengan `delay: null` untuk field non-validasi). Hanya bila tetap gagal: naikkan `testTimeout` untuk file itu saja (≤15 s, komentar alasan). Dilarang menghapus/melemahkan assertion, `.skip`, atau mengurangi worker. **Catatan v1.16 (verifikasi PR #101):** `testTimeout: 15_000` dipasang **global** di `web/vite.config.ts`, menyimpang dari kartu (per file, hanya bila tetap gagal). Penyimpangan diterima sebagai margin untuk T69: suite lulus 3× dengan `--testTimeout=5000` saat laptop lengang (tes terlambat 1,96 s), tetapi saat demo menyala laptop ±2,5× lebih lambat. Assertion tidak berubah.
- **Files:** `web/src/pages/CustomersPage.tsx`, `web/src/components/CustomerForm.test.tsx`
- **AC:** (1) `npm --prefix web test` (suite penuh) hijau 5× berturut-turut di laptop demo; (2) assertion kedua test tidak berubah; (3) floor-guard bersih.
- **Verify:** `for i in 1 2 3 4 5; do npm --prefix web test || exit 1; done && bash scripts/floor-guard.sh`

#### T64 — Matriks uji & template log hasil uji · S · [Parallel-Safe] · DS (Gabriel, koordinator)
- **Depends on:** T56
- **Ref:** C-12, U-01..U-13, U-LOG, S-13 (Google Sheets), S-10 (GitHub Issues/Projects)
- **Deskripsi & kontrak:** `docs/testing/test-plan.md`: tabel U-01..U-13 → ID skenario (mis. `TC-U02-03`), langkah, data uji, hasil diharapkan, **test otomatis yang menutupnya** (path + nama test) atau "manual". `docs/testing/test-log-template.csv` dengan kolom persis U-LOG (ID skenario, fitur, langkah uji, data uji, hasil diharapkan, hasil aktual, status lulus/gagal, tanggal, penguji) untuk diimpor ke Google Sheets.
- **Files:** `docs/testing/test-plan.md`, `docs/testing/test-log-template.csv`
- **AC:** (1) ke-13 skenario U memiliki ≥1 test case; (2) setiap kasus "input tidak valid" dari PP punya baris tersendiri; (3) setiap path test yang dirujuk benar-benar ada.
- **Verify:** `paths=$(grep -oE "(backend|web|ai-service|ml)/[A-Za-z0-9_./-]+\.(ts|tsx|py)" docs/testing/test-plan.md | sort -u) && [ -n "$paths" ] && ls $paths && [ "$(grep -c 'TC-U' docs/testing/test-plan.md)" -ge 13 ] && echo OK`

#### T65 — Dokumentasi arsitektur & skema database · S · [Parallel-Safe] · FS (Rifky)
- **Depends on:** T55
- **Ref:** C-08, C-13, H-6, G-16
- **Deskripsi & kontrak:** `docs/architecture.md`: diagram komponen (Mermaid), alur data A-1..A-6 sebagai sequence diagram (prioritas & draft), deployment (URL, platform), keputusan D-xx penting. `docs/database.md`: ERD Mermaid `erDiagram` sesuai `schema.prisma`, deskripsi tabel/kolom/constraint, aturan status & stale.
- **Files:** `docs/architecture.md`, `docs/database.md`
- **AC:** (1) setiap tabel & kolom di `schema.prisma` muncul di `docs/database.md`; (2) Mermaid ter-render di GitHub; (3) sequence diagram mencakup jalur fallback AI.
- **Verify:** `m=0; for t in admins customers schedules bookings reminders drafts reminder_status_events priority_predictions; do grep -q "$t" docs/database.md || { echo "MISSING $t"; m=1; }; done; exit $m`

#### T66 — Sinkronisasi dokumentasi API & model card · S · [Parallel-Safe] · AE (Fauzan, Ibnu) + FS
- **Depends on:** Checkpoint Phase 7 (atau keputusan melewati Phase 7)
- **Ref:** C-06, C-07, C-13, H-5
- **Deskripsi & kontrak:** perbarui `contracts/backend-api.md` & `contracts/ai-api.md` agar sama persis dengan implementasi akhir (endpoint, field, kode error; tambahan `explain`); ekspor `openapi.json` FastAPI ke `contracts/ai-openapi.json`. `docs/ml/model-card.md`: tujuan, data, fitur, label, metrik vs baseline, keterbatasan & bias (synthetic, segmen), versi, cara retrain.
- **Files:** `contracts/backend-api.md`, `contracts/ai-api.md`, `contracts/ai-openapi.json`, `docs/ml/model-card.md`
- **AC:** (1) setiap route terdaftar di backend tercantum di kontrak (dicek manual terhadap file `*.routes.ts`); (2) `ai-openapi.json` hasil ekspor terbaru; (3) model card memuat metrik dari `ml/artifacts/metrics.json`.
- **Verify:** `python -c "import json,sys;sys.path.insert(0,'ai-service');from app.main import app;json.dump(app.openapi(),open('contracts/ai-openapi.json','w',encoding='utf-8'),indent=2)" && git diff --exit-code contracts/ai-openapi.json` (dijalankan setelah commit task: ekspor ulang tidak boleh menghasilkan diff)

#### T67 — Panduan penggunaan, keterbatasan & README final · S · [Parallel-Safe] · FS + Semua
- **Depends on:** T56
- **Ref:** C-13, H-6, X-1..X-7, U-13, UC-H2, UC-N2..UC-N6
- **Deskripsi & kontrak:** `docs/user-guide.md`: skenario harian admin langkah demi langkah (login, cek jadwal besok, tinjau prioritas, buat & sunting draft, kirim manual, catat status, follow-up yang tidak merespons, reschedule), dengan tangkapan layar. `docs/limitations.md`: X-1..X-7 & UC-N2..UC-N6 (prioritas bukan keputusan final; produksi butuh persetujuan mitra, akses sistem, pengamanan data, integrasi; demo di laptop + Cloudflare Tunnel: aplikasi hanya bisa diakses selama laptop & tunnel menyala — D-31), keterbatasan data synthetic & model, cold start, kuota Gemini, satu akun admin. `README.md` final: ringkasan, URL deploy, akun demo (tanpa password asli — via kanal tim), cara menjalankan lokal, struktur, tautan dokumen.
- **Files:** `docs/user-guide.md`, `docs/limitations.md`, `README.md`
- **AC:** (1) setiap langkah F-1 ada di panduan; (2) semua X-x dan UC-N2..UC-N6 tercantum di keterbatasan; (3) README bisa diikuti dari clone bersih sampai app lokal jalan (diuji oleh anggota lain).
- **Verify:** `[ "$(grep -c '^## ' docs/user-guide.md)" -ge 8 ] && m=0 && for i in 1 2 3 4 5 6 7; do grep -q "X-$i" docs/limitations.md || { echo "MISSING X-$i"; m=1; }; done; exit $m`

**Sub-fase 8W — Penutupan celah Worksheet Capstone "Tech Stack" (T93–T101; ditambahkan v1.17, 2026-12-09)**

Tujuan: menutup butir `WS-xx` (§2.14) yang belum terpenuhi tanpa mengubah keputusan tim yang sudah ada (D-31, Q-21, §3.1).
- **Wajib:** T93, T94, T95, T101. Ketiganya menutup 4 butir Main Quest ⚠️ (WS-AI01, WS-AI04, WS-AI06, WS-DS02) dan 4 butir Side Quest.
- **Opsional (nilai tambah):** T96–T100. Mulai hanya setelah T93–T95 merged. **Jangan memulai task opsional baru bila tersisa < 2 hari sebelum batas pengumpulan (13 Des 2026, J-W4)**: T101, T68, dan T69 harus tetap sempat. Task opsional yang tidak dikerjakan tetap tercatat sebagai ⚠️/❌ beralasan di T101.
- **Urutan & lane:** lane DS/AE (T93 ∥ T94 → T95; T96 paralel) dan lane FS (T97 → T98 → T99 → T100, berurutan karena berbagi `contracts/backend-api.md` & hotspot) boleh berjalan bersamaan. Bila T97–T100 dikerjakan, jalankan T68 (UAT) setelahnya agar UAT menguji versi akhir.
- **Sengaja tidak direncanakan** (dicatat beralasan di T101): versi URL `/api/v1` (WS-FS09), component library (WS-FS10), hosting free tier (WS-FS22, Q-21), model sentimen/RAG/intent/chatbot (WS-AI11–13, WS-AI15: di luar cakupan PP §2 & use case), integrasi WhatsApp API (WS-AI18, X-1).

#### T93 — ML: eksperimen pengaruh penanganan imbalance, tuning & feature engineering · M · [Parallel-Safe] · AE (Fauzan) + DS (Gabriel, Rival)
- **Depends on:** T20, T21
- **Ref:** WS-AI08, WS-AI09, WS-DS18; C-04, C-05; D-11
- **Deskripsi & kontrak:** Modul baru `ml/experiments.py` (CLI `python -m ml.experiments`) yang **hanya melaporkan**; model terpilih tidak diganti dan `python -m ml.train` **tidak** dijalankan ulang. Input: `data/processed/train.csv` & `test.csv` (hasil `python -m ml.dataset`, gitignored) dan `best_params` di `ml/artifacts/metrics.json`. **Pakai ulang** `_make_pipeline`, `_cv_f1_macro`, dan `_build_candidate_specs` dari `ml/train.py` (CV `StratifiedGroupKFold(5)` per `customer_id`, seed 42). Jangan menyalin logikanya. Satu perubahan di `ml/train.py`: parameter `class_weight: str | None = "balanced"` pada `_make_pipeline` (LR & RF; default = perilaku sekarang). Keluaran `ml/artifacts/experiments.json` dengan 4 kunci:
  1. `class_distribution`: jumlah & persen per kelas di train dan test, plus `imbalance_ratio` (kelas terbesar ÷ terkecil, train).
  2. `imbalance`: Random Forest dengan best params, `class_weight="balanced"` vs `None`; XGBoost dengan `sample_weight` balanced vs tanpa. Per varian: `cv_f1_macro`, `test_f1_macro`, `test_recall_per_class`.
  3. `tuning`: per keluarga model, parameter default library (LR `C=1.0`; RF `n_estimators=100, max_depth=None, min_samples_leaf=1`; XGB `n_estimators=100, max_depth=6, learning_rate=0.3`) vs best params di `metrics.json`: `cv_f1_macro` keduanya, `delta`, dan `grid_size` (jumlah kombinasi dari `_build_candidate_specs`).
  4. `feature_ablation`: RF best params dilatih tanpa satu kelompok fitur, yaitu `recency_frequency` (`days_since_last_visit`, `visits_30d`, `visits_90d`), `reliability` (`no_show_rate_90d`, `cancel_rate_90d`), `reminder_engagement` (`reminders_sent_90d`, `response_rate_90d`, `consecutive_no_response`), dan `tenure` (`tenure_days`). Per kelompok: `cv_f1_macro`, `test_f1_macro`, `delta_cv` terhadap 9 fitur lengkap. Kelompok = konstanta modul; gabungannya harus sama dengan `FEATURE_ORDER`.
  Angka dibulatkan 4 desimal. Kesimpulan diambil dari CV train; angka test hanya dilaporkan. Tambahkan `## 6. Pengaruh Penanganan Imbalance, Tuning & Feature Engineering` di `docs/ml/evaluation-report.md`: 3 tabel (imbalance, tuning, ablasi) disalin dari JSON + interpretasi 2–4 kalimat per tabel. Bila efeknya kecil atau negatif, tulis apa adanya.
- **Files:** `ml/experiments.py`, `ml/train.py` (parameter `class_weight` saja), `ml/tests/test_experiments.py`, `ml/artifacts/experiments.json`, `docs/ml/evaluation-report.md`
- **AC:** (1) JSON memuat 4 kunci dengan angka dari run nyata; (2) deterministik: run kedua tidak mengubah file; (3) `model.joblib`, `metadata.json`, `metrics.json` tidak berubah; (4) unit test dengan DataFrame kecil (≤60 baris, 3 kelas): kelompok fitur lengkap & tidak tumpang tindih, ablasi membuang kolom yang benar, distribusi & rasio kelas benar, `_make_pipeline(..., class_weight=None)` menghasilkan estimator tanpa bobot kelas; (5) coverage `ml` ≥70%; (6) setiap angka di tabel laporan sama dengan JSON.
- **Verify:** `python -m ml.dataset && python -m ml.experiments && git diff --exit-code ml/artifacts/model.joblib ml/artifacts/metadata.json ml/artifacts/metrics.json && pytest ml/tests --cov=ml --cov-fail-under=70 -q && ruff check ml && ruff format --check ml` · setelah commit: `python -m ml.experiments && git diff --exit-code ml/artifacts/experiments.json`

#### T94 — DS: rumuskan pertanyaan bisnis & kaitkan ke insight EDA · XS · [Parallel-Safe] · DS (Rival, Gabriel)
- **Depends on:** T17
- **Ref:** WS-DS02, WS-DS04, WS-DS05; C-02, H-4
- **Deskripsi & kontrak:** Tambah `## Pertanyaan Bisnis` di awal `docs/data/eda-insights.md` (sebelum Insight 1): tabel `| ID | Pertanyaan | Keputusan admin yang dibantu | Dijawab oleh |` berisi BQ-1..BQ-5, satu per insight yang sudah ada. Arah isi: BQ-1 segmen mana yang paling sering no-show (→ konfirmasi kehadiran, Insight 1); BQ-2 bagaimana response rate berbeda antar segmen (→ gaya pesan, Insight 2); BQ-3 jam kelas mana yang paling rawan no-show (→ waktu kirim reminder, Insight 3); BQ-4 berapa porsi customer yang jarang datang (→ ukuran antrean HIGH, Insight 4); BQ-5 apakah NO_RESPONSE berulang menandai turunnya kunjungan (→ fitur model, Insight 5). Pertanyaan harus spesifik, bisa dijawab dari data yang ada, dan terkait keputusan admin. Di bawah tiap `## Insight n` tambahkan baris `**Menjawab:** BQ-n`. Di akhir tambah `## Ringkasan Rekomendasi`: tabel BQ → jawaban singkat → rekomendasi → dipakai di mana (mis. fitur model T18, nada pesan T25, dashboard T59). **Angka insight tidak diubah.** Salin tabel pertanyaan ke sel markdown baru di `ml/notebooks/02_eda.ipynb` (tepat setelah sel judul) dan baris `**Menjawab:** BQ-n` ke sel markdown tiap insight.
- **Files:** `docs/data/eda-insights.md`, `ml/notebooks/02_eda.ipynb`
- **AC:** (1) 5 BQ, masing-masing dijawab ≥1 insight; (2) tiap insight punya baris "Menjawab"; (3) notebook tereksekusi bersih dan angka output sama seperti sebelumnya; (4) `git diff docs/data/eda-insights.md` hanya berisi baris tambahan.
- **Verify:** `` [ "$(grep -c '^| BQ-' docs/data/eda-insights.md)" -ge 5 ] && [ "$(grep -c '^\*\*Menjawab:\*\* BQ-' docs/data/eda-insights.md)" -ge 5 ] && jupyter nbconvert --to notebook --execute --inplace ml/notebooks/02_eda.ipynb && grep -q "Pertanyaan Bisnis" ml/notebooks/02_eda.ipynb && [ "$(git diff --numstat docs/data/eda-insights.md | cut -f2)" = 0 ] && echo OK `` (cek `numstat` dijalankan sebelum commit)

#### T95 — README: bagian model AI, GenAI, evaluasi & sumber · S · [Sequential] · AE (Fauzan, Ibnu) + DS (Gabriel)
- **Depends on:** T93, T94
- **Ref:** WS-AI01, WS-AI04, WS-AI06, WS-AI08, WS-AI09, WS-AI10; C-13, H-6
- **Deskripsi & kontrak:** Worksheet mensyaratkan isi berikut **di README**, bukan hanya tautan ke `docs/`. Tambah `## Model AI & Generative AI` setelah "Arsitektur Runtime Final" dan sebelum "Menjalankan Lokal", dengan subjudul berikut (judul persis, dipakai Verify):
  1. `### Permasalahan yang Diselesaikan`: masalah admin (UC-P: reminder & follow-up manual via WhatsApp tanpa prioritas); tugas model (klasifikasi 3 kelas LOW/MEDIUM/HIGH dari 9 fitur histori, label horizon 30 hari); pemakaian di aplikasi (badge, urutan peserta, faktor SHAP; rekomendasi, bukan keputusan final, X-6); masalah yang diselesaikan GenAI (menulis pesan personal per segmen & prioritas).
  2. `### Data & Preprocessing`: 3–5 kalimat, data synthetic diberi label jelas (UC-N4), tautan `data/README.md` & `docs/data/preprocessing.md`.
  3. `### Perbandingan Model`: tabel Baseline rule-based / Logistic Regression / Random Forest / XGBoost dengan kolom hyperparameter terbaik, CV F1-macro (5-fold `StratifiedGroupKFold`), dan Test F1-macro (baseline & model terpilih). Lalu `**Alasan pemilihan:**` CV F1 tertinggi; unggul +0.0812 atas baseline & lulus gate 0.75; didukung `shap.TreeExplainer` untuk faktor alasan (C-15); `/predict` < 2 s untuk 500 customer (Q-18). Hanya klaim yang ada buktinya di repo.
  4. `### Evaluasi pada Data Uji`: split 80/20 per customer (0 overlap), 329 baris, accuracy, F1-macro, tabel per kelas, confusion matrix.
  5. `### Penanganan Ketidakseimbangan Kelas`: distribusi & rasio, cara (`class_weight` / `sample_weight` balanced), pengaruhnya (angka T93).
  6. `### Tuning Hyperparameter`: grid per keluarga, metode CV, tabel default vs tuned (angka T93).
  7. `### Pengaruh Feature Engineering`: tabel ablasi ringkas (angka T93).
  8. `### Generative AI (Gemini)`: model `gemini-3.5-flash-lite`, struktur prompt (system instruction + JSON terstruktur), checker, fallback template beserta alasannya (`disabled`/`invalid_key`/`quota`/`timeout`/`api_error`/`check_failed`), hasil rubrik 30 sampel, tautan `docs/ai/prompt.md`.
  9. `### Sumber Data, API & Library`: tabel `| Item | Kegunaan | Versi | Sumber |`. Isinya: dataset synthetic (dibuat tim, `ml/generate.py`, Faker `id_ID`; tidak ada data primer, UC-N4), Gemini API (Google AI Studio), dan library utama dengan versi pin dari `ml/requirements.txt`, `ai-service/requirements.txt`, `backend/package.json`, `web/package.json`. Minimal: pandas, NumPy, scikit-learn, XGBoost, SHAP, Faker, Matplotlib, Seaborn, Jupyter, joblib, FastAPI, Pydantic, google-genai, Express, Prisma, PostgreSQL, zod, React, Vite, Tailwind CSS, TanStack Query, React Router, Vitest, Playwright, Cloudflare Tunnel. Sertakan tautan situs/dokumentasi resmi.
  Angka **disalin dari** `ml/artifacts/metrics.json`, `ml/artifacts/baseline_metrics.json`, `ml/artifacts/experiments.json`, dan `ai-service/eval/results.csv`, tidak diketik dari ingatan. Pakai format desimal yang sama dengan JSON (titik, 4 desimal) agar bisa dicek otomatis. Tautkan `docs/ml/evaluation-report.md` & `docs/ml/model-card.md`. Bagian README lain tidak diubah.
- **Files:** `README.md`
- **AC:** (1) 9 subjudul ada; (2) angka CV & test di README = JSON; (3) setiap library di tabel sumber ada di file dependency dengan versi yang cocok; (4) section baru ≤ ~200 baris.
- **Verify:** `python -c "import json;r=open('README.md',encoding='utf-8').read();m=json.load(open('ml/artifacts/metrics.json'));b=json.load(open('ml/artifacts/baseline_metrics.json'));h=['### Permasalahan yang Diselesaikan','### Data & Preprocessing','### Perbandingan Model','### Evaluasi pada Data Uji','### Penanganan Ketidakseimbangan Kelas','### Tuning Hyperparameter','### Pengaruh Feature Engineering','### Generative AI (Gemini)','### Sumber Data, API & Library'];v=[m['cv_f1_macro'],m['test_metrics']['f1_macro'],m['test_metrics']['accuracy'],b['f1_macro']]+[c['cv_f1_macro'] for c in m['candidates'].values()];miss=[x for x in h if x not in r]+[x for x in v if f'{x:.4f}' not in r];assert not miss,miss;print('OK')"`

#### T96 — ai-service: contoh few-shot di prompt (v3) + evaluasi ulang rubrik · S · [Parallel-Safe] · AE (Ibnu) · **Opsional** · butuh manusia
- **Depends on:** T26
- **Ref:** WS-AI14; C-07, U-08; plan §6.3 (LLM)
- **Deskripsi & kontrak:** Tambahkan 2 contoh few-shot di `ai-service/app/draft/prompt.py` sebagai konstanta `FEW_SHOT_EXAMPLES` (pasangan input JSON → pesan ideal): (a) `REMINDER` · `LANSIA` · `MEDIUM`; (b) `FOLLOW_UP` · `MENENGAH_ATAS` · `HIGH`. Data contoh fiktif dan **berbeda** dari semua kasus di `ai-service/eval/cases.json` (nama, kelas, tanggal) agar evaluasi tidak bocor. Sisipkan di `build_user_prompt` dengan pembatas jelas ("Contoh 1 — data / pesan", lalu "Sekarang buat pesan untuk data berikut") sehingga JSON data asli tetap di bagian akhir. `max_output_tokens`, timeout, dan checker tidak diubah. Catat "Prompt v3" di `docs/ai/prompt.md` (§2 + baris tabel riwayat). **Langkah manusia** (butuh `GEMINI_API_KEY`): `python ai-service/eval/run_rubric.py --out ai-service/eval/results-v3.csv`, lalu nilai `sopan`/`ringkas`/`nada_sesuai`/`lulus`. Gate CONSTRAINTS: `lulus` ≥ 27/30. Lolos → ganti `results.csv` dengan hasil v3, hapus `results-v3.csv`, tambah 1 kalimat "prompt v3 dengan 2 contoh few-shot" di README §"Generative AI (Gemini)". Gagal → revert `prompt.py` ke v2, catat v3 sebagai "ditolak" beserta skornya di riwayat `docs/ai/prompt.md`; WS-AI14 tetap ⚠️ (T101).
- **Files:** `ai-service/app/draft/prompt.py`, `ai-service/tests/test_prompt.py`, `docs/ai/prompt.md`, `ai-service/eval/results.csv`, `README.md`
- **AC:** (1) unit test: setiap pesan contoh lolos `check_draft` untuk data contohnya sendiri (contoh tidak mengajarkan pelanggaran, mis. waktu relatif); tidak ada nama customer `cases.json` di contoh; prompt memuat kedua contoh dan diakhiri JSON data asli; (2) coverage ai-service ≥80%; (3) rubrik v3 dinilai manusia & tercatat; (4) gate ≥27/30 lolos, atau revert terdokumentasi.
- **Verify:** `pytest ai-service/tests --cov=ai-service/app --cov-fail-under=80 -q && ruff check ai-service && ruff format --check ai-service && mypy ai-service/app && python ai-service/eval/run_rubric.py --dry-run --out "$(mktemp --suffix=.csv)" && python -c "import csv;r=list(csv.DictReader(open('ai-service/eval/results.csv',encoding='utf-8')));assert len(r)==30 and sum(x['lulus']=='True' for x in r)>=27;print('OK')"` (**jangan** menjalankan `--dry-run` tanpa `--out`: perintah itu menimpa `results.csv` yang sudah dinilai)

#### T97 — Dashboard: filter segmen & indikator customer perlu follow-up · S · [Sequential] · FS (Rifky) + DS (Rival) · **Opsional**
- **Depends on:** T58, T59, T87
- **Ref:** WS-DS09; C-14
- **Deskripsi & kontrak:** `GET /api/dashboard/summary?weeks=&segment=`. `segment` opsional (enum `Segment`, zod; nilai lain → 422 `VALIDATION_ERROR`). Bila diisi, semua agregat hanya menghitung customer segmen itu: reminder per status (`where: { customer: { segment } }`), distribusi prioritas (`NONE` = jumlah customer segmen − yang sudah terprediksi), dan response rate mingguan (join `customers` di `$queryRaw` tagged template; kondisi opsional dengan `Prisma.sql`/`Prisma.empty`; dilarang `$queryRawUnsafe`). Field baru `needsFollowUp`: jumlah customer (di segmen terpilih) yang reminder tertutup terakhirnya `NO_RESPONSE`. Definisinya **sama persis** dengan filter `needsFollowUp=true` di `customers.service.ts`; ekstrak fragmen SQL itu menjadi helper bersama, jangan menulis definisi kedua. Web: select "Segmen" (Semua + 4 segmen, label sama dengan halaman Customer) di samping pilihan minggu, tersimpan di URL (`?segment=`). Tambah kartu "Perlu follow-up" yang menautkan ke `/customers?needsFollowUp=true&segment=…`.
- **Files:** `backend/src/modules/dashboard/dashboard.routes.ts`, `backend/src/modules/dashboard/dashboard.service.ts`, `backend/src/modules/customers/customers.service.ts`, `backend/tests/dashboard.test.ts`, `web/src/api/dashboard.ts`, `web/src/pages/DashboardPage.tsx`, `web/src/pages/DashboardPage.test.tsx`, `contracts/backend-api.md`
- **AC:** (1) test backend: tanpa `segment` hasil identik dengan sebelumnya; `segment=LANSIA` hanya menghitung data LANSIA (fixture 2 segmen); segmen tak dikenal → 422; `needsFollowUp` = jumlah hasil `GET /api/customers?needsFollowUp=true` untuk segmen yang sama; (2) test web: memilih segmen memanggil API dengan `segment` & URL berubah; kartu "Perlu follow-up" menautkan ke daftar terfilter; (3) E2E (termasuk `/dashboard` responsif) hijau; (4) kontrak diperbarui.
- **Verify:** `npm --prefix backend test -- tests/dashboard.test.ts tests/customers.test.ts && npm --prefix web test -- src/pages/DashboardPage.test.tsx && npm --prefix backend run lint && npm --prefix backend run typecheck && npm --prefix web run lint && npm --prefix web run typecheck && npm --prefix web run e2e`

#### T98 — Impor customer dari file CSV · M · [Sequential] · FS (Rifky) + DS (Gabriel) · **Opsional**
- **Depends on:** T32, T34, T97 (berbagi `customers.service.ts` & kontrak)
- **Ref:** WS-DS10; C-08, C-09, U-02; plan §6.3
- **Deskripsi & kontrak:** `POST /api/customers/import`, body JSON `{ "csv": string }` (tetap di bawah batas body 100 KB; maksimal 500 baris data). Header CSV wajib persis `name,phone,segment,remaining_sessions,joined_at`, yaitu kolom `data/synthetic/customers.csv` tanpa `customer_id`. Parse dengan `csv-parse/sync` (sudah dependency). Validasi tiap baris dengan skema zod yang **sama** dengan `POST /api/customers` (normalisasi telepon Q-10, enum segmen, sisa sesi ≥0, tanggal bergabung `YYYY-MM-DD`). Mode all-or-nothing: ada baris invalid atau telepon duplikat (dalam file atau sudah ada di DB) → `422 IMPORT_INVALID` dengan `details.rows: [{ line, field, message }]` (nomor baris file; header = baris 1) dan tidak ada yang tersimpan. Semua valid → satu transaksi `createMany`, respons `201 { "created": n }`. Header salah, file kosong, atau >500 baris → 422 dengan pesan jelas. Web: tombol "Impor CSV" di `/customers` membuka dialog berisi `<input type="file" accept=".csv,text/csv">` dan tombol "Unduh contoh" (dibuat di klien dari header + 1 baris fiktif `6280000…`). Baca file dengan `File.text()`, tampilkan daftar error per baris (`role="alert"`) atau sukses (`role="status"`), lalu invalidasi query customer. Prioritas customer baru = "Belum ada" sampai "Muat ulang prioritas" (D-16). Tambah langkah singkat di `docs/user-guide.md`.
- **Files:** `backend/src/modules/customers/customers.routes.ts`, `backend/src/modules/customers/customers.service.ts`, `backend/tests/customers.import.test.ts`, `web/src/api/customers.ts`, `web/src/components/CustomerImport.tsx`, `web/src/components/CustomerImport.test.tsx`, `web/src/pages/CustomersPage.tsx`, `contracts/backend-api.md`, `docs/user-guide.md`
- **AC:** (1) test backend: 3 baris valid → 201 & 3 baris tersimpan; 1 baris invalid → 422 dengan nomor baris & 0 tersimpan; telepon duplikat (dalam file & di DB) → 422; header salah → 422; >500 baris → 422; tanpa login → 401; (2) test web: pilih file → request berisi isi CSV → pesan sukses atau daftar error per baris tampil dan terbaca screen reader; (3) route tercantum di kontrak; (4) E2E tetap hijau.
- **Verify:** `npm --prefix backend test -- tests/customers.import.test.ts tests/customers.test.ts && npm --prefix web test -- src/components/CustomerImport.test.tsx src/pages/CustomersPage.test.tsx && npm --prefix backend run lint && npm --prefix backend run typecheck && npm --prefix web run lint && npm --prefix web run typecheck && npm --prefix web run e2e`

#### T99 — Riwayat hasil GenAI & draft tersimpan di database · M · [Sequential] · FS (Rifky) + AE (Ibnu, review) · **Opsional**
- **Depends on:** T41, T45, T52, T98
- **Ref:** WS-FS15; C-11; D-07, D-30
- **Deskripsi & kontrak:** Model baru `DraftRevision` → tabel `draft_revisions`: `id uuid`, `reminder_id uuid` → `reminders` (cascade), `kind` enum `DraftRevisionKind` (`GENERATED` | `SAVED`), `content varchar(1000)`, `source DraftSource`, `fallback_reason varchar(32)?`, `created_at timestamptz`, index `(reminder_id, created_at)`. `POST /api/reminders/:id/draft/generate` mencatat 1 baris `GENERATED` (isi, sumber, alasan fallback) **tanpa** mengubah tabel `drafts` (D-07 tetap: draft baru berlaku setelah disimpan). `PUT /api/reminders/:id/draft` mencatat 1 baris `SAVED` dalam transaksi yang sama dengan upsert `drafts`. `GET /api/reminders/:id` menambah `draftRevisions` (20 terbaru, urut terbaru dulu, camelCase). Migrasi aditif `npm --prefix backend run db:migrate -- --name draft_revisions`, dengan backfill SQL: satu baris `SAVED` per draft yang sudah ada (`created_at` = `drafts.updated_at`). Bila Prisma meminta reset database → **berhenti dan minta manusia** (D-30). Tambahkan `draft_revisions` ke daftar `TRUNCATE` di `backend/prisma/seed.ts` & `backend/tests/helpers/db.ts`. Web: bagian "Riwayat draft" di `/reminders/:id` (komponen `DraftHistory`, `<details>` tertutup default) berisi waktu WIB, jenis (Dibuat AI / Disimpan), sumber (Gemini/Template/Manual), dan isi sebagai teks biasa (tanpa `dangerouslySetInnerHTML`). Perbarui ERD & tabel di `docs/database.md` serta kontrak.
- **Files:** `backend/prisma/schema.prisma`, `backend/prisma/migrations/<ts>_draft_revisions/migration.sql`, `backend/prisma/seed.ts`, `backend/tests/helpers/db.ts`, `backend/src/modules/drafts/drafts.service.ts`, `backend/src/modules/reminders/reminders.service.ts`, `backend/tests/drafts.test.ts`, `backend/tests/drafts.generate.test.ts`, `web/src/api/reminders.ts`, `web/src/components/DraftHistory.tsx`, `web/src/components/DraftHistory.test.tsx`, `web/src/pages/ReminderDetailPage.tsx`, `contracts/backend-api.md`, `docs/database.md` (lebih dari 5 file disetujui oleh kartu ini)
- **AC:** (1) test backend: generate → +1 `GENERATED` & isi `drafts` tidak berubah; PUT → +1 `SAVED` atomik (bila upsert gagal, revisi tidak tercatat); detail reminder memuat ≤20 revisi terurut; hapus reminder → revisinya ikut terhapus; (2) migrasi hanya menambah (tanpa `DROP`/`ALTER … DROP`); backfill = jumlah baris `drafts`; (3) test web: riwayat tampil dengan label jenis & sumber, teks berbahaya tampil sebagai teks; (4) loop Verify T65 diperluas dengan `draft_revisions` dan tetap hijau; (5) E2E hijau.
- **Verify:** `docker compose up -d --wait db && npm --prefix backend run db:migrate && npm --prefix backend test -- tests/drafts.test.ts tests/drafts.generate.test.ts tests/reminders.test.ts tests/seed.test.ts && npm --prefix web test -- src/components/DraftHistory.test.tsx && npm --prefix backend run lint && npm --prefix backend run typecheck && npm --prefix web run lint && npm --prefix web run typecheck && ! grep -qiE "drop (table|column)" backend/prisma/migrations/*_draft_revisions/migration.sql && grep -q draft_revisions docs/database.md && npm --prefix web run e2e`

#### T100 — Web: klien HTTP memakai Axios · S · [Sequential] · FS (Rifky) · **Opsional**
- **Depends on:** T30, T99 (task FS opsional terakhir; ganti klien setelah fitur lain stabil)
- **Ref:** WS-FS11; C-09
- **Deskripsi & kontrak:** Ganti isi `apiFetch` di `web/src/lib/api.ts` dengan instance Axios yang diekspor (`export const apiClient = axios.create({ validateStatus: () => true, headers: { Accept: "application/json" } })`). **Signature & perilaku `apiFetch` tetap identik**, sehingga semua pemanggil di `web/src/api/*` dan `web/src/auth/*` tidak berubah. Rinciannya: terima opsi gaya `RequestInit` (`method`, `body` string JSON, `headers`, `signal`, `skipUnauthorizedEvent`); `body` → `data` apa adanya, dengan `Content-Type: application/json` bila body string; 204 → `undefined`; respons non-JSON → `undefined`; non-2xx → `ApiError` dengan `code`/`message`/`fieldErrors` sama; 401 memicu listener kecuali `skipUnauthorizedEvent`. Cookie same-origin terkirim oleh XHR tanpa `withCredentials` (jangan set `true`). Error jaringan & pembatalan dilempar ulang apa adanya agar retry/cancel TanStack Query tidak berubah. `ui.test.tsx` & `LoginPage.test.tsx` yang kini men-stub `fetch` global diganti ke adapter tiruan (`apiClient.defaults.adapter = vi.fn(...)`), dengan **setiap assertion dipertahankan** dalam bentuk padanannya (URL, method, body). Test halaman lain memakai `vi.spyOn(apiModule, "apiFetch")` dan tidak perlu diubah. Tambah `web/src/lib/api.test.ts` untuk kontrak `apiFetch` (204, non-JSON, 422 `fieldErrors`, 401 listener & skip, header `Content-Type`).
- **Files:** `web/package.json`, `web/package-lock.json`, `web/src/lib/api.ts`, `web/src/lib/api.test.ts`, `web/src/components/ui.test.tsx`, `web/src/pages/LoginPage.test.tsx`
- **AC:** (1) tidak ada panggilan `fetch(` di kode web non-test; (2) semua test lama hijau tanpa assertion yang dihapus; (3) E2E hijau 2×; (4) `npm audit` web tanpa high/critical; (5) ukuran `web/dist/assets/*.js` sebelum/sesudah dicatat di PR.
- **Verify:** `npm --prefix web ci && npm --prefix web run lint && npm --prefix web run typecheck && npm --prefix web test && npm --prefix web run build && npm --prefix web audit --omit=dev --audit-level=high && npm --prefix web run e2e && npm --prefix web run e2e && ! grep -rnE "\bfetch\(" web/src --include=*.ts --include=*.tsx --exclude=*.test.ts --exclude=*.test.tsx && echo OK`

#### T101 — Dokumen bukti checklist Worksheet "Tech Stack" · XS · [Sequential] · Semua (koordinator Gabriel)
- **Depends on:** T93, T94, T95 (+ T96–T100 yang dikerjakan), Q-22
- **Ref:** §2.14 (WS-FS01..22, WS-AI01..19, WS-DS01..21); H-1..H-6
- **Deskripsi & kontrak:** `docs/capstone-checklist.md` berisi 3 tabel (Full-stack, Gen AI, Data Science) dengan baris `| WS-xxNN | butir | M/S | status | bukti | catatan |` untuk ke-62 butir §2.14. Status **diverifikasi ulang ke repo**, tidak disalin dari §2.14. Bukti = path file/test atau URL yang bisa dibuka reviewer. Setiap ⚠️/❌ wajib punya alasan jujur yang merujuk keputusan: WS-FS09 (versi URL, churn), WS-FS10 (§3.1), WS-FS22 (Q-21 + D-31), WS-AI11..13 & WS-AI15 (di luar cakupan PP §2 & UC), WS-AI18 (X-1), serta task opsional yang tidak dikerjakan. Untuk WS-FS06 & WS-AI07, tulis jendela waktu demo hidup sesuai jawaban Q-22, plus video demo cadangan (T69). Tambah 1 tautan di README §"Tautan Dokumentasi". Setelah merge, **manusia** mengisi kolom centang sheet "Tech Stack" di worksheet tim dari tabel ini. Agen tidak mengubah maupun meng-commit file `.xlsx`.
- **Files:** `docs/capstone-checklist.md`, `README.md`
- **AC:** (1) 62 butir ada; (2) setiap ✅ punya bukti dengan path yang benar-benar ada; (3) setiap ⚠️/❌ punya alasan; (4) README menautkan dokumen.
- **Verify:** `` [ "$(grep -cE '^\| WS-(FS|AI|DS)[0-9]{2} ' docs/capstone-checklist.md)" -eq 62 ] && paths=$(grep -oE "(backend|web|ai-service|ml|docs|data|contracts|scripts)/[A-Za-z0-9_./-]+\.(ts|tsx|py|md|json|ipynb|csv|sh)" docs/capstone-checklist.md | sort -u) && [ -n "$paths" ] && ls $paths >/dev/null && grep -q "docs/capstone-checklist.md" README.md && echo OK ``

#### T68 — UAT internal · XS · [Sequential] · DS (Gabriel) + anggota non-pembangun
- **Depends on:** T67, T55
- **Ref:** U-13
- **Deskripsi & kontrak:** anggota yang tidak membangun fitur menjalankan skenario harian di versi deploy hanya dengan `docs/user-guide.md`; catat waktu, hambatan, saran di `docs/testing/uat-feedback.md`; setiap masukan → GitHub Issue berlabel prioritas; perbaikan prioritas tinggi diuji ulang.
- **Files:** `docs/testing/uat-feedback.md`
- **AC:** (1) skenario selesai tanpa bantuan (atau hambatan tercatat); (2) setiap masukan punya nomor issue & status; (3) issue prioritas tinggi ditutup setelah uji ulang.
- **Verify:** `grep -cE "#[0-9]+" docs/testing/uat-feedback.md`

#### T69 — Regresi final di versi deploy & checklist pengumpulan · S · [Sequential] · Semua
- **Depends on:** T63, T64, T65, T66, T67, T68, T85, T87, T88, T89, T90, T91, T92, T93, T94, T95, T101 (+ T96–T100 yang dikerjakan, v1.17)
- **Ref:** C-12, H-1..H-6, U-11, J-W4
- **Deskripsi & kontrak:** jalankan seluruh perintah §3.3 (lint, typecheck, test penuh, build, floor guard, gitleaks, audit), warm-up, E2E lewat URL tunnel (menulis data uji "E2E " ke DB demo lalu membersihkannya → **hanya dengan izin manusia** (✅ izin diberikan 2026-12-06 untuk run regresi final T69, dijalankan setelah semua dependensi di atas selesai; satu run, boleh diulang sekali setelah PR perbaikan bila run pertama menemukan bug; tiap run mencatat jumlah baris sebelum/sesudah), catat jumlah baris sebelum/sesudah seperti T56), rubrik draft (T26), `ml.evaluate`. Isi log uji (Google Sheets + salinan CSV `docs/testing/test-log.csv`). `docs/submission-checklist.md`: H-1..H-6 masing-masing dengan tautan/path bukti (H-1: `APP_URL` di domain tim — aktif selama laptop demo menyala — + video demo, D-31). Tag rilis `v1.0.0`.
- **Files:** `docs/testing/test-log.csv`, `docs/submission-checklist.md`, `docs/demo.md`
- **AC:** (1) semua perintah hijau & tercatat (gate F1 lulus, atau keterbatasan D-21 disetujui tim); (2) setiap H-x punya bukti & tidak ada issue prioritas tinggi terbuka; (3) video demo alur F-1 (≤5 menit) terekam & ditautkan di `docs/demo.md` + README (cadangan R-7/S-09); (4) tag `v1.0.0` terdorong.
- **Verify:** `bash scripts/floor-guard.sh && npm --prefix backend run lint && npm --prefix backend run typecheck && npm --prefix backend run test:coverage && npm --prefix backend run build && npm --prefix web run lint && npm --prefix web run typecheck && npm --prefix web test && npm --prefix web run build && ruff check ml ai-service && ruff format --check ml ai-service && mypy ai-service/app && pytest ml/tests ai-service/tests -q && APP_URL=https://gymnasyum.akbar3776.me bash scripts/warmup.sh && E2E_BASE_URL=https://gymnasyum.akbar3776.me E2E_ADMIN_EMAIL=… E2E_ADMIN_PASSWORD=… npm --prefix web run e2e`; lalu `python -m ml.evaluate --min-f1 0.75` (hasil dicatat, D-21)

**Checkpoint Final** — lihat `tasks/todo.md`.

---

## 9. Open Questions (jawab "pakai default" bila setuju)

| ID | Pertanyaan | Rekomendasi default | Task yang menunggu |
|---|---|---|---|
| Q-01 | Apakah sudah ada repo GitHub tim berisi kode DS/AE/FS (PP menjadwalkan W1–W3 sudah lewat)? | ✅ **Terjawab 2026-12-06:** repo tim `https://github.com/Akbar3776/Capstone-Asah2026-CS302` — publik, **kosong**, branch `main`. Folder ini di-`git init`, `origin` diarahkan ke sana (T01), lalu di-push (T70); tidak ada kode lama yang perlu ditandai | T01, T70 |
| Q-02 | PP menyebut **Jest** (S-12) & JavaScript. Pakai TypeScript + Vitest (API kompatibel Jest)? | ✅ **pakai default (diterapkan agen, 2026-12-06):** **Ya: TypeScript + Vitest** untuk backend & web (Vite-native, satu runner, typecheck gate). Jika wajib Jest: backend Jest + ts-jest, web tetap Vitest | T09, T12, T13 |
| Q-03 | JWT disimpan di mana? | ✅ **pakai default (diterapkan agen, 2026-12-06):** **Cookie httpOnly SameSite=Lax** + backend menyajikan web (same-origin lewat tunnel, tanpa CORS; D-31). Alternatif: Bearer token di memori + CORS allowlist | T05, T29, T30, T55 |
| Q-04 | Daftar fitur model final (C-03 hanya contoh)? | ✅ **pakai default (diterapkan agen, 2026-12-06):** **9 fitur §5.2** dengan window 30/90 hari; segmen tidak dipakai; **`remaining_sessions` tidak dipakai** (tanpa histori paket per tanggal → bocor saat training, R-2) walau C-03 menyebutnya contoh. Alternatif: tambah `package_purchases.csv` + tabel paket (±2 task tambahan) | T03, T18, T49 |
| Q-05 | Nilai enum segmen & sapaan? | ✅ **Terjawab 2026-12-06:** `LANSIA` ("Bapak/Ibu", kalimat pendek & jelas), `IBU` ("Ibu"), `MENENGAH_ATAS` (**"Kak"**, ringkas & sopan — pilihan tim), `UMUM` ("Kak"). Tiga segmen pertama = target customer di PP & UC-B; `UMUM` untuk sisanya | T03, T14, T24, T32 |
| Q-06 | Aturan label prioritas (horizon periode berikutnya)? | ✅ **Terjawab 2026-12-06: pakai default.** Horizon **30 hari setelah cutoff**: `HIGH` = 0 kunjungan; `MEDIUM` = 1–2 kunjungan **atau** ≥1 no-show **atau** ≥1 NO_RESPONSE; `LOW` = lainnya. Target ≥15% data per kelas (sesuaikan parameter generator, bukan aturan) | T03, T18 |
| Q-07 | Boleh `NO_RESPONSE → RESPONDED` (balasan terlambat)? `SENT` wajib draft? | ✅ **pakai default (diterapkan agen, 2026-12-06):** **Tidak boleh** (status final; buat reminder `FOLLOW_UP` baru). **Ya**, `SENT` wajib draft tersimpan & tidak stale | T05, T40, T45 |
| Q-08 | Makna "reminder terkait ikut diperbarui" saat reschedule (U-03)? | ✅ **pakai default (diterapkan agen, 2026-12-06):** Reminder `SCHEDULED` otomatis menampilkan waktu baru (relasi) + draftnya ditandai **stale** (wajib ditinjau ulang sebelum `SENT`); reminder yang sudah dikirim tidak diubah | T05, T42 |
| Q-09 | Pencatatan kehadiran (input utama model) dilakukan di web? | ✅ **pakai default (diterapkan agen, 2026-12-06):** **Ya, minimal**: select kehadiran per peserta di detail jadwal (`PATCH /api/bookings/:id`) | T05, T37, T38 |
| Q-10 | Format & keunikan nomor telepon? | ✅ **pakai default (diterapkan agen, 2026-12-06):** Normalisasi ke `62…` (10–15 digit), **unik** per customer (409 jika duplikat) | T05, T32, T34, T62 |
| Q-11 | Lindungi ai-service publik dengan API key? | ✅ **pakai default (diterapkan agen, 2026-12-06):** **Ya**: header `X-API-Key` untuk `/predict` & `/generate-draft`; `/health` & `/docs` publik | T04, T08, T48 |
| Q-12 | Platform deploy final? | ✅ **pakai default (diterapkan agen, 2026-12-06):** ~~Neon + Render + Vercel + HF Spaces~~ → **v1.7 (Q-21, D-31): laptop tim + Cloudflare Tunnel di domain tim** (Postgres Docker, backend menyajikan web, ai-service Docker) | T27, T54, T55 |
| Q-13 | Hapus customer/jadwal/reminder yang punya histori? | ✅ **pakai default (diterapkan agen, 2026-12-06):** **Hard delete cascade** dengan dialog konfirmasi, **kecuali** reminder non-SCHEDULED (409) dan jadwal yang sudah mulai dengan kehadiran tercatat (409) — histori model terlindungi | T05, T11, T32, T35, T39 |
| Q-14 | Ambang kualitas? | ✅ **pakai default (diterapkan agen, 2026-12-06):** Coverage backend ≥70%, ai-service ≥80%, modul ml ≥70%, web tanpa ambang (test wajib untuk form/editor/status); floor §6.1 memblokir | T02, T13 |
| Q-15 | Model Gemini yang dipakai? | ✅ **v1.6 (2026-12-06):** Env `GEMINI_MODEL`, default **`gemini-3.5-flash-lite`** (stabil, tersedia di free tier, latensi rendah untuk timeout 6 s). `gemini-2.5-flash` (default lama) **sudah dipensiunkan 1 Des 2026** — panggilan dialihkan otomatis ke `gemini-3.5-flash-lite`, dan akses keluarga 2.5 dibatasi untuk pengguna lama. Bila rubrik T26 < 27/30, coba `gemini-3.6-flash` **lewat env saja** (tanpa ubah kode). Jangan hardcode nama model di kode selain default config | T25, T26, T27 |
| Q-16 | Dokumen use case (Google Docs) berisi detail tambahan (aturan prioritas, contoh pesan)? | ✅ **Terjawab 2026-12-06:** UC ada di `docs/` dan dipetakan di §2.13. Isinya tidak memuat aturan prioritas atau contoh pesan → Q-06 tetap pakai default; Q-05 disesuaikan dengan target customer UC | T03, T18, T24 |
| Q-17 | U-01 "masuk ke dashboard" padahal dashboard (C-14) opsional. Halaman setelah login? | ✅ **pakai default (diterapkan agen, 2026-12-06):** **Jadwal Mendatang (`/`)** sebagai beranda (= "dashboard" operasional). Bila T59 selesai, tambahkan kartu ringkasan, landing tetap `/` | T06, T30, T36, T59 |
| Q-18 | "< 2 detik" untuk `/predict` berlaku untuk apa? | ✅ **pakai default (diterapkan agen, 2026-12-06):** Waktu proses server untuk **≤500 customer pada instance hangat**; diukur di laptop demo (D-31) | T04, T22, T23 |
| Q-19 | Apakah catatan wawancara Gymnasyum (S-02) tersedia untuk asumsi data & gaya bahasa pesan? | ✅ **pakai default (diterapkan agen, 2026-12-06):** UC hanya memberi konteks umum (UC-B), bukan catatan wawancara. Tidak ada di repo → asumsi ditulis eksplisit di `data/ASSUMPTIONS.md` & `docs/ai/prompt.md` dan ditandai "perlu konfirmasi UMKM"; bila ada, ringkas ke `docs/interview-notes.md` | T14, T15, T24, T25 |
| Q-20 | Siapa pemilik akun & secret (Gemini API key, laptop demo, akun Cloudflare + domain) dan siapa yang mengatur repo GitHub? | ✅ **pakai default (diterapkan agen, 2026-12-06):** Repo GitHub milik akun pribadi **`Akbar3776`** → hanya pemilik yang bisa mengubah pengaturan (squash-only, push protection, branch protection: T70/T13); anggota lain jadi collaborator (write). Layanan lain memakai akun tim bila memungkinkan, ≥2 anggota punya akses; secret hanya di dashboard platform + password manager tim; rotasi bila anggota keluar | T25, T27, T54, T55, T70 |
| Q-21 | Hosting backend & ai-service tanpa kartu kredit? (HF: Space Gradio/Docker "require a paid plan to create"; Render meminta kartu kredit) | ✅ **Terjawab 2026-12-06: laptop tim + Cloudflare Tunnel bernama di domain tim** (D-31) — tim sudah punya domain di Cloudflare, jadi URL tetap `https://gymnasyum.akbar3776.me` (subdomain boleh diganti); DNS dibuat otomatis saat route ditambahkan. URL hanya hidup selama laptop & `cloudflared` menyala → H-1 ("prototype ter-deploy via URL") dipenuhi dengan URL tetap yang aktif saat penilaian + video demo cadangan; **konfirmasi ke mentor**. Cadangan bila token bermasalah: quick tunnel `trycloudflare.com` (URL acak, "for testing and development", ≤200 request bersamaan). Bila Cloudflare meminta metode pembayaran saat membuat tunnel, berhenti dan pakai cadangan | T27, T54, T55, T56, T57, T67, T69 |

| Q-22 | Worksheet butir WS-FS06 & WS-AI07 menuntut aplikasi/API "dapat diakses online", padahal demo hanya hidup selama laptop + tunnel menyala (D-31). Kapan demo dijamin hidup selama masa penilaian? | **Default (v1.17, perlu konfirmasi tim):** tetap D-31, tanpa migrasi hosting (Q-21: hosting gratis tanpa kartu kredit tidak tersedia). Tim menetapkan & mengumumkan jendela waktu laptop demo menyala selama masa penilaian, menjalankan `scripts/demo.sh` + `warmup.sh` di awal tiap jendela, dan menautkan video demo cadangan (T69). Jendela ditulis di `docs/capstone-checklist.md` (T101) | T101, T69 |

> **Catatan penerapan default (2026-12-06):** Q-02..Q-04, Q-07..Q-15, dan Q-17..Q-20 memakai rekomendasi default di tabel atas (diterapkan agen, 2026-12-06).

---

## 10. Risiko Eksekusi Tambahan (di luar R-1..R-9 PP)

| Risiko | Dampak | Mitigasi dalam rencana |
|---|---|---|
| Waktu tersisa ±7 hari, repo kosong | Tinggi | 3 lane paralel; mock-first (T48); fitur Tambahan digating Checkpoint 6; critical path §4.3 |
| Train/serve skew fitur (Python vs SQL) | Tinggi | Fixture golden bersama + parity test di dua sisi (T18, T49) |
| Model gagal mencapai F1 ≥0,75 secara jujur | Sedang | Label dari horizon masa depan + noise; jika gagal setelah SMOTE/threshold, laporkan apa adanya — **jangan** melonggarkan split/label demi angka |
| Versi pustaka berbeda antara Colab & ai-service | Sedang | Training via `python -m ml.train` dengan pin identik (D-11), test pin T23 |
| Perubahan API besar di versi baru Prisma/Tailwind/Express | Sedang | Pin versi, ikuti docs resmi (§3.1) |
| Demo bergantung pada satu laptop (URL tetap, tetapi hanya hidup selama laptop & tunnel menyala) | Sedang | `scripts/demo.sh` (T55) ≥10 menit sebelum demo, laptop dicolok & tidak sleep, `warmup.sh` (T57), video demo cadangan (T69); bila token tunnel bermasalah, `demo.sh` jatuh ke quick tunnel (URL acak) |
| Laptop terekspos ke internet lewat tunnel | Sedang | Hanya port backend yang di-tunnel; Postgres & ai-service bind `127.0.0.1` (T54, T55); `JWT_SECRET` & password admin kuat (dicek `demo.sh`; hostname tetap mudah ditemukan bot); token tunnel hanya di `.env` root (gitignored, tidak pernah dicetak); rate limit login tetap aktif (`TRUST_PROXY_HOPS` diverifikasi T55) |
| Kebijakan layanan gratis berubah di tengah proyek (HF Docker Space jadi berbayar; Render meminta kartu kredit; Gemini 2.5 Flash dipensiunkan 1 Des 2026) | Tinggi | Nama model hanya lewat env (Q-15); hosting = laptop + Cloudflare Tunnel (Q-21, D-31); cek halaman deprecations/pricing sebelum tiap deploy |
| Cookie `Secure` & IP klien di belakang Cloudflare Tunnel | Rendah–Sedang | Diverifikasi eksplisit di T55 AC(2)–(3) (`TRUST_PROXY_HOPS`) |


---

## 11. Ringkasan Doubt Review (1 siklus, 2026-12-06)

**Proses:** artefak (`plan.md` v1 + `todo.md` v1) dan kontrak (teks lengkap PP + 9 syarat rencana: cakupan, ukuran ≤5 file, urutan dependensi, Verify bisa dijalankan, kelengkapan kartu, Parallel-Safe, Q + default, constraints, konsistensi) diberikan ke reviewer konteks-baru dengan instruksi adversarial. Klaim & penalaran penulis **tidak** diberikan. Reviewer mengembalikan **50 temuan** (9 HIGH, 31 MED, 10 LOW). Tiap temuan dicocokkan ulang dengan teks artefak sebelum diklasifikasi. Pemeriksaan mekanis tambahan (skrip): 77 kartu unik, semua XS/S/M, ≤5 file, 3–5 AC, tidak ada dependensi ke kartu yang posisinya lebih belakang, tidak ada siklus, mode & Verify plan == todo (todo kini di-generate dari kartu plan).

**Cross-model:** review hanya memakai satu model; second opinion lintas model (Gemini CLI / Codex CLI / manual) **ditawarkan ke pengguna, belum dijalankan**.

### 11.1 Valid & diperbaiki (46)
| Tema | Temuan | Perbaikan |
|---|---|---|
| Prioritas basi karena waktu | #1, #39 | §5.1 stale juga bila `predicted_at` < awal hari WIB; `predicted_at = asOf`; AC T50 |
| Kebocoran fitur (R-2) | #2, #40, #47 | §5.2 aturan (a)–(e): `closed_at ≤ as_of`, booking lampau `BOOKED` diabaikan, batas inklusif; `remaining_sessions` dikeluarkan dari fitur (D-25, Q-04); golden fixture ≥6 kasus (T03), leakage test (T18) |
| MVP buntu bila F1 < 0,75 | #3 | D-21: gate kualitas tidak memblokir deploy; T20/T23/T69 diperbarui |
| Build produksi gagal | #4, #34 | T55 `scripts/demo.sh`: build web & backend + `db:deploy` sebelum start; tanpa `ADMIN_*` di env produksi |
| Tidak ada remote/board GitHub | #5 | **T70 baru** (remote, Projects, label, template issue/PR); T13 bergantung padanya |
| Seed & env | #6, #7, #9, #13 | T28 Sequential, memakai **T73 baru** (fixture), skema env seed terpisah, guard berbasis host; `.env.example` diperbarui tiap task yang menambah variabel; dummy env di `vitest.config` (T71) |
| Playwright vs Vitest | #8, #30, #49 | T72 `exclude e2e/**`; T80 mode lokal terisolasi (DB `gymnasyum_e2e`, kredensial acak per run) & mode remote berkredensial wajib + `web/.env.example`; T81 responsif di semua route (v1.10: cek setelah data termuat); T82 alur AI mock/real + simulasi AI mati lewat mode kontrol mock |
| DB test & Prisma 7 | #10, #11, #23 | D-22 database `gymnasyum_test`; T11 dipecah jadi T11 + **T71 baru**; `prisma.config.ts`; klien generate di-gitignore (D-23); `docker compose up -d --wait`; `migrate dev --name init` |
| Task melebihi 5 file / file terlewat | #12, #14, #50 | T12 dipecah jadi T12 + **T72 baru**; `HttpError` ditangani handler T09 (T10 tak menyentuh `app.ts`); T45 dipecah jadi T45 + **T76 baru**; `res.locals.admin` (D-26); `app/draft/models.py` (T24) |
| Dependensi hilang | #15, #16, #17, #44 | Depends T38/T42/T43/T47/T49/T56/T61 dilengkapi; Phase 7 bergantung "Checkpoint Phase 6"; T46 memakai snapshot `features` (tanpa hitungan kedua); Q-ID ditambahkan ke Depends |
| Path & import Python | #18, #24, #25 | `MODEL_PATH` & `.env` relatif folder ai-service (T08); `pip install -e .` + `ml.REPO_ROOT` (T07); konfigurasi mypy tanpa suppression |
| Timeout draft vs fallback | #19 | Anggaran total 15 s di ai-service < 25 s backend (§5.4, T25 AC4) |
| Tipe data SQL & error AI | #20 | T49 AC3 (number, bukan BigInt/Decimal); T48 4xx → 502 |
| Rate limit di balik proxy | #21 | Limit per email+IP hanya untuk percobaan gagal; `TRUST_PROXY_HOPS` diverifikasi di T55; test memakai `signSession()` |
| Deploy AI & LFS | #22 | Image ai-service dibangun di laptop (T27) & dijalankan `scripts/demo.sh` (T55); model di-commit tanpa Git LFS (D-24) |
| Spesifikasi tanpa task | #26, #27, #50 | Form ubah reminder (**T76**); data kotor + `ml/clean.py` + `docs/data/preprocessing.md` (**T74 baru**); cek kecocokan app vs ML (**T75 baru**); filter "Perlu follow-up" (T32/T33); catatan X-6 (T47); video demo (T69); Q-19 & Q-20 |
| Histori model terlindungi | #28, #41 | `history_changed_at` saat `joinedAt` berubah & jadwal dihapus; 409 `SCHEDULE_LOCKED` / `REMINDER_LOCKED` (§5.1, T35, T39) |
| Training customer belum bergabung | #29 | T19 AC2 `joined_at ≤ cutoff` |
| Draft stale macet | #31 | T44: draft stale bisa disimpan ulang tanpa edit |
| Validasi `/generate-draft` | #32, #37 | `max_length`, `PydanticCustomError`, kasus kosong & hilang, uji fixture kontrak (T24/T25) |
| Secret scan | #33 | gitleaks mode `git` (riwayat) di §3.3/§6/T13 |
| Verify lemah / tidak sinkron | #35, #36, #45, #50 | Perbandingan angka eksplisit, `exit $m`, `git diff --exit-code`, `trap` cleanup, `encoding='utf-8'`, `npm exec -- playwright`; todo di-generate dari plan; checkpoint dilengkapi build/format/docker |
| Kontrak diperbarui per task | #38 | `contracts/*` masuk Files T52, T58, T60 |
| ID path non-UUID → 500 | #42 | `parseId` (T10) → 404 |
| Kode 413 | #43 (sebagian) | `PAYLOAD_TOO_LARGE` di §5.5 & T09 |
| Format WIB di browser | #48 | **T77 baru** (`Intl` + `timeZone: 'Asia/Jakarta'`, test dengan `TZ=UTC`) |
| Floor guard | #46 (sebagian) | Cakupan diperluas, batas kata, self-test `floor-guard.test.sh` |

### 11.2 Valid tetapi diterima sebagai trade-off (4, terdokumentasi)
| Temuan | Keputusan & alasan |
|---|---|
| #2 `remaining_sessions` | Tidak memodelkan histori paket (butuh tabel + ±2 task). Fitur dikeluarkan dan alternatifnya ditawarkan di Q-04. |
| #27 pembersihan data | Data synthetic dibuat bersih; pembersihan dibuktikan pada varian `data/raw` yang disuntik isu secara terdokumentasi (T74), bukan pada data "alami". |
| #43 audit dependency | `npm audit` boleh exit ≠0 hanya bila advisory tercatat di tabel Exceptions `CONSTRAINTS.md` (pemilik + kedaluwarsa); bukan skrip filter khusus. |
| #46 TODO sebagai implementasi | Tidak dideteksi regex (terlalu banyak false positive); diperiksa saat review PR (template T70). |

### 11.3 Asumsi versi yang tetap harus diverifikasi saat eksekusi
Prisma 7 (`prisma.config.ts`, driver adapter, pengaman perintah destruktif untuk agen AI — D-30), Tailwind v4, Express 5, Cloudflare Tunnel (`cloudflared`, menu dashboard Networking → Tunnels, D-31), nama model Gemini (Q-15), keluaran ICU `Intl` id-ID (T77). Setiap kartu terkait sudah menyebut "sesuai docs versi ter-pin".

---

## 12. Riwayat Revisi
| Versi | Tanggal | Perubahan |
|---|---|---|
| v1.0 | 2026-12-06 | Rencana awal + 1 siklus doubt review (§11) |
| v1.1 | 2026-12-06 | Repo tim diketahui (`Akbar3776/Capstone-Asah2026-CS302`, publik, kosong): Q-01 terjawab, §0, T01, T70, Q-20 diperbarui. Konvensi **Conventional Commits** (§3.4, §6.1 #8, §6.2, §6.4, D-28) + task baru **T78** (commitlint + hook `commit-msg`); T02 & T13 ikut diperbarui |
| v1.2 | 2026-12-06 | UC ditambahkan ke `docs/` → §0, §2 (indeks §2.13 `UC-xx` + peta ke task; G-14 selesai), Q-16 terjawab, Q-19 diperjelas. Enum segmen `PROFESIONAL` → `MENENGAH_ATAS` sesuai target customer UC/PP (§5.1, Q-05, T15, sapaan template T24). T33 menampilkan catatan "bukan keputusan final" (UC-N5); T67 mencantumkan UC-N2..N6. Jumlah task tetap 78 |
| v1.3 | 2026-12-06 | Q-05 terjawab: `MENENGAH_ATAS` disapa "Kak" (tabel Q-05, sapaan template T24). Q-06 terjawab: pakai default |
| v1.4 | 2026-12-06 | Temuan eksekusi T11 (Antigravity): Postgres Docker lokal pindah ke port host 5433 karena bentrok dengan PostgreSQL Windows; Verify T11 memakai `npm --prefix backend run db:migrate` (bukan `npm exec`, salah cwd); CI T13 memakai `npm run db:generate` di `working-directory: backend` (D-29; §3.3, T11, T71, T13) |
| v1.5 | 2026-12-06 | Temuan eksekusi T71: Prisma 7 memblokir `migrate reset --force` dari agen AI → setup DB test memakai `migrate deploy` + TRUNCATE; agen dilarang menjalankan perintah Prisma destruktif atau men-set variabel persetujuan Prisma (D-30; T71, §3.3, §11.3) |
| v1.6 | 2026-12-06 | Temuan sebelum Phase 3: `gemini-2.5-flash` dipensiunkan 1 Des 2026 → default `GEMINI_MODEL` = `gemini-3.5-flash-lite` (Q-15, T25). HF kini mewajibkan paket berbayar untuk Docker Space → hosting AI dibuka ulang sebagai Q-21 (keputusan biaya manusia; T27 deploy menunggu). Tambah risiko perubahan kebijakan layanan gratis (§10) |
| v1.7 | 2026-12-06 | Q-21 terjawab: **demo/"produksi" di laptop tim + Cloudflare Tunnel bernama di domain tim** (D-31; cadangan quick tunnel) — HF Docker Space berbayar dan Render meminta kartu kredit. Neon, Render, Vercel, HF tidak dipakai. T27 hanya Dockerfile + verifikasi lokal (hapus `huggingface-hub`); T54 → backend menyajikan `web/dist` + Postgres bind 127.0.0.1; T55 → `scripts/demo.sh` + tunnel bernama (token di `.env` root); T56/T57/T69 memakai URL tunnel; T67 mencatat batas tunnel. Checkpoint Phase 3 menguji container lokal. §1, §3, §5, §6, D-23, D-24, Q-03, Q-12, Q-18, Q-20, §10, §11 diselaraskan |
| v1.8 | 2026-12-06 | Verifikasi Phase 3: T25 mencatat jebakan timeout `google-genai` 3.7 (`client_args.timeout` diabaikan; deadline server < 10 s ditolak) beserta pola yang benar; T26 jadi M — perbaikan prompt v2 dari temuan rubrik v1 (waktu relatif & salam berbasis jam) + aturan `relative_time` di `check_draft`, `results.csv` yang sudah dinilai di-commit; T27 `CMD exec uvicorn …` agar `docker stop` cepat |
| v1.9 | 2026-12-06 | Uji manual Checkpoint Phase 4 diganti E2E Playwright otomatis (keputusan tim): T80 harness terisolasi (DB `gymnasyum_e2e`, port 3100/5174, kredensial acak per run, mode remote) & T81 spec alur admin Phase 4 + responsif 3 lebar dengan screenshot, ditambahkan ke Phase 4. T56 menyusut jadi perluasan Phase 5 (mock AI, Buat Draft, prioritas) + run lewat tunnel. Checkpoint Phase 4 memakai hasil E2E + laporan per butir |
| v1.10 | 2026-12-06 | Verifikasi Checkpoint 4 & Phase 5: Checkpoint 4 disetujui (E2E hijau 2× di mesin verifikator, DB `gymnasyum` tidak berubah, responsif dicek ulang dengan data termuat). Catatan T81: `responsive.spec.ts` harus menunggu data termuat (sebelumnya mengecek skeleton). Uji manual Checkpoint Phase 5 diganti E2E otomatis (keputusan tim): T82 baru — mock AI ber-mode kontrol (simulasi AI mati) + mode `E2E_AI=real` dengan ai-service lokal. T83 baru — `/reminders` default jadwal mendatang & tanggal berformat Indonesia. T56 menyusut jadi run mode remote lewat tunnel (dengan izin manusia) |
| v1.11 | 2026-12-06 | Verifikasi Checkpoint 5 disetujui (E2E mock 2× + ai-service asli 1× hijau di mesin verifikator — draft `GEMINI` tanpa frasa waktu relatif; DB `gymnasyum` tidak berubah; urutan fitur model = `FEATURE_ORDER`, peringatan sklearn "feature names" hanya kosmetik). T84 baru (Phase 6): tab Terkirim di `/reminders` tanpa batas tanggal default & format tanggal di form ubah reminder |
| v1.12 | 2026-12-06 | Verifikasi Checkpoint 6: `demo.sh` + tunnel bernama diuji ulang verifikator (warmup 3/3, `/customers/…` 200, cookie `HttpOnly; Secure; SameSite=Lax`, Postgres & `gai` hanya 127.0.0.1, cleanup bersih, token tidak tercetak); sisa uji ponsel oleh manusia. T85 baru (Phase 8): backend mode demo hanya mendengar di 127.0.0.1. Uji manual fitur tambahan di Checkpoint 7 diganti E2E (T86 baru); E2E mode remote berikutnya hanya di T69 dengan izin manusia |
| v1.13 | 2026-12-06 | Verifikasi Checkpoint 7 disetujui (E2E 17/17 2× di mesin verifikator, DB tak berubah, timeout Gemini per panggilan diuji dengan server menggantung: putus 1,55 s & header `X-Server-Timeout: 10` terkirim). T87 baru (Phase 8): label rentang waktu & pekan di dashboard. Catatan T82: lokator `getByText("Manual")` diperketat (`exact`) — teks aplikasi tidak lagi diubah demi lokator tes |
| v1.14 | 2026-12-06 | Permintaan tim: paginasi Jadwal & Reminder. T88 (komponen `Pagination` bersama + paginasi & filter "Mulai tanggal" di Jadwal), T89 (paginasi Reminder + `e2e/pagination.spec.ts`), T90 (pemilih customer & jadwal di form reminder tidak lagi terpotong di 100 customer / 20 jadwal pertama). API tidak berubah (D-15). Izin E2E remote T69 diberikan; T69 kini juga menunggu T85, T87–T90 |
| v1.15 | 2026-12-07 | Verifikasi Phase 8 (PR #87–#99): kode & dokumen T63–T67, T85, T87–T90 sesuai; EX-01 diperiksa ulang (`effect` hanya lewat CLI `prisma` → `@prisma/config`, tidak dimuat runtime); E2E 19/19 2×, DB tak berubah. T91 baru: SchedulePicker mengirim jadwal yang tidak tampil setelah tanggal diganti. T92 baru: `npm --prefix web test` gagal saat suite penuh di laptop demo (race `searchParamsRef` di `CustomersPage` + timeout `CustomerForm.test`). T69 kini juga menunggu T91 & T92 |
| v1.16 | 2026-12-07 | Verifikasi T91 & T92 (PR #100–#102): suite web penuh 5× hijau (59 test) + 3× hijau dengan batas lama 5 s, E2E 19/19 2×, DB tak berubah, test regresi T91 memeriksa opsi tampil = payload `PATCH`. Catatan T92: `testTimeout` 15 s global diterima sebagai margin untuk T69. Sisa Phase 8: T68 (manusia) → T69 |
| v1.17 | 2026-12-09 | Audit Worksheet Capstone sheet "Tech Stack" (§2.14, butir WS-xx): 4 butir Main Quest masih ⚠️ (penjelasan model, sumber, dan perbandingan model belum di README; pertanyaan bisnis belum dirumuskan). Sub-fase 8W: wajib T93 (eksperimen imbalance/tuning/ablasi), T94 (pertanyaan bisnis), T95 (bagian model & sumber di README), T101 (dokumen bukti checklist); opsional T96 (few-shot), T97 (filter segmen dashboard), T98 (impor CSV), T99 (riwayat draft), T100 (Axios). Q-22 baru (jendela akses online, default tetap D-31). T69 kini juga menunggu T93–T95 & T101 |
