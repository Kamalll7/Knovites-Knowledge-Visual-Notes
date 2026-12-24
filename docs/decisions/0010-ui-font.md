# 0010 — Font UI (`@fontsource-variable/atkinson-hyperlegible-next`)

- **Tanggal:** 2026-12-24
- **Status:** diusulkan, menunggu persetujuan pemilik (PRD §3 menyebut "Inter ... dan 1-2 lainnya", §8.1 menyebut Inter)
- **Task terkait:** perombakan visual / `spec-ui-nfr.md` §8.1

## Konteks

Peta adalah kumpulan label pendek yang dibaca sekilas pada ukuran kecil (batas bawah 11 px di layar). Banyak judul memuat singkatan dan angka yang mirip, misalnya `RSP`, `x86_64`, `l1`, dan `O0`. Inter terlihat rapi, tetapi `I`, `l`, dan `1` hampir sama, dan tampilannya sama dengan banyak aplikasi lain.

Label peta sebelumnya juga meminta font bernama `Inter`, padahal yang dimuat bernama `Inter Variable`. Akibatnya peta memakai font sistem.

## Opsi yang dipertimbangkan

1. **Atkinson Hyperlegible Next** — dirancang oleh Braille Institute supaya huruf yang mirip mudah dibedakan. Satu file variabel, OFL-1.1.
2. **Tetap Inter** — tanpa dependency baru, tetapi masalah huruf mirip tetap ada.

## Keputusan

Opsi 1, versi 5.3.1, untuk UI dan label peta. Inter tetap menjadi font bawaan catatan (`FR-TXT-04`), jadi isi kanvas yang sudah ada tidak berubah tata letaknya. Pilihan font di toolbar teks tidak bertambah.

## Dampak

- Font di-host sendiri; tidak ada request ke CDN. Lisensinya ada di `public/font-licenses.txt`.
- Untuk kembali ke Inter cukup mengubah `--font-sans` di `src/ui/tokens.css` dan `fonts.family` di `src/domain/layout/types.ts`.
