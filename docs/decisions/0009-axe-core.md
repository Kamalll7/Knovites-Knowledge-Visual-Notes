# 0009 — Audit aksesibilitas (`@axe-core/playwright`)

- **Tanggal:** 2026-12-23
- **Status:** diterima (axe sudah ditetapkan di `docs/plan.md` T7.3)
- **Task terkait:** T7.3 / `spec-ui-nfr.md` §7.4

## Konteks

M7 selesai bila audit aksesibilitas tidak menemukan pelanggaran serius.

## Opsi yang dipertimbangkan

1. **`@axe-core/playwright`** — paket resmi untuk Playwright, memeriksa halaman yang benar-benar tampil, termasuk kontras.
2. **axe di tes unit (jsdom)** — tidak bisa menghitung kontras dan tata letak.

## Keputusan

`@axe-core/playwright@4.14.1` (MPL-2.0) sebagai devDependency. `e2e/a11y.spec.ts` memeriksa aturan WCAG 2.1 A dan AA di semua layar dan dialog utama, tema gelap dan terang. Pelanggaran sekecil apa pun menggagalkan tes.

## Dampak

- Tidak ikut ke bundle aplikasi.
- axe hanya menemukan sebagian masalah. Navigasi keyboard tetap diuji lewat tes e2e lain.
