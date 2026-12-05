# Ringkasan Temuan Exploratory Data Analysis (`data/synthetic/`)

Analisis dilakukan pada dataset kanonik `data/synthetic/` (600 customer, 1.581 jadwal, 15.281 booking, dan 14.826 reminder) di `ml/notebooks/02_eda.ipynb`.

---

## Insight 1: Tingkat Kehadiran Tinggi, Namun Segmen `LANSIA` dan `MENENGAH_ATAS` Memiliki Rasio No-Show Tertinggi

- **Temuan:** Dari seluruh booking lampau yang sudah tercatat kehadirannya, tingkat `ATTENDED` berkisar antara `81,15%` (`LANSIA`) hingga `86,37%` (`UMUM`). Rasio `NO_SHOW` tertinggi muncul pada segmen `LANSIA` (`10,28%`) dan `MENENGAH_ATAS` (`8,76%`), sedangkan `IBU` mencatat `83,84%` hadir dan `8,46%` *no-show*.
- **Implikasi follow-up:** Customer pada segmen `LANSIA` dan `MENENGAH_ATAS` dengan riwayat *no-show* memerlukan penekanan konfirmasi kehadiran sebelum jadwal berlangsung agar slot kelas tidak terbuang.

## Insight 2: Response Rate Reminder Berbeda Antar Segmen (`77,71%` – `82,93%`)

- **Temuan:** Pada reminder berstatus tertutup (`RESPONDED` / `NO_RESPONSE`), segmen `IBU` mencatat *response rate* tertinggi (`82,93%`), diikuti `UMUM` (`81,25%`), `LANSIA` (`79,99%`), dan terendah `MENENGAH_ATAS` (`77,71%`).
- **Implikasi follow-up:** Pesan reminder/follow-up untuk `MENENGAH_ATAS` perlu dibuat lebih ringkas dan jelas, sementara penurunan *response rate* di seluruh segmen menjadi sinyal penting untuk menaikkan prioritas tindak lanjut.

## Insight 3: Slot Jam Pagi (`07:00 WIB`) Mencatat Rasio No-Show Tertinggi (`9,85%`)

- **Temuan:** Persentase *no-show* bervariasi menurut jam mulai kelas: tertinggi pada `07:00 WIB` (`9,85%`) dan `09:00 WIB` (`9,04%`), lalu menurun pada kelas sore/malam (`18:30 WIB` sebesar `8,57%`, `16:30 WIB` sebesar `8,40%`, dan terendah `19:30 WIB` sebesar `7,85%`).
- **Implikasi follow-up:** Admin perlu memprioritaskan pengiriman reminder H-1 lebih awal untuk peserta kelas pagi (`07:00–09:00 WIB`) yang paling rentan terlambat bangun atau berhalangan mendadak.

## Insight 4: Sebanyak `22,83%` Customer Hanya Memiliki ≤ 2 Kunjungan Selama Periode Histori

- **Temuan:** Distribusi total kunjungan `ATTENDED` per customer merentang dari `0` hingga `57` kunjungan: kuartil bawah (`25%`) = `3,00`, median (`50%`) = `13,00`, rata-rata = `19,18` (`std = 17,30`), dan kuartil atas (`75%`) = `36,00`. Sebanyak `22,83%` customer hanya hadir `<= 2` kali sepanjang periode histori.
- **Implikasi follow-up:** Kelompok berfrekuensi rendah tersebut merupakan kandidat utama prioritas `HIGH` sehingga fitur `days_since_last_visit`, `visits_30d`, dan `visits_90d` sangat menentukan segmentasi follow-up.

## Insight 5: Kenaikan Jumlah `NO_RESPONSE` Berkorelasi Terbalik dengan Rata-Rata Kunjungan Hadir

- **Temuan:** Kelompok `0–1 NO_RESPONSE` (`n = 237`) mencatat rata-rata `23,92` kunjungan (median `33,0`), menurun pada `2–4 NO_RESPONSE` (`n = 135`, rata-rata `19,36`, median `7,0`), dan turun lagi pada `>= 5 NO_RESPONSE` (`n = 228`, rata-rata `14,15`, median `13,0`).
- **Implikasi follow-up:** Customer yang berulang kali mengabaikan reminder cenderung mengalami penurunan kunjungan nyata, sehingga fitur `response_rate_90d` dan `consecutive_no_response` krusial untuk mendeteksi risiko *drop-off* lebih dini.
