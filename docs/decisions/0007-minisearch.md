# 0007 — Index pencarian (`minisearch`)

- **Tanggal:** 2026-12-22
- **Status:** diterima (library sudah ditetapkan di `docs/prd.md` §3)
- **Task terkait:** T5.1, T5.2 / FR-SRC-01, FR-SRC-03

## Konteks

FR-SRC-01 meminta pencarian judul, tag, tipe, dan isi catatan dengan fuzzy, prefix, dan boost, di bawah 50 ms untuk 2.000 node. FR-SRC-03 meminta index dibangun di Web Worker atau saat idle, diperbarui inkremental, dan tidak disimpan di repo.

## Opsi yang dipertimbangkan

1. **MiniSearch di Web Worker** — mengetik tidak pernah tertahan oleh pengindeksan.
2. **MiniSearch di thread utama saat idle** — lebih sederhana, tetapi pencarian berat bisa membuat ketikan tersendat.

## Keputusan

Opsi 1 dengan `minisearch@7.2.0` (MIT, tanpa dependency). Library ini murni, jadi dipakai di `src/domain/search` dan ditambahkan ke daftar paket yang boleh di-import `domain/`.

- Store adalah satu-satunya sumber. Setelah tiap perubahan, hanya node yang berbeda yang dikirim ke worker, sehingga edit, hapus, undo, dan pull di M6 lewat jalur yang sama.
- Jika worker tidak tersedia atau berhenti, index yang sama dibangun di thread utama.
- Tokenizer sendiri: tokenizer bawaan tidak memecah tab dan simbol, sehingga `stdio` tidak ditemukan di `<stdio.h>`.
- Kata pencarian 1-2 huruf dicocokkan sebagai awalan hanya pada judul, tag, dan tipe; di isi catatan harus cocok utuh. Tanpa aturan ini satu huruf butuh 273 ms pada 2.000 node.

## Dampak

- Bundle awal tidak memuat MiniSearch; worker berukuran 6,27 KB gzip. Angka lain ada di `docs/perf.md` §9.
- Tidak ada keputusan [LOCKED] yang berubah.
