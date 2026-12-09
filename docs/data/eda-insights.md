# Ringkasan Temuan Exploratory Data Analysis (`data/synthetic/`)

Analisis dilakukan pada dataset kanonik `data/synthetic/` (600 customer, 1.581 jadwal, 15.281 booking, dan 14.826 reminder) di `ml/notebooks/02_eda.ipynb`.

---

## Pertanyaan Bisnis

| ID | Pertanyaan | Keputusan admin yang dibantu | Dijawab oleh |
|---|---|---|---|
| BQ-1 | Segmen customer mana yang memiliki rasio *no-show* tertinggi pada jadwal kelas lampau? | Menentukan segmen yang perlu penekanan konfirmasi kehadiran H-1 agar slot kelas tidak terbuang | Insight 1 |
| BQ-2 | Bagaimana perbedaan tingkat respons (*response rate*) reminder antar segmen customer? | Menyesuaikan gaya bahasa, panjang pesan, dan ajakan balas reminder/follow-up per segmen | Insight 2 |
| BQ-3 | Jam mulai kelas (WIB) mana yang paling rawan mengalami *no-show*? | Menentukan slot jadwal yang perlu diprioritaskan pengiriman reminder H-1 lebih awal | Insight 3 |
| BQ-4 | Berapa porsi customer yang jarang datang (≤ 2 kunjungan) sepanjang periode histori? | Memperkirakan ukuran antrean kandidat prioritas `HIGH` dan fokus reaktivasi admin | Insight 4 |
| BQ-5 | Apakah status `NO_RESPONSE` berulang berkaitan dengan penurunan jumlah kunjungan hadir? | Menentukan apakah riwayat ketidakresponsifan perlu dipakai sebagai fitur utama model prioritas | Insight 5 |

## Insight 1: Tingkat Kehadiran Tinggi, Namun Segmen `LANSIA` dan `MENENGAH_ATAS` Memiliki Rasio No-Show Tertinggi

**Menjawab:** BQ-1

- **Temuan:** Dari seluruh booking lampau yang sudah tercatat kehadirannya, tingkat `ATTENDED` berkisar antara `81,15%` (`LANSIA`) hingga `86,37%` (`UMUM`). Rasio `NO_SHOW` tertinggi muncul pada segmen `LANSIA` (`10,28%`) dan `MENENGAH_ATAS` (`8,76%`), sedangkan `IBU` mencatat `83,84%` hadir dan `8,46%` *no-show*.
- **Implikasi follow-up:** Customer pada segmen `LANSIA` dan `MENENGAH_ATAS` dengan riwayat *no-show* memerlukan penekanan konfirmasi kehadiran sebelum jadwal berlangsung agar slot kelas tidak terbuang.

## Insight 2: Response Rate Reminder Berbeda Antar Segmen (`77,71%` – `82,93%`)

**Menjawab:** BQ-2

- **Temuan:** Pada reminder berstatus tertutup (`RESPONDED` / `NO_RESPONSE`), segmen `IBU` mencatat *response rate* tertinggi (`82,93%`), diikuti `UMUM` (`81,25%`), `LANSIA` (`79,99%`), dan terendah `MENENGAH_ATAS` (`77,71%`).
- **Implikasi follow-up:** Pesan reminder/follow-up untuk `MENENGAH_ATAS` perlu dibuat lebih ringkas dan jelas, sementara penurunan *response rate* di seluruh segmen menjadi sinyal penting untuk menaikkan prioritas tindak lanjut.

## Insight 3: Slot Jam Pagi (`07:00 WIB`) Mencatat Rasio No-Show Tertinggi (`9,85%`)

**Menjawab:** BQ-3

- **Temuan:** Persentase *no-show* bervariasi menurut jam mulai kelas: tertinggi pada `07:00 WIB` (`9,85%`) dan `09:00 WIB` (`9,04%`), lalu menurun pada kelas sore/malam (`18:30 WIB` sebesar `8,57%`, `16:30 WIB` sebesar `8,40%`, dan terendah `19:30 WIB` sebesar `7,85%`).
- **Implikasi follow-up:** Admin perlu memprioritaskan pengiriman reminder H-1 lebih awal untuk peserta kelas pagi (`07:00–09:00 WIB`) yang paling rentan terlambat bangun atau berhalangan mendadak.

## Insight 4: Sebanyak `22,83%` Customer Hanya Memiliki ≤ 2 Kunjungan Selama Periode Histori

**Menjawab:** BQ-4

- **Temuan:** Distribusi total kunjungan `ATTENDED` per customer merentang dari `0` hingga `57` kunjungan: kuartil bawah (`25%`) = `3,00`, median (`50%`) = `13,00`, rata-rata = `19,18` (`std = 17,30`), dan kuartil atas (`75%`) = `36,00`. Sebanyak `22,83%` customer hanya hadir `<= 2` kali sepanjang periode histori.
- **Implikasi follow-up:** Kelompok berfrekuensi rendah tersebut merupakan kandidat utama prioritas `HIGH` sehingga fitur `days_since_last_visit`, `visits_30d`, dan `visits_90d` sangat menentukan segmentasi follow-up.

## Insight 5: Kenaikan Jumlah `NO_RESPONSE` Berkorelasi Terbalik dengan Rata-Rata Kunjungan Hadir

**Menjawab:** BQ-5

- **Temuan:** Kelompok `0–1 NO_RESPONSE` (`n = 237`) mencatat rata-rata `23,92` kunjungan (median `33,0`), menurun pada `2–4 NO_RESPONSE` (`n = 135`, rata-rata `19,36`, median `7,0`), dan turun lagi pada `>= 5 NO_RESPONSE` (`n = 228`, rata-rata `14,15`, median `13,0`).
- **Implikasi follow-up:** Customer yang berulang kali mengabaikan reminder cenderung mengalami penurunan kunjungan nyata, sehingga fitur `response_rate_90d` dan `consecutive_no_response` krusial untuk mendeteksi risiko *drop-off* lebih dini.

---

## Ringkasan Rekomendasi

| ID | Jawaban Singkat | Rekomendasi Operasional | Dipakai di |
|---|---|---|---|
| BQ-1 | Rasio *no-show* tertinggi pada `LANSIA` (`10,28%`) dan `MENENGAH_ATAS` (`8,76%`) | Tekankan konfirmasi kehadiran H-1 pada segmen berisiko *no-show* dan pantau rasio *no-show* historis | Fitur `no_show_rate_90d` (T18), nada pesan & konfirmasi (T24–T25) |
| BQ-2 | *Response rate* bervariasi dari `77,71%` (`MENENGAH_ATAS`) hingga `82,93%` (`IBU`) | Gunakan pesan ringkas & lugas untuk `MENENGAH_ATAS` dan sapaan hangat per segmen (`Q-05`) | Prompt & template GenAI per segmen (T24–T25), ringkasan response rate dashboard (T59) |
| BQ-3 | Slot pagi paling rawan *no-show*: `07:00 WIB` (`9,85%`) dan `09:00 WIB` (`9,04%`) | Kirim reminder H-1 lebih awal untuk peserta kelas pagi (`07:00–09:00 WIB`) | Alur operasional & panduan admin (`docs/user-guide.md`, T67) |
| BQ-4 | `22,83%` customer hanya hadir ≤ 2 kali sepanjang periode histori | Prioritaskan kelompok berfrekuensi rendah sebagai kandidat antrean `HIGH` untuk reaktivasi | Fitur `days_since_last_visit`, `visits_30d`, `visits_90d` (T18), daftar prioritas (T33, T38) |
| BQ-5 | Rata-rata kunjungan turun dari `23,92` (`0–1 NO_RESPONSE`) menjadi `14,15` (`>= 5 NO_RESPONSE`) | Jadikan pola `NO_RESPONSE` berulang sebagai sinyal dini risiko *drop-off* dan filter follow-up | Fitur `response_rate_90d` & `consecutive_no_response` (T18), filter "Perlu follow-up" (T32–T33) |
