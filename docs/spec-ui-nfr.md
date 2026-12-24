# Knovites — Settings, Non-Fungsional, UI/UX (§6.14, §7, §8)

*Bagian dari PRD Knovites v0.1. Lihat `README.md`. Penomoran § sama di semua file.*

### 6.14 Settings dan shell (FR-SET)

- **FR-SET-01 (P0)** Tema: system, dark, light. Default dark.
- **FR-SET-02 (P0)** Halaman settings: koneksi (repo, branch, ganti token, disconnect), mode layout default, auto-sync (on atau off, interval), pemakaian storage, dan **Reset local data** (zona bahaya, konfirmasi dengan mengetik nama repo).
- **FR-SET-03 (P0)** Dialog pintasan keyboard (`?`).
- **FR-SET-04 (P0)** Error boundary per rute, sistem toast, dan log error lokal (100 entri, dapat dilihat dan disalin dari settings). Tidak ada telemetri eksternal.

## 7. Persyaratan non-fungsional

### 7.1 Kompatibilitas dan performa

- Chrome, Edge, Firefox, dan Safari desktop, dua versi stabil terakhir. Mobile: tampilan baca adalah P1, edit tidak didukung.
- Bundle awal maksimal 600 KB gzip. Chunk halaman node (React Flow dan TipTap) maksimal 500 KB gzip dan dimuat lazy per rute. Interaktif di bawah 3 detik di broadband. Operasi lokal terasa di bawah 100 ms.

### 7.2 Keandalan: invarian tidak ada data hilang

1. Edit ditulis ke IndexedDB sebelum sync.
2. Push tidak pernah memakai force.
3. Data lokal yang dirty tidak pernah ditimpa oleh pull tanpa merge.
4. File remote yang tidak valid atau tidak dikenal tidak pernah ditimpa atau dihapus.
5. Penghapusan bisa dibatalkan 10 detik secara lokal dan selalu terekam di riwayat Git.

### 7.3 Keamanan

- Token hanya di IndexedDB. Tidak pernah di log, URL, atau pesan error. UI dan README memberi peringatan jelas bahwa token berada di browser: pakai fine-grained token satu repo dan jangan dipakai di perangkat bersama.
- Content Security Policy lewat meta tag: `default-src 'self'`, `connect-src 'self' https://api.github.com`, `img-src 'self' blob: data:`, tanpa `unsafe-eval`. Inline style hanya jika memang diperlukan (TipTap dan Radix memerlukannya). Dipasang saat build di `vite.config.ts`.
- ESLint melarang `dangerouslySetInnerHTML` dan `innerHTML`.
- Isi repo diperlakukan sebagai data tak tepercaya: validasi Zod dan whitelist di setiap load.
- `pnpm audit` di CI, lockfile di-commit, dan jangan jalankan postinstall script yang tidak perlu.

### 7.4 Aksesibilitas, observabilitas, privasi

- Semua fitur utama dapat dioperasikan dengan keyboard, ring fokus terlihat, kontras teks memenuhi WCAG AA, `prefers-reduced-motion` dihormati, status tidak hanya lewat warna, kontrol ikon punya label ARIA.
- Logger terstruktur (debug, info, warn, error) ke console dan log lokal. Token dan isi catatan tidak pernah dicatat.
- Tanpa analitik atau telemetri. Satu-satunya host eksternal adalah `api.github.com`.

## 8. Spesifikasi UI dan UX

### 8.1 Arah desain

Dark-first dan tenang, seperti papan tulis: latar hijau tua dan teks kapur. **Warna hanya milik pengetahuan.** Hue cabang dan warna status dipakai untuk node; tombol dan bar tidak punya warna sendiri. Dengan begitu warna sebuah cabang selalu berarti cabang itu, di peta, outline, breadcrumb, pencarian, dan halaman node. Peta adalah bintang utamanya, jadi UI di sekelilingnya minimal. Semua nilai visual berasal dari design tokens (CSS variables), bukan angka yang tersebar di komponen.

Bentuk pil hanya untuk node. Kontrol aplikasi bersudut 8 px, jadi keduanya tidak tertukar.

**Token [OPEN, nilai awal boleh disetel selama kontras WCAG AA terpenuhi]** (nilai lengkap: `src/ui/tokens.css`):

- Font: Atkinson Hyperlegible Next untuk UI dan label peta (ADR 0010), Inter untuk catatan.
- Spasi: skala 4 px. Radius: 8, 12, 16 px.
- Durasi motion: 150 ms (mikro), 250 ms (UI), 500 ms (peta). Easing: `cubic-bezier(0.2, 0.8, 0.2, 1)`; masuk `cubic-bezier(0.05, 0.7, 0.1, 1)`, keluar `cubic-bezier(0.3, 0, 1, 1)` dan lebih singkat.
- Warna dasar dark: `--bg #12201C`, `--surface #192B26`, `--surface-2 #21372F`, `--border #3A5449`, `--fg #EEF3EC`, `--fg-muted #A6B8AE`, `--accent #F2F0DF` (kapur).
- Status: `learning` amber `#FFBE5C`, `practiced` biru `#7CC4FF`, `mastered` hijau `#74DFA2`.
- Palet cabang (8 hue): `#7DB8FF`, `#FF9A85`, `#F5D565`, `#C3A6FF`, `#7FE3B8`, `#FF9ECB`, `#FFB26B`, `#6FDDE4`. Topik utama terisi penuh; turunannya makin tenang menurut kedalaman. Warna yang dipilih dari palet memakai hue yang sama di kedua tema.
- Tema light disediakan dengan token yang sama (nilai berbeda).

### 8.2 Wireframe

Hanya ada satu bar atas. Setiap layar menaruh breadcrumb dan tombolnya di bar itu lewat `HeaderSlot`.

Peta (`#/`):

```
┌──────────────────────────────────────────────────────────────────────┐
│ Root / PWN / Stack     [ Search  Ctrl+K ]  [Radial | Tree]  ● Synced │
├──────────────────────────────────────────────────────────────────────┤
│                                                                      │
│             RE · 12                        ROP Chain                 │
│                ╲                          ╱                          │
│    CRYPTO · 8 ── ( ROOT ) ── PWN ── Stack ── (Buffer Overflow)       │
│                ╱                          ╲                          │
│           MISC · 5                         Format String             │
│                                                                      │
│   [Open] [+ Child] [Rename] [Status] [...]            [ - + fit ]    │
└──────────────────────────────────────────────────────────────────────┘
```

Halaman node (`#/n/:id`):

```
┌──────────────────────────────────────────────────────────────────────┐
│ Root / PWN / Buffer Overflow / ret2win      [Search]    ● Synced     │
│ ret2win   [technique v] [practiced v]  #pwn #stack  [+tag]  [panel]  │
├──────────────────────────────────────────────────────┬───────────────┤
│  [Select] [Hand] [Text] [Image]          zoom 100%   │ Links         │
│                                                      │ Children      │
│     ┌───────────────┐      ┌──────────────┐          │ Info          │
│     │ Return to win │      │  (gambar)    │          │ ───────────── │
│     │ teks ...      │      │              │          │ Backlinks (3) │
│     └───────────────┘      └──────────────┘          │ ROP Chain     │
│                                                      │ + Add link    │
└──────────────────────────────────────────────────────┴───────────────┘
```

Dialog konflik:

```
┌──────────────────────────────────────────────────────┐
│ Sync conflict in ret2win (1 of 2)                    │
│ ┌──────────── Mine ──────────┐ ┌──── GitHub's ─────┐ │
│ │ pratinjau elemen / field   │ │ pratinjau         │ │
│ └────────────────────────────┘ └───────────────────┘ │
│ [Keep mine] [Keep GitHub's] [Keep both]  [Apply to all]│
└──────────────────────────────────────────────────────┘
```

### 8.3 Mikro-interaksi

- Hover node peta: membesar sedikit, label penuh muncul.
- Fokus baru: transisi kamera dan layout (FR-MAP-05), jalur root ke fokus menyala.
- Pencarian: hasil dipilih, kamera terbang ke node dan jalur menyala.
- Sync sukses: indikator berdenyut sekali. Error: indikator berubah merah dengan tooltip penyebab.
- Memuat: skeleton, bukan spinner penuh layar.
- Hapus: toast dengan tombol Undo dan hitung mundur.
- Semua animasi dimatikan atau dipersingkat bila `prefers-reduced-motion`.

### 8.4 Teks UI

Bahasa Inggris, singkat, kalimat aktif. Pesan error menjelaskan apa yang terjadi dan langkah berikutnya (contoh: `GitHub rejected the token. Update it in Settings > Connection.`). Tidak ada istilah teknis Git di UI utama kecuali di panel sync.
