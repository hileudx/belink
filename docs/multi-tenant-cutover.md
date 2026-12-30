# Panduan multi-tenant satu instance (Opsi A): uji bayangan, cutover, rollback

Satu proses Belink melayani beberapa tenant. Database **tetap per
tenant** (file SQLite, folder `uploads/`, sesi Baileys, dan secret
masing-masing), tenant dikenali dari domain.

Dua cara mengaktifkan:

1. **Dari awal lewat panel (tanpa file tenants manual):** cukup isi
   `BELINK_PANEL_DOMAIN` di `.env`, arahkan domain panel ke port
   Belink, restart, buka panel, buat akun superadmin panel, lalu
   tambah tenant pertama dari panel. Registry dibuat otomatis kosong
   di `<BELINK_DATA_DIR atau ./data>/tenants.json` (izin 600), folder
   data tenant baru dibuat di sampingnya. Ini cara untuk instance
   baru/kosong.
2. **Cutover instance lama (panduan ini):** `BELINK_TENANTS_FILE`
   menunjuk registry yang disiapkan dari folder data + secret
   instance lama, supaya data dan sesi tenant lama terbawa.

Tanpa `BELINK_PANEL_DOMAIN` dan tanpa `BELINK_TENANTS_FILE` Belink
berperilaku persis seperti sebelumnya (satu tenant dari `.env`,
panel tidak ada). Mengisi domain panel di instance satu tenant yang
sudah jalan berarti beralih ke mode multi-tenant: database lama
tidak otomatis jadi tenant — tambah tenant dari panel, lalu impor
file DB lama ke tenant itu dari panel bila datanya mau diteruskan.

Contoh di panduan ini: dua instance lama `belink-irf` dan `belink-rj`
di satu server, digabung jadi satu proses `belink`. Ganti nama
proses, domain, dan path dengan yang sebenarnya di server
(`pm2 list`, `pm2 describe <nama>` untuk folder kerja tiap instance).

## Struktur akhir

```
/var/lib/belink/
  tenants.json          <- registry tenant, izin 600, JANGAN commit
  panel.json            <- akun superadmin panel (hash password +
                           secret cookie panel), izin 600, JANGAN commit;
                           dibuat otomatis saat setup panel pertama
  irf/
    belink.sqlite       <- database tenant irf (dari instance lama)
    uploads/
    wa-baileys-auth/
  rj/
    belink.sqlite
    uploads/
    wa-baileys-auth/
```

`tenants.json` (contoh lengkap: `tenants.example.json`):

```json
{
  "tenants": [
    {
      "slug": "irf",
      "domains": ["domain-irf.example.com"],
      "dataDir": "/var/lib/belink/irf",
      "sessionSecret": "<SESSION_SECRET dari .env instance irf lama>",
      "encryptionKey": "<ENCRYPTION_KEY instance irf lama, bila ada>"
    },
    {
      "slug": "rj",
      "domains": ["domain-rj.example.com"],
      "dataDir": "/var/lib/belink/rj",
      "sessionSecret": "<SESSION_SECRET dari .env instance rj lama>",
      "encryptionKey": "<ENCRYPTION_KEY instance rj lama, bila ada>"
    }
  ]
}
```

Aturan registry:

- `sessionSecret` wajib, minimal 16 karakter, **unik antar tenant**.
  Pakai `SESSION_SECRET` lama tiap instance apa adanya: password
  router tidak perlu dienkripsi ulang. Bila instance lama juga punya
  `ENCRYPTION_KEY` / `BELINK_LEGACY_ROUTER_KEY`, salin ke
  `encryptionKey` / `legacyRouterKey` tenant itu.
- Domain tidak dikenal dijawab **404**, tidak pernah jatuh ke tenant
  lain. Registry rusak = error keras (gagal tertutup).
- `super_admin` tenant adalah per tenant. Di atasnya ada panel
  pengatur keseluruhan di domain khusus (lihat bagian Panel di
  bawah) dengan akun superadmin panel sendiri, terpisah dari akun
  tenant mana pun. Impor/ekspor DB di web tetap per tenant (file
  database tenant itu saja), baik dari menu tenant maupun panel.
- Semua pengguna login ulang sekali setelah cutover (cookie lama
  tidak membawa slug tenant).

`.env` proses baru cukup berisi:

```
PORT=<port bebas, mis. 8080>
# Domain khusus panel: mengisi ini saja sudah mengaktifkan mode
# multi-tenant + panel (registry otomatis). Untuk cutover, registry
# disiapkan manual di lokasi ini:
BELINK_PANEL_DOMAIN=panel.example.com
BELINK_TENANTS_FILE=/var/lib/belink/tenants.json
# Hanya bila di belakang reverse proxy tepercaya yang menimpa header:
TRUST_PROXY=1
COOKIE_SECURE=1
```

`SESSION_SECRET` di `.env` hanya untuk mode satu tenant; di mode
tenant secret diambil dari registry.

Reverse proxy: **semua domain tenant dan domain panel diarahkan ke
port yang sama**, header
`Host` diteruskan apa adanya. Bila proxy meneruskan host internal,
`X-Forwarded-Host` hanya dipercaya bila `TRUST_PROXY=1` — aktifkan
hanya bila proxy menimpa header itu, kalau tidak pengunjung bisa
memalsukannya untuk memilih tenant lain.

## Panel pengatur keseluruhan

Panel untuk mengatur seluruh Belink dan data tenant dari satu tempat:
daftar tenant + ringkasan (pelanggan, online, tagihan belum lunas,
voucher, ukuran DB, status WA), tambah tenant, edit nama/domain
tenant, aktif/nonaktif tenant, kelola pengguna tiap tenant, dan
impor/ekspor database tiap tenant. Tenant nonaktif domainnya dijawab
503 dan background-nya (cron, Baileys, remote) berhenti; datanya
tetap utuh dan tinggal diaktifkan lagi dari panel.

Aturan pintunya:

- Panel hanya hidup di **domain khusus** `BELINK_PANEL_DOMAIN`
  (diarahkan reverse proxy ke port proses yang sama). Domain tenant
  tidak bisa membuka panel, domain panel tidak bisa membuka halaman
  tenant. Domain panel tidak boleh dipakai tenant di registry.
- **Tidak ada akun superadmin panel di `.env`.** Pertama kali panel
  dibuka, halaman panel menampilkan form buat akun superadmin panel
  (setup sekali); sesudah akun dibuat, setup terkunci permanen dan
  panel hanya menerima login akun itu. Karena itu: arahkan domain
  panel, **langsung buka dan setup sendiri**, jangan umumkan domain
  panel sebelum setup selesai — siapa yang pertama membuka panel
  yang belum di-setup bisa mengklaim akunnya.
- Akun panel tersimpan di `panel.json` di folder registry (izin
  600): username, hash password, secret cookie panel. Cookie panel
  beda nama/secret dari cookie tenant. Lupa password panel: hapus
  `panel.json` di server, buka panel, setup ulang (sesi panel lama
  ikut mati). Backup `panel.json` terpisah seperti `tenants.json` —
  backup database sekali jalan tidak membawanya.
- Pengguna tiap tenant dikelola dari panel lewat tombol
  **Pengguna** di kartu tenant: daftar pengguna, tambah pengguna,
  edit nama/username/peran/permission (sama seperti menu Pengguna
  tenant), reset password (sesi pengguna itu dicabut), dan
  nonaktifkan/aktifkan pengguna. Pengguna nonaktif tidak bisa login
  dan sesi berjalannya langsung mati; statusnya juga terlihat di
  menu Pengguna tenant (badge Nonaktif). Super_admin aktif terakhir
  tenant tidak bisa dinonaktifkan/diturunkan dari panel.
- Database tiap tenant dikelola dari panel lewat tombol **Database**
  di kartu tenant: **Ekspor DB Tenant** mengunduh salinan konsisten
  database tenant itu saja (nama file `belink-<slug>-<stamp>.sqlite`,
  isi rahasia seperti ekspor DB tenant), dan **Impor DB ke Tenant
  Ini** mengganti database tenant itu dengan file unggahan.
  Pengamannya sama persis dengan menu Impor/Ekspor DB tenant: ketik
  `IMPOR`, password akun panel (bukan password tenant; salah
  berulang dikunci sementara), validasi format/skema/integritas,
  batas 64 MB, backup otomatis database lama di `backups/` folder
  tenant tujuan, rollback bila gagal dibuka, cron tenant tujuan
  disegarkan tanpa restart, dan peringatan bila password router di
  file impor tidak terdekripsi kunci enkripsi tenant tujuan.
  Database tenant lain tidak tersentuh dan auditnya tercatat di
  `db-audit.log` tenant tujuan sebagai `panel:<username>`. Tenant
  nonaktif tetap bisa diekspor/diimpor dari panel (enak untuk
  memulihkan/memindahkan tenant selagi nonaktif; cron-nya tetap
  berhenti sampai diaktifkan lagi). Sesi panel tidak terpengaruh
  impor; pengguna tenant tujuan mengikuti isi database baru dan
  mungkin harus login ulang. Folder uploads dan sesi Baileys tenant
  tidak ikut terbawa file database.
- Tambah tenant dari panel membuatkan folder data
  (`<folder registry>/<slug>`), secret acak sendiri, database
  terinisialisasi, dan akun `super_admin` tenant pertama dari isian
  panel. Slug dan folder data tenant yang sudah ada tidak diubah
  dari panel. Secret tenant tidak pernah ditampilkan di panel.

## Uji bayangan (sebelum cutover, instance lama tetap hidup)

Tujuannya membuktikan satu proses membaca salinan data kedua tenant
dengan benar, tanpa mengganggu produksi.

1. Salin folder data kedua instance ke struktur tenant bayangan
   (mis. `/var/lib/belink-bayangan/irf` dan `.../rj`). Salin, jangan
   pindah — folder asli tidak disentuh. Database SQLite yang sedang
   dipakai aman disalin dengan `npm run backup` per instance lama,
   atau salin folder saat instance berhenti sebentar.
2. Buat `tenants.json` bayangan menunjuk folder salinan itu, domain
   bayangan (mis. subdomain uji) atau domain asli lewat hosts lokal.
3. **Matikan cron dan WA di salinan bayangan** sebelum start, supaya
   proses bayangan tidak mengisolir pelanggan, menghapus voucher,
   atau mengirim WA nyata selagi instance lama hidup. Di database
   salinan:

   ```sql
   INSERT INTO settings (kunci, nilai) VALUES
     ('cron_wa_queue_enabled','0'), ('cron_sync_jobs_enabled','0'),
     ('cron_sync_koneksi_enabled','0'), ('cron_auto_isolir_enabled','0'),
     ('cron_voucher_expire_enabled','0'), ('wa_enabled','0')
   ON CONFLICT(kunci) DO UPDATE SET nilai='0';
   ```

   **Jangan** menyambungkan Baileys bayangan dengan sesi produksi
   (`wa-baileys-auth` salinan) selagi instance lama hidup: satu sesi
   WhatsApp dipakai dua proses bisa membuat nomor terputus/terbatas.
   Di bayangan WA cukup dimatikan seperti di atas.
4. Start satu proses bayangan di port lain, login kedua domain
   dengan akun lama masing-masing, lalu bandingkan dengan instance
   lama: angka dashboard (Aktif/Isolir/Online/Off), jumlah
   pelanggan/tagihan/router, satu foto rumah terbuka, ekspor DB tiap
   tenant hanya berisi data tenant itu, domain asing 404.
5. Matikan proses bayangan. Folder asli kedua instance tidak berubah
   selama uji ini.

Jalur ini juga dibuktikan otomatis dengan data dummy di
`scripts/test-tenant-bayangan.mjs` (masuk `npm test`): dua instance
lama dummy disalin ke struktur tenant, satu proses melayani keduanya,
hitungan sama persis, lalu rollback legacy utuh.

## Cutover

Pilih jam sepi; selama langkah 2–5 kedua tenant tidak bisa membuka
Belink (pelanggan PPPoE/hotspot tidak terpengaruh, yang berhenti
hanya aplikasi billing-nya).

1. Persiapan: kode versi multi-tenant sudah ter-deploy dan ter-build
   di folder proses baru, `tenants.json` final siap (izin 600),
   reverse proxy kedua domain siap diarahkan ke port baru, backup
   terakhir kedua database tersimpan di luar server.
2. Stop kedua instance lama:

   ```bash
   pm2 stop belink-irf belink-rj
   ```

3. Salin folder data final tiap instance ke struktur tenant
   (`belink.sqlite` + `belink.sqlite-wal`/`-shm` bila ada,
   `uploads/`, `wa-baileys-auth/`). Folder lama **jangan dihapus** —
   itu bahan rollback.
4. Start satu proses baru:

   ```bash
   pm2 start ecosystem.config.cjs   # nama proses: belink
   pm2 save
   pm2 logs belink --lines 50
   ```

   Satu proses saja, jangan cluster (rate-limit login dan lock
   remote modem in-memory per proses).
5. Arahkan reverse proxy kedua domain ke port proses baru.
6. Verifikasi per tenant, jangan lompat:
   - Login di domain tenant itu (login ulang sekali memang wajar),
     dashboard angka sama seperti sebelum stop.
   - Menu Cron: jadwal berikutnya terisi; tunggu satu siklus
     Sinkron Koneksi dan pastikan status Online/Off bergerak.
   - WhatsApp: status Terhubung **tanpa scan QR ulang** (sesi ikut
     tersalin), lalu kirim tes ke nomor sendiri.
   - Remote satu pelanggan tiap tenant sampai halaman modem terbuka,
     lalu Selesai Remote.
   - Cetak ulang satu batch voucher lama.
   - `npm run backup -- /path/backup` menghasilkan satu folder
     berisi `irf.sqlite` + `rj.sqlite` + `manifest.json`.
7. Pantau `pm2 logs belink` beberapa jam pertama. Instance lama dan
   folder datanya disimpan utuh sampai dinyatakan aman — baru
   sesudah itu `pm2 delete belink-irf belink-rj` dan folder lama
   diarsipkan.

Catatan: satu proses berarti satu titik gagal untuk kedua tenant —
crash/restart/deploy buruk memengaruhi keduanya. Itu harga dari
deploy sekali jalan; backup sekali jalan menutup sisi datanya.

## Rollback

Rollback paling aman adalah sebelum ada tulisan baru di proses
tenant. Bila sudah ada tulisan (pembayaran, pelanggan baru, antrean
WA terkirim), folder tenant adalah data terbaru: salin balik folder
tenant ke folder data instance lama **sebelum** instance lama
dijalankan, kalau tidak tulisan sesudah cutover hilang. Sesi
Baileys juga disalin balik dengan cara yang sama.

1. Stop proses baru: `pm2 stop belink`.
2. Bila perlu, salin balik folder tiap tenant ke folder data
   instance lamanya (timpa `belink.sqlite`, `uploads/`,
   `wa-baileys-auth/`).
3. Arahkan reverse proxy tiap domain kembali ke port instance
   lamanya.
4. Start instance lama: `pm2 start belink-irf belink-rj`, verifikasi
   login + dashboard kedua domain.

Mode satu tenant tidak berubah oleh semua ini: instance lama tetap
jalan dari `.env`-nya sendiri tanpa `BELINK_TENANTS_FILE`.

## Tambah tenant baru

Cara termudah dari panel: **Tambah Tenant** — isi nama, slug, domain,
dan username/password admin tenant; folder data, secret, database,
dan akun `super_admin` tenant pertama dibuatkan, tanpa restart.
Tinggal arahkan domain tenant baru ke port proses yang sama, lalu
login di domain tenant itu.

Cara manual tetap bisa: buat folder data tenant baru, buat
`sessionSecret` acak sendiri (32+ karakter), tambah satu entri di
`tenants.json`, arahkan domainnya, restart sekali
(`pm2 restart belink --update-env`). User pertama tenant baru cara
manual dibuat sebelum tenant dimasukkan ke registry: jalankan Belink
sekali mode satu tenant menunjuk folder tenant baru
(`BELINK_DATA_DIR=<folder tenant baru>` + `ADMIN_PASSWORD=...`),
login, lalu matikan dan hapus `ADMIN_PASSWORD`. Jangan menaruh
`ADMIN_PASSWORD` di `.env` proses multi-tenant.

## Masalah umum

- **404 di semua halaman**: domain belum ada di `tenants.json`, atau
  reverse proxy tidak meneruskan `Host`/`X-Forwarded-Host` asli.
- **Login selalu ditolak setelah cutover**: `sessionSecret` tenant
  tidak sama dengan `SESSION_SECRET` instance lamanya, atau pengguna
  membuka domain tenant sebelah.
- **Password MikroTik gagal dekripsi / peringatan saat impor DB**:
  `encryptionKey` tenant tidak sama dengan kunci instance lamanya.
  Perbaiki registry, restart; jangan ganti kunci sembarangan.
- **WhatsApp minta QR lagi**: folder `wa-baileys-auth` tenant itu
  tidak ikut tersalin, atau sesi dipakai proses lain. Salin folder
  dari instance lama selagi proses baru berhenti, atau scan QR
  sekali di menu WA tenant itu.
- **`EADDRINUSE`**: port proses baru masih dipakai instance lama
  yang belum berhenti, atau port pilihan bentrok proses lain.
- **Panel 404 / tidak bisa dibuka**: `BELINK_PANEL_DOMAIN` belum
  diisi (panel domain kosong + tanpa `BELINK_TENANTS_FILE` = satu
  tenant legacy, panel memang tidak ada), domain panel belum
  diarahkan ke port proses Belink, atau panel dibuka dari domain
  tenant (memang ditolak). Cukup isi domain panel dan restart:
  registry dibuat otomatis, tidak perlu membuat file tenants manual.
  Bila `BELINK_TENANTS_FILE` terisi, pastikan menunjuk **file**
  `tenants.json`, bukan folder.
- **Lupa password panel**: hapus `panel.json` di folder registry di
  server, buka panel, setup akun superadmin panel ulang.
- **Cron tidak jalan**: cek `pm2 logs belink`, pastikan hanya satu
  proses `belink`, dan job di menu Cron tenant itu aktif (salinan
  bayangan memang dimatikan cron-nya — folder bayangan jangan
  dipakai sebagai folder final).
