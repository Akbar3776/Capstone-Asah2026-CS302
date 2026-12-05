## Aturan Judul PR (Wajib)

Judul PR **harus** mengikuti format Conventional Commits (`<type>(<scope>): <deskripsi>`, lihat `tasks/plan.md` §3.4) karena repo ini hanya mengizinkan **squash merge** dengan judul PR sebagai pesan commit di `main`.

Contoh: `feat(backend): tambah api login/logout/me dengan rate limit`

---

## Referensi Task

Refs: Txx

## Ringkasan Perubahan

- ...

## Verifikasi (Verify)

Perintah yang dijalankan dari root repo dan hasilnya:

```bash
# tempel perintah Verify dari kartu tugas
```

Hasil akhir:
```text
# tempel baris akhir output Verify
```

## Checklist Kualitas & Floor Guard (`CONSTRAINTS.md`)

- [ ] `bash scripts/floor-guard.sh` lulus (exit 0)
- [ ] Lint, typecheck, dan seluruh test paket yang disentuh lulus hijau
- [ ] Tidak ada test yang di-skip, dihapus, atau dilemahkan (`.skip`, `.only`, `xit`, dll.)
- [ ] Tidak ada komentar suppression (`@ts-ignore`, `eslint-disable`, `# noqa`, `# type: ignore`, dll.)
- [ ] Tidak ada stub tak terimplementasi atau `TODO` sebagai pengganti implementasi
- [ ] `.env.example` sinkron (tanpa nilai secret asli)
- [ ] `contracts/*` diperbarui bila perilaku API / skema berubah
- [ ] Kotak centang di `tasks/todo.md` sudah diperbarui setelah seluruh verifikasi hijau
