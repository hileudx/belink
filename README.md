# Belink

Aplikasi billing ISP: pelanggan PPPoE, paket, router MikroTik,
tagihan/pembayaran, WhatsApp (Baileys langsung), OLT, topologi, dan voucher
hotspot. Dibangun dengan
[TanStack Start](https://tanstack.com/start) (Vite + TanStack Router
+ Nitro).

## Stack

- TanStack Start 1.170.3, TanStack Router 1.172.1, Vite 8.4.6,
  Nitro 3.0.26122300, React 19.3.1 (versi dipin persis)
- TypeScript strict, Tailwind CSS 4, shadcn/ui (Radix), Lucide
- Database: SQLite (default), Turso/libSQL, atau Postgres
- sharp untuk kwitansi dan foto rumah

## Syarat

- Node.js **>= 22.12**
- Satu instance per database/router (jangan cluster): rate-limit
  login dan lock remote modem masih in-memory per proses; cron,
  antrean WA, dan outbox sinkron MikroTik memakai lease DB.

## Jalankan (produksi)

```bash
npm ci
cp .env.example .env   # isi SESSION_SECRET dan kawan-kawan
npm test
npm run build
npm run start          # node scripts/start.mjs, baca .env otomatis
```

Dengan PM2:

```bash
npm install -g pm2
npm ci && npm test && npm run build
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup            # jalankan perintah sudo yang ditampilkan
pm2 status
```

Update:

```bash
git pull
npm ci
npm test
npm run build
pm2 restart belink --update-env
```

Port sepenuhnya diatur dari `.env` (`PORT=...`, mis. `PORT=8080`);
`ecosystem.config.cjs` tidak mengunci port. Bila `PORT` kosong/
tidak ada di `.env`, default `3000`. Setelah mengganti port,
restart dengan `pm2 restart belink --update-env` lalu `pm2 save`.
Bila muncul `EADDRINUSE`, port pilihan masih dipakai proses lain.

## Konfigurasi

Lihat `.env.example`. Yang wajib: `SESSION_SECRET` (32+ karakter
acak). Sangat disarankan `ENCRYPTION_KEY` terpisah untuk password
router. `ADMIN_PASSWORD` hanya untuk seed super-admin pertama
(tabel users kosong), hapus setelah login pertama.
`TRUST_PROXY=1` hanya di belakang Cloudflare Tunnel/reverse proxy
tepercaya yang menimpa header IP. Jangan commit `.env`.

Backup database sekali jalan (mode multi-tenant: semua tenant
sekaligus, satu folder bertanggal berisi `<slug>.sqlite` per tenant):

```bash
npm run backup -- /path/ke/folder-backup
```

Salinan konsisten walau aplikasi jalan (VACUUM INTO + integrity
check). `tenants.json`/`panel.json`/`.env`, folder uploads, dan sesi
Baileys tidak ikut — backup secret-nya terpisah dan aman.

Multi-tenant satu instance (database tetap per tenant, tenant dari
domain) aktif cukup dengan mengisi domain panel `BELINK_PANEL_DOMAIN`:
registry tenant dibuat otomatis kosong di folder data, panel
pengatur keseluruhan (daftar/ringkasan/tambah/edit/nonaktif tenant +
kelola pengguna tiap tenant + impor/ekspor database tiap tenant)
langsung bisa dibuka di domain itu, akun superadmin panel dibuat
sekali dari halaman panel saat pertama dibuka (tidak ada di `.env`),
dan tenant pertama ditambah dari panel. `BELINK_TENANTS_FILE` hanya
opsional untuk menunjuk lokasi registry lain (cutover instance lama).
Tanpa domain panel dan tanpa `BELINK_TENANTS_FILE`, perilaku satu
tenant seperti biasa dan panel tidak ada. Uji
bayangan, cutover dari dua instance lama, panel, dan rollback:
lihat [docs/multi-tenant-cutover.md](docs/multi-tenant-cutover.md).

## Pengembangan

```bash
npm run dev            # vite dev, port 3101
npm run typecheck      # tsc --noEmit (strict)
npm run lint           # eslint
npm test               # 8 suite + checker endpoint/capability
npm run check:endpoints
```

Tidak ada CI/GitHub Actions; pemeriksaan dijalankan lokal.

## Deploy baru (rename total Belink)

Semua identifier memakai nama Belink: cookie sesi
`belink_session`, env `BELINK_DATA_DIR` / `BELINK_FORCE_SQLITE` /
`BELINK_LEGACY_ROUTER_KEY`, file SQLite `belink.sqlite`, proses
PM2 `belink`, rule NAT MikroTik `BELINK-REMOTE`. Konsekuensi
deploy baru: semua pengguna login ulang, `.env` harus memakai
nama env baru, dan database lama dipakai lagi dengan me-rename
file SQLite-nya menjadi `belink.sqlite` (folder `uploads` tetap
di `BELINK_DATA_DIR` yang sama). Rule NAT nama lama di MikroTik
tetap dikenali hanya untuk dihapus/dimatikan.

## Catatan operasional

- Dashboard hanya ringkasan pelanggan.
- Password PPPoE pelanggan baru sama dengan username, format
  `YYYYMMDDHHMMSS`.
- Remote modem direct: tombol Remote membuka
  `http://<IP/hostname MikroTik terdaftar>:<remote_port>/`
  (default 18080), tanpa proxy. NAT mati saat Selesai Remote,
  kedaluwarsa, startup, dan shutdown.
- Foto rumah dan kwitansi disimpan lokal di
  `<BELINK_DATA_DIR>/uploads`, hanya bisa diakses setelah login.
- Zona waktu bisnis Asia/Jakarta, tidak tergantung jam server.
