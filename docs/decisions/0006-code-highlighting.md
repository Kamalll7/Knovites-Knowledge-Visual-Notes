# 0006 — Syntax highlighting blok kode (`lowlight`)

- **Tanggal:** 2026-12-22
- **Status:** diterima (dua paket pertama disetujui pemilik 2026-12-22; `highlight.js` dilaporkan di checkpoint M4)
- **Task terkait:** T4.5 / FR-TXT-03, FR-TXT-08

## Konteks

FR-TXT-03 meminta highlight dengan lowlight untuk `c`, `cpp`, `python`, `bash`, `x86asm`, `javascript`, `json`, dan `plaintext`. FR-TXT-08 meminta mode statis dan mode edit identik secara visual.

## Opsi yang dipertimbangkan

1. **Set bahasa bawaan lowlight** — `common` tidak memuat `x86asm`; `all` membawa sekitar 190 bahasa.
2. **Mendaftarkan tujuh grammar satu per satu** dari `highlight.js` (`plaintext` tidak butuh grammar).

## Keputusan

Opsi 2, dengan paket berikut:

| Paket | Versi | Lisensi | Alasan |
|---|---|---|---|
| `@tiptap/extension-code-block-lowlight` | 3.34.0 | MIT | highlight di editor aktif; ekstensi open-source, bukan Pro |
| `lowlight` | 3.3.0 | MIT | menghasilkan pohon, bukan string HTML, jadi tanpa `innerHTML` |
| `highlight.js` | 11.11.2 | BSD-3-Clause | sumber grammar |

`highlight.js` sudah ada di lockfile sebagai dependency lowlight dan merupakan peer wajib ekstensi TipTap. Paket ini dicantumkan langsung karena pnpm tidak mengizinkan import paket yang tidak dideklarasikan.

Kedua mode memakai fungsi yang sama (`highlightCode` di `code-highlight.ts`). Blok "Plain text" tidak pernah ditebak bahasanya. Blok di atas 20.000 karakter tetap polos karena highlight dihitung ulang pada setiap ketikan.

## Dampak

- Warna memakai token tema `--canvas-code-*`; kontras AA diuji di `canvas-tokens.test.ts`.
- Ukuran chunk kanvas ada di `docs/perf.md` §8.
- Format file tidak berubah: `language` sudah ada di `canvas.json` v2, dan warna tidak disimpan.
