// Tes isolasi menyeluruh multi-tenant Opsi A: dua tenant ber-ID sama
// (user/router/paket/pelanggan/tagihan/voucher id 1 di kedua DB) dengan
// penanda berbeda, server hasil build dijalankan mode tenant, lalu
// semua halaman + API GET disapu dari kedua domain, mutasi per sumber
// daya dilakukan di tenant A dan dibuktikan tidak menyentuh tenant B,
// termasuk background (cron/antrean WA), upload/aset, remote, dan
// ekspor/impor DB. Setiap respons juga diperiksa tidak memuat penanda
// tenant sebelah.
// Jalankan: node scripts/test-tenant-menyeluruh.mjs
// (build dijalankan dulu; BELINK_TEST_SKIP_BUILD=1 untuk memakai
// .output yang ada saat iterasi lokal.)
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
if (!process.env.BELINK_TEST_SKIP_BUILD) {
  const build = spawnSync('npm', ['run', 'build'], { cwd: repo, stdio: 'inherit' });
  assert.equal(build.status, 0, 'build harus lulus sebelum tes menyeluruh');
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-tenant-penuh-'));
const tenants = [
  { slug: 'irf', host: 'irf.example.com', marker: 'PENANDA-IRF-7f3a', password: 'password-irf-dummy' },
  { slug: 'rj', host: 'rj.example.com', marker: 'PENANDA-RJ-9b1c', password: 'password-rj-dummy' },
];
for (const t of tenants) t.dataDir = path.join(tmp, t.slug);
const registry = path.join(tmp, 'tenants.json');
fs.writeFileSync(registry, JSON.stringify({
  tenants: tenants.map((t) => ({
    slug: t.slug, domains: [t.host], dataDir: t.dataDir,
    sessionSecret: `secret-${t.slug}-dummy-0123456789`,
  })),
}));

process.env.BELINK_TENANTS_FILE = registry;
process.env.BELINK_FORCE_SQLITE = '1';
delete process.env.TURSO_DATABASE_URL;
delete process.env.DATABASE_URL;
delete process.env.SUPABASE_DB_URL;
delete process.env.ADMIN_PASSWORD;

// Seed kedua DB dengan ID yang sama persis, isi berbeda penanda.
const tenantMod = await import(pathToFileURL(path.join(repo, 'src/lib/server/tenant.ts')).href);
const db = await import(pathToFileURL(path.join(repo, 'src/lib/server/db.ts')).href);
const auth = await import(pathToFileURL(path.join(repo, 'src/lib/server/auth.ts')).href);
for (const t of tenants) {
  const scope = tenantMod.resolveTenantByHost(t.host);
  await tenantMod.runWithTenant(scope, async () => {
    await db.ensureDb();
    const m = t.marker;
    await db.queryExec(
      'INSERT INTO users (id,username,password,name,role) VALUES (1,?,?,?,?)',
      ['admin', await bcrypt.hash(t.password, 10), `Admin ${m}`, 'super_admin'],
    );
    await db.queryExec(
      'INSERT INTO routers (id,lokasi_site,ip_address,api_username,api_password,api_port,remote_port) VALUES (1,?,?,?,?,?,18080)',
      [`Router ${m}`, '127.0.0.1', 'api', auth.encryptPassword(`router-${m}`), 9],
    );
    await db.queryExec("INSERT INTO packages (id,nama_paket,harga,profile_mikrotik,tipe,durasi) VALUES (1,?,10000,'default','pppoe','')", [`Paket ${m}`]);
    await db.queryExec("INSERT INTO packages (id,nama_paket,harga,profile_mikrotik,tipe,durasi) VALUES (2,?,5000,'hotspot','hotspot','1d')", [`Hotspot ${m}`]);
    await db.queryExec(
      "INSERT INTO customers (id,nama_pelanggan,alamat,whatsapp,pppoe_username,router_id,package_id,status,status_koneksi,ip,foto_rumah) VALUES (1,?,?,'6281200000001',?,1,1,'aktif','online','10.0.0.2','/assets/img/foto-sama.webp')",
      [`Pelanggan ${m}`, `Alamat ${m}`, `user-${t.slug}`],
    );
    await db.queryExec(
      "INSERT INTO invoices (id,nomor_tagihan,customer_id,periode_bulan,total_tagihan,tanggal_dibuat,batas_bayar,status) VALUES (1,?,1,'2026-12',10000,'2026-12-01','2099-12-11','unpaid')",
      [`INV-${m}`],
    );
    await db.queryExec("INSERT INTO odp (id,nama_odp,koordinat) VALUES (1,?,'-6.9,106.9')", [`ODP ${m}`]);
    await db.queryExec("INSERT INTO olts (id,nama_olt,lokasi,url_remote) VALUES (1,?,?,'')", [`OLT ${m}`, `Lokasi ${m}`]);
    await db.queryExec(
      "INSERT INTO hotspot_vouchers (id,router_id,package_id,batch_id,username,password,profile,nama_paket,harga,durasi,status,sync_status,created_by) VALUES (1,1,2,?,?,?,'hotspot',?,5000,'1d','aktif','synced',1)",
      [`batch-${m}`, `VCH-${m}`, `VCH-${m}`, `Hotspot ${m}`],
    );
    await db.queryExec(
      "INSERT INTO hotspot_vouchers (id,router_id,package_id,batch_id,username,password,profile,nama_paket,harga,durasi,status,sync_status,created_by) VALUES (2,1,2,?,?,?,'hotspot',?,5000,'1d','aktif','synced',1)",
      [`batch-${m}`, `VCH2-${m}`, `VCH2-${m}`, `Hotspot ${m}`],
    );
    await db.queryExec(
      "INSERT INTO wa_logs (id,customer_id,tipe,target,pesan,status) VALUES (1,1,'tes','6281200000001',?,'gagal')",
      [`Log ${m}`],
    );
    await db.queryExec(
      "INSERT INTO wa_queue (id,customer_id,invoice_id,tipe,target,pesan,dedup_key,status,scheduled_at) VALUES (1,1,1,'tagihan','6281200000001',?,?,'pending','2020-01-01 00:00:00')",
      [`Antre ${m}`, `dedup-${m}`],
    );
    await db.queryExec(
      "INSERT INTO sync_jobs (id,kind,payload,dedup_key,customer_id,router_id,status,next_attempt_at) VALUES (1,'pppoe_ensure',?,?,1,1,'pending','2020-01-01 00:00:00')",
      [JSON.stringify({ customer_id: 1, penanda: m }), `sync-${m}`],
    );
    await db.saveSetting('app_name', `Belink ${m}`);
    await db.saveSetting('wa_enabled', '1');
    await db.saveSetting('wa_tpl_tagihan', `Template ${m}`);
    fs.mkdirSync(path.join(t.dataDir, 'uploads'), { recursive: true });
    fs.writeFileSync(path.join(t.dataDir, 'uploads', 'foto-sama.webp'), `foto ${m}`);
  });
}

const port = 34000 + Math.floor(Math.random() * 2000);
const server = spawn(process.execPath, [path.join(repo, '.output/server/index.mjs')], {
  cwd: repo,
  env: {
    ...process.env,
    HOSTNAME: '127.0.0.1', PORT: String(port),
    BELINK_TENANTS_FILE: registry, BELINK_FORCE_SQLITE: '1',
    BELINK_WA_BAILEYS_MOCK: 'connected', TRUST_PROXY: '1',
    SESSION_SECRET: 'secret-bersama-dummy-tidak-dipakai',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', (d) => { serverLog += d; });
server.stderr.on('data', (d) => { serverLog += d; });

function rawReq({ host, path: urlPath, method = 'GET', cookie = '', body = null, headers = {} }) {
  return new Promise((resolve, reject) => {
    const data = body === null ? null
      : (Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body));
    const req = http.request({
      hostname: '127.0.0.1', port, path: urlPath, method,
      headers: {
        host,
        ...(cookie ? { cookie } : {}),
        ...(method !== 'GET' ? { origin: `http://${host}` } : {}),
        ...(data !== null && !Buffer.isBuffer(data) && typeof body === 'object'
          ? { 'content-type': 'application/json' } : {}),
        ...(data !== null ? { 'content-length': Buffer.byteLength(data) } : {}),
        ...headers,
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode, headers: res.headers,
        buf: Buffer.concat(chunks),
        get text() { return this.buf.toString('utf8'); },
      }));
    });
    req.on('error', reject);
    req.setTimeout(30000, () => req.destroy(new Error(`timeout ${method} ${urlPath}`)));
    if (data !== null) req.write(data);
    req.end();
  });
}

let checks = 0;
async function call(t, urlPath, opts = {}) {
  const res = await rawReq({ host: t.host, path: urlPath, cookie: t.cookie || '', ...opts });
  checks++;
  const other = tenants.find((x) => x !== t);
  assert.ok(!res.buf.includes(other.marker),
    `penanda ${other.slug} bocor ke respons ${t.slug} ${opts.method || 'GET'} ${urlPath} (${res.status})`);
  return res;
}
const json = (res) => JSON.parse(res.text);

try {
  // Tunggu server siap (domain tenant menjawab, bukan koneksi ditolak).
  for (let i = 0; ; i++) {
    try {
      const r = await rawReq({ host: tenants[0].host, path: '/login' });
      if (r.status) break;
    } catch { if (i > 60) throw new Error(`server tidak siap:\n${serverLog}`); }
    await new Promise((r) => setTimeout(r, 500));
  }

  const [irf, rj] = tenants;
  // Domain asing 404; X-Forwarded-Host tepercaya memilih tenant,
  // X-Forwarded-Host asing tetap 404.
  assert.equal((await rawReq({ host: 'asing.example.com', path: '/login' })).status, 404);
  assert.equal((await rawReq({ host: 'internal:3000', path: '/login', headers: { 'x-forwarded-host': irf.host } })).status, 200);
  assert.equal((await rawReq({ host: 'internal:3000', path: '/login', headers: { 'x-forwarded-host': 'asing.example.com' } })).status, 404);

  // Login: password tenant sebelah ditolak, password sendiri diterima.
  for (const t of tenants) {
    const other = tenants.find((x) => x !== t);
    const cross = await call(t, '/api/auth/login', { method: 'POST', body: { username: 'admin', password: other.password } });
    assert.equal(cross.status, 401, `password ${other.slug} harus ditolak di ${t.slug}`);
    const okRes = await call(t, '/api/auth/login', { method: 'POST', body: { username: 'admin', password: t.password } });
    assert.equal(okRes.status, 200, `login ${t.slug}: ${okRes.text}`);
    t.cookie = String(okRes.headers['set-cookie']?.[0] || '').split(';')[0];
    assert.ok(t.cookie.startsWith('belink_session='), `cookie ${t.slug}`);
  }
  // Cookie silang ditolak walau user id/username sama.
  for (const t of tenants) {
    const other = tenants.find((x) => x !== t);
    const res = await rawReq({ host: t.host, path: '/api/me', cookie: other.cookie });
    assert.equal(res.status, 401, `cookie ${other.slug} harus ditolak di ${t.slug}`);
    assert.ok(!res.buf.includes(other.marker));
  }

  // Sapu semua halaman dari kedua domain.
  const pages = ['/', '/login', '/dashboard', '/customers', '/customers/detail?id=1',
    '/customers/import', '/customers/register', '/invoices', '/invoices/mass',
    '/hotspot', '/packages', '/routers', '/olt', '/topologi', '/unmanaged',
    '/users', '/cron', '/database', '/profile', '/wa', '/wa/connect',
    '/wa/logs', '/wa/settings', '/wa/templates', '/reminder'];
  for (const t of tenants) {
    for (const p of pages) {
      const res = await call(t, p);
      assert.ok([200, 302, 307].includes(res.status), `halaman ${p} di ${t.slug}: ${res.status}`);
    }
  }

  // Sapu semua API GET dari kedua domain.
  const getApis = [
    '/api/me', '/api/dashboard', '/api/customers', '/api/customers/detail?id=1',
    '/api/customers/export', '/api/invoices/data', '/api/invoices/export',
    '/api/invoices/massdata', '/api/packages/data', '/api/routers/data',
    '/api/olts/data', '/api/topologi/data', '/api/users/data',
    '/api/hotspot/data', '/api/cron/data', '/api/database/data',
    '/api/profile/data', '/api/register/data', '/api/unmanaged/data',
    '/api/ppp_secrets?router_id=1', '/api/wa/connect/data',
    '/api/wa/logs/data', '/api/wa/settings/data', '/api/wa/templates/data',
    '/api/wa_qr', '/api/system', '/api/public/settings',
    '/api/public-settings', '/assets/img/foto-sama.webp',
    '/assets/img/app-logo.svg',
  ];
  for (const t of tenants) {
    for (const p of getApis) {
      const res = await call(t, p);
      assert.ok(res.status < 500, `GET ${p} di ${t.slug}: ${res.status} ${res.text.slice(0, 200)}`);
    }
    // Penanda sendiri memang terbaca di sumber daya inti.
    for (const p of ['/api/customers', '/api/packages/data', '/api/routers/data',
      '/api/invoices/data', '/api/hotspot/data', '/api/users/data',
      '/api/topologi/data', '/api/olts/data', '/api/wa/logs/data',
      '/assets/img/foto-sama.webp']) {
      const res = await call(t, p);
      assert.ok(res.buf.includes(t.marker), `penanda ${t.slug} harus ada di ${p}`);
    }
  }

  // --- Mutasi di tenant A; tenant B tidak boleh berubah. ---
  const A = irf; const B = rj;
  const post = (t, p, body) => call(t, p, { method: 'POST', body });

  // Rate-limit password lama per (tenant,user): 5 gagal di A mengunci A,
  // B (user id sama) tidak ikut terkunci.
  for (let i = 0; i < 5; i++) {
    const r = await post(A, '/api/profile/password', { old_password: 'salah', new_password: 'baru-dummy-1' });
    assert.equal(r.status, 400);
  }
  assert.equal((await post(A, '/api/profile/password', { old_password: 'salah', new_password: 'baru-dummy-1' })).status, 429);
  assert.equal((await post(B, '/api/profile/password', { old_password: 'salah', new_password: 'baru-dummy-1' })).status, 400,
    'kegagalan password di A tidak boleh mengunci B');

  // Cooldown tes WA per (tenant,user).
  assert.notEqual((await post(A, '/api/wa_settings', { action: 'test', test_target: '6281200000001' })).status, 429);
  assert.equal((await post(A, '/api/wa_settings', { action: 'test', test_target: '6281200000001' })).status, 429);
  assert.notEqual((await post(B, '/api/wa_settings', { action: 'test', test_target: '6281200000001' })).status, 429,
    'cooldown tes WA di A tidak boleh menimpa B');

  // Edit sumber daya id 1 di A.
  assert.equal((await post(A, '/api/packages', { id: 1, nama_paket: `Paket ${A.marker} EDIT`, harga: 11000 })).status, 200);
  assert.equal((await post(A, '/api/routers', { id: 1, lokasi_site: `Router ${A.marker} EDIT`, ip_address: '127.0.0.1', api_username: 'api', api_port: 9 })).status, 200);
  assert.equal((await post(A, '/api/olts', { id: 1, nama_olt: `OLT ${A.marker} EDIT`, lokasi: 'x' })).status, 200);
  assert.equal((await post(A, '/api/topologi', { action: 'edit', id: 1, nama_odp: `ODP ${A.marker} EDIT`, koordinat: '-6.9,106.9' })).status, 200);
  assert.equal((await call(A, '/api/hotspot/1', { method: 'PATCH', body: { status: 'nonaktif' } })).status, 200);
  assert.equal((await post(A, '/api/wa_templates', { wa_tpl_tagihan: `Template ${A.marker} EDIT` })).status, 200);
  assert.equal((await post(A, '/api/wa_settings', { wa_delay_detik: 33 })).status, 200);
  assert.equal((await post(A, '/api/inv_mass_default_due', { day: 17 })).status, 200);
  assert.equal((await post(A, '/api/cron', { cron_wa_queue_interval_min: 9 })).status, 200);
  assert.equal((await post(A, '/api/profile/appname', { name: 'x' })).status, 403);

  // Buat data baru di A.
  assert.equal((await post(A, '/api/users', { username: `baru-${A.slug}`, name: `Baru ${A.marker}`, password: 'baru-dummy-1', role: 'teknisi', current_password: A.password })).status, 200);
  const cust = await post(A, '/api/customers', { name: `Tambahan ${A.marker}`, package_id: 1, phone: '6281200000099' });
  assert.ok(cust.status < 300, `buat pelanggan A: ${cust.status} ${cust.text}`);
  assert.equal((await post(A, '/api/packages', { nama_paket: `Paket Baru ${A.marker}`, harga: 7000 })).status, 200);

  // Bayar tagihan id 1 di A; tagihan B tetap belum lunas.
  const pay = await post(A, '/api/pay_invoice', { invoice_id: 1, metode: 'tunai', kirim_wa: false });
  assert.ok(pay.status < 300, `bayar A: ${pay.status} ${pay.text}`);
  const invB = json(await call(B, '/api/invoices/data'));
  assert.ok(JSON.stringify(invB).includes('unpaid'), 'tagihan B harus tetap unpaid');

  // Background di A: antrean WA, cron manual, retry sync, resend log,
  // kirim tagihan WA, generate massal, generate voucher (router dummy
  // tidak terjangkau -> antre sync di A saja), remote, tes MikroTik.
  await post(A, '/api/wa_queue_process', {});
  await post(A, '/api/cron', { action: 'run', key: 'wa_queue' });
  await post(A, '/api/cron', { action: 'run', key: 'sync_jobs' });
  await post(A, '/api/cron', { action: 'retry_sync', job_id: 1 });
  await post(A, '/api/wa/logs/resend', { id: 1 });
  await post(A, '/api/wa_send_invoice', { invoice_id: 1 });
  await post(A, '/api/wa_send_invoice_bulk', { invoice_ids: [1] });
  await post(A, '/api/inv_mass_generate', { periode: '2027-01', scope: 'aktif' });
  await post(A, '/api/hotspot/generate', { package_id: 2, router_id: 1, jumlah: 2, mode: 'kode' });
  await post(A, '/api/mikrotik_test', { router_id: 1 });
  await post(A, '/api/remote_customer', { customer_id: 1 });
  await post(A, '/api/remote_release', { router_id: 1 });

  // Impor pelanggan CSV di A.
  const csv = `nama,whatsapp,paket\nImpor ${A.marker},6281200000088,Paket ${A.marker} EDIT\n`;
  const impCust = await rawReq({
    host: A.host, path: '/api/customers/import', method: 'POST', cookie: A.cookie,
    body: csv, headers: { 'content-type': 'text/csv' },
  });
  assert.ok(!impCust.buf.includes(B.marker));

  // Hapus di A: voucher id 2 (B tetap punya), lalu periksa B utuh.
  assert.equal((await call(A, '/api/hotspot/2', { method: 'DELETE' })).status, 200);
  // Hapus entitas sekali-pakai di A lewat semua endpoint DELETE.
  const pkgRows = json(await call(A, '/api/packages/data')).rows;
  const pkgBaru = pkgRows.find((r) => String(r.nama_paket).includes('Paket Baru'));
  assert.equal((await call(A, `/api/packages/${pkgBaru.id}`, { method: 'DELETE' })).status, 200);
  const userRows = json(await call(A, '/api/users/data')).rows || json(await call(A, '/api/users/data')).users;
  const userBaru = userRows.find((r) => r.username === `baru-${A.slug}`);
  assert.equal((await call(A, `/api/users/${userBaru.id}`, { method: 'DELETE', body: { current_password: A.password } })).status, 200);
  assert.equal((await post(A, '/api/olts', { nama_olt: `OLT Sekali ${A.marker}` })).status, 200);
  assert.equal((await call(A, '/api/olts/2', { method: 'DELETE' })).status, 200);
  assert.equal((await post(A, '/api/routers', { lokasi_site: `Router Sekali ${A.marker}`, ip_address: '127.0.0.1', api_username: 'api', api_port: 9 })).status, 200);
  assert.equal((await call(A, '/api/routers/2', { method: 'DELETE' })).status, 200);
  const custRows = json(await call(A, '/api/customers')).rows;
  const custBaru = custRows.find((r) => String(r.nama_pelanggan).includes('Tambahan'));
  assert.equal((await call(A, `/api/customers/${custBaru.id}`, { method: 'DELETE' })).status, 200);

  // B masih persis seperti seed: penanda B ada, edit A tidak ada.
  for (const p of ['/api/customers', '/api/packages/data', '/api/routers/data',
    '/api/users/data', '/api/hotspot/data', '/api/wa/templates/data',
    '/api/wa/settings/data', '/api/cron/data', '/api/topologi/data',
    '/api/olts/data']) {
    const res = await call(B, p);
    assert.ok(res.buf.includes(B.marker) || p.includes('settings') || p.includes('cron'),
      `data B harus utuh di ${p}`);
    assert.ok(!res.buf.includes('EDIT'), `edit A bocor ke B di ${p}`);
    assert.ok(!res.buf.includes('Tambahan') && !res.buf.includes('Impor'),
      `data baru A bocor ke B di ${p}`);
  }
  const hotB = await call(B, '/api/hotspot/data');
  assert.ok(hotB.buf.includes(`VCH2-${B.marker}`), 'voucher id 2 B tidak boleh ikut terhapus');
  const setB = json(await call(B, '/api/wa/settings/data'));
  assert.notEqual(Number(setB.delay ?? setB.data?.delay), 33, 'setting WA A tidak boleh mengubah B');

  // Ekspor DB per tenant: isi file hanya penanda tenant itu.
  const exportsByTenant = {};
  for (const t of tenants) {
    const res = await call(t, '/api/database/export');
    assert.equal(res.status, 200, `ekspor ${t.slug}`);
    assert.ok(res.buf.includes(t.marker), `ekspor ${t.slug} harus memuat penandanya`);
    exportsByTenant[t.slug] = res.buf;
  }

  // Impor DB: pasang kembali ekspor A ke A; B tidak berubah dan A
  // tetap bisa login + membaca datanya (tanpa restart).
  const boundary = '----belinktes' + Date.now();
  const form = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="confirm"\r\n\r\nIMPOR\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="password"\r\n\r\n${A.password}\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="belink.sqlite"\r\nContent-Type: application/vnd.sqlite3\r\n\r\n`),
    exportsByTenant[A.slug],
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const imp = await rawReq({
    host: A.host, path: '/api/database/import', method: 'POST', cookie: A.cookie,
    body: form, headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  });
  assert.equal(imp.status, 200, `impor DB A: ${imp.status} ${imp.text}`);
  assert.ok(!imp.buf.includes(B.marker));
  const meAfter = await call(A, '/api/me');
  assert.equal(meAfter.status, 200, 'sesi A tetap berlaku setelah impor DB sendiri');
  const custBAfter = await call(B, '/api/customers');
  assert.ok(custBAfter.buf.includes(B.marker), 'B utuh setelah impor DB A');
  // Backup otomatis impor hanya di folder A.
  assert.ok(fs.existsSync(path.join(A.dataDir, 'backups')), 'backup impor di folder A');
  assert.ok(!fs.existsSync(path.join(B.dataDir, 'backups')), 'tidak ada backup impor di folder B');
  assert.ok(fs.readFileSync(path.join(A.dataDir, 'db-audit.log'), 'utf8').includes('import'),
    'audit impor DB tercatat di folder A');
  assert.ok(!fs.readFileSync(path.join(B.dataDir, 'db-audit.log'), 'utf8').includes('import'),
    'audit impor A tidak bocor ke folder B (B hanya ekspor sendiri)');

  // Logout A tidak mengeluarkan B.
  assert.equal((await post(A, '/api/auth/logout', {})).status, 200);
  assert.equal((await call(B, '/api/me')).status, 200);

  console.log(`test-tenant-menyeluruh: OK (${checks} respons diperiksa, 0 penanda tenant sebelah)`);
} finally {
  server.kill('SIGTERM');
  await Promise.race([
    new Promise((r) => server.on('exit', r)),
    new Promise((r) => setTimeout(r, 5000)).then(() => server.kill('SIGKILL')),
  ]);
  fs.rmSync(tmp, { recursive: true, force: true });
}
