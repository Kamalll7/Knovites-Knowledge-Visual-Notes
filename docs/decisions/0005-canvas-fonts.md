# 0005 — Font kanvas self-hosted (`@fontsource-variable/*`)

- **Tanggal:** 2026-12-22
- **Status:** diterima (disetujui pemilik 2026-12-22)
- **Task terkait:** T4.4 / FR-TXT-01, FR-TXT-03, FR-TXT-08

## Konteks

FR-TXT-01 meminta enam pilihan font: Inter, Lora, JetBrains Mono, Caveat, dan dua lagi. PRD §3 mensyaratkan font self-hosted tanpa request ke CDN. Sampai T4.9 hanya Inter yang terpasang; pilihan lain jatuh ke font cadangan platform, sehingga tampilan catatan berbeda antar perangkat.

## Opsi yang dipertimbangkan

1. **`@fontsource-variable/*`** — satu file variabel per subset untuk semua ketebalan, seri yang sama dengan Inter yang sudah dipakai.
2. **`@fontsource/*` statis** — satu file per ketebalan; lebih banyak file untuk hasil yang sama.
3. **Tetap memakai font cadangan** — tanpa dependency, tetapi tidak memenuhi FR-TXT-01.

## Keputusan

Opsi 1. Lima paket, semuanya berlisensi **OFL-1.1**: `lora`, `jetbrains-mono`, `caveat`, `space-grotesk`, dan `source-serif-4`. Dua yang terakhir mengisi "dua lagi" di FR-TXT-01. Versi terkunci di `package.json`.

- CSS font di-import dari `src/features/canvas/canvas-font-faces.ts`, jadi hanya ikut chunk kanvas yang lazy.
- File `.woff2` baru diunduh browser saat ada teks yang memakainya.
- Dokumen lama tidak perlu migrasi: nilai `font-family` di `canvas-fonts.ts` sejak T4.4 sudah menyebut nama font variabel ini.

## Dampak

- Bundle awal hampir tidak berubah. Angka ukuran ada di `docs/perf.md` §8.
- `e2e/canvas-code-fonts.spec.ts` membuktikan kelima font dimuat dari aplikasi sendiri, tidak dimuat sebelum dipakai, dan tampil sama di mode statis dan edit.
- Tidak ada keputusan [LOCKED] yang berubah.
