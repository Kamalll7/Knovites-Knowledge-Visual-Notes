# 0008 — Export zip (`fflate`)

- **Tanggal:** 2026-12-23
- **Status:** diterima (`spec-storage-sync.md` §6.13 menyebut fflate atau JSZip)
- **Task terkait:** T7.1 / FR-EXP-01

## Konteks

FR-EXP-01 meminta seluruh catatan diekspor sebagai `.zip` dengan struktur yang sama dengan repo.

## Opsi yang dipertimbangkan

1. **fflate** — kecil, tanpa dependency, punya tipe TypeScript, dan bisa menulis zip bertahap.
2. **JSZip** — lebih besar dan membawa dependency sendiri.

## Keputusan

`fflate@0.8.4` (MIT, tanpa dependency), dimuat hanya saat pengguna mengekspor.

- Zip ditulis per file. Teks dikompres, gambar disimpan apa adanya karena sudah terkompresi.
- Memakai API sinkron. API asinkronnya menjalankan worker dari `blob:`, yang dilarang Content Security Policy.

## Dampak

- Bundle awal tidak memuat fflate.
- Tidak ada keputusan [LOCKED] yang berubah.
