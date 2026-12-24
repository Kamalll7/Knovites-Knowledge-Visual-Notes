# Knovites — Pertanyaan Terbuka dan Catatan Temuan

Dua bagian: pertanyaan untuk pemilik (diisi pemilik), dan catatan temuan agent (diisi agent selama pengerjaan).

## Pertanyaan untuk pemilik (Lampiran D)

Nama produk sudah ditetapkan: **Knovites (Knowledge Visual Notes)**.

1. **Nama repo.** Nama repo aplikasi (usulan: `knovites`) dan repo knowledge pribadi (usulan: `knovites-knowledge`, privat). Jawaban: repo aplikasi bernama Knovites dan **publik** (dikonfirmasi 2026-11-21). Catatan: di GitHub repo ini kini bernama `Knovites-Knowledge-Visual-Notes` (terlihat dari redirect saat push; remote lokal masih `Knovites`); perlu dikonfirmasi pemilik apakah rename itu disengaja, lalu remote lokal dan README diselaraskan. Repo knowledge pribadi: belum dijawab.
2. **Lisensi** repo aplikasi (usulan: MIT). Jawaban (2026-12-24): MIT.
3. **Hosting:** GitHub Pages atau Cloudflare Pages. Dibutuhkan sebelum M8. Jawaban (2026-12-24): GitHub Pages.
4. **Root virtual:** perlu halaman catatan sendiri (home)? Default: tidak. Jawaban (2026-11-21): **ya**, root punya halaman home. **[Diputuskan pemilik 2026-11-21: Opsi 1]** — `canvas.json` + `assets/` opsional di akar repo knowledge; root tetap virtual; ID kanonik `'__root__'`. Detail kajian implementasi lihat entri "Bentuk data halaman home root" di bawah.
5. **Bahasa UI:** default English, setuju? Jawaban: Setuju
6. **Referensi gaya visual peta:** 2-3 contoh tampilan yang disukai (tautan atau screenshot), untuk menyetel palet dan gaya node. **Dibutuhkan sebelum spike S3.** Jawaban: di Image_reference_1 dan 2 (deskripsi per gambar masih diperlukan)
7. **Repo uji untuk spike S1:** repo privat sementara dan fine-grained token (hanya Contents read/write untuk repo itu). Token diberikan lewat `.env.local`, tidak pernah di-commit. Jawaban (2026-11-21): belum disiapkan; pemilik meminta panduan langkah demi langkah. Status: menunggu repo uji + token.

## Keputusan pemilik (2026-11-21)

Ringkasan keputusan yang diambil pemilik pada 2026-11-21 (ditetapkan tanpa mengubah makna butir sebelumnya). Detail dan tindak lanjut ada di entri masing-masing di bawah:

- `textAlign`: masuk schema (Opsi 1 — `left | center | right`, tanpa menulis `attrs: { textAlign: null }`, atribut ekstra `Link` di-strip).
- Warna teks & highlight: token tema semantik (Opsi 1), lulus WCAG AA di tema dark & light.
- Frame teks `"none"`: nilai `"none"` pada `style.bg` / `style.border` (Opsi 1), tanpa properti `frame` baru.
- Blok kode: scroll horizontal (Opsi 2 — `white-space: pre; overflow-x: auto`), bukan `pre-wrap`.
- Edit di zoom `<` ambang LOD: zoom otomatis ke tingkat terbaca dan memusatkan node (Opsi 1).
- Mode resize teks (keputusan tambahan 2026-11-21): dipilih dengan **gesture** — **handle sudut = `scale` (`textScale`)**, **handle sisi = `reflow`**; toggle per node di prototipe S2b **bukan** desain final.
- Peta S3: kapsul berlabel adaptif (Opsi A), sub-cincin stagger untuk sibling padat (Opsi A), dan bobot sudut dari subtree yang sedang terlihat secara *bottom-up* (Opsi A).
- Root virtual punya halaman home (**[Diputuskan pemilik 2026-11-21: Opsi 1]** — `canvas.json` + `assets/` opsional di akar repo knowledge; root tetap virtual; ID kanonik `'__root__'`; Opsi 2 & 3 ditolak).
- Repo aplikasi publik; hosting ditunda sampai M8.
- **Status Spike S2:** ditutup pada **2026-11-21** dengan status **`LOLOS BERSYARAT`**; seluruh syarat tersisa untuk implementasi M4 dicatat di bagian **Syarat M4** pada [`docs/plan.md`](plan.md).

## Keputusan pemilik (2026-11-23)

- **Aturan kamera fokus peta (`T3.5-fix`, `T3.6`, `FR-MAP-05`, `FR-MAP-06`):** Menggantikan aturan lama auto-zoom fokus & `MAP_FOCUS_NON_ROOT_MIN_K = 0.54`. Saat sebuah node diklik atau tombol `Focus` ditekan, kamera menggeser `(focusNode.x, focusNode.y)` **tepat ke pusat area viewport aman** (`centerScreenX`, `centerScreenY` memperhitungkan `hudInsets`) dengan **mempertahankan nilai zoom `k` saat ini** (nol perubahan zoom). Muatan awal dan tombol `Fit` tetap memakai `fit-all` (menampilkan seluruh graf).

## Keputusan pemilik (2026-11-26)

- **Konvergensi layout radial 300 node (`T3.2f`, `FR-MAP-03` — Opsi B):** Disetujui perbaikan 3-bagian tanpa mengubah `weights.ts`, `staggerRadialStepPx = 56 px`, atau `maxCollisionPasses = 36`:
  1. **`rings.ts` — Reklamasi busur terbuang `> 255°` di root:** hanya pada `current.id === rootId` saat `children.length >= 3` dan cabang terbesar memiliki anak terlihat (`usableSpan` non-root memang dibatasi `255°`, sehingga sisa di atas `255°` sebelumnya menjadi ruang kosong mati). Formula `subtreeWeight` di `weights.ts` dan seluruh rasio uji 2-cabang (`3:1`, `3.5:1`, `2.4:1`) tetap utuh.
  2. **`rings.ts` — Ukuran radius awal 2D AABB eksak (`minClearBaseRadius`):** menggantikan perkiraan busur 1D isotropik (`minGroupArcRadius`/`sameRingPairArcNeeded`) dengan pemecah 2D AABB ber-titik-tetap (termasuk `localLabelBox` Tier 0 dan pasangan wrap-around root), sehingga menghilangkan dead-zone pembatalan Utara/Selatan dan over-estimation radius Timur/Barat.
  3. **`collision.ts` & `__reference__/collision-reference.ts` — Lompatan analitik sibling + resolusi overlap multi-induk paralel:** menggantikan langkah `+56 px` dan `if (adjusted) break` serial antar-induk dengan lompatan analitik eksak (`exactUniformSiblingClearDeltaR`, batas aman `64 × stepR`) per induk (`parentPushedPass`) sambil menjaga paritas bit-demi-bit dengan referensi O(n²) dan memperbarui golden SHA-256 radial (`GOLDEN_RADIAL_SHA256`, `GOLDEN_WORST300_SHA256`).

## Keputusan pemilik (2026-11-27)

Keputusan resmi pemilik yang dikunci pada 2026-11-27 (melengkapi dan menggabungkan keputusan 2026-11-21 untuk implementasi `M4-Schema` dan Milestone M4):

1. **`textAlign` (`paragraph` & `heading`):** **[Diputuskan pemilik 2026-11-27]** — masuk skema `canvas.json` v2 sebagai `'left' | 'center' | 'right'` (opsional; default `'left'` tidak ditulis ke JSON; `null` dan `'justify'` ditolak/dibuang).
2. **Warna teks & highlight TipTap:** **[Diputuskan pemilik 2026-11-27]** — memakai token tema semantik (`textStyle.color`: `'accent' | 'warning' | 'success' | 'danger' | 'violet'`; `highlight.color`: `'warning' | 'success' | 'accent' | 'danger'`). Warna hex mentah `#rrggbb` dari hasil paste dibuang ke `Auto` (atribut/mark warna dihapus dan tidak ditulis ke JSON).
3. **Frame teks `"none"` & `style.bg` / `style.border`:** **[Diputuskan pemilik 2026-11-27]** — memakai nilai `"none"` pada `style.bg` / `style.border` tanpa menambah properti `frame` baru. Nilai sah `style.bg` dan `style.border` di `canvas.json` v2 dibatasi ketat ke token tema semantik + `"auto"` + `"none"` (`'auto' | 'none' | 'accent' | 'warning' | 'success' | 'danger' | 'violet'`, tanpa hex bebas); pada migrasi `canvas.json` v1 → v2, nilai lama `null` dan `#rrggbb` dipetakan aman ke `'auto'`.
4. **Resize teks (`textScale`):** **[Diputuskan pemilik 2026-11-27]** — properti non-destruktif opsional pada elemen `text` berupa angka berhingga dalam rentang S2b `[0.5, 3.0]` (default `1` tidak ditulis oleh serializer kanonik). Mode resize teks di UI memakai gesture (handle sudut = `scale`, handle sisi = `reflow`).
5. **Keputusan UI M4 tambahan:** **[Diputuskan pemilik 2026-11-27]**
   - **Blok kode:** `white-space: pre; overflow-x: auto` (scroll horizontal).
   - **Edit dari zoom rendah:** otomatis zoom ke minimal **`0.7`** (bukan hanya di bawah ambang LOD `0.32`).
   - **Modifier `Shift` pada resize gambar (`FR-CVS-03`):** default mengunci rasio aspek, menahan `Shift` membuka kunci rasio.
   - **Indikator font di toolbar:** tampilkan ukuran dasar + pengali (mis. `16px ×1.5`) hanya saat `textScale !== 1`.

## Keputusan pemilik (2026-12-22)

1. **Dependency kanvas:** 5 paket font dan 2 paket lowlight disetujui (ADR 0005 dan 0006). Dua font tambahan: Space Grotesk dan Source Serif 4.
2. **Paritas statis dan edit (FR-TXT-08):** toleransi ±1 unit warna pada anti-aliasing diterima.
3. **Klien GitHub M6:** klien `fetch` tipis, bukan Octokit; file teks dikirim inline lewat `createTree` (ADR 0004, mengubah keputusan [LOCKED] di PRD §3).
4. **Urutan kerja:** tutup M4, lalu M5 (P0 saja), M6, M7, M8. Item P1 (mention `[[`, import zip, riwayat) dikerjakan setelah v0.1.
5. **Masih dibutuhkan dari pemilik:** repo privat yang benar-benar kosong beserta token sebelum M6; lisensi dan hosting sebelum M8.

## Catatan temuan agent

Format entri:

```
### YYYY-MM-DD — judul singkat
- Task: T... / FR-...
- Masalah atau ambiguitas:
- Opsi yang dipertimbangkan:
- Keputusan sementara (opsi paling sederhana):
- Perlu keputusan pemilik: ya/tidak
```

### 2026-12-24 — Perombakan visual

Permintaan pemilik. Detail ada di `spec-ui-nfr.md` §8.1, `spec-map.md` (catatan implementasi), dan ADR 0010.

1. **Font UI diganti (disetujui pemilik 2026-12-24).** PRD §3 dan §8.1 menyebut Inter. UI dan label peta sekarang memakai Atkinson Hyperlegible Next; catatan tetap memakai Inter. Cara kembali ke Inter ada di ADR 0010.
2. **Bug: label peta memakai font sistem.** Layout meminta `Inter`, sedangkan font yang dimuat bernama `Inter Variable`. Sudah diperbaiki.
3. **Bug: ukuran label meleset saat zoom out.** Chrome membulatkan lebar tiap huruf pada ukuran kecil, jadi label bisa lebih lebar dari kapsulnya. Pengukuran dan SVG sekarang memakai `geometricPrecision`.
4. **Peta horizontal dengan lebih dari sekitar 16 topik utama tidak muat dalam satu layar laptop** bila label harus minimal 11 px. Pengguna menggeser peta; mode radial tetap muat.
5. **Fan besar (lebih dari 8 sibling):** beberapa garis masih lewat di belakang node. Mencegahnya membuat peta jauh lebih besar.
6. **Warna cabang bisa berubah saat tetangganya dihapus.** Ini akibat aturan FR-MAP-09 (hash ID, lalu geser bila sama dengan sibling sebelumnya) dan tidak diubah di sini.

### 2026-12-24 — Rilis v0.1 (M8)

- Task: T8.1
- Keputusan sementara (opsi paling sederhana):
  1. **Deploy dijalankan manual** (workflow `Deploy`) dan mengulang seluruh CI lebih dulu. Merge ke `main` tidak langsung mengubah situs yang dipakai orang.
  2. **Path aset relatif** (`base: './'`), jadi satu build berjalan di domain maupun subfolder. Tes `production` berjalan di subfolder.
  3. **Lisensi pihak ketiga** ikut dalam build: `licenses.md` dibuat Vite, `font-licenses.txt` ditulis tangan karena Vite tidak mencatat font.
  4. **Favicon** ditambahkan supaya browser tidak meminta file yang tidak ada.
- Temuan untuk setelah v0.1: tombol **Fit** pada peta demo berhenti di skala 52%. Karena teks di bawah 11 px disembunyikan (keputusan T3.5), peta tampil tanpa label dan cabangnya terlipat. Usulan: batasi Fit pada skala yang labelnya masih terbaca.
- Risiko yang perlu diketahui: situs GitHub Pages dalam satu akun berbagi origin, jadi situs lain di akun yang sama bisa membaca IndexedDB Knovites, termasuk token. Saat ini akun pemilik tidak punya situs Pages lain. Domain sendiri atau Cloudflare Pages menghilangkan risiko ini. Tertulis di README.
- Perlu keputusan pemilik: tidak

### 2026-12-23 — Export, settings, dan polish (M7)

- Task: T7.1–T7.3 / FR-EXP-01, FR-SET-01..04, `spec-ui-nfr.md` §7.3, §7.4, §8.3
- Keputusan sementara (opsi paling sederhana):
  1. **Isi zip** adalah keadaan repo setelah sync berikutnya: edit yang belum terkirim ikut, file yang tidak dikenal aplikasi ikut, catatan yang baru dihapus tidak ikut.
  2. **Isi yang belum pernah diunduh** diambil dari GitHub saat export dan tidak disimpan. Bila tidak bisa diambil, zip tetap dibuat dan pengguna diberi tahu berapa file yang tidak ikut.
  3. **Reset local data** menghapus semuanya di browser: catatan, token, log, dan preferensi, lalu memuat ulang aplikasi. GitHub tidak disentuh. Tanpa koneksi tidak ada nama repo untuk diketik, jadi yang diketik adalah `knovites`.
  4. **Log error** hanya berisi jenis dan letak error, tanpa pesannya, karena pesan editor bisa mengutip isi catatan.
  5. **Content Security Policy** (§7.3) belum punya task di `plan.md`, jadi dikerjakan di M7. Hanya ada di build, karena dev server butuh skrip inline. `style-src` memerlukan `'unsafe-inline'` untuk TipTap dan Radix. `frame-ancestors` tidak bisa dipasang lewat meta tag.
  6. **Zod memakai mode `jitless`**, karena cara cepatnya membuat kode saat berjalan dan ditolak CSP.
  7. **Warna tema terang** `--danger`, `--warning`, dan `--status-learning` digelapkan sedikit agar memenuhi kontras WCAG AA.
  8. Tautan "Sample Node" dan tombol contoh notifikasi dihapus. Palette mendapat perintah "Keyboard shortcuts", supaya daftar pintasan juga bisa dibuka tanpa tombol `?`.
- Perlu keputusan pemilik: tidak

### 2026-12-22 — Sinkronisasi GitHub (M6)

- Task: T6.1–T6.10 / FR-ONB-01..08, FR-SYNC-01..09, FR-CNF-01..05
- Keputusan sementara (opsi paling sederhana):
  1. **Fake GitHub buatan sendiri, bukan msw.** Satu kelas tanpa dependency melayani tes unit (`fetch`) dan e2e (`page.route`). Hash tree-nya sama dengan `git write-tree`.
  2. **Pull dan push berhenti selama ada konflik terbuka dan selama jendela Undo hapus 10 detik.** Editing tetap bisa.
  3. **Dua versi elemen (Keep both):** salinan GitHub ditaruh di kanan elemen pengguna. Penandanya bingkai `warning` untuk teks dan alt "Conflict copy" untuk gambar, jadi format file tidak berubah.
  4. **"For all" tidak pernah menghapus catatan.** Catatan yang dihapus di sini tetapi diubah di GitHub hanya terhapus bila "Delete note" dipilih langsung.
  5. **Pindah ke repo lain** menanyakan nasib catatan di browser: tambahkan ke repo baru atau hapus dari browser. "Tambahkan" tidak tersedia bila ada halaman yang belum pernah diunduh dari repo lama.
  6. **File rusak di GitHub tidak pernah ditimpa.** Edit lokal pada file itu tetap berstatus pending.
  7. **File biasa yang menempati nama folder** tidak ditimpa. Panel sync menampilkannya sebagai "Not sent".
  8. **Take over:** tab lama menjadi read-only dan sync-nya berhenti. Hanya tab penulis yang sync, menghubungkan, atau memutus.
  9. **Order kembar:** `reorderNode` memberi kunci baru hanya pada sibling yang terdampak. Tetap `order_collision` bila sibling yang harus berubah adalah node read-only.
  10. **`Ctrl/Cmd+S` tanpa koneksi** menyimpan edit yang tertunda dan memberi tahu bahwa catatan hanya ada di browser.
  11. Tombol "Open sample node" di peta kosong diganti pilihan sambutan (FR-ONB-01). Tautan "Sample Node" di bar atas masih ada sampai M7.
- Terbukti di T6.11: `permissions.push` di `GET /repos` menggambarkan hak pengguna, bukan hak token (`true` untuk repo yang tokennya hanya bisa membaca). Karena itu pemeriksaan koneksi juga membuat blob yang kosong atau yang isinya sudah ada. Ini tidak mengubah branch mana pun.
- Bug yang ditemukan T6.11 dan sudah diperbaiki: bila dua perangkat memperbarui ref pada saat yang nyaris sama, GitHub menjawab 422 "Reference cannot be updated", bukan "Update is not a fast forward". Sync dulu berhenti dengan error permanen, kini menarik perubahan lalu mencoba lagi.
- Bug yang ditemukan T6.11 dan sudah diperbaiki: node yang `node.json`-nya dirusak di GitHub mendapat ID baru di layar, sehingga halaman yang terbuka hilang dan link ke sana putus. Kini ID terakhir yang dikenal dipertahankan.
- Hasil lain dari T6.11: 60 pembacaan ref tepat setelah push tidak pernah basi, jadi tidak ada penanganan khusus. Impor 220 node diukur di `docs/perf.md` §10.
- Belum diuji di GitHub sungguhan: penolakan tulis (403) untuk token yang hanya bisa membaca. Perilakunya mengikuti dokumentasi dan diuji dengan fake.
- Perlu keputusan pemilik: tidak.

### 2026-12-22 — Pencarian dan link silang (M5)
- Task: T5.1, T5.2, T5.3 / FR-SRC-01 sampai 04, FR-LNK-01 sampai 03
- Ambiguitas dan keputusan sementara (opsi paling sederhana):
  1. **Sync now dan Export zip** diminta FR-SRC-02, tetapi fiturnya baru ada di milestone berikutnya. Keduanya tampil di palette sebagai "Not available yet" dan dilewati keyboard.
  2. **New node** meminta judul di dalam palette. Node baru masuk ke bawah halaman yang terbuka lalu dibuka, atau ke bawah node yang fokus di peta lalu difokuskan. Tipenya `concept`.
  3. **Di luar peta dan halaman node** (misalnya Settings), `Enter` membuka halaman node.
  4. **Beberapa kata** harus cocok semua (AND), bukan salah satu.
  5. **Toggle layout dari luar peta** juga membuka peta, supaya hasilnya terlihat.
  6. **Home** tidak punya `node.json`, jadi tidak bisa punya link keluar. Kanvasnya tetap bisa menjadi sumber backlink.
  7. **Broken link** hanya menyimpan ID, jadi ditampilkan sebagai "Deleted node" dengan label atau ID-nya.
  8. **Backlink** dihitung dari `node.links` dan dari link `knovites:` di teks kanvas, sama dengan busur di peta.
- Bug yang ditemukan dan diperbaiki: dialog Radix mengembalikan fokus lewat timer, sehingga huruf pertama yang diketik setelah menutup dialog bisa hilang. Dialog baru memakai `useReturnFocus`.
- Bug M4 yang ditemukan oleh CI M5 dan diperbaiki: jika format dipilih sebelum browser melaporkan seleksi baru, format tidak kena ke teks yang baru dipilih. Seleksi terakhir kini dibaca sebelum format diterapkan dan saat editor kehilangan fokus (`syncPendingDomSelection`).
- Belum dikerjakan: T5.4 (P1), yaitu mention `[[` dan filter `type:`/`tag:`, sesuai keputusan pemilik 2026-12-22.
- Perlu keputusan pemilik: tidak.

### 2026-12-22 — Penutupan M4: alat kanvas, halaman node, dan bug yang diperbaiki
- Task: penutupan M4 / FR-CVS-01, FR-CVS-02, FR-TXT-01, FR-TXT-03, FR-PAGE-01, FR-PAGE-03, FR-PAGE-04, FR-PAGE-06
- Ambiguitas dan keputusan sementara (opsi paling sederhana):
  1. **Pintasan fit** tidak disebut tombolnya di FR-CVS-01: dipakai `Shift+1`, dibaca dari tombol fisik agar tidak tergantung layout keyboard.
  2. **"Add text"** membuat kotak kosong di tengah tampilan dan langsung masuk mode edit, sesuai FR-CVS-02. Ini menggantikan butir 6 entri T4.4.
  3. **Drag dengan alat Text** menentukan posisi dan lebar kotak; tinggi mengikuti isi. Drag di bawah 24 px dianggap klik.
  4. **Latar titik-titik** disimpan per perangkat di `localStorage` (`knovites.canvas.grid`), seperti tema.
  5. **"Updated" di tab Info** adalah waktu terbaru dari `node.json` dan elemen kanvas, karena mengedit kanvas tidak mengubah `node.json`.
  6. **Home** hanya mendapat "Add child"; judul, tipe, status, dan tag tidak bisa diubah.
  7. **Kembali ke peta** membawa ID node lewat state router, jadi URL peta tetap bersih.
- Temuan API: di `@xyflow/react@13`, `padding` berupa angka pada `fitView` dibaca sebagai **piksel**. Nilai lama `0.2` berarti tanpa jarak sama sekali; kini dipakai jarak eksplisit per sisi.
- Bug yang ditemukan dan diperbaiki:
  1. Teks hilang setelah memilih warna, karena fokus pindah ke tombol toolbar.
  2. `End` lalu `Enter` yang cepat bisa menghapus baris yang terseleksi.
  3. Kembali ke sebuah node sebelum node berikutnya selesai dimuat menampilkan isi lama, dan menyimpannya akan menimpa isi baru.
  4. Node korup di dalam folder tidak bisa dibuka, karena ID-nya memuat garis miring.
  5. `Enter` pada tombol toolbar membuka mode edit alih-alih menekan tombolnya.
- Belum ada, sesuai pembagian milestone: isi tab Links dan tombol cari (M5), pengambilan dari GitHub dan banner node yang dihapus dari remote (M6).
- Perlu keputusan pemilik: tidak.

### 2026-12-02 — Pipeline gambar: penempatan, kompresi, dan penyimpanan blob (`T4.8`)
- Task: T4.8 / FR-IMG-01, FR-IMG-02, FR-IMG-03, FR-IMG-04, FR-IMG-05
- Masalah atau ambiguitas: FR-IMG tidak merinci (1) titik penempatan untuk picker/tombol `I`, (2) arti "bertingkat" untuk gambar berbeda ukuran, (3) perlakuan hasil resize yang lebih besar dari file asli, (4) worker vs thread utama, (5) format byte di tabel `assets`, (6) apa yang terjadi bila aset sumber hilang saat tempel antar-node.
- Keputusan sementara (opsi paling sederhana):
  1. Picker (tombol Image di toolbar, tombol `I`, atau "Add image" di kanvas kosong) menaruh gambar di tengah viewport. Paste menaruhnya di posisi kursor (tengah viewport bila kursor di luar kanvas). Paste saat mengedit teks membuat **elemen terpisah** 24 px di kanan kotak yang diedit, dengan pojok kiri-atas sejajar; mode edit tetap aktif.
  2. Beberapa file (drop/picker/paste): gambar pertama berpusat di titik tujuan, pojok kiri-atas gambar berikutnya bergeser 24 px ke kanan-bawah. Satu impor = satu langkah undo.
  3. Gambar yang **perlu** diperkecil (sisi terpanjang > 1920 px) selalu memakai hasil resize. "Hasil kompresi hanya bila lebih kecil" berlaku saat tidak perlu resize; bila tidak lebih kecil, byte asli dipakai apa adanya. Tanpa encoder WebP, resize memakai format asal. GIF tidak pernah di-decode/di-encode (ukuran dari header).
  4. Pipeline berjalan di thread utama dengan `OffscreenCanvas` (fallback `<canvas>`), yaitu opsi "OffscreenCanvas bila tersedia" di FR-IMG-03; tanpa worker (tidak ada dependency baru). Bisa dipindah ke worker bila profil M4 (T4.9) menunjukkan jank.
  5. Tabel `assets` menyimpan byte sebagai `Uint8Array` (tipe yang sudah diizinkan `StoredAssetRecord.blob`; skema Dexie tidak berubah). Alasannya: Dexie melarang menunggu promise non-IDB di dalam transaksi, dan byte portabel lintas implementasi IndexedDB. `loadAssetBlob` mengembalikan `Blob` dengan MIME sesuai ekstensi. Aset yang sudah ada (path berbasis hash sama) tidak ditimpa, sehingga status sync-nya tetap.
  6. Tempel antar-node menyalin blob aset sebelum elemen muncul; bila sumber hilang, elemen tetap ditempel (placeholder + Retry) dan pengguna mendapat peringatan.
  7. Render: object URL dibuat sekali per aset per halaman dan dicabut saat halaman ditutup; culling membuat gambar baru dimuat saat masuk viewport (`<img loading="lazy">`). Gagal dimuat atau gagal di-decode → placeholder "Image unavailable" + Retry.
  8. FR-IMG-05 "ambil dari GitHub sesuai kebutuhan" berlaku saat pull (M6); di M4 aset hanya lokal.
- Perlu keputusan pemilik: tidak (bisa diubah bila pemilik ingin penempatan lain atau worker).

### 2026-12-02 — Undo/redo kanvas: granularitas langkah dan batas riwayat (`T4.7`)
- Task: T4.7 / FR-CVS-06
- Masalah atau ambiguitas: FR-CVS-06 tidak merinci (1) granularitas nudge panah dan tempel, (2) urutan langkah saat kotak baru dibuat lalu langsung diketik, (3) perilaku `Ctrl+Z` ketika fokus sudah keluar dari editor tetapi mode edit masih aktif, (4) cakupan riwayat antar node.
- Keputusan sementara (opsi paling sederhana):
  1. Satu pemanggilan edit = satu langkah: satu gestur drag/resize (commit di akhir gestur), satu ubah gaya/urutan, satu tempel/duplikat/hapus, **satu tekan panah** (nudge tidak digabung).
  2. Riwayat berbasis *snapshot* dokumen (dokumen imutabel dengan *structural sharing*, jadi murah); maksimum 100 langkah undo dan 100 redo; langkah baru membuang cabang redo; tidak dipersist.
  3. Sesi edit teks dicatat sebagai satu langkah saat keluar (bila mengubah sesuatu); sesi tanpa perubahan tidak dicatat. Membuat kotak dengan alat Teks lalu mengetik = dua langkah (buat, lalu isi). Edit kanvas di tengah sesi (mis. drag lewat grip) menutup ketikan sejauh ini sebagai langkah tersendiri.
  4. Selama mode edit aktif, `Ctrl/Cmd+Z` dan `Ctrl/Cmd+Shift+Z` milik ProseMirror; pintasan kanvas tidak bereaksi (konsisten dengan T4.4: hanya Escape yang aktif).
  5. Riwayat per node: `CanvasWorkspace` di-*mount* ulang per node (`key={nodeId}`), sehingga pindah node mengosongkan riwayat. Read-only tidak pernah undo.
  6. Tidak ada tombol undo/redo di UI (PRD hanya menyebut pintasan).
- Perlu keputusan pemilik: tidak (bisa diubah bila pemilik ingin nudge digabung per *burst* atau tombol UI).

### 2026-12-02 — Rich text: highlight tertunda, paritas piksel, dan format seluruh kotak (`T4.5`)
- Task: T4.5 / FR-TXT-02, FR-TXT-03, FR-TXT-05, FR-TXT-06, FR-TXT-08
- Masalah atau ambiguitas:
  1. **Syntax highlighting (FR-TXT-03) belum bisa dibuat**: butuh `@tiptap/extension-code-block-lowlight` + `lowlight` (lihat entri T4.4 butir 1, menunggu persetujuan dependency). Pemilih bahasa, font monospace, label bahasa, dan tombol salin sudah ada; atribut `language` tersimpan sehingga highlight akan langsung aktif setelah paket dipasang.
  2. Input rule blok kode TipTap 3.34 (`/^```([a-z]+)?[\s\n]$/`) butuh spasi/Enter setelah tiga backtick (`` ```python `` + spasi menyetel bahasa). FR-TXT-02 menulis "tiga backtick jadi blok kode" tanpa detail pemicu.
  3. **Paritas piksel statis vs edit (syarat M4 dari S2)**: struktur DOM, gaya terhitung, dan tinggi kotak identik (blok kode di editor memakai *node view* DOM yang sama dengan renderer statis). Namun Chromium **kadang** meng-*anti-alias* sudut membulat blok kode berbeda **±1 unit warna pada 22 piksel** di layer portal editor (terukur 2026-12-02; berubah antara run, dipengaruhi status fokus). Tiga percobaan perbaikan (posisi wrapper/overlay, ligatur, blur + repaint paksa) tidak membuatnya deterministik. Hipotesis: rasterisasi layer portal (`z-index: 1000` di dalam transform viewport) vs layer node.
  4. Ligatur: CSS dasar TipTap mematikan ligatur di editor; renderer statis kini ikut mematikannya. Dengan font cadangan saat ini (Inter dkk. belum self-hosted) tidak ada beda glyph yang terukur (mutasi `M-45-PARITY-STATIC-LIGA` ekuivalen).
  5. FR-TXT-05 tidak menyebut dari mana "perintah format" datang ketika kotak hanya terseleksi.
- Keputusan sementara (opsi paling sederhana):
  1. Highlight ditunda sampai dependency disetujui; tidak ada highlighter buatan sendiri.
  2. Ikuti perilaku TipTap (spasi/Enter sebagai pemicu).
  3. Tes paritas e2e menuntut **0 piksel dengan selisih > 1 unit** (dan `maxDelta ≤ 1`), ring fokus + caret dinonaktifkan eksplisit, tinggi dan editor tetap ter-mount; jumlah piksel ±1 dicatat sebagai anotasi tes (saat ini 22). Mutasi CSS satu-mode (padding/line-height editor) terbukti tertangkap.
  4. Ligatur dimatikan di kedua mode (akurasi caret ProseMirror).
  5. Kotak terseleksi (tanpa mode edit): `Ctrl/Cmd+B/I/U`, `Ctrl/Cmd+Shift+S`, dan tombol B/I/U/S di toolbar seleksi menerapkan mark ke **seluruh** teks kotak (di luar blok kode/kode inline); bila semua kotak terseleksi sudah memiliki mark itu, mark dihapus.
- Perlu keputusan pemilik: tidak lagi. Butir 1 dan 3 **diputuskan 2026-12-22**; highlight sudah aktif (ADR 0006).

### 2026-12-02 — Mode edit teks: dependency font/lowlight tertunda & detail implementasi (`T4.4`)
- Task: T4.4 / FR-CVS-04, FR-TXT-01, FR-TXT-04, FR-TXT-06, FR-TXT-08
- Masalah atau ambiguitas:
  1. **Dependency baru belum terpasang.** Font self-hosted (`@fontsource-variable/lora`, `jetbrains-mono`, `caveat`, `space-grotesk`, `source-serif-4`, semua `5.3.x`, lisensi OFL-1.1) dan highlight blok kode (`@tiptap/extension-code-block-lowlight@3.34.0` MIT + `lowlight@3.3.0` MIT, untuk T4.5) butuh ADR + persetujuan; pemasangan via `pnpm add` ditolak oleh pengaman izin sesi agen pada 2026-12-02. Inter juga belum self-hosted (aplikasi memakai *stack* sistem).
  2. FR-TXT-01 menyebut "Inter, Lora, JetBrains Mono, Caveat, ditambah dua lagi" tanpa menamai dua font terakhir.
  3. `@xyflow/react@13.0.2` membangun ulang *internal node* setiap kali objek node pengguna berganti dan menyalin `measured` **dari objek pengguna** (`adoptUserNodes`). Node tanpa `measured` disembunyikan/di-mount ulang satu frame → klik ganda tepat setelah seleksi jatuh ke pane dan membuat kotak baru (terukur di e2e: `elementFromPoint` = `.react-flow__pane` pada rAF setelah klik).
  4. `editor.commands.focus('end')` TipTap 3.34 menaruh caret secara sinkron tetapi memfokuskan view lewat `requestAnimationFrame`; ketikan pertama setelah membuat kotak (tool T) sempat jatuh ke pintasan kanvas (`h` → tool Hand).
  5. Resize kotak selama mode edit (spike S2 mempertahankan handle di slot node) memerlukan sinkronisasi pratinjau ukuran ke editor di `ViewportPortal`.
  6. FR-TXT-05 (format seluruh kotak saat terseleksi tanpa mode edit) dan pemilihan bahasa blok kode (FR-TXT-01) tidak tercantum di cakupan T4.4 `plan.md`.
- Keputusan sementara (opsi paling sederhana):
  1. `canvas-fonts.ts` menyimpan nilai `font-family` final (mis. `'Lora Variable', Lora, Georgia, serif`) sehingga begitu paket `@fontsource-variable/*` disetujui dan di-import, dokumen lama otomatis memakai font self-hosted tanpa migrasi. Sampai saat itu tampilan jatuh ke font cadangan platform. ADR ditulis bersama pemasangan paket.
  2. Dua font tambahan: **Space Grotesk** (sans geometris) dan **Source Serif 4** (serif bacaan), keduanya OFL. Inter = default → atribut dihapus (tidak disimpan).
  3. `decorateFlowNodes` meneruskan `measured` hasil `dimensions` change React Flow dan menyimpan referensi objek node per elemen (WeakMap per elemen imutabel), sehingga node yang tidak berubah tidak di-adopsi/diukur ulang (juga menurunkan biaya per ketikan untuk FR-CVS-08).
  4. Setelah `focus('end')`, `editor.view.focus()` dipanggil sinkron (API ProseMirror).
  5. Handle resize disembunyikan selama mode edit; gagang atas tetap aktif (drag sambil edit). Resize dilakukan setelah keluar edit (`Esc`).
  6. FR-TXT-05 dan pemilih bahasa blok kode dikerjakan bersama T4.5 (input rules/blok kode); `Enter` pada satu kotak teks terseleksi = masuk mode edit (setara klik ganda, untuk keyboard). Tombol "Add text" tetap hanya memilih kotak baru (teks bawaan), sedangkan tool T / klik ganda di kanvas kosong langsung masuk edit.
- Perlu keputusan pemilik: tidak lagi. Butir 1 dan 2 **diputuskan 2026-12-22** (ADR 0005 dan 0006).

### 2026-12-02 — Detail implementasi manipulasi kanvas (`T4.3`)
- Task: T4.3 / FR-CVS-02, FR-CVS-03, FR-CVS-05
- Masalah atau ambiguitas:
  1. Prompt task meminta z-order dinormalisasi ke `1..N`, tetapi `data-format.md` §5.4 menetapkan `z` sebagai *fractional index* (string). Normalisasi penuh juga menulis ulang `z` setiap elemen (diff Git besar, melawan merge per elemen).
  2. Prompt menyebut offset duplikat `(24, 24)` dan "ULID baru"; `spec-canvas.md` FR-CVS-03 menyebut offset **20 px**, dan ID elemen di `data-format.md` §5.4 adalah `e_` + 8 karakter `[a-z0-9]`.
  3. `@xyflow/react@13.0.2`: `onNodesChange` menerima `NodeChangeset` (pakai `.toArray()`), bukan array; node yang ter-fokus **terpilih** saat `Escape` ditekan (`elementSelectionKeys` mencakup `Escape`).
  4. `transform: scale(textScale)` tidak memengaruhi tinggi layout, sehingga handle bawah kartu ber-skala salah posisi.
  5. Advisory baru `GHSA-ghv9-86vm-4v8m` (`cross-spawn >=7.0.0 <7.1.0`, *critical*, injeksi perintah di Windows) membuat langkah audit CI gagal pada 2026-12-02. Paket hanya transitif **dev-only** (ESLint); `pnpm audit --prod` bersih.
- Keputusan sementara (opsi paling sederhana):
  1. Ikuti `data-format.md`: hanya elemen yang dipindah yang menerima key fractional baru di antara tetangga tetapnya; normalisasi penuh deterministik hanya sebagai fallback bila file eksternal punya key duplikat/tidak valid.
  2. Ikuti PRD: offset 20 px (tempel ke-n = `20 × n`), ID `e_xxxxxxxx` via `generateCanvasElementId`.
  3. Handler `Escape` kanvas selalu mengonsumsi event (fase *capture*) agar React Flow tidak memilih node yang ter-fokus.
  4. Tinggi kotak luar disetel dari `offsetHeight × textScale` via `ResizeObserver` hanya saat `textScale !== 1` (pola S2b).
  5. `overrides: { 'cross-spawn@<7.1.0': '^7.1.2' }` di `pnpm-workspace.yaml` (rilis patch MIT, bukan dependency baru).
  6. Salin-tempel aset gambar antar-node: payload clipboard membawa `sourceNodeId` + path aset (`pasteCanvasElements` mengembalikan daftar `assets`); penyalinan blob dilakukan di pipeline gambar `T4.8`.
- Perlu keputusan pemilik: tidak (mengikuti PRD/data-format; dicatat untuk review)

### 2026-11-18 — Penyimpanan tema di `localStorage` (`knovites.theme`)
- Task: T0.4 / FR-LOC-02 (§6.10), FR-SET-01 (§6.14)
- Masalah atau ambiguitas: `spec-storage-sync.md` §6.10 (FR-LOC-02) menyebut reload memulihkan tema dengan IndexedDB sebagai penyimpanan lokal utama, sedangkan Dexie (M2) belum dibangun di T0.4 dan pembacaan IndexedDB bersifat asinkron.
- Opsi yang dipertimbangkan:
  1. Simpan tema di `localStorage` (`knovites.theme`) sekarang (sinkron, bebas FOUC saat reload), lalu bila perlu cerminkan ke tabel settings Dexie pada M2.
  2. Tunggu M2 / simpan di memori saja (hilang saat reload di T0.4).
- Keputusan sementara (opsi paling sederhana): Memakai `localStorage` (`knovites.theme`) di `ThemeProvider` agar reload langsung memulihkan tema tanpa kilatan warna salah (FOUC) dan tanpa menunggu IndexedDB asinkron. Tidak menyimpan token atau isi catatan di `localStorage` (§7.3 tetap terpenuhi).
- Perlu keputusan pemilik: tidak (kecuali ingin memindahkan ke Dexie di M2 dengan tetap menjaga sinkronisasi anti-FOUC).

### 2026-11-19 — Proposal dukungan `textAlign` (dan normalisasi attrs `Link`) di format kanvas sebelum M4
- Task: Spike S2-review / S2-fix / `data-format.md` §5.4, `spec-canvas.md` §6.5 (`FR-TXT-01`)
- Masalah atau ambiguitas: `spec-canvas.md` §6.5 (`FR-TXT-01`) menyertakan rata kiri/tengah/kanan (`TextAlign`), sedangkan `data-format.md` §5.4 dan parser skema v1 (`src/domain/schema/tiptap.ts`) belum mengizinkan `textAlign` pada `paragraph` / `heading` (serta menolak atribut bawaan `@tiptap/extension-link` v3 seperti `target`, `rel`, `class`, `title` saat disimpan langsung dari `editor.getJSON()`). **Verifikasi S2-fix (2026-11-19):** Diuji langsung pada editor aktif tanpa perataan (`box-edit`, `S2_PLAIN_PARAGRAPH_CHECK`): `@tiptap/extension-text-align@3.34.0` tetap menulis `attrs: { "textAlign": null }` ke JSON paragraf biasa tanpa perataan, sehingga `parseCanvasJson` mengeluarkan isu `disallowed_tiptap_attr` (`Removed disallowed attributes on "paragraph" node.`) meskipun pada akhirnya tetap mengembalikan `status: "ok"` setelah membuangnya. Skema di `src/domain/schema` **tidak diubah** pada S2-fix.
- Opsi yang dipertimbangkan:
  1. Memperluas `data-format.md` §5.4 + menaikkan versi skema (`schema: 2` beserta fungsi migrasi `v1 -> v2`) untuk mengizinkan `textAlign` (`'left' | 'center' | 'right'`, default `null` dihilangkan saat serialisasi), atau menormalkan sebelum serialisasi.
  2. Menghapus `TextAlign` dari fitur P0 kanvas (`spec-canvas.md` §6.5) bila kesederhanaan skema v1 diprioritaskan.
- Proposal dampak bila Opsi 1 disetujui pemilik (JANGAN diubah sebelum persetujuan pemilik & milestone M4):
  1. **`docs/data-format.md` §5.4:** Tambahkan `attrs.textAlign` opsional (`'left' | 'center' | 'right' | null`) pada daftar whitelist node `paragraph` dan `heading`, serta naikkan `schema` (`1 -> 2` per aturan `AGENTS.md` #4) bila perubahan bersifat *breaking* bagi klien v1, atau dokumentasikan kompatibilitas mundur (`textAlign` dihilangkan bila `null`/default `'left'`).
  2. **Zod & sanitizer (`src/domain/schema/schemas.ts`, `tiptap.ts`, `types.ts`):** Izinkan `textAlign` valid (`'left' | 'center' | 'right' | null`) di `sanitizeChildNode` pada `paragraph` dan `heading`; bila bernilai `null` atau `'left'`, hilangkan key `textAlign` (dan `attrs` kosong pada `paragraph`) agar JSON tetap ringkas serta kompatibel dengan fixture v1. Pada sisi tulis editor (`M4`), strip atribut ekstra `Link` (`target`, `rel`, `class`, `title`) sebelum menyimpan ke `CanvasTextElement.content`.
  3. **Serializer kanonik (`src/domain/serialize/`):** Pastikan `canonicalize` tetap mengurutkan key secara alfabetis (mis. `attrs: { level, textAlign }`) tanpa menyisipkan `textAlign: null` agar diff Git tetap bersih (`§5.5`).
  4. **Dataset (`src/domain/datasets/`):** Tambahkan contoh paragraf/heading dengan `textAlign: 'center'` dan `'right'` di dataset/fixture validasi bila skema diperbarui; `generate-tree` tetap terpisah dari isi kanvas.
  5. **Tes:** Tambahkan fixture v1 -> migrasi v2 (bila naik skema), tes unit `sanitizeTipTapDoc` (menerima `'left'|'center'|'right'`, menolak `'justify'`/`123`/atribut asing), dan tes properti round-trip `serialize(parse(serialize(doc))) === serialize(doc)`.
- Keputusan sementara (opsi paling sederhana): Menjaga `src/domain/schema/` dan `data-format.md` §5.4 **tetap tidak berubah** selama Spike S2 sambil mencatat celah serta proposal ini.
- Rekomendasi: **Opsi 1** — `textAlign` masuk skema (`enum 'left' | 'center' | 'right'`), default tidak ditulis ke JSON, dan editor dinormalisasi agar tidak menulis `attrs: { textAlign: null }`.
- Status: **[Diputuskan pemilik 2026-11-21 & 2026-11-27: Opsi 1]** — `textAlign` masuk skema `canvas.json` v2 pada `paragraph` & `heading` (`'left' | 'center' | 'right'`; opsional, default `'left'` tidak ditulis ke JSON, `null` dan `'justify'` ditolak/dibuang). Atribut ekstra `Link` (`target`, `rel`, `class`, `title`) di-strip sebelum disimpan.

### 2026-11-19 — Proposal warna semantik (token tema) vs hex tetap pada `mark color`/`highlight` dan frame `"none"`
- Task: Spike S2 (butir 15) / `docs/data-format.md` §5.4, `docs/spec-canvas.md` §6.4 (`FR-CVS-05`), `docs/spec-ui-nfr.md` §7.4 & §8.1
- Bukti kontras terhitung di Spike S2 (`S2_CONTRAST_RATIOS`, WCAG 2.1 rasio luminance relatif dari `getComputedStyle`):
  - **Mode dark (`card` `#11151d` / `frame: "none"` `rgb(20, 20, 20)`):** `Auto` (`#e6e9f0`) = `15.04–15.16:1`, 5 swatch hex (`#7c9cff`, `#fbbf24`, `#34d399`, `#f87171`, `#a78bfa`) = `6.61–11.04:1` (**lulus AA ≥ 4.5:1**). Sebelumnya `Highlight` (`#fbbf24`) dengan teks warisan `#e6e9f0` sempat `1.37:1` (gagal), lalu pada **Task S2c** seluruh pasangan `Highlight` didefinisikan per tema di [`spike.css`](../spikes/s2-tiptap-reactflow/spike.css) (`9.57–11.89:1` di dark, `12.66–14.63:1` di light — **semua lulus AA**).
  - **Mode light (`card` `#ffffff` / `frame: "none"` `--bg: #f6f8fc`):** `Auto` (`#0f172a`) = `16.79–17.85:1`, ke-4 `Highlight` = `12.66–14.63:1` (**lulus AA**), tetapi ke-5 swatch warna teks hex dari palet dark semuanya masih gagal AA (**`1.67–2.77:1`** pada `card`; **`1.57–2.60:1`** pada `frame: "none"`).
  - **Batas matematis:** Tidak ada satu pun nilai hex tetap `#rrggbb` yang dapat sekaligus mencapai rasio ≥ `4.5:1` terhadap `#ffffff` (`L=1.0`, mensyaratkan `L_fg <= 0.1833`) dan `#11151d` (`L=0.0079`, mensyaratkan `L_fg >= 0.2105`).
- Opsi yang dipertimbangkan:
  1. **Warna semantik berbasis token tema (mis. `token:accent`, `token:warning`, `token:success`, `token:danger`, `token:violet`):** otomatis menyelesaikan ke palet dark/light dengan kontras AA pada kotak standar (`--card`) maupun kotak ber-**frame `"none"` (`style.bg: null`, `border: null`)** yang teksnya langsung duduk di atas kanvas `--bg`. **Dampak ke `data-format.md` §5.4 & skema:** membutuhkan perluasan whitelist `textStyle.color` dan `highlight.color` (yang saat ini hanya menerima `#rrggbb`) untuk menerima token bernama (atau kenaikan `schema` v1 -> v2 + migrasi), serta penanganan khusus bila pengguna memakai `style.bg` hex custom tetap (mis. kartu kuning terang pada mode dark sehingga token teks terang gagal kontras di atas kartu custom tersebut).
  2. **Hex tetap `#rrggbb` sesuai `data-format.md` §5.4 & `FR-CVS-05`:** tidak perlu mengubah skema v1; saat memilih di palet UI, swatch memetakan warna sesuai tema aktif saat itu (mis. `--branch-1..8` versi light atau dark ke hex), dan `Auto` (`color: null`) tetap menjadi default yang mewarisi `var(--fg)`. **Konsekuensi:** dokumen yang dibuat dengan swatch hex pada satu tema akan turun kontrasnya bila dibuka di tema sebaliknya—terutama terlihat pada **frame `"none"`** (`style.bg: null`) karena latar ikut berpindah antara `#0b0e14` dan `#f6f8fc`—kecuali renderer menerapkan penyesuaian kontras saat `style.bg === null` atau hanya mempertahankan penyorot bertint transparan/pair teks gelap pada `highlight`.
- Keputusan sementara (opsi paling sederhana): Jangan ubah `src/domain/schema` pada S2; pasangan latar+teks `Highlight` per tema sudah lulus AA (`9.57–14.63:1`) sementara keputusan **Opsi 1 vs Opsi 2 untuk warna teks (`textStyle.color`)** tetap perlu ditetapkan sebelum implementasi M4 (`FR-CVS-05` / `FR-TXT-01`).
- Rekomendasi: **Opsi 1** — warna disimpan sebagai token semantik tema, bukan hex tetap, agar kontras WCAG AA terjaga otomatis di tema dark maupun light serta frame `"none"`.
- Status: **[Diputuskan pemilik 2026-11-21 & 2026-11-27: Opsi 1]** — warna teks dan highlight disimpan sebagai token semantik tema di `canvas.json` v2: `textStyle.color` ∈ `'accent' | 'warning' | 'success' | 'danger' | 'violet'` (5 token) dan `highlight.color` ∈ `'warning' | 'success' | 'accent' | 'danger'` (4 token). Warna hex mentah `#rrggbb` hasil paste dibuang ke `Auto` (atribut/mark warna dihapus dan tidak ditulis). `style.bg` / `style.border` kartu juga memakai enum token tema semantik + `'auto'` + `'none'` tanpa hex bebas (lihat entri frame teks di bawah).

### 2026-11-21 — Frame teks (`"none"`) vs `style.bg`/`style.border` di `data-format.md` §5.4
- Task: Spike S2 / M4 (`FR-CVS-05`, `data-format.md` §5.4)
- Masalah atau ambiguitas: `spec-canvas.md` §6.4 (`FR-CVS-05`) mendukung frame/gaya `Auto/None`, sedangkan `data-format.md` §5.4 saat ini hanya mendefinisikan `style: { bg, border }` dengan tipe `null | #rrggbb` (dan contoh `"style": { "bg": null, "border": null }`). Karena `null` berarti default tema (`Auto` — latar `--card` dan border `--border`), `style.bg`/`style.border` saat ini belum membedakan `Auto` (`null`) dari `None` (transparan tanpa latar & tanpa border) secara eksplisit.
- Opsi yang dipertimbangkan:
  1. Memakai konvensi nilai pada `style.bg` / `style.border` yang sudah ada (mis. `"none"` atau `"transparent"` selain `null | #rrggbb`) setelah dicek di `data-format.md` §5.4, tanpa menambah properti baru `frame`.
  2. Menambah properti terpisah (mis. `style.frame: "auto" | "none"`) dengan kenaikan skema v1 -> v2.
- Rekomendasi: Cek dan perluas nilai valid `style.bg` / `style.border` (`null | #rrggbb | "none"`) lebih dulu sebelum menambah properti `frame` terpisah.
- Status: **[Diputuskan pemilik 2026-11-21 & 2026-11-27: Opsi 1]** — tidak ada properti `frame` baru; nilai sah `style.bg` & `style.border` di `canvas.json` v2 dibatasi ketat ke `'auto' | 'none' | 'accent' | 'warning' | 'success' | 'danger' | 'violet'` (tanpa hex bebas). `'auto'` berarti default tema (`--card` / `--border`), `'none'` berarti tanpa latar / tanpa border; toggle "kotak di belakang teks" di UI mengatur `bg` dan `border` sekaligus. Pada migrasi `canvas.json` v1 → v2, `null` dan `#rrggbb` lama dipetakan aman ke `'auto'`.

### 2026-11-21 — Pembungkusan blok kode kanvas: `pre-wrap` vs scroll horizontal
- Task: Spike S2 / M4 (`FR-TXT-03`, `FR-TXT-08`)
- Masalah atau ambiguitas: Pada TipTap/ProseMirror bawaan, `.ProseMirror pre` memakai `white-space: pre-wrap`, sedangkan stylesheet bawaan `<pre>` statis memakai `white-space: pre` + `overflow-x: auto`. Saat lebar kotak dikecilkan (`200 px`), perbedaan ini menimbulkan selisih tinggi `21.0625 px` antara tampilan statis dan editor aktif di `<ViewportPortal>`.
- Opsi yang dipertimbangkan:
  1. `white-space: pre-wrap` pada static renderer maupun TipTap (kode panjang terbungkus sesuai lebar kotak, tinggi selalu identik dengan ProseMirror saat resize).
  2. `white-space: pre; overflow-x: auto` pada keduanya (kode tetap satu baris dengan scrollbar horizontal; mewajibkan aturan CSS override pada `.ProseMirror pre` serta isolasi wheel horizontal saat aktif).
- Rekomendasi: **Opsi 1 (`pre-wrap`)** agar tinggi kotak statis dan editor selalu seragam di setiap lebar kartu tanpa scrollbar bersarang tambahan.
- Status: **[Diputuskan pemilik 2026-11-21: Opsi 2]** — blok kode memakai `white-space: pre; overflow-x: auto` (scroll horizontal) agar baris panjang (payload, dump) tetap utuh; rekomendasi agent (Opsi 1) tidak dipakai. Tindak lanjut M4 T4.2/T4.5: terapkan aturan yang sama di static renderer dan editor aktif (override `.ProseMirror pre`), isolasi wheel horizontal saat editor aktif, dan ulangi tes paritas resize sempit. Catatan: kode spike S2 saat ini masih memakai `pre-wrap` (perbaikan 21 px di S2c-F), jadi perilakunya berbeda dari keputusan ini.

### 2026-11-21 — Perilaku masuk mode edit pada zoom rendah (`<` ambang LOD)
- Task: Spike S2 / M4 (`FR-CVS-01`, `FR-CVS-04`)
- Masalah atau ambiguitas: Saat viewport berada pada zoom rendah di bawah ambang LOD (`< 0.32`, mis. `0.25`), mengklik ganda node dapat langsung membuka editor di zoom kecil atau memfokuskan kamera agar teks nyaman dibaca.
- Opsi yang dipertimbangkan:
  1. **Zoom otomatis ke tingkat terbaca** (mis. menaikkan kamera ke `>= 1.0` sambil memusatkan kotak saat masuk edit dari mode LOD).
  2. **Pertahankan zoom saat itu** dan langsung tampilkan editor penuh di `<ViewportPortal>` + toolbar ukuran layar (perilaku yang diuji pada Tes #14 Spike S2c).
- Rekomendasi: **Opsi 1** — zoom otomatis ke tingkat terbaca saat masuk edit dari mode zoom `<` ambang LOD.
- Status: **[Diputuskan pemilik 2026-11-21 & 2026-11-27: Opsi 1]** — saat masuk edit dari zoom rendah (`zoom < 0.7`, tidak hanya di bawah ambang LOD `0.32`), kamera otomatis zoom ke minimal **`0.7`** sambil memusatkan kotak teks agar nyaman dibaca. Tindak lanjut M4 T4.4: implementasikan transisi kamera dan perbarui tes.

### 2026-11-21 — Pemilihan mode resize teks lewat GESTURE: sudut = `scale`, sisi = `reflow` (penutup S2)
- Task: Spike S2 / M4 (`T4.3`, `FR-CVS-03`, `FR-CVS-06`)
- Konteks: Prototipe Spike S2b sempat menyediakan tombol toggle `Reflow` / `Scale` per node di toolbar untuk menguji kedua mekanisme secara terpisah.
- Keputusan: **[Diputuskan pemilik 2026-11-21]** — Mode resize teks dipilih langsung lewat **gesture handle**:
  - **4 handle sudut** (`top-left`, `top-right`, `bottom-right`, `bottom-left`) = mode **`scale`** (mengubah skala visual teks non-destruktif `textScale` di `[0.5, 3.0]` tanpa menulis ulang `fontSize` dokumen).
  - **4 handle sisi** (`top`, `right`, `bottom`, `left`; terutama sisi kanan/kiri untuk lebar `w`) = mode **`reflow`** (mengubah lebar kotak teks `w`, baris membungkus ulang, tinggi otomatis).
  - **Toggle `Reflow` / `Scale` per node di prototipe S2b BUKAN desain final** dan tidak dibawa ke UI M4; M4 mengimplementasikan pemisahan lewat gesture handle di atas.
- Catatan tindak lanjut M4: tentukan apakah sisi atas/bawah pada node teks tetap disembunyikan atau bertindak netral/`reflow` vertikal bila nanti ada tinggi tetap, dan pastikan `ResizeHandles` di M4 memetakan prop `resizeMode` per handle (sudut vs sisi), bukan per node.

### 2026-11-21 — Proposal dampak skema, format, FR, UI, & sinkronisasi dua perangkat dari Spike S2b (`[Diputuskan pemilik 2026-11-27]`)
- Task: Spike S2b / `M4-Schema` (`FR-CVS-01`, `FR-CVS-03`, `FR-CVS-04`, `FR-CVS-05`, `FR-CVS-06`, `FR-CVS-08`, `FR-TXT-01`, `FR-TXT-03`, `FR-TXT-04`, `FR-TXT-06`, `FR-TXT-08`, `FR-IMG-03`, `docs/data-format.md` §5.4)
- Ringkasan status: **Spike S2 ditutup pada 2026-11-21 (`LOLOS BERSYARAT`)**; seluruh 5 keputusan terbuka di bawah telah dikunci oleh pemilik pada **2026-11-27** dan disinkronkan ke `docs/data-format.md` §5.4 (`canvas.json` `schema: 2` + migrasi v1 → v2), `src/domain/schema/`, dan `src/domain/serialize/`.
- Keputusan final per komponen (**`[Diputuskan pemilik 2026-11-27]`**):
  1. **`style.bg` / `style.border` (tanpa properti `frame` baru):**
     - **[Diputuskan pemilik 2026-11-27]:** Nilai sah `style.bg` dan `style.border` pada `canvas.json` v2 dibatasi ke enum token tema semantik + `"auto"` + `"none"` (`'auto' | 'none' | 'accent' | 'warning' | 'success' | 'danger' | 'violet'`, tanpa hex bebas). `'auto'` = default tema (`--card` / `--border`); `'none'` = transparan tanpa latar & tanpa border; toggle `"kotak di belakang teks"` menyetel `bg` dan `border` sekaligus. Nilai v1 lama (`null` dan `#rrggbb`) dimigrasikan aman ke `'auto'`.
  2. **Geometri teks, `textScale`, & `resizePolicy` (`width`, `height`, `textScale`):**
     - Kontrak konseptual S2b memakai `resizePolicy`: **`text`** (`minW: 160`, `maxW: 1200`, `minScale: 0.5`, `maxScale: 3.0`), **`image`** (`minW: 80`, `minH: 60`, `maxW: 2000`, `maxH: 2000`, `FR-CVS-03`), dan **`terminal`** (`minW: 320`, `maxW: 1400`, `minH: 180`, `maxH: 900`, `free`, kontrak dokumen saja — tanpa widget runtime di M4).
     - **[Diputuskan pemilik 2026-11-21 & 2026-11-27]:** `textScale` masuk skema sebagai properti non-destruktif opsional pada elemen `text` (angka berhingga `[0.5, 3.0]`, default `1` tidak ditulis oleh serializer kanonik). Pemisahan `reflow` vs `scale` pada UI memakai **gesture** (handle sisi = `reflow`, handle sudut = `scale` via `textScale` tanpa mengubah `fontSize` dokumen). Tinggi kotak tetap otomatis (`Auto`).
     - **[Diputuskan pemilik 2026-11-27 — Arah modifier `Shift` pada resize gambar (`FR-CVS-03`)]:** Default **mengunci rasio aspek**, menahan **`Shift` membuka kunci rasio** (sesuai rumusan `spec-canvas.md` §6.4 & S2b).
     - **[Diputuskan pemilik 2026-11-27 — Batas zoom minimum saat masuk edit & tampilan ukuran font di toolbar]:**
       - *(Zoom edit):* masuk mode edit dari zoom rendah otomatis zoom ke minimal **`0.7`** (bukan hanya di bawah ambang LOD `0.32`).
       - *(Toolbar `textScale`):* tampilkan ukuran dasar + pengali (mis. `16px ×1.5`) **hanya saat `textScale !== 1`**.
  3. **Token warna semantik (`textStyle.color`, `highlight.color`) & perlakuan paste hex:**
     - **[Diputuskan pemilik 2026-11-27]:** `textStyle.color` dibatasi ke 5 token (`'accent' | 'warning' | 'success' | 'danger' | 'violet'`) dan `highlight.color` ke 4 token (`'warning' | 'success' | 'accent' | 'danger'`). Hex mentah `#rrggbb` dari hasil paste **dibuang ke `Auto`** (atribut/mark warna dihapus dan tidak ditulis; alternatif pemetaan ΔE tidak dipakai).
  4. **`textAlign` di editor & skema:**
     - **[Diputuskan pemilik 2026-11-21 & 2026-11-27]:** `textAlign` masuk skema pada `paragraph` & `heading` (`'left' | 'center' | 'right'`; opsional, default `'left'` tidak ditulis ke JSON; `null` dan `'justify'` ditolak/dibuang di editor, paste, sanitizer, dan serializer).
  5. **Blok kode:**
     - **[Diputuskan pemilik 2026-11-21 & 2026-11-27]:** `white-space: pre; overflow-x: auto` (scroll horizontal).
- Dampak konkret bila keputusan di atas disetujui masuk M4 (urutan sesuai `AGENTS.md` §4):
  1. **`docs/data-format.md` §5.4:** Perluas `style.bg`/`style.border` ke `null | #rrggbb | "none"`; ganti/perluas `textStyle.color` & `highlight.color` untuk menerima daftar token semantik resmi (`enum` terdefinisi); tambahkan `attrs.textAlign?: 'left' | 'center' | 'right'` pada `paragraph`/`heading`; tentukan properti opsional `textScale?: number` (`[0.5, 3.0]`, dihilangkan bila `1`), `resizeMode?: 'reflow' | 'scale'` (atau cukup tersirat oleh `textScale`), dan konfirmasi apakah `h`/`heightMode` tetap dilarang pada elemen `text` yang di-`reflow`. Naikkan `schema` (`1 -> 2`) beserta aturan migrasi v1 -> v2 bila ada field baru yang tidak diabaikan aman oleh parser v1.
  2. **`src/domain/schema/` (`schemas.ts`, `tiptap.ts`, `types.ts`):** Perbarui skema Zod elemen teks, whitelist atribut mark/node TipTap, sanitizer (`textAlign`, `Link` attr stripping, token warna + fallback paste), dan fungsi migrasi v1 -> v2.
  3. **`src/domain/serialize/`:** Urutan key kanonik dan penghilangan nilai default (`textAlign: null/'left'`, `textScale: 1`, `attrs` kosong) agar diff Git minimal.
  4. **`src/domain/datasets/` & Tes (unit, properti, e2e):** Tambah fixture v1 & v2, tes migrasi, tes properti round-trip `serialize(parse(serialize(canvas)))`, tes sanitasi `textAlign: 'justify'` & hex paste, dan tes e2e resize/frame/scale/auto-zoom LOD.
  5. **Spec FR yang terdampak untuk diselaraskan pemilik / tim sebelum M4:** `FR-CVS-01` (interaksi zoom+fokus otomatis dari LOD), `FR-CVS-03` (8 handle + kontrak `scale` teks di samping lebar-saja), `FR-CVS-04` (auto-zoom ke `1.0` & pusat layar saat edit dari zoom `< LOD`), `FR-CVS-05` (`"none"` eksplisit & token warna vs hex), `FR-CVS-06` (1 gestur resize = 1 langkah undo kanvas; `Ctrl+Z` saat edit tetap ProseMirror saja), `FR-CVS-08` (benchmark + LOD + `ViewportPortal`), `FR-TXT-01` (daftar token warna, toolbar di luar transform + efektif fontSize), `FR-TXT-03` (`white-space: pre` + horizontal scroll), `FR-TXT-04`, `FR-TXT-06` (token warna & `textAlign`), `FR-TXT-08` (paritas static renderer + `ViewportPortal`), `FR-IMG-03` (rasio gambar terkunci default + `Shift` bebas).
  6. **Dampak sinkronisasi dua perangkat / merge (`M6`):** Penambahan `textScale` dan penggunaan `style.bg`/`border: "none"` menambah dimensi per-field saat dua perangkat mengedit elemen teks yang sama secara konkuren: bila satu perangkat mengubah `w`/`textScale`/`style` dan perangkat lain mengedit `content`, merge LWW tingkat-elemen (`§5.8`) akan memenangkan elemen terbaru secara utuh dan memicu dialog konflik bila keduanya offline (`dirty` bentrok). Pemisahan bersih antara `textScale` (satu angka di level elemen) dan `content` (ProseMirror) mencegah seluruh isi paragraf ikut bermutasi hanya karena user memperbesar kartu di perangkat lain — mengurangi noise diff Git di M6 dibanding menulis ulang `fontSize` di setiap text node.

### 2026-11-21 — Desain visual peta M3: kapsul vs lingkaran, sub-cincin stagger, & bobot sudut (Spike S3)
- Task: Spike S3 / M3 (`FR-MAP-03`, `FR-MAP-09`, `tanpa FR` untuk pilihan bentuk kapsul)
- Masalah atau ambiguitas: Prototipe Spike S3 (`docs/spikes/s3-radial.md`) menguji tiga penyesuaian atas `spec-map.md` §6.2 yang menunggu persetujuan pemilik sebelum M3 dikunci:
  1. **Gaya node (`tanpa FR`, terkait `FR-MAP-09`):** *(Opsi A — **rekomendasi**)* kapsul berlabel adaptif (`118–268 px` pada Tier 1/2, lingkaran berlabel eksternal di Tier 0) vs *(Opsi B)* lingkaran kecil seragam dengan teks di luar lingkaran.
  2. **Sub-cincin stagger untuk fan lebar (`FR-MAP-03`):** *(Opsi A — **rekomendasi**)* 2–3 sub-cincin radial deterministik (`>= 12` sibling → 2, `>= 34` → 3) + busur terarah `<= 255°` untuk fan non-root vs *(Opsi B)* satu cincin radius `r(d)` ketat (memaksa radius `> 1.500 px` pada `wide60Children`).
  3. **Formula bobot sudut (`FR-MAP-03`):** *(Opsi A — **rekomendasi**)* akumulasi subtree yang **sedang terlihat** (*bottom-up*) + boost kecil jalur fokus & koefisien tersembunyi `0.35 * log2(1 + hidden)` vs *(Opsi B)* formula PRD awal `1 + 0.5 * log2(1 + hidden + visible)`.
- Status: **[Diputuskan pemilik 2026-11-21: Opsi A untuk ketiganya]** — (1) kapsul berlabel adaptif, (2) sub-cincin stagger, (3) bobot sudut dari subtree yang sedang terlihat (bottom-up). Berlaku sebagai dasar M3 T3.2/T3.4; syarat M3 lain di `plan.md` dan `docs/spikes/s3-radial.md` tetap berlaku.

### 2026-11-21 — Bentuk data halaman home root (dari keputusan pemilik: root punya halaman home)
- Task: M3 / M4 / M6 (`data-format.md` §5.1, §5.3, §5.4, §5.9; `FR-MAP-01`, `FR-PAGE`, `FR-NODE`, `FR-SRC-01`, `FR-LNK`, `FR-SYNC`)
- Masalah atau ambiguitas: Pemilik memutuskan bahwa root virtual punya halaman catatan sendiri (*home*). Saat ini `data-format.md` §5.1 mendefinisikan akar repo (`knowledge-repo/`) hanya berisi `knovites.json` + folder node tingkat atas (`<slug>/node.json`), tanpa halaman/kanvas di root. Perubahan menyentuh aturan `buildTree`, Dexie, pencegahan hapus root, pencarian, link silang, sync GitHub, dan migrasi repo v1.
- Opsi bentuk data dan lokasi:

  1. **Opsi 1 — Kanvas akar langsung di root repo (`canvas.json` + `assets/` sejajar `knovites.json`), ID internal/domain tetap `__root__` (atau `rootCanvasId`), tanpa `node.json` di root:**
     - *Bentuk repo:* `knowledge-repo/knovites.json`, opsional `knowledge-repo/canvas.json`, opsional `knowledge-repo/assets/*` untuk gambar di halaman home, sementara folder anak tingkat atas tetap `knowledge-repo/<slug>/node.json`.
     - *Dampak `data-format.md` §5.1 & §5.9:* §5.1 diperbarui mengizinkan `canvas.json` & `assets/` langsung di root (namun `assets` tetap slug terlarang untuk sub-node); §5.9 tetap memakai tabel `canvases` (`nodeId = '__root__'` dan `path = ''` atau `'canvas.json'`) serta `assets` (`nodeId = '__root__'`).
     - *Dampak skema Zod:* `knovites.json` dan `canvas.json` v1/v2 tetap valid tanpa membutuhkan `node.json` palsu di root (bila ditambah, `knovites.json` hanya membaca metadata judul atau tetap v1 aditif).
     - *Dampak `buildTree` (`src/domain/tree/`):* aturan *"folder tanpa parent `node.json` = orphan"* **tidak rusak**, karena subfolder anak tingkat atas memang punya `parentId: null`; cukup memindai opsional `canvas.json` & `assets/` di root sebagai milik node virtual/home tanpa mencampurkannya ke `extraFiles` anak.
     - *Dampak Dexie & `basePath` (`M2`):* perlu dukungan `canvases` dan `assets` dengan `nodeId = '__root__'` (atau `null` tidak bisa jadi PK, pakai konstanta kanonik `'__root__'`) serta kesepakatan `basePath = ''` untuk folder root (perhatikan `resolveParentPath` & penghitung `path` di `src/storage/repository.ts` saat path relatif ke file git adalah `'canvas.json'` dan `'assets/<hash>.<ext>'`, bukan `'<path>/canvas.json'`).
     - *Dampak undo / hapus (`FR-NODE-05`):* `__root__` tidak ada di `tree.nodes` sebagai folder yang bisa dihapus, dipindah, atau di-rename foldernya; tombol hapus/move nonaktif atau ditolak pada operasi pohon (`reason: 'cannot_delete_root'`). Isi kanvas home tetap punya Undo kanvas (`Ctrl+Z`, `FR-CVS-06`).
     - *Dampak peta (`M3`), navigasi, & pencarian (`FR-SRC-01`):* pusat peta (`__root__`) membuka rute `/home` atau `/n/__root__` (alias bersih, mis. `#/home` atau klik ganda node pusat di `#/`); indexer pencarian mengindeks teks `canvas.json` milik `'__root__'` bersama judul `knovites.json`; tautan silang keluar (`node.links`) & tag di halaman home **tidak ada** kecuali `knovites.json` diperluas, tetapi *mention* `[[` / link ke sub-node tetap bekerja.
     - *Dampak sync (`Prasyarat M6`):* `collectDirtyFiles` & planner M6 mengenali `path = 'canvas.json'` dan `'assets/...'`; inisialisasi repo kosong dapat membuat `knovites.json` saja (halaman home dibuat *lazy* saat pertama kali diisi).
     - *Dampak migrasi repo v1 & tes:* **0 breaking change** pada repo v1 yang belum punya `canvas.json` di root (otomatis dianggap halaman home kosong); tambah unit test `buildTree`, `storage` (`nodeId = '__root__'`, `path = ''` vs `'canvas.json'`), sync path root, dan e2e klik-dua-kali node pusat di peta.

  2. **Opsi 2 — Folder berslug cadangan khusus di bawah root (mis. `knowledge-repo/_home/` berisi `node.json` + `canvas.json` + `assets/` atau `canvas.json` saja):**
     - *Bentuk repo:* anak khusus di bawah root dengan slug terlarang/cadangan seperti `_home/` (harus diawali karakter non-slug normal seperti `_` agar tidak bentrok dengan catatan user berjudul `"Home"` -> `home/`).
     - *Dampak `data-format.md` §5.1 & §5.9:* harus menambah slug cadangan baru ke daftar terlarang §5.1 dan mendefinisikan perilaku folder khusus yang tidak tampil sebagai cabang anak di peta. §5.9 tidak perlu penanganan `path = ''` khusus karena memakai folder nyata `_home/`.
     - *Dampak skema Zod & `buildTree`:* `slugify` memang tidak menghasilkan awalan `_`, jadi `_home` aman dari bentrok slug baru, tetapi `buildTree` harus memisahkan entri `_home/` dari `tree.rootIds` agar tidak digambar ganda (di pusat peta sekaligus di cincin depth 1), serta menangani repo lama atau manual user yang mengedit/menghapus folder `_home/`. Jika hanya berisi `canvas.json` tanpa `node.json`, melanggar aturan §5.1 *"Folder adalah node jika dan hanya jika berisi `node.json`"* dan ditandai `missing_parent_ignored`.
     - *Dampak Dexie & `basePath`:* mudah di `repository.ts` karena memakai `path = '_home'`, namun butuh guard khusus agar `_home` tidak ikut terhitung di total anak root / badge jumlah turunan / outline tree.
     - *Dampak undo / hapus / pindah / sync / migrasi:* seluruh operasi `renameNode` (ubah slug?), `moveNode`, `deleteNode`, dan `buildTree` perlu pengecualian khusus agar `_home` tidak pernah dipindah ke bawah node lain, tidak ikut `delete`, dan tidak menimpa `knovites.json.title`. Repo v1 yang belum punya `_home/` harus membuat folder baru di commit pertama atau mengemulasi kosong sampai diedit; rawan membingungkan pengguna saat menelusuri repo GitHub langsung (ada folder sistem tersembunyi `_home` sementara root sendiri punya `knovites.json`).

  3. **Opsi 3 — Mengubah root menjadi node nyata penuh (`node.json` + `canvas.json` + `assets/` langsung di akar `knowledge-repo/`):**
     - *Bentuk repo:* `knowledge-repo/` sendiri memiliki `node.json` (ULID tetap, `order: 'a0'`), `canvas.json`, dan `assets/`, di samping `knovites.json` (atau `knovites.json` menyatu / `title` disinkronkan).
     - *Dampak `data-format.md` §5.1 & §5.9:* **perubahan besar** pada kontrak §5.1 & §5.3 (`schema: 2`, migrasi wajib); root tidak lagi virtual melainkan node dengan folder `path = ''`. Duplikasi makna `title` antara `knovites.json.title` dan `node.json.title` akar harus diselesaikan.
     - *Dampak skema Zod & `buildTree`:* `buildTree` harus dirombak agar entri `path: ''` (root) sah memiliki `node.json`, padahal selama ini root dirangkai lewat `parentId: null` dan `resolveParentPath` memakai pemisah `/`; selain itu `rootIds` berubah menjadi 1 ID tunggal (atau memisahkan children root dengan cara baru) dan seluruh invariant test M1/M2 yang mengasumsikan `node.path` non-kosong (`/^[a-z0-9-]+...$/`) harus ditulis ulang.
     - *Dampak Dexie & `basePath`:* banyak fungsi `repository.ts` membentuk path file anak dari `${nodePath}/canvas.json` dan `${nodePath}/assets/...` — pada `path === ''` hal ini menghasilkan `'/canvas.json'` (slash awal yang ditolak Git Data API GitHub!) kecuali setiap titik ditulis ulang bercabang khusus `nodePath ? `${nodePath}/...` : '...'`.
     - *Dampak undo / hapus / peta / pencarian / sync / migrasi:* kelebihan satu-satunya adalah halaman home mendapat fitur `node.json` penuh (tag, status, `links` langsung di root) dengan ID ULID seragam; namun kekurangannya besar: butuh migrasi repo v1 untuk membuat `node.json` root deterministik (berisiko konflik jika dua perangkat offline memigrasi repo v1 dengan ULID root berbeda!).

- **Rekomendasi (`[Rekomendasi]`):** **Opsi 1** (halaman home disimpan sebagai `canvas.json` + `assets/` opsional langsung di akar `knowledge-repo/` sejajar `knovites.json`, dengan ID kanonik internal tetap e.g. `'__root__'` — dan jika nanti membutuhkan `tags`/`links` di root, cukup tambahkan opsional di `knovites.json` alih-alih `node.json` terpisah). *Alasan:* (1) 100% kompatibel mundur dengan repo v1 (nol migrasi ULID dua perangkat yang rawan konflik); (2) tidak ada folder sistem tersembunyi `_home` yang melanggar aturan folder §5.1; (3) `tree.nodes`, `rootIds`, dan aturan *missing parent* di `domain/tree` tetap utuh; (4) jalur file Git root (`'canvas.json'`, `'assets/...'`) dapat ditangani lewat satu helper `resolveCanvasFilePath(nodePath)` & `resolveAssetFilePath(nodePath, asset)` yang bersih.
- **Status:** **`[Diputuskan pemilik 2026-11-21: Opsi 1]`** — halaman home root disimpan sebagai `canvas.json` + `assets/` opsional di akar repo knowledge (`knowledge-repo/canvas.json`, `knowledge-repo/assets/...`) sejajar `knovites.json`; **root tetap virtual** dengan ID kanonik **`'__root__'`**. **Opsi 2** (subfolder berslug cadangan `_home/`) dan **Opsi 3** (mengubah root menjadi node nyata ber-`node.json` di akar repo) **ditolak**. *(Schema Zod, `data-format.md`, dan kode belum diubah pada task docs D3; implementasi dijadwalkan pada satu task prasyarat sisi data home root di [`docs/plan.md`](plan.md).)*

#### Kajian Implementasi & Dampak Detail Opsi 1 (`'__root__'` — analisis kode `src/`, tanpa implementasi)

1. **a. Baris `canvases` di Dexie dengan `nodeId = '__root__'` tanpa baris `nodes` (asumsi join `canvas`-`node` di M2):**
   - **[`src/storage/repository.ts`](../src/storage/repository.ts):**
     - *Inisialisasi `applyChangeset` (`assetByFullPath`):* memetakan aset hanya jika `initialNodeById.get(asset.nodeId)` ada di `db.nodes`; aset dengan `nodeId = '__root__'` tidak akan masuk peta path aktif.
     - *`applyChangeset` — langkah `DELETES`:* hanya mengenali pola `filePath.endsWith('/canvas.json')` (melewatkan `'canvas.json'` di root), mencari `ownerNode` di `db.nodes`, dan menyetel `ownerNode.hasCanvas = false`; penghapusan aset memakai `findOwnerByFilePath` yang mensyaratkan awalan `${node.path}/` di `db.nodes`.
     - *`applyChangeset` — langkah `UPSERTS`:* hanya mengenali `upsert.path.endsWith('/canvas.json')`, mencari `ownerNode = nodeByPath.get(nodePath)`, dan **melempar error `Cannot store canvas.json without node at ...`** bila `!ownerNode`, lalu menimpa `ownerNode.hasCanvas = true` pada `db.nodes`.
     - *`loadTreeBuildEntries`:* hanya memindai `db.nodes.toArray()` dan memetakan `db.assets` berdasarkan `node.id` (`hasCanvas` diambil dari kolom `node.hasCanvas`), sehingga kanvas dan aset `'__root__'` tidak ikut dimuat saat `hydrate()`.
     - *`finalizeSoftDeletes`, `loadActiveStateForDiff`, & `getMovedBasePaths`:* membentuk `${canvas.path}/canvas.json` (yang bila `canvas.path === ''` berubah menjadi `'/canvas.json'`) dan pada aset selalu melakukan join `nodeById.get(asset.nodeId)` / `activeNodeById.get(asset.nodeId)` (aset dilewati jika `!owner`). Akibatnya aset aktif milik `'__root__'` tidak terhitung di `activePaths` untuk `getEffectiveDeletes`.
     - *`collectDirtyFiles`:* `dirtyCanvases` membentuk `path: ${canvas.path}/canvas.json` -> menghasilkan **`'/canvas.json'`** (slash awal tidak valid untuk Git Data API) jika `path === ''`; sementara `dirtyAssets` memanggil `db.nodes.bulkGet(ownerIds)` lalu `if (!owner) continue` sehingga **aset dirty milik `'__root__'` tidak pernah terkumpul untuk push**.
   - **[`src/storage/migrations.ts`](../src/storage/migrations.ts) (`upgradeV1ToV2`):** mengisi `assets.basePath` memakai `nodePathById.get(record['nodeId'])` (`if (ownerPath && ...)` -> menghasilkan `null` untuk `'__root__'`), dan mengisi `canvases.basePath` langsung dari `record['path']` (perlu konvensi seragam bila `path === ''`).
   - **[`src/app/store.ts`](../src/app/store.ts):** `hydrate()` hanya memuat `entries` -> `buildTree(entries)` (`tree.nodes`); `deleteNode(nodeId)` memvalidasi terhadap `tree.nodes[nodeId]`; belum ada field/state kanvas root terpisah dari `tree.nodes`.
   - *Arah perbaikan saat implementasi nanti:* sentralisasi helper path kanonik (`resolveCanvasFilePath(nodePath)` -> `'canvas.json'` saat `''`; `resolveAssetFilePath(ownerPath, relAssetPath)` -> `relAssetPath` saat `ownerPath === ''`), mengizinkan `'canvas.json'` & `'assets/...'` di `applyChangeset`/`collectDirtyFiles`/`loadActiveStateForDiff` untuk `nodeId === '__root__'` tanpa mensyaratkan baris `db.nodes`.

2. **b. Hasil pencarian (`FR-SRC-01`) untuk home yang tidak punya `node.json`:**
   - Karena root tidak memiliki `node.json` (`type`, `status`, `tags`, atau judul node di `node.json`), indeks MiniSearch (M5 `T5.1`) mengindeks dokumen tambahan khusus untuk `'__root__'` berisi: `id: '__root__'`, **judul tampilan tetap `"Home"`** *(usulan UI: label tetap `"Home"` dengan sublabel/breadcrumb opsional judul repo dari `knovites.json.title`, agar tetap mudah ditemukan saat user mengetik `"home"`)*, `tags: []`, penanda kategori khusus non-`NodeType` (mis. `kind: 'home'` / tampilan chip `"Home"` sehingga tidak bentrok dengan filter `type:` seperti `type:concept`), serta teks yang diratakan dari elemen `text` pada `canvas.json` root (ditambah `alt` gambar bila masuk indeks).
   - Memilih hasil `"Home"` di command palette: `Enter` saat di peta memfokuskan node pusat (`'__root__'`); `Enter` di halaman (atau membuka halaman) menavigasi ke rute halaman home (`#/n/__root__` atau `/home`, diselaraskan pada M4 `T4.1`).

3. **c. Tabrakan nama di akar repo (`assets`, `canvas.json`, `knovites.json`, dan file pengguna):**
   - **Daftar slug terlarang saat ini:** `FORBIDDEN_SLUGS` di [`src/domain/tree/types.ts`](../src/domain/tree/types.ts) (`new Set(['assets', '.git', '.github', 'node_modules'])`) — ditegakkan oleh `slugify` & `resolveUniqueSlug` di [`src/domain/tree/slug.ts`](../src/domain/tree/slug.ts) serta `buildTree` (`forbidden_folder_ignored` di [`src/domain/tree/operations.ts`](../src/domain/tree/operations.ts)) — **bukan** di `src/domain/schema/`.
   - **Folder tingkat atas vs `assets` & `canvas.json`:**
     - Folder top-level bernama `assets/` sudah terblokir oleh `FORBIDDEN_SLUGS` (`'assets'`), sehingga aman tidak bertabrakan dengan `knowledge-repo/assets/` milik halaman home.
     - Slug hasil `slugify('canvas.json')` menjadi `'canvas-json'` dan folder `canvas/` tidak bertabrakan path dengan berkas `canvas.json`; namun pada pemindai repo & validasi path akar di `buildTree`, nama **`'canvas.json'`** dan **`'knovites.json'`** perlu tetap diperlakukan khusus (folder bernama persis `'canvas.json'`/`'knovites.json'` dari repo eksternal diabaikan aman). Tidak perlu melarang kata `"canvas"` atau `"home"` sebagai judul catatan biasa.
   - **File akar milik pengguna (`README.md`, `.gitignore`, `LICENSE`, dll.):**
     - Karena root bukan node di `db.nodes` / `tree.nodes`, pemindai tree harus mencatat file tak dikenal di akar repo ke metadata terpisah (mis. `rootExtraFiles` di pohon/state, sejajar dengan `node.extraFiles` pada node folder), membiarkannya tetap utuh tanpa diubah/dihapus saat push (`base_tree` di GitHub mempertahankan file yang tidak disentuh), dan memastikan file-file tersebut **tidak pernah masuk ke `pendingDeletes` ataupun planner `sha: null`** (`Prasyarat M6 #2`).

4. **d. Proteksi operasi pohon pada root (`delete`/`move`/`rename`), Undo, & node baru di bawah root:**
   - Karena `'__root__'` tidak ada di `tree.nodes`, fungsi `deleteNode`, `moveNode`, `renameNode`, dan `reorderNode` di `domain/tree/operations.ts` sudah menolak `nodeId` yang tidak ditemukan (`node_not_found`), tetapi implementasi nanti wajib menambahkan guard eksplisit (`nodeId === VIRTUAL_ROOT_ID`) plus menonaktifkan aksi Delete/Move/Rename/Reorder untuk `'__root__'` pada UI peta/toolbar/keyboard (`T3.7`). Mengubah nama workspace (`knovites.json.title`) terpisah dari operasi folder node.
   - **Undo:** Root tidak dapat di-soft-delete, sehingga timer Undo 10 detik penghapusan node tidak berlaku ke `'__root__'`; sementara pengeditan elemen di dalam kanvas halaman home **tetap memakai Undo/Redo kanvas** (`FR-CVS-06`) selama sesi kanvas.
   - **Node baru di bawah root (`FR-NODE-01`):** `createNode({ parentId: null, ... })` tetap membuat subfolder `<slug>/node.json` di akar repo tanpa menyentuh `canvas.json` maupun `assets/` milik `'__root__'`.

5. **e. Pembuatan malas (*lazy creation*):**
   - Repo kosong baru atau repo v1 yang belum memiliki `canvas.json` di akar tidak menulis `canvas.json` ke Dexie maupun ke commit Git sampai pengguna benar-benar menyunting / menempel elemen pada halaman home root (`autosave` 400 ms `FR-CVS-07`). Sebelum itu, tampilan halaman home memulai dari dokumen kanvas kosong di memori (`elements: {}`).

6. **f. Dampak ke `buildTree`, `Changeset`, Sync (`M6`), Migrasi repo v1, & Tes:**
   - **`buildTree` (`src/domain/tree/`):** Memperluas input/output (mis. `rootExtras` / `BuildTreeOptions` atau entri akar terpisah dari `validPathEntries`) agar `rootHasCanvas`, `rootAssets`, dan `rootExtraFiles` tercatat tanpa mengganggu aturan *"folder anak tanpa parent `node.json` memicu `missing_parent_ignored`"*.
   - **`Changeset` (`domain/tree/` & `storage/`):** `Changeset` mutasi pohon tetap beroperasi pada folder node biasa; penyimpanan kanvas/aset root menulis langsung lewat operasi kanvas/aset (`'canvas.json'` dan `'assets/<hash>.<ext>'`) dengan aturan path kanonik bebas leading slash.
   - **Sync (`M6`, `Prasyarat M6`):** Onboarding repo kosong (`T6.3`) cukup menginisialisasi `knovites.json`; initial pull (`T6.4`), push (`T6.5`), dan three-way merge (`T6.8`) mengenali file root `'canvas.json'` & `'assets/...'` (`nodeId: '__root__'`, `basePath: ''`), menyertakan `baseBlobSha` kanvas root di push/merge, dan menjaga file akar pengguna (`README.md`, `.gitignore`) utuh lewat `base_tree` + `getEffectiveDeletes`.
   - **Migrasi repo yang sudah ada:** Jika `canvas.json` di root didefinisikan sebagai opsional pada `docs/data-format.md` §5.1 (bersama peninjauan §5.7 apakah naik versi skema 1 -> 2 untuk perubahan format M4 lain), repo v1 yang ada tetap 100% terbaca tanpa migrasi paksa; di Dexie lokal, versi skema/migrasi hanya memastikan record `nodeId = '__root__'` tidak mengasumsikan `ownerPath` non-kosong.
   - **Tes yang dituntut:** Unit `domain/tree` (`buildTree` memisahkan `rootExtraFiles` & `rootAssets`, menjaga `missing_parent_ignored`, menolak operasi mutasi pada `'__root__'`, menolak slug `'assets'`); unit/repository test `storage` (`applyChangeset`, `loadTreeBuildEntries`, `collectDirtyFiles`, `getEffectiveDeletes`, `getMovedBasePaths` untuk `nodeId = '__root__'` menghasilkan path `'canvas.json'`/`'assets/...'` tanpa `db.nodes`, plus verifikasi pembuatan malas); dan e2e M3–M6 (buka halaman home dari pusat peta, sunting teks + gambar, cari isi home di MiniSearch, push mempertahankan `README.md` di fake GitHub).

### 2026-11-18 — Detail aturan skema & sanitizer TipTap (`T1.1`)
- Task: T1.1 / `data-format.md` §5.3–§5.4
- Masalah atau ambiguitas:
  1. Ketika mark `highlight` atau `textStyle` memiliki atribut tidak valid (mis. `color: "red"` atau atribut ekstra), apakah mark-nya dipertahankan tanpa atribut tersebut atau ikut dibuang?
  2. Apakah node `doc` boleh bersarang di dalam `doc.content`, dan apakah elemen `text` dengan properti `h` harus ditolak?
  3. Bagaimana batas string `order` / `z` (fractional index) divalidasi pada tahap skema?
- Opsi yang dipertimbangkan: Menolak seluruh elemen atau mempertahankan mark yang whitelisted sambil membuang atribut tak validnya.
- Keputusan sementara (opsi paling sederhana):
  1. Atribut tidak valid pada `bold`/`italic`/`underline`/`strike`/`code`/`textStyle`/`highlight` dibuang & dicatat sebagai `issue` sementara mark whitelisted-nya tetap dipertahankan (khusus `link`, mark dibuang jika `href` hilang/tidak valid karena `href` wajib).
  2. Node `doc` hanya boleh di root (`doc.content` tidak boleh berisi `doc` bersarang); elemen `text` yang menyertakan `h` dipulihkan dengan membuang `h` dan mencatat `issue` (`ignored_text_height`, konsisten dengan prinsip §5.4/pemulihan non-fatal), sedangkan key tak dikenal lain pada elemen tetap membuat file `corrupt`.
  3. `order`/`z` divalidasi sebagai string non-kosong tanpa spasi (`/^\S+$/`), validasi urutan fractional-indexing lebih lanjut ditangani di `domain/tree` (T1.3).
- Perlu keputusan pemilik: tidak

### 2026-11-18 — Detail `buildTree`, `changeset`, dan fallback `order` (`T1.3`)
- Task: T1.3 / `data-format.md` §5.1 & §5.3, `spec-nodes-search.md` §6.7 (FR-NODE-01..05)
- Masalah atau ambiguitas:
  1. Bagaimana `buildTree` menangani folder tanpa parent `node.json` (orphan), folder berslug terlarang, serta ID untuk node `corrupt` yang mungkin tidak punya ULID valid?
  2. Bagaimana `moveNode` memodelkan `node.json` milik akar subtree yang dipindah (karena `order` dan `updatedAt` berubah) bersama file lain yang isinya tetap?
  3. Bagaimana `reorderNode` menangani dua sibling yang `order`-nya seri (`prevOrder === nextOrder`) atau mengandung key tak valid untuk `fractional-indexing`?
- Opsi yang dipertimbangkan:
  1. Membuang/mengabaikan orphan & node terlarang dengan `TreeIssue` tanpa menyentuh file, atau membuat node virtual.
  2. Memasukkan `node.json` akar subtree ke `deletes` + `upserts`, atau memodelkan seluruh file subtree di `moves` (`{from, to}`) + `upserts` untuk `${newPath}/node.json` yang berubah.
- Keputusan sementara (opsi paling sederhana):
  1. Folder berslug terlarang atau tanpa parent `node.json` diabaikan dengan `TreeIssue` (menjaga konsistensi `path === parent.path + '/' + slug` tanpa mengubah folder tak dikenal). Node `corrupt` / `newer-schema` mendapat ID read-only deterministik `__corrupt__:<path>`, tetap mengklaim `slug` foldernya agar tidak tertimpa sibling baru, dan diblokir dari semua operasi tulis (termasuk operasi `moveNode` dan `deleteNode` pada induknya).
  2. `moveNode` mencatat seluruh file subtree (termasuk aset yatim di `assets/` maupun file tak dikenal via `extraFiles`) di `changeset.moves` (`{ from, to }`), `deletes: []`, dan hanya `${newPath}/node.json` di `changeset.upserts` (semantik urutan applier: `deletes` -> `moves` -> `upserts`, sehingga isi `upserts` menang atas hasil `moves`). Karena `domain/` murni tanpa IO repositori atau filesystem, daftar file per node (`assets` dan `extraFiles`) dipasok oleh pemanggil (`storage/` atau `sync/` saat memindai pohon file) melalui `TreeBuildEntry` ke `buildTree`.
  3. `generateOrderBetween` membungkus `fractional-indexing` dalam `try/catch`, memvalidasi batas ketat `a < key < b`, dan memakai fallback leksikografis deterministik bila key input tidak valid. Jika target posisi di `reorderNode` diapit dua sibling ber-`order` identik (`prevOrder >= nextOrder`, mis. akibat node `corrupt` ber-order fallback `'a0'`), `reorderNode` menolak dengan `reason: 'order_collision'` alih-alih memberi `order` yang sama atau mengubah `node.json` tetangga.
- Perlu keputusan pemilik: tidak

### 2026-11-21 — Pemilihan klien GitHub M6: Thin `fetch` vs `octokit` & strategi tulis tree (Spike S1)
- Task: Spike S1, M6 (`T6.2`–`T6.5`) / `docs/decisions/0004-github-client.md`, `docs/spikes/s1-github.md`
- Masalah atau ambiguitas:
  1. `octokit@5.0.5` (MIT) mempermudah pengetikan OpenAPI (`octokit.rest.git.*`), tetapi menambah **+44.26 KB gzip** (`47.38 KB` vs `3.12 KB` untuk klien `fetch` tipis) dan mengaktifkan retry/throttling otomatis secara default (`@octokit/plugin-throttling`, `@octokit/plugin-retry`) yang harus dimatikan agar sesuai dengan pengendalian quota Knovites.
  2. Untuk N file teks UTF-8 (`node.json`, `canvas.json`), memanggil `POST /git/blobs` satu per satu (`N = 30`: `65.61 s`, `33` writes) jauh lebih lambat dan berisiko menyentuh secondary rate limit dibanding inline `content` pada satu `POST /git/trees` (`N = 30`: `5.97 s`, `3` writes).
- Opsi yang dipertimbangkan:
  1. Pakai klien `fetch` tipis buatan sendiri di `src/sync/` (rekomendasi ADR `0004`, hemat `44.26 KB` gzip) dan kirim file teks UTF-8 via inline `content` di `createTree` (sedangkan biner/PNG lewat `createBlob` base64).
  2. Pakai `octokit` penuh di `src/sync/` dengan `throttle: { enabled: false }` & `retry: { enabled: false }`.
- Keputusan sementara (opsi paling sederhana): `[Rekomendasi]` memakai klien `fetch` tipis di M6; untuk S1 `octokit@5.0.5` hanya dipasang di `devDependencies` dan `src/` tidak diubah.
- Perlu keputusan pemilik: tidak lagi. **Diputuskan 2026-12-22**: klien `fetch` tipis dan teks inline lewat `createTree`.

### Perbedaan PRD dan dokumentasi resmi

Catat di sini setiap kali dokumentasi resmi berbeda dari PRD (nama API, parameter, batas, perilaku). Format: apa kata PRD, apa kata dokumentasi (dengan tautan dan versi), dan apa yang dilakukan.

- **2026-11-21 (Spike S1) — Perilaku nyata GitHub REST API (`api.github.com`, `2022-11-28`) & `octokit@5.0.5` vs `spec-storage-sync.md` §6.1, §6.11 (`FR-SYNC-03`, `FR-SYNC-08`):**
  1. **Non-fast-forward `PATCH /git/refs`:** Spec §6.11 langkah 7 menyebut penolakan `422 atau 409`. Pengujian langsung (`B4`) memastikan GitHub mengembalikan **`HTTP 422`** dengan pesan `"Update is not a fast forward"` (tautan dokumentasi di body respons: `https://docs.github.com/rest/git/refs#update-a-reference`), sedangkan **`409 Conflict`** muncul pada repo kosong / konflik Contents API.
  2. **Menghapus path yang absen lewat `POST /git/trees` (`sha: null`):** Dokumentasi resmi (`https://docs.github.com/rest/git/trees#create-a-tree`, serta JSDoc `@octokit/plugin-rest-endpoint-methods@17.0.0`) menyatakan *"Returns an error if you try to delete a file that does not exist."* Pengujian langsung (`B3`) mengonfirmasi GitHub menolak seluruh request tree dengan **`HTTP 422`** (`"message": "GitRPC::BadObjectState"`). Planner M6 wajib memfilter `deletes` terhadap snapshot tree remote (`Prasyarat M6 #2`).
  3. **`If-None-Match` (`304`) & cache browser (`FR-SYNC-08`):** Karena GitHub mengirim `cache-control: private, max-age=60, s-maxage=60`, pemanggilan polling di browser wajib memakai `{ cache: 'no-store' }` agar request dengan `If-None-Match` tetap memvalidasi ke server, menerima `304`, dan **tidak** mengurangi `x-ratelimit-remaining`.
  4. **Unduh blob biner `Accept: application/vnd.github.raw+json` (`https://docs.github.com/rest/git/blobs#get-a-blob`):** Terbukti didukung lewat CORS browser (`200`, `content-type: application/octet-stream`), mendukung blob hingga 100 MB menurut docs (teruji hingga 10 MB di S1), serta lebih cepat dan bebas overhead dekode base64 dibanding default JSON.
  5. **`octokit@5.0.5` default plugins (`node_modules/octokit/README.md`):** Berlisensi `MIT`, namun secara bawaan mengaktifkan `@octokit/plugin-throttling@11.0.3` dan `@octokit/plugin-retry@8.0.3` yang melakukan retry otomatis pada rate limit/error. Jika dipakai di browser, wajib disetel `{ throttle: { enabled: false }, retry: { enabled: false } }`. **Tindakan:** Didokumentasikan di [`docs/spikes/s1-github.md`](file:///home/k/project/Knovites/docs/spikes/s1-github.md) dan ADR [`0004-github-client.md`](file:///home/k/project/Knovites/docs/decisions/0004-github-client.md); `spec-storage-sync.md` belum diubah menunggu persetujuan pemilik.

- **2026-11-19 (T2.1) — `dexie@4.4.7` & `fake-indexeddb@6.2.8` indeks IndexedDB dan skema §5.9:** Di `data-format.md` §5.9, `nodes` awalnya hanya mencantumkan `id, path, parentId, meta, baseBlobSha, dirty, corrupt`. Spesifikasi W3C IndexedDB (serta `fake-indexeddb@6.2.8`) tidak mengizinkan tipe `boolean` atau `null` sebagai key indeks, sehingga kolom `dirty`, `corrupt`, dan `deletedAt` (nullable) di `nodes`/`canvases`/`assets` tidak dijadikan indeks Dexie (difilter aman di layer repository). Selain itu, §5.9 diperbarui untuk menyimpan `extraFiles`, `hasCanvas`, `rawNodeJson`/`rawJson`, `corruptErrors`, `newerSchemaVersion`, dan `deletedAt` agar file tak dikenal/corrupt tidak pernah ditimpa dan soft-delete Undo 10 detik tahan reload/crash. **Tindakan:** Memperbarui `docs/data-format.md` §5.9 dan mencatat ADR [0001-fake-indexeddb.md](file:///home/k/project/Knovites/docs/decisions/0001-fake-indexeddb.md).
- **2026-11-19 (T2.2) — `zustand@5.1.0`, `immer@11.2.10`, & `ulid@3.0.2`:** Di Zustand v5 + TypeScript strict, middleware `immer` mensyaratkan bentuk curried `createStore<T>()(immer(...))`, `castDraft(...)` dari `immer@11` dipakai untuk mengassign `TreeState`, dan hook React memakai `useStore(store, selector)` dari `zustand`. Pada `ulid@3.0.2`, `monotonicFactory()` menjamin ULID terurut monoton walau dipanggil berkali-kali dalam milidetik yang sama. **Tindakan:** Mengenkapsulasi clock & `monotonicFactory` di `src/app/clock-id.ts` dan store di `src/app/store.ts`.
- **2026-11-19 (T2.3) — Web Locks (`{ steal: true }`) & notifikasi `BroadcastChannel` (`spec-storage-sync.md` §6.10 FR-LOC-05):** Spesifikasi W3C Web Locks `navigator.locks.request(name, { steal: true })` memutus lock lama di `LockManager`, namun tidak otomatis memicu event atau error pada callback Promise pemegang lock lama yang masih menunggu (atau di beberapa implementasi dapat me-reject promise `locks.request(...)` pemegang lama dengan `AbortError`). Selain itu, pada browser/lingkungan yang tidak menyediakan `navigator.locks`, aplikasi berjalan dalam mode sesi tunggal (`writer`) tanpa proteksi multi-tab dan menampilkan penanda status di UI (`locks-unsupported-banner`). **Tindakan:** Menggabungkan Web Locks (`ifAvailable: true` / `{ steal: true }`) dengan `BroadcastChannel`, menangkap penolakan `AbortError` saat lock di-steal agar bebas unhandled rejection serta langsung menurunkan tab lama ke `readonly`, dan menandai mode tanpa lock (`!isLockSupported`) di UI.
- **2026-11-19 (Spike S3) — Konvensi sudut `d3-shape` `linkRadial()` & kebutuhan `d3-selection@3.0.1`:** Pada `d3-shape@3.2.1` (`@types/d3-shape`), `linkRadial()` menggunakan sudut dalam radian dengan `0` di sumbu `-y` (jam 12, searah jarum jam), sehingga koordinat polar `(theta, r)` dipetakan sebagai `x = r * sin(theta)`, `y = -r * cos(theta)` (bukan `cos/sin` standar matematika). Selain itu `d3-zoom@3.0.1` mewajibkan `Selection` dari `d3-selection@3.0.1` saat mengikat `<svg>` dan memanggil `.transform(...)`. **Tindakan:** Menyeragamkan konvensi sudut jam 12 di seluruh layout radial dan mencatat ADR [0002-d3-map-packages-and-selection.md](file:///home/k/project/Knovites/docs/decisions/0002-d3-map-packages-and-selection.md).
- **2026-11-19 (Spike S2) — API `@xyflow/react@13.0.2`, `@tiptap/*@3.34.0`, `@tiptap/static-renderer`, dan celah `textAlign` di `data-format.md` §5.4:**
  1. Pada `@xyflow/react@13.0.2`, callback `onNodesChange` menerima objek `NodeChangeset` dengan method `changes.applyTo(nodes)` (bukan array perubahan mentah seperti di React Flow v12). Node memakai properti `dragHandle` untuk gagang drag serta kelas `nodrag` dan `nowheel` pada isi editor.
  2. Pada TipTap v3 (`3.34.0`), `@tiptap/starter-kit` sudah menyertakan `Link`, `Underline`, dan `UndoRedo` (pengganti `History` di v2), sehingga `StarterKit.configure({ link: false, underline: false })` dipakai agar tidak memicu peringatan duplikat saat mendaftarkan `Underline` dan `Link` yang dikustomisasi; `@tiptap/extension-text-style` v3 sudah mengekspor `FontSize` MIT di `@tiptap/extension-text-style/font-size`.
  3. `@tiptap/static-renderer@3.34.0` berlisensi **MIT** dan sub-paket `@tiptap/static-renderer/pm/react` (`renderToReactElement`) mengembalikan elemen React via `React.createElement` tanpa string HTML atau `dangerouslySetInnerHTML`.
  4. **Celah skema `textAlign`:** `spec-canvas.md` §6.5 (`FR-TXT-01`) meminta alignment (`TextAlign`), namun whitelist `data-format.md` §5.4 (dan `src/domain/schema/tiptap.ts` T1.1) saat ini belum mencantumkan atribut `textAlign` pada `paragraph`/`heading`. Perlu diputuskan sebelum M4 apakah `data-format.md` §5.4 (dan `schema`) diperbarui untuk mengizinkan `textAlign` atau `TextAlign` dikeluarkan dari P0. **Tindakan:** Catat di `docs/spikes/s2-tiptap-reactflow.md` dan ADR [0003-xyflow-and-tiptap-packages.md](file:///home/k/project/Knovites/docs/decisions/0003-xyflow-and-tiptap-packages.md).
- **2026-11-19 (T2.2 / M2 Review) — Kebijakan kegagalan tulis IndexedDB (`storageError`), bentrok path Undo, induk dipindah/dihapus saat Undo, dan `getEffectiveDeletes`:**
  1. Saat penulisan ke IndexedDB gagal, perubahan yang memicu kegagalan tetap dipertahankan di memori (`hasUnsavedChanges: true`, `storageError` aktif) dan seluruh mutasi berikutnya diblokir (`reason: 'storage_error'`) hingga pengguna menekan tombol Retry dan penyimpanan berhasil — sehingga `Changeset` baru tidak pernah dihitung dari state memori yang menyimpang dari IndexedDB.
  2. Selama jendela Undo 10 detik, mutasi non-hapus (seperti membuat node baru) diizinkan tanpa mematikan jendela Undo. Bila node baru dibuat pada `path` yang sama lalu pengguna menekan Undo, `restoreSoftDeletedSubtree` memberi slug unik baru (`resolveUniqueSlug`, mis. `pwn-2`) dan memperbarui path subtree yang dipulihkan (`dirty: 1`) agar tidak pernah ada dua node aktif di satu `path` dan tidak ada data yang hilang.
  3. Bila induk node yang di-soft-delete **masih ada menurut ID** (meski path induk berubah karena dipindah/rename) lalu pengguna menekan Undo, `restoreSoftDeletedSubtree` memulihkan subtree **di bawah induk tersebut pada path barunya**; node hanya dipromosikan ke **root (`parentId: null`)** dengan slug unik bila induknya memang sudah tidak ada. Fungsi mengembalikan `RestoreSoftDeleteResult` agar UI (`AppShell`) dapat menampilkan toast lokasi pemulihan, dan toast Undo lama langsung ditutup ketika penghapusan berikutnya memfinalisasinya.
  4. Kolom `basePath` pada `nodes`, `canvases`, dan `assets` menyimpan path ter-sync terakhir (`baseBlobSha` non-null) dan tetap dipertahankan saat pindah atau Undo yang mengubah path, sementara path remote lama dicatat ke `pendingDeletes`. `finalizeSoftDeletes` mencatat seluruh path lama ke `pendingDeletes`; `getEffectiveDeletes` di layer `storage/` menghitung `pendingDeletes` dikurangi path aktif pada state akhir untuk dipakai sync.

- **2026-11-18 (T1.3) — `fractional-indexing@4.0.0`:** PRD §3 menyebut `fractional-indexing`. Pada `4.0.0`, `generateKeyBetween(a, b)` diam-diam menukar `a` dan `b` jika `a > b` (alih-alih melempar error), dan melempar error jika key memiliki trailing `'0'` pada pecahan (`"a00"`), head di luar `A-Za-z`, atau `a === b`. **Tindakan:** `src/domain/tree/order.ts` memvalidasi batas ketat setelah memanggil `generateKeyBetween` dan menyediakan fallback leksikografis aman tanpa pernah melempar.

- **2026-11-18 (T1.1) — `zod@4.6.7` (Zod v4 API):** PRD §3 menyebut `Zod`. Pada Zod v4 (`4.6.7`), `z.iso.datetime()` menggantikan `z.string().datetime()` (dan otomatis mensyaratkan UTC `Z`), `z.strictObject()` menggantikan `.strict()`, `z.record(key, value)` mewajibkan 2 argumen, dan `ZodError` memakai `.issues` (bukan `.errors`). **Tindakan:** Memakai API Zod v4 sesuai paket terpasang.
- **2026-11-18 (T1.2) — `fast-check@4.10.2` (v4 null-prototype & `fc.string`) & Prettier vs fixture JSON kanonik:** Pada `fast-check` v4, `fc.record()` mengembalikan objek ber-prototipe `null` (`Object.create(null)`) dan `fc.string({ unit })` dipakai untuk generator karakter. Selain itu, Prettier merapatkan array pendek ke satu baris (`["pwn", "stack"]`), berbeda dari format kanonik `JSON.stringify(obj, null, 2)` (§5.5). **Tindakan:** `isPlainObject` dan `canonicalize` menangani objek ber-prototipe `null`, dan `src/testing/fixtures` ditambahkan ke `.prettierignore` agar fixture tetap identik byte demi byte dengan serializer kanonik.

- **2026-11-18 (T0.4) — `react-router@8.5.1` & `@fontsource-variable/inter@5.3.0`:** Pada React Router v7/v8, komponen router DOM (`HashRouter`, `Routes`, `Route`, `NavLink`, `Link`, `useParams`, `useLocation`) diekspor langsung dari paket `react-router` tanpa memerlukan `react-router-dom`. Untuk font UI `Inter` (`spec-ui-nfr.md` §8.1), dipakai `@fontsource-variable/inter` (self-hosted, menggantikan `@fontsource-variable/geist` bawaan inisialisasi `shadcn`).
- **2026-11-18 (T0.3) — Advisory `GHSA-fc5q-39xc-vjpf` (`picomatch <=4.0.7`, tanpa versi patched):** `pnpm audit` sempat melaporkan 1 advisory `high` pada `picomatch@4.0.7` (dependensi transitif **dev-only** pada `@boundaries/elements` / `eslint-plugin-boundaries`, `@typescript-eslint/*`, `eslint-import-resolver-typescript`, `vite`, `@tailwindcss/vite`, `@vitejs/plugin-react`, dan `vitest`) dengan `Patched versions: None` (`4.0.7` sudah versi terbaru). URL advisory: https://github.com/advisories/GHSA-fc5q-39xc-vjpf. `pnpm audit --prod` bersih (0 kerentanan). **Tindakan:** Commit `b9be2a4` (`ci: add GitHub Actions workflow and bundle size budget check [T0.3]`) menambahkan `auditConfig.ignoreGhsas: [GHSA-fc5q-39xc-vjpf]` di `pnpm-workspace.yaml` dan CI menjalankan `pnpm audit --prod` (tanpa pengecualian) serta `pnpm audit`. **Pembaruan 2026-11-19 (S2-review tambahan):** Keluaran `gh api /advisories/GHSA-fc5q-39xc-vjpf` menunjukkan `type: "reviewed"`, `summary: "Withdrawn Advisory: picomatch vulnerable to ReDoS through single-branch repeated extglobs"`, `withdrawn_at: "2026-11-18T15:38:56Z"`, `updated_at: "2026-11-18T15:38:58Z"`, dengan `vulnerabilities` masih mencantumkan `picomatch <= 4.0.7`; sedangkan halaman web advisory menampilkannya sebagai ditarik/`Unreviewed` tanpa daftar paket aktif karena GitHub Advisory DB melepaskan advisory yang telah ditarik dari indeks reviewed/Dependabot/npm audit (`pnpm audit --json` kini melaporkan `0` kerentanan meski tanpa `ignoreGhsas`) sambil mempertahankan arsip metadata historis pada endpoint REST API. **Pembaruan 2026-11-19 (S2c):** Entri `ignoreGhsas: [GHSA-fc5q-39xc-vjpf]` telah **dihapus** dari `pnpm-workspace.yaml`; `pnpm audit --prod` dan `pnpm audit` sama-sama keluar `0` dengan `0` kerentanan.

- **2026-11-17 (T0.1) — Versi TypeScript vs `typescript-eslint`:** PRD §3 menyebut memakai versi stabil terbaru saat inisialisasi. Versi terbaru `typescript` di npm adalah `7.0.2`, namun `typescript-eslint@8.73.0` mensyaratkan `typescript: ">=4.8.4 <6.1.0"`, dan template resmi `create-vite@9.3.4` (`react-ts`) menggunakan `typescript: "~6.0.3"`. **Tindakan:** Mengunci `typescript: "~6.0.3"` agar selaras dengan template Vite dan `typescript-eslint`.
- **2026-11-17 (T0.1) — Tailwind CSS v4 & shadcn/ui (`radix`):** PRD §3 menyebut Tailwind CSS + shadcn/ui (Radix). Dokumentasi resmi Tailwind v4 (`@tailwindcss/vite@4.3.5`) memakai CSS-first config (`@import 'tailwindcss'` dan `@theme inline` di `src/index.css`) tanpa `tailwind.config.js`, dan `shadcn@4.23.0` (`init -t vite -b radix`) memasang paket terpadu `radix-ui@1.8.1`, `tw-animate-css@1.4.0`, `cn@0.5.2`, serta `@fontsource-variable/geist@5.3.0` (nanti di T0.4 akan disetel ke `@fontsource/inter` sesuai `spec-ui-nfr.md` §8.1). Komponen shadcn ditempatkan di `src/ui/` lewat alias di `components.json` agar sesuai struktur `prd.md` §4.1.
- **2026-11-17 (T0.1) — `eslint-plugin-boundaries@7.4.4`:** Pada v7, rule `boundaries/element-types` dan opsi `mode` di `boundaries/elements` telah digantikan oleh `boundaries/dependencies` (berbasis `policies`), `partialMatch: false`, dan `boundaries/files` (untuk file individual seperti `src/main.tsx` dan file tes). **Tindakan:** Menggunakan API v7 sesuai README resmi paket terpasang.
