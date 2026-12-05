# Ringkasan Temuan Exploratory Data Analysis (`data/synthetic/`)

Analisis dilakukan pada dataset kanonik `data/synthetic/` (600 customer, 761 jadwal, 7.151 booking, dan 6.950 reminder) di `ml/notebooks/02_eda.ipynb`.

---

## Insight 1: Tingkat Kehadiran Tinggi, Namun Segmen `IBU` dan `MENENGAH_ATAS` Memiliki Rasio No-Show Tertinggi

- **Temuan:** Dari seluruh booking lampau yang sudah tercatat kehadirannya, tingkat `ATTENDED` berada di kisaran `80,59%` (`IBU`) hingga `85,78%` (`UMUM`). Rasio `NO_SHOW` tertinggi muncul pada segmen `IBU` (`9,80%`) dan `MENENGAH_ATAS` (`9,05%`), sedangkan `LANSIA` relatif lebih stabil (`84,75%` hadir, `7,25%` *no-show*).
- **Implikasi follow-up:** Customer pada segmen `IBU` dan `MENENGAH_ATAS` dengan riwayat *no-show* memerlukan penekanan konfirmasi kehadiran sebelum jadwal berlangsung agar slot kelas tidak terbuang.

## Insight 2: Response Rate Reminder Berbeda Antar Segmen (`76,06%` – `82,62%`)

- **Temuan:** Pada reminder berstatus tertutup (`RESPONDED` / `NO_RESPONSE`), segmen `LANSIA` mencatat *response rate* tertinggi (`82,62%`), diikuti `UMUM` (`79,78%`), `IBU` (`76,89%`), dan terendah `MENENGAH_ATAS` (`76,06%`).
- **Implikasi follow-up:** Pesan reminder/follow-up untuk `MENENGAH_ATAS` perlu dibuat lebih ringkas dan jelas, sementara penurunan *response rate* di seluruh segmen menjadi sinyal penting untuk menaikkan prioritas tindak lanjut.

## Insight 3: Slot Jam Malam (`19:30 WIB`) Mencatat Rasio No-Show Tertinggi (`9,38%`)

- **Temuan:** Persentase *no-show* bervariasi menurut jam mulai kelas: terendah pada `09:00 WIB` (`7,83%`), naik pada `07:00 WIB` (`8,61%`), `18:30 WIB` (`8,83%`), `16:30 WIB` (`8,94%`), dan tertinggi pada slot malam `19:30 WIB` (`9,38%`).
- **Implikasi follow-up:** Admin perlu memprioritaskan pengiriman reminder lebih awal pada kelas sore/malam (`16:30–19:30 WIB`) yang lebih rentan terhadap ketidakhadiran mendadak.

## Insight 4: Mayoritas Customer (`51,67%`) Hanya Memiliki ≤ 2 Kunjungan Selama Periode Histori

- **Temuan:** Distribusi total kunjungan `ATTENDED` per customer sangat miring kanan: kuartil bawah (`25%`) = `0,00` kunjungan, median (`50%`) = `2,00`, rata-rata = `8,87` (`std = 13,20`), kuartil atas (`75%`) = `12,00`, dan maksimum = `56` kunjungan. Sebanyak `51,67%` customer hanya hadir `<= 2` kali sepanjang periode histori.
- **Implikasi follow-up:** Ketimpangan ini menjelaskan mengapa model perlu menggabungkan `days_since_last_visit`, `visits_30d`, dan `visits_90d` agar kelompok pasif/menurun langsung tertangkap sebagai prioritas `HIGH`.

## Insight 5: Jumlah `NO_RESPONSE` Mentah Membedakan Customer Pasif vs Customer Aktif yang Mulai Menurun

- **Temuan:** Kelompok `0–1 NO_RESPONSE` (`n = 375`) memiliki rata-rata kunjungan `5,62` (median `0,0`) karena bercampur antara customer pasif (hampir tidak pernah booking/menerima reminder) dan customer sangat rajin (selalu merespons). Sebaliknya, kelompok `2–4 NO_RESPONSE` (`n = 108`, rata-rata `13,87` kunjungan) dan `>= 5 NO_RESPONSE` (`n = 117`, rata-rata `14,64` kunjungan) berisi customer yang sering booking tetapi mulai mengabaikan pesan.
- **Implikasi follow-up:** Pengukuran pengabaian tidak boleh hanya melihat jumlah `NO_RESPONSE` mentah, melainkan rasio `response_rate_90d` dan urutan terbaru `consecutive_no_response` bersama metrik aktivitas kunjungan (`visits_30d`, `days_since_last_visit`).
