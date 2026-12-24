# Knovites

**Knovites (Knowledge Visual Notes)** adalah catatan pengetahuan berbentuk peta. Setiap topik adalah satu node di pohon, dan setiap node punya kanvas bebas untuk teks, kode, dan gambar. Semua catatan disimpan sebagai file biasa di repo GitHub milikmu sendiri. Tidak ada server Knovites dan tidak ada pelacakan.

**Buka aplikasinya: <https://kamalll7.github.io/Knovites-Knowledge-Visual-Notes/>**

![Peta catatan demo](docs/images/map.png)

![Halaman sebuah node dengan teks, kode, dan link](docs/images/page.png)

## Mulai

Mau lihat-lihat dulu? Pilih **Try locally**: aplikasi memuat catatan contoh ke browsermu, tanpa akun apa pun.

Untuk menyimpan catatan sungguhan:

1. Buat repo GitHub baru, sebaiknya **privat**. Boleh kosong.
2. Buat token untuk repo itu (langkahnya di bawah).
3. Di Knovites pilih **Connect GitHub**, lalu isi nama repo (`pemilik/nama`) dan token.

Setelah itu perubahan dikirim otomatis sebagai commit. `Ctrl/Cmd+S` mengirim saat itu juga, dan `?` menampilkan semua pintasan keyboard. Knovites dibuat untuk browser desktop.

### Membuat token

1. Buka [halaman token baru di GitHub](https://github.com/settings/personal-access-tokens/new) (jenis _fine-grained_), lalu isi nama dan tanggal kedaluwarsa.
2. Di **Repository access** pilih **Only select repositories**, lalu pilih hanya repo catatanmu.
3. Di **Permissions** setel **Contents** ke **Read and write**. Izin lain tidak diperlukan.

### Keamanan token

- Token disimpan di browser ini (IndexedDB) dan hanya dikirim ke `api.github.com`. Siapa pun yang bisa memakai profil browsermu bisa memakai token itu, jadi **jangan menyambungkan GitHub di komputer bersama**.
- Beri token akses ke satu repo saja dan batas waktu. Kalau bocor, yang terdampak hanya repo itu.
- **Disconnect** di Settings menghapus token dari browser. Untuk mematikannya sepenuhnya, cabut juga token itu di GitHub.

### Cadangan

Riwayat lengkap ada di repo GitHub-mu. **Settings > Export zip** membuat salinan dengan struktur file yang sama. Tanpa koneksi GitHub, catatan hanya ada di browser dan bisa hilang bila data browser dihapus.

## Hosting sendiri

Hasil build adalah situs statis yang berjalan di domain maupun subfolder.

**GitHub Pages**

1. Fork repo ini.
2. Di **Settings > Pages > Build and deployment**, pilih **GitHub Actions** sebagai **Source**.
3. Di **Actions > Deploy**, tekan **Run workflow**. Situs terbit setelah semua pemeriksaan lolos.

**Cloudflare Pages**

Sambungkan fork-mu dengan build command `pnpm build`, output directory `dist`, serta variabel `NODE_VERSION=24` dan `PNPM_VERSION=12.21.0`.

> **Perhatian untuk GitHub Pages:** semua situs Pages di satu akun (`nama.github.io/...`) berbagi penyimpanan browser yang sama, jadi secara teknis situs lain di akun itu bisa membaca token Knovites. Jangan menaruh situs yang memuat kode tak tepercaya di akun yang sama, atau pakai domain sendiri.

## Pengembangan

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Butuh Node.js 24 dan pnpm 12. Cara berkontribusi dan daftar perintah ada di [CONTRIBUTING.md](./CONTRIBUTING.md), spesifikasi di [docs/README.md](./docs/README.md), aturan untuk coding agent di [AGENTS.md](./AGENTS.md).

## Lisensi

[MIT](./LICENSE). Lisensi library dan font yang ikut dalam aplikasi ada di `licenses.md` dan `font-licenses.txt` pada hasil build.
