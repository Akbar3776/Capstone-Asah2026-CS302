# Quality & Security Constraints — Gymnasyum Smart Reminder & Follow-up (A26-CS302)

> **Tanggal ditetapkan:** 2026-12-06  
> **Pemilik:** Tim A26-CS302 (Koordinator Kualitas: Gabriel / DS)  
> **Status:** Mengikat untuk seluruh kontributor dan agen AI. **Dokumen ini tidak boleh dilemahkan demi membuat perubahan lolos.**

---

## 1. Floor (Selalu, Tanpa Pengecualian)

1. **Test dulu untuk logika non-trivial** (branch, parser, validasi, mesin status, perhitungan fitur, keamanan): tulis test yang gagal → implementasi → hijau. Perubahan trivial (copy, style) tidak wajib test.
2. **Dilarang** men-skip, menghapus, atau melemahkan test (`.skip`, `.only`, `xit`, `xdescribe`, `xtest`, `pytest.mark.skip`, menghapus assertion) tanpa persetujuan tertulis di PR.
3. **Dilarang** menambah `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `eslint-disable`, `# noqa`, `# type: ignore`, `istanbul ignore`, `pragma: no cover`.
4. **Dilarang** stub tak terimplementasi (`throw new Error("Not implemented")`, `raise NotImplementedError`, `catch {}` kosong, `TODO` sebagai pengganti implementasi).
5. **Tanpa secret di repo:** `.env*` di-gitignore kecuali `.env.example`; tidak ada pola key Google (`AIza…`) di file ter-track; gitleaks mode `git` (termasuk riwayat) bersih.
6. **`.env.example` selalu sinkron:** setiap variabel yang dibaca kode (`process.env.X` / `Settings.x`) wajib ada di `.env.example` paket terkait dengan nilai placeholder & komentar; tidak pernah berisi nilai asli.
7. **Lint, typecheck, dan test paket yang disentuh wajib hijau** sebelum task ditandai `[x]`.
8. **Pesan commit & judul PR mengikuti Conventional Commits** (`<type>(<scope>): <deskripsi>` + footer `Refs: Txx`); dilarang `git commit --no-verify`.

---

## 2. Ambang Kualitas (Quantitative Gates)

| Dimensi | Aturan | Alasan | Diperiksa oleh | Kapan |
|---|---|---|---|---|
| Floor & Secrets Repo | 0 pola terlarang & 0 `.env`/key ter-track | Menjamin tidak ada test di-skip, suppression, stub kosong, atau kebocoran secret di kode | `bash scripts/floor-guard.sh` | tiap task, CI |
| Types | 0 error | Mencegah bug kontrak tipe dan regresi antar modul sejak compile time | `npm --prefix backend run typecheck`, `npm --prefix web run typecheck`, `mypy ai-service/app` | tiap task, CI |
| Lint & Format | 0 error | Menjaga konsistensi gaya kode dan menangkap anti-pattern/aksesibilitas (`jsx-a11y`) | `npm --prefix backend run lint`, `npm --prefix web run lint`, `ruff check ml ai-service && ruff format --check ml ai-service` | tiap task, CI |
| Coverage backend | ≥70% lines | Memastikan alur CRUD, auth, transisi status, fitur SQL, dan error handler teruji regresi | `npm --prefix backend run test:coverage` | akhir task, CI |
| Coverage ai-service | ≥80% lines | Menjamin validasi ketat `/predict`, fallback `/generate-draft`, dan checker selalu teruji | `pytest ai-service/tests --cov=ai-service/app --cov-fail-under=80` | akhir task, CI |
| Coverage ml | ≥70% lines (modul `.py`, bukan notebook) | Memastikan logika data, fitur, label, dan evaluasi teruji terpisah dari notebook | `pytest ml/tests --cov=ml --cov-fail-under=70` | akhir task, CI |
| Web UI Tests | Tanpa ambang persentase; test wajib untuk form, editor draft, aksi status | Menjamin komponen kritis alur F-1 (U-01..U-04, U-09) berfungsi & aksesibel | `npm --prefix web test` (Vitest + RTL) | akhir task, CI |
| Secrets History | 0 temuan | Memastikan tidak ada kredensial tertinggal di seluruh riwayat commit git | `gitleaks git` (`--redact`) | CI, pra-rilis |
| Commit & PR | Header Conventional Commits, scope terdaftar, footer `Refs: Txx` | Menjaga riwayat `main` bersih dan setiap perubahan terlacak ke ID task | `commitlint` (`.githooks/commit-msg` + job CI `guards`) | tiap commit & tiap PR |
| Dependency | Tidak ada advisory high/critical yang reachable tanpa catatan | Mengurangi risiko kerentanan dari pustaka pihak ketiga sebelum rilis | `npm --prefix backend audit --omit=dev --audit-level=high`, `npm --prefix web audit --omit=dev --audit-level=high`, `pip-audit -r ai-service/requirements.txt` | Phase 8, pra-rilis |
| Model ML | F1-macro ≥0,75 & > baseline | Gate kualitas pelaporan sesuai PP C-05 (bukan pemblokir deploy MVP, lihat D-21) | `python -m ml.evaluate --min-f1 0.75` | T20, Phase 2, Phase 8 |
| Latensi `/predict` | <2 s untuk ≤500 customer (instance hangat) | Memenuhi target responsivitas aplikasi PP C-06 / U-07 | `pytest ai-service/tests/test_predict.py -k latency` | T22, T23, Phase 3 |
| Kualitas Draft GenAI | ≥27/30 sampel lolos rubrik (≥90%) | Memenuhi PP C-07 / U-08 untuk jadwal benar, sopan, dan ringkas | `python ai-service/eval/run_rubric.py` + penilaian manual | T26, Phase 3, Phase 8 |
| Responsivitas Web | Tanpa scroll horizontal di 360 / 768 / 1366 px | Memenuhi PP C-09 / U-12 di perangkat ponsel, tablet, dan laptop | `web/e2e/responsive.spec.ts` | T56, Phase 6, Phase 8 |
| Aksesibilitas Web | Dapat di-Tab, label form terhubung, kontras AA, status tidak hanya warna | Memastikan UI dapat dipakai dengan keyboard & pembaca layar | Review manual + RTL (`getByRole` / `getByLabelText`) | tiap task UI |

---

## 3. Security Baseline

Walaupun prototype ini bukan implementasi produksi (PP X-7), baseline berikut tetap wajib dipenuhi:

| Area | Aturan |
|---|---|
| Trust boundary | Validasi **semua** input HTTP dengan `zod` (backend) / Pydantic strict + `extra="forbid"` (ai-service). Respons ai-service **juga divalidasi** `zod` di backend. Env divalidasi saat startup (fail-fast). |
| Auth | `bcryptjs` cost 12; `JWT_SECRET` ≥32 karakter dari env; cookie `httpOnly; SameSite=Lax; Path=/; Secure` (prod); pesan login gagal generik; rate limit login 10 percobaan **gagal**/15 menit per email+IP (`skipSuccessfulRequests`), API umum 300/menit; `trust proxy` = `TRUST_PROXY_HOPS`. |
| Data | Query hanya via Prisma (parameterized); `$queryRaw` hanya tagged template (tanpa `$queryRawUnsafe`). Jangan pernah mengembalikan `passwordHash`. Batas body JSON maks `100kb`. |
| Output | React auto-escape; **dilarang** `dangerouslySetInnerHTML`. Draft LLM diperlakukan sebagai teks tak tepercaya (ditampilkan di `<textarea>`/teks biasa, panjang dibatasi). |
| LLM | Data customer/jadwal dikirim sebagai JSON terstruktur di prompt dengan instruksi mengabaikan instruksi di dalam data; tanpa secret di prompt; batas token output; timeout + retry terbatas; Gemini API key hanya di env secret HF Space. |
| Headers / CORS | `helmet()` default; tanpa CORS di produksi (same-origin via Vercel rewrite). |
| Error | Handler global backend: 500 → pesan generik, detail hanya ke log server; tanpa stack trace ke klien. |
| Operasi destruktif | Helper reset test **menolak berjalan** bila nama DB tidak berakhiran `_test`. Seed **menolak TRUNCATE** bila host DB bukan `localhost`/`127.0.0.1`/`db` atau `NODE_ENV=production`, kecuali `SEED_ALLOW_RESET=true` diset eksplisit. Reminder non-`SCHEDULED` dan jadwal berkehadiran tercatat dilindungi dari penghapusan (`409`). |
| Secrets | `.env` lokal per paket; `.env.example` ter-commit; jika key bocor: cabut & buat ulang dulu, baru bersihkan riwayat git. |
| Privasi | Hanya data fiktif (PP X-3); nomor telepon synthetic memakai prefiks fiktif `6280000`. |

---

## 4. Definition of Done (DoD) per Task

Sebuah task di `tasks/todo.md` baru boleh dicentang `[x]` bila seluruh syarat berikut terpenuhi:
1. Kode + test sesuai seluruh Acceptance Criteria (AC) di kartu `tasks/plan.md` §8.
2. Seluruh perintah **Verify** pada kartu berjalan dan hijau.
3. `bash scripts/floor-guard.sh` hijau (sejak T13 tersedia).
4. `.env.example` paket terkait sinkron dengan seluruh env yang dibaca kode.
5. `contracts/*` diperbarui bila perilaku API/skema berubah.
6. Commit/PR mengikuti Conventional Commits dengan footer `Refs: Txx`.
7. Kotak `[x]` di `tasks/todo.md` dicentang.

---

## Exceptions

Daftar pengecualian teraudit (mis. advisory dependency yang tidak reachable). Kosong secara default; tidak boleh diisi tanpa triase dan tanggal kedaluwarsa.

| ID | Dimensi / Advisory | Alasan | Pemilik | Tanggal Kedaluwarsa |
|---|---|---|---|---|
| EX-01 | Dependency (`backend`): `GHSA-7589-6fvf-x4pw` (`effect <=3.22.0` via `@prisma/config` → `prisma`, high) | `prisma` adalah CLI dev/migrasi saja, tidak pernah di-import oleh server Express runtime (`@prisma/client` dan `@prisma/adapter-pg` tidak bergantung pada `effect`), sehingga celah ReDoS `Schema.TemplateLiteral` tidak reachable di runtime. `npm audit fix --force` menurunkan Prisma ke v6.12.0 yang merusak kompatibilitas Prisma 7. | Rifky / FS | 2027-01-31 |
