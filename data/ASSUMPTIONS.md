# Asumsi Data Synthetic — Gymnasyum Smart Reminder & Follow-up

> **Status Validasi Bisnis:** Seluruh parameter di bawah diturunkan dari konteks Use Case UMKM (`UC-B`, `UC-D`, `UC-N4`) dan Project Plan (`PP S-01`, `S-02`, `R-1`, `R-2`) karena data aktual dan catatan wawancara terperinci belum tersedia di repositori. Parameter kuantitatif ditandai **perlu konfirmasi UMKM** (Q-19).

---

## 1. Konteks Bisnis & Customer Journey (`UC-B`)

- **Profil usaha:** Gymnasyum (gym & private coaching, ±15 anggota tim).
- **Segmen target utama:** ibu-ibu (`IBU`), lansia (`LANSIA`), dan kalangan menengah ke atas (`MENENGAH_ATAS`), ditambah kategori umum (`UMUM`) untuk anggota di luar tiga segmen utama.
- **Alur customer (journey):** media sosial → komunikasi admin → booking → assessment/trial → paket latihan rutin (`GROUP_CLASS` atau `PRIVATE`).
- **Tools operasional mitra:** Rezerv (booking), WhatsApp (reminder & follow-up manual), spreadsheet, website, dan aplikasi internal. Prototype ini tidak terintegrasi ke sistem operasional aktual (`X-2`, `UC-N3`).

---

## 2. Pemetaan Konstanta Generator (`ml/generate.py`)

### 2.1 Distribusi Segmen (`SEGMENT_WEIGHTS`) — *perlu konfirmasi UMKM*

| Konstanta / Kunci | Nilai | Alasan & Asumsi |
|---|---|---|
| `IBU` | `0.35` | Segmen mayoritas peserta kelas grup pagi/siang di gym komunitas. |
| `LANSIA` | `0.25` | Membutuhkan pengingat terstruktur dengan sapaan `Bapak/Ibu` dan kalimat jelas. |
| `MENENGAH_ATAS` | `0.25` | Peserta kelas sore/malam atau sesi privat dengan sapaan `Kak`. |
| `UMUM` | `0.15` | Segmen pelengkap di luar ketiga kategori utama. |

### 2.2 Distribusi Persona & Parameter Aktivitas (`PERSONA_WEIGHTS`, `PERSONA_PARAMS`) — *perlu konfirmasi UMKM*

| Persona | Proporsi Awal | `bookings_per_week` | `attend_prob` | `no_show_prob` | `response_prob` | Makna Perilaku |
|---|---|---|---|---|---|---|
| `rajin` | `0.36` | `1.65` | `0.96` | `0.01` | `0.97` | Anggota rutin (±1–2 kali/minggu), hampir selalu hadir dan membalas reminder. |
| `menurun` | `0.34` | `0.80` | `0.60` | `0.22` | `0.55` | Frekuensi mulai melambat, sesekali *no-show* atau membatalkan, respons WA moderat. |
| `pasif` | `0.20` | `0.07` | `0.30` | `0.40` | `0.18` | Jarang melakukan booking, risiko *no-show* dan tidak merespons tinggi. |
| `baru` | `0.10` | Mengikuti profil acak (`0.4/0.35/0.25`) | — | — | — | Bergabung di tengah periode histori (`HISTORY_EXTRA_DAYS` s.d. akhir histori) untuk mensimulasikan anggota baru (`tenure_days` pendek). |

### 2.3 Modifikasi Segmen (`SEGMENT_MODIFIERS`) — *perlu konfirmasi UMKM*

| Segmen | `attend_delta` | `no_show_delta` | `response_delta` | Asumsi Kebiasaan WA & Kehadiran |
|---|---|---|---|---|
| `LANSIA` | `+0.02` | `-0.02` | `+0.04` | Cenderung merespons pesan WhatsApp yang sopan dan konsisten dengan jadwal pagi. |
| `IBU` | `+0.01` | `0.00` | `+0.02` | Tingkat kehadiran dan respons sedikit di atas rata-rata. |
| `MENENGAH_ATAS` | `-0.02` | `+0.01` | `-0.03` | Mobilitas kerja membuat pembatalan/keterlambatan balasan sedikit lebih sering. |
| `UMUM` | `0.00` | `0.00` | `0.00` | Baseline netral tanpa penyesuaian. |

### 2.4 Drift, Noise & Horizon Operasional

| Konstanta | Nilai | Penjelasan |
|---|---|---|
| `DRIFT_PROB_PER_MONTH` | `0.05` | Peluang 5% per bulan per customer untuk bergeser ke persona berdekatan (`rajin ↔ menurun ↔ pasif`) agar label periode berikutnya tidak deterministik dari histori sebelumnya (`R-2`). |
| `PAST_UNRECORDED_BOOKED_RATE` | `0.03` | ±3% booking masa lampau sengaja dibiarkan berstatus `BOOKED` untuk meniru data kehadiran yang belum dicatat admin (`contracts/domain.md` §4.1). |
| `FUTURE_HORIZON_DAYS` | `14` | Menyertakan jadwal 14 hari setelah `dataset_end_date` berisi booking `BOOKED` dan reminder `SCHEDULED` agar halaman Jadwal Mendatang langsung terisi saat demo (`D-14`). |
| `HISTORY_EXTRA_DAYS` | `10` | Tambahan 10 hari di atas `6 × 30` hari sehingga total rentang histori ≥190 hari (memenuhi syarat ≥180 hari). |
| `CLASS_CATALOG` | 8 jenis kelas | 6 `GROUP_CLASS` (durasi 45–60 menit, kapasitas 20–25) dan 2 `PRIVATE` (durasi 60 menit, kapasitas 1). |
| `COACHES`, `LOCATIONS`, `TIME_SLOTS_WIB` | 5 coach, 3 lokasi, 5 slot jam | Slot jam WIB (`07:00`, `09:00`, `16:30`, `18:30`, `19:30`), 6 `GROUP_CLASS`/hari kerja (5/akhir pekan) + 2 `PRIVATE`/hari. |

---

## 3. Keterbatasan Dataset Synthetic (`X-3`, `UC-N4`)

1. **Bukan data aktual mitra:** pola kunjungan, pembatalan, dan respons merupakan hasil simulasi stokastik, bukan observasi historis Rezerv atau WhatsApp Gymnasyum.
2. **Tidak memodelkan histori saldo paket:** `remaining_sessions` dihasilkan sebagai kondisi akhir per persona dan tidak dipakai sebagai fitur model untuk mencegah kebocoran label (`D-25`, `Q-04`).
3. **Penggeseran tanggal saat seed:** saat dimuat ke aplikasi (`D-14`), seluruh tanggal digeser relatif terhadap `SEED_ANCHOR_DATE` agar jadwal mendatang dan status *recency* tetap realistis.
