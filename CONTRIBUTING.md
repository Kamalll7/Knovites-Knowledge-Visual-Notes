# Berkontribusi ke Knovites

Laporan bug dan pull request diterima. Untuk fitur baru, buka issue dulu: cakupan Phase 1 dibatasi oleh PRD di [`docs/`](./docs/README.md).

## Melaporkan bug

Tulis langkah untuk mengulanginya, browser yang dipakai, dan isi **Settings > Log > Copy log**. Log tidak memuat token atau isi catatan, tetapi bisa memuat nama repo dan path file, jadi periksa dulu sebelum mengirim. **Jangan pernah menyertakan token.**

## Menyiapkan proyek

Butuh Node.js 24 dan pnpm 12.

```bash
pnpm install --frozen-lockfile
pnpm exec playwright install chromium   # sekali, untuk tes e2e
pnpm dev
```

## Sebelum membuka pull request

```bash
pnpm typecheck
pnpm lint          # termasuk batas antar layer
pnpm format:check
pnpm test          # tes unit
pnpm build && pnpm check:bundle
pnpm test:e2e      # Playwright, memakai GitHub tiruan
pnpm audit
```

CI menjalankan pemeriksaan yang sama.

- Perilaku baru perlu tes.
- Commit memakai [Conventional Commits](https://www.conventionalcommits.org/) dengan rujukan ID, misalnya `feat(map): radial layout [T3.2, FR-MAP-03]`.
- Dependency baru perlu catatan keputusan di `docs/decisions/` (salin [`0000-template.md`](./docs/decisions/0000-template.md)).
- Aturan keras lainnya, seperti batas layer, format file, dan keamanan, ada di [AGENTS.md](./AGENTS.md).

Dengan mengirim kontribusi, kamu setuju kontribusi itu dirilis dengan [lisensi MIT](./LICENSE).

## Merilis versi baru

1. Naikkan `version` di `package.json`, lalu merge ke `main`.
2. Jalankan workflow **Deploy** dari tab Actions dan coba situsnya.
3. Beri tag `vX.Y.Z` pada commit yang di-deploy.
