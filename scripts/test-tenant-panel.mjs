// Tes panel pengatur keseluruhan (multi-tenant Opsi A tahap panel):
//
// - Panel hidup cukup dengan mengisi domain khusus
//   BELINK_PANEL_DOMAIN: registry dibuat otomatis kosong, setup
//   superadmin dari panel, tenant pertama ditambah dari panel —
//   tanpa file tenants manual. Domain tenant tidak bisa membuka
//   panel, domain panel tidak bisa membuka halaman/API tenant.
//   Mode satu tenant (legacy, panel domain kosong): panel 404.
// - Tidak ada akun superadmin panel di .env: pertama dibuka setup
//   buat akun di panel itu sendiri, sesudah itu setup terkunci (409),
//   login hanya akun itu. Cookie panel != cookie tenant dua arah.
// - Dari panel: daftar + ringkasan tenant, tambah tenant (DB +
//   super_admin tenant pertama dibuatkan, bisa login di domainnya),
//   edit nama/domain, nonaktifkan (domain tenant 503, data utuh),
//   aktifkan lagi. Secret tenant tidak pernah keluar ke panel.
// - Kelola pengguna per tenant dari panel: daftar, tambah (peran +
//   permission khusus), edit, reset password (sesi lama dicabut),
//   nonaktifkan (login ditolak, sesi berjalan mati), aktifkan lagi.
//   Pengguna tenant lain tidak tersentuh; super_admin aktif terakhir
//   tenant tidak bisa dinonaktifkan/diturunkan; hash tidak bocor.
// - Impor/ekspor database per tenant dari panel: ekspor hanya DB
//   tenant itu (nama file ber-slug), impor bergerbang ketik IMPOR +
//   password panel (password tenant ditolak), file rusak ditolak
//   tanpa mengubah DB, impor DB tenant A ke B mengganti B saja
//   (backup otomatis + audit panel di folder B, peringatan dekripsi
//   router, login mengikuti DB baru), tenant nonaktif tetap bisa
//   diekspor/diimpor dari panel lalu diaktifkan lagi.
//
// Jalankan: node scripts/test-tenant-panel.mjs
// (build dijalankan dulu; BELINK_TEST_SKIP_BUILD=1 untuk iterasi lokal.)
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
if (!process.env.BELINK_TEST_SKIP_BUILD) {
  const build = spawnSync('npm', ['run', 'build'], { cwd: repo, stdio: 'inherit' });
  assert.equal(build.status, 0, 'build harus lulus sebelum tes panel');
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-panel-'));
const root = path.join(tmp, 'belink');
const registry = path.join(root, 'tenants.json');
const panelHost = 'panel.example.com';
const irf = {
  slug: 'irf', name: 'IRF Net', host: 'irf.example.com',
  dataDir: path.join(root, 'irf'),
  sessionSecret: 'secret-sesi-irf-0123456789abcdef',
  password: 'password-irf-dummy',
};
fs.mkdirSync(irf.dataDir, { recursive: true });
fs.writeFileSync(registry, JSON.stringify({
  tenants: [{
    slug: irf.slug, name: irf.name, domains: [irf.host], dataDir: irf.dataDir,
    sessionSecret: irf.sessionSecret,
  }],
}, null, 2), { mode: 0o600 });

// Seed tenant irf yang sudah ada (admin + 1 pelanggan + 1 tagihan).
const seedCode = `
import crypto from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
const repo = process.env.SEED_REPO;
const tenantMod = await import(pathToFileURL(path.join(repo, 'src/lib/server/tenant.ts')).href);
const db = await import(pathToFileURL(path.join(repo, 'src/lib/server/db.ts')).href);
const tenant = tenantMod.listTenants()[0];
await tenantMod.runWithTenant(tenant, async () => {
  await db.ensureDb();
  await db.queryExec('INSERT INTO users (id,username,password,name,role) VALUES (1,?,?,?,?)',
    ['admin', await bcrypt.hash(process.env.SEED_PASSWORD, 10), 'Admin IRF', 'super_admin']);
  await db.queryExec("INSERT INTO customers (id,nama_pelanggan,pppoe_username,status,status_koneksi) VALUES (1,'Pelanggan IRF','user-irf-1','aktif','online')");
  await db.queryExec("INSERT INTO invoices (id,nomor_tagihan,customer_id,periode_bulan,total_tagihan,batas_bayar,status) VALUES (1,'INV-IRF-1',1,'2026-12',150000,'2099-12-11','unpaid')");
  // Router dummy: password terenkripsi kunci asing, tidak terdekripsi
  // kunci tenant mana pun di tes ini (memicu peringatan saat impor).
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-gcm',
    crypto.createHash('sha256').update('kunci-asing-dummy').digest(), iv);
  const enc = Buffer.concat([cipher.update('password-router-dummy', 'utf8'), cipher.final()]);
  const cipherText = iv.toString('hex') + ':' + cipher.getAuthTag().toString('hex') + ':' + enc.toString('hex');
  await db.queryExec('INSERT INTO routers (id,lokasi_site,ip_address,api_username,api_password) VALUES (1,?,?,?,?)',
    ['Site IRF', '192.0.2.1', 'admin', cipherText]);
  await db.saveSetting('wa_enabled', '0');
});
console.log('seed-ok');
`;
{
  const env = {
    ...process.env, SEED_REPO: repo, SEED_PASSWORD: irf.password,
    BELINK_TENANTS_FILE: registry, BELINK_FORCE_SQLITE: '1',
  };
  delete env.ADMIN_PASSWORD;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', seedCode],
    { cwd: repo, env, encoding: 'utf8' });
  assert.equal(run.status, 0, `seed tenant irf: ${run.stdout} ${run.stderr}`);
}

function startServer(env) {
  const port = 35000 + Math.floor(Math.random() * 2000);
  const serverEnv = { ...process.env, HOSTNAME: '127.0.0.1', PORT: String(port), BELINK_FORCE_SQLITE: '1' };
  for (const [k, v] of Object.entries(env)) {
    if (v === null) delete serverEnv[k]; else serverEnv[k] = v;
  }
  const server = spawn(process.execPath, [path.join(repo, '.output/server/index.mjs')], {
    cwd: repo, env: serverEnv, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  const req = ({ host, path: urlPath, method = 'GET', cookie = '', body = null, form = null }) => new Promise((resolve, reject) => {
    let data = body === null ? null : JSON.stringify(body);
    let formType = null;
    if (form) {
      const boundary = '----belink-panel-test-' + Math.random().toString(16).slice(2);
      const parts = [];
      for (const [k, v] of Object.entries(form.fields || {})) {
        parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
      }
      if (form.fileBuf) {
        parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${form.fileName || 'impor.sqlite'}"\r\nContent-Type: application/vnd.sqlite3\r\n\r\n`));
        parts.push(form.fileBuf);
        parts.push(Buffer.from('\r\n'));
      }
      parts.push(Buffer.from(`--${boundary}--\r\n`));
      data = Buffer.concat(parts);
      formType = `multipart/form-data; boundary=${boundary}`;
    }
    const r = http.request({
      hostname: '127.0.0.1', port, path: urlPath, method,
      headers: {
        host,
        ...(cookie ? { cookie } : {}),
        ...(method !== 'GET' ? { origin: `http://${host}`, 'content-type': formType || 'application/json' } : {}),
        ...(data !== null ? { 'content-length': Buffer.byteLength(data) } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks),
        get text() { return this.buf.toString('utf8'); },
        get json() { try { return JSON.parse(this.text); } catch { return {}; } },
      }));
    });
    r.on('error', reject);
    r.setTimeout(30000, () => r.destroy(new Error(`timeout ${method} ${urlPath}`)));
    if (data !== null) r.write(data);
    r.end();
  });
  const ready = async (host, urlPath = '/login') => {
    for (let i = 0; ; i++) {
      try { const r = await req({ host, path: urlPath }); if (r.status) return; }
      catch { if (i > 60) throw new Error(`server tidak siap:\n${log}`); }
      await new Promise((r) => setTimeout(r, 500));
    }
  };
  const stop = async () => {
    server.kill('SIGTERM');
    await Promise.race([
      new Promise((r) => server.on('exit', r)),
      new Promise((r) => setTimeout(r, 5000)).then(() => server.kill('SIGKILL')),
    ]);
  };
  return { req, ready, stop, log: () => log };
}

const cookieOf = (res) => String(res.headers['set-cookie']?.[0] || '').split(';')[0];
let checks = 0;
const eq = (actual, expected, msg) => { checks++; assert.equal(actual, expected, msg); };

try {
  const srv = startServer({
    BELINK_TENANTS_FILE: registry,
    BELINK_PANEL_DOMAIN: panelHost,
    BELINK_WA_BAILEYS_MOCK: 'connected',
    SESSION_SECRET: 'secret-bersama-tidak-dipakai-0123456789',
    ADMIN_PASSWORD: null,
  });
  try {
    await srv.ready(panelHost, '/panel');

    // Pintu terpisah dua arah.
    eq((await srv.req({ host: irf.host, path: '/panel' })).status, 404, 'panel tidak hidup di domain tenant');
    eq((await srv.req({ host: irf.host, path: '/api/panel/me' })).status, 404, 'API panel tidak hidup di domain tenant');
    eq((await srv.req({ host: panelHost, path: '/dashboard' })).status, 404, 'halaman tenant tidak hidup di domain panel');
    eq((await srv.req({ host: panelHost, path: '/api/customers' })).status, 404, 'API tenant tidak hidup di domain panel');
    eq((await srv.req({ host: panelHost, path: '/login' })).status, 404, 'login tenant tidak hidup di domain panel');
    eq((await srv.req({ host: 'asing.example.com', path: '/panel' })).status, 404, 'domain asing 404');
    const rootPanel = await srv.req({ host: panelHost, path: '/' });
    eq(rootPanel.status, 302, 'root domain panel redirect ke /panel');

    // Belum setup: halaman panel bisa dibuka, API tenant panel terkunci.
    eq((await srv.req({ host: panelHost, path: '/panel' })).status, 200, 'halaman panel terbuka');
    eq((await srv.req({ host: `${panelHost}:8443`, path: '/panel' })).status, 200, 'domain panel dengan port tetap dikenali');
    const me0 = await srv.req({ host: panelHost, path: '/api/panel/me' });
    eq(me0.json.setupDone, false, 'panel belum di-setup');
    eq(me0.json.user, null);
    eq((await srv.req({ host: panelHost, path: '/api/panel/tenants' })).status, 409, 'daftar tenant terkunci sebelum setup');
    assert.ok(!fs.existsSync(path.join(root, 'panel.json')), 'panel.json belum ada sebelum setup');

    // Setup sekali dari panel itu sendiri (tanpa .env).
    const setup = await srv.req({
      host: panelHost, path: '/api/panel/setup', method: 'POST',
      body: { username: 'tuan', password: 'password-panel-dummy', confirmPassword: 'password-panel-dummy' },
    });
    eq(setup.status, 200, `setup panel: ${setup.text}`);
    const panelCookie = cookieOf(setup);
    assert.ok(panelCookie.startsWith('belink_panel_session='), 'cookie panel terpasang');
    assert.ok(fs.existsSync(path.join(root, 'panel.json')), 'panel.json dibuat saat setup');
    const panelJson = JSON.parse(fs.readFileSync(path.join(root, 'panel.json'), 'utf8'));
    assert.ok(!JSON.stringify(panelJson).includes('password-panel-dummy'), 'password panel tidak tersimpan polos');

    // Setup kedua terkunci permanen.
    const setup2 = await srv.req({
      host: panelHost, path: '/api/panel/setup', method: 'POST',
      body: { username: 'penyusup', password: 'password-penyusup', confirmPassword: 'password-penyusup' },
    });
    eq(setup2.status, 409, 'setup kedua terkunci');
    const me1 = await srv.req({ host: panelHost, path: '/api/panel/me', cookie: panelCookie });
    eq(me1.json.setupDone, true);
    eq(me1.json.user.username, 'tuan');

    // Daftar + ringkasan tenant yang sudah ada; secret tidak bocor.
    const list1 = await srv.req({ host: panelHost, path: '/api/panel/tenants', cookie: panelCookie });
    eq(list1.status, 200, `daftar tenant: ${list1.text}`);
    eq(list1.json.total.tenant, 1);
    eq(list1.json.total.tenantAktif, 1);
    // Total pelanggan/tagihan keseluruhan tidak ada lagi (card-nya
    // dihapus); ringkasan per tenant tetap ada di kartu tenant.
    eq(list1.json.total.pelanggan, undefined);
    eq(list1.json.total.totalBelumLunas, undefined);
    eq(list1.json.tenants[0].ringkasan.pelanggan, 1);
    eq(list1.json.tenants[0].ringkasan.totalBelumLunas, 150000);
    eq(list1.json.tenants[0].name, 'IRF Net');
    eq(list1.json.tenants[0].ringkasan.pelangganOnline, 1);
    assert.ok(!list1.text.includes(irf.sessionSecret), 'sessionSecret tenant tidak bocor ke panel');
    assert.ok(!list1.text.includes('sessionSecret'), 'field secret tidak ada di respons panel');

    // Tambah tenant dari panel: DB + admin tenant pertama dibuatkan.
    const add = await srv.req({
      host: panelHost, path: '/api/panel/tenants', method: 'POST', cookie: panelCookie,
      body: {
        name: 'RJ Net', slug: 'rj', domains: 'rj.example.com',
        adminUsername: 'admin', adminPassword: 'password-rj-dummy',
      },
    });
    eq(add.status, 200, `tambah tenant: ${add.text}`);
    assert.ok(fs.existsSync(path.join(root, 'rj', 'belink.sqlite')), 'database tenant baru dibuat');
    const registryAfter = JSON.parse(fs.readFileSync(registry, 'utf8'));
    eq(registryAfter.tenants.length, 2, 'registry bertambah satu tenant');
    assert.ok(registryAfter.tenants[1].sessionSecret.length >= 32, 'secret tenant baru dibuatkan');

    // Tenant baru langsung bisa login di domainnya sendiri.
    const rjLogin = await srv.req({
      host: 'rj.example.com', path: '/api/auth/login', method: 'POST',
      body: { username: 'admin', password: 'password-rj-dummy' },
    });
    eq(rjLogin.status, 200, `login tenant baru: ${rjLogin.text}`);
    const rjCookie = cookieOf(rjLogin);
    assert.ok(rjCookie.startsWith('belink_session='));

    // Cookie silang ditolak dua arah.
    eq((await srv.req({ host: panelHost, path: '/api/panel/tenants', cookie: rjCookie })).status, 401,
      'cookie tenant ditolak di panel');
    eq((await srv.req({ host: 'rj.example.com', path: '/api/me', cookie: panelCookie })).status, 401,
      'cookie panel ditolak di tenant');

    // Edit nama/domain tenant.
    const edit = await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj', method: 'PATCH', cookie: panelCookie,
      body: { name: 'RJ Net Baru', domains: 'rj.example.com, www.rj.example.com' },
    });
    eq(edit.status, 200, `edit tenant: ${edit.text}`);
    eq(edit.json.tenant.name, 'RJ Net Baru');
    eq(edit.json.tenant.domains.length, 2);
    eq((await srv.req({ host: 'www.rj.example.com', path: '/login' })).status, 200, 'domain baru tenant hidup');

    // Domain panel tidak boleh jadi domain tenant; slug dobel ditolak.
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj', method: 'PATCH', cookie: panelCookie,
      body: { domains: panelHost },
    })).status, 400, 'domain panel ditolak jadi domain tenant');
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants', method: 'POST', cookie: panelCookie,
      body: { name: 'Duplikat', slug: 'rj', domains: 'lain.example.com', adminUsername: 'admin', adminPassword: 'password-dummy' },
    })).status, 409, 'slug dobel ditolak');

    // Nonaktifkan: domain tenant 503, panel tetap jalan, data utuh.
    const off = await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj', method: 'PATCH', cookie: panelCookie,
      body: { active: false },
    });
    eq(off.status, 200, `nonaktifkan tenant: ${off.text}`);
    eq((await srv.req({ host: 'rj.example.com', path: '/login' })).status, 503, 'domain tenant nonaktif 503');
    eq((await srv.req({ host: irf.host, path: '/login' })).status, 200, 'tenant lain tidak terpengaruh');
    const listOff = await srv.req({ host: panelHost, path: '/api/panel/tenants', cookie: panelCookie });
    eq(listOff.json.total.tenantAktif, 1);
    eq(listOff.json.tenants.find((t) => t.slug === 'rj').active, false);

    // Aktifkan lagi: domain hidup, login admin tenant tetap bisa.
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj', method: 'PATCH', cookie: panelCookie,
      body: { active: true },
    })).status, 200, 'aktifkan lagi tenant');
    eq((await srv.req({
      host: 'rj.example.com', path: '/api/auth/login', method: 'POST',
      body: { username: 'admin', password: 'password-rj-dummy' },
    })).status, 200, 'login tenant setelah aktif lagi');

    // --- Kelola pengguna per tenant dari panel ---
    const usersRj0 = await srv.req({ host: panelHost, path: '/api/panel/tenants/rj/users', cookie: panelCookie });
    eq(usersRj0.status, 200, `daftar pengguna rj: ${usersRj0.text}`);
    eq(usersRj0.json.users.length, 1, 'rj awalnya satu pengguna');
    eq(usersRj0.json.users[0].username, 'admin');
    eq(usersRj0.json.users[0].active, true);
    assert.ok(usersRj0.json.permissionDefs.length >= 30, 'daftar permission dikirim ke panel');
    assert.ok(!usersRj0.text.includes('$2'), 'hash password tidak bocor ke panel');
    eq((await srv.req({ host: 'rj.example.com', path: '/api/panel/tenants/rj/users', cookie: rjCookie })).status, 404,
      'API pengguna panel tidak hidup di domain tenant');
    eq((await srv.req({ host: panelHost, path: '/api/panel/tenants/rj/users' })).status, 401,
      'daftar pengguna panel wajib login panel');
    eq((await srv.req({ host: panelHost, path: '/api/panel/tenants/tidak-ada/users', cookie: panelCookie })).status, 404,
      'tenant tidak dikenal 404');

    // Tambah pengguna teknisi permission khusus; langsung bisa login di domain tenant.
    const addUser = await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj/users', method: 'POST', cookie: panelCookie,
      body: {
        name: 'Teknisi RJ', username: 'teknisi1', password: 'password-teknisi-dummy',
        role: 'teknisi', permissions: ['dashboard', 'customers.view', 'profile.view'],
      },
    });
    eq(addUser.status, 200, `tambah pengguna rj: ${addUser.text}`);
    const teknisiId = addUser.json.user.id;
    eq(addUser.json.user.permissions.length, 3, 'permission khusus tersimpan');
    const tekLogin = await srv.req({
      host: 'rj.example.com', path: '/api/auth/login', method: 'POST',
      body: { username: 'teknisi1', password: 'password-teknisi-dummy' },
    });
    eq(tekLogin.status, 200, 'pengguna baru panel bisa login di domain tenant');
    const tekCookie = cookieOf(tekLogin);
    eq((await srv.req({ host: 'rj.example.com', path: '/api/me', cookie: tekCookie })).status, 200,
      'sesi pengguna baru hidup');
    // Username dobel + password pendek + role invalid ditolak.
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj/users', method: 'POST', cookie: panelCookie,
      body: { name: 'Duplikat', username: 'teknisi1', password: 'password-dummy', role: 'admin' },
    })).status, 409, 'username dobel di tenant yang sama ditolak');
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj/users', method: 'POST', cookie: panelCookie,
      body: { name: 'Pendek', username: 'pendek1', password: '123', role: 'admin' },
    })).status, 400, 'password pengguna minimal 6');
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj/users', method: 'POST', cookie: panelCookie,
      body: { name: 'Aneh', username: 'aneh1', password: 'password-dummy', role: 'raja' },
    })).status, 400, 'role invalid ditolak');
    // Username sama di tenant lain boleh (database terpisah).
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/irf/users', method: 'POST', cookie: panelCookie,
      body: { name: 'Teknisi IRF', username: 'teknisi1', password: 'password-irf-dummy', role: 'teknisi' },
    })).status, 200, 'username sama di tenant lain boleh');

    // Edit nama/peran/permission pengguna.
    const editUser = await srv.req({
      host: panelHost, path: `/api/panel/tenants/rj/users/${teknisiId}`, method: 'PATCH', cookie: panelCookie,
      body: { name: 'Teknisi RJ Senior', role: 'admin', permissions: null },
    });
    eq(editUser.status, 200, `edit pengguna rj: ${editUser.text}`);
    eq(editUser.json.user.name, 'Teknisi RJ Senior');
    eq(editUser.json.user.role, 'admin');
    assert.ok(editUser.json.user.permissions.includes('invoices.pay'), 'permission default admin berlaku');

    // Reset password: password lama mati, sesi lama dicabut, password baru jalan.
    eq((await srv.req({
      host: panelHost, path: `/api/panel/tenants/rj/users/${teknisiId}`, method: 'PATCH', cookie: panelCookie,
      body: { password: 'password-baru-dummy' },
    })).status, 200, 'reset password pengguna dari panel');
    eq((await srv.req({ host: 'rj.example.com', path: '/api/me', cookie: tekCookie })).status, 401,
      'sesi lama dicabut setelah reset password');
    eq((await srv.req({
      host: 'rj.example.com', path: '/api/auth/login', method: 'POST',
      body: { username: 'teknisi1', password: 'password-teknisi-dummy' },
    })).status, 401, 'password lama ditolak setelah reset');
    const tekLogin2 = await srv.req({
      host: 'rj.example.com', path: '/api/auth/login', method: 'POST',
      body: { username: 'teknisi1', password: 'password-baru-dummy' },
    });
    eq(tekLogin2.status, 200, 'password baru hasil reset bisa login');
    const tekCookie2 = cookieOf(tekLogin2);

    // Nonaktifkan: login ditolak, sesi berjalan mati; tenant lain tidak tersentuh.
    eq((await srv.req({
      host: panelHost, path: `/api/panel/tenants/rj/users/${teknisiId}`, method: 'PATCH', cookie: panelCookie,
      body: { active: false },
    })).status, 200, 'nonaktifkan pengguna dari panel');
    eq((await srv.req({ host: 'rj.example.com', path: '/api/me', cookie: tekCookie2 })).status, 401,
      'sesi pengguna nonaktif langsung mati');
    eq((await srv.req({
      host: 'rj.example.com', path: '/api/auth/login', method: 'POST',
      body: { username: 'teknisi1', password: 'password-baru-dummy' },
    })).status, 401, 'pengguna nonaktif tidak bisa login');
    eq((await srv.req({
      host: irf.host, path: '/api/auth/login', method: 'POST',
      body: { username: 'teknisi1', password: 'password-irf-dummy' },
    })).status, 200, 'pengguna username sama di tenant lain tidak tersentuh');
    const usersRj1 = await srv.req({ host: panelHost, path: '/api/panel/tenants/rj/users', cookie: panelCookie });
    eq(usersRj1.json.users.find((u) => u.id === teknisiId).active, false, 'daftar panel menunjukkan nonaktif');

    // Aktifkan lagi: bisa login lagi.
    eq((await srv.req({
      host: panelHost, path: `/api/panel/tenants/rj/users/${teknisiId}`, method: 'PATCH', cookie: panelCookie,
      body: { active: true },
    })).status, 200, 'aktifkan lagi pengguna dari panel');
    eq((await srv.req({
      host: 'rj.example.com', path: '/api/auth/login', method: 'POST',
      body: { username: 'teknisi1', password: 'password-baru-dummy' },
    })).status, 200, 'pengguna aktif lagi bisa login');

    // Super_admin aktif terakhir tenant tidak bisa dinonaktifkan/diturunkan.
    const adminRj = usersRj1.json.users.find((u) => u.username === 'admin');
    eq((await srv.req({
      host: panelHost, path: `/api/panel/tenants/rj/users/${adminRj.id}`, method: 'PATCH', cookie: panelCookie,
      body: { active: false },
    })).status, 400, 'super_admin aktif terakhir tidak bisa dinonaktifkan dari panel');
    eq((await srv.req({
      host: panelHost, path: `/api/panel/tenants/rj/users/${adminRj.id}`, method: 'PATCH', cookie: panelCookie,
      body: { role: 'admin' },
    })).status, 400, 'super_admin aktif terakhir tidak bisa diturunkan dari panel');
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj/users/99999', method: 'PATCH', cookie: panelCookie,
      body: { name: 'Hantu' },
    })).status, 404, 'pengguna tidak ditemukan 404');

    // --- Impor/ekspor database per tenant dari panel ---
    const exportRj = await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj/database/export', cookie: panelCookie,
    });
    eq(exportRj.status, 200, `ekspor DB rj dari panel: ${exportRj.text.slice(0, 200)}`);
    assert.ok(String(exportRj.headers['content-disposition'] || '').includes('belink-rj-'),
      'nama file ekspor ber-slug tenant');
    assert.ok(exportRj.buf.subarray(0, 15).toString('latin1') === 'SQLite format 3',
      'file ekspor adalah SQLite');
    assert.ok(exportRj.text.includes('teknisi1'), 'ekspor rj berisi pengguna rj');
    assert.ok(!exportRj.text.includes('Pelanggan IRF'), 'ekspor rj tidak berisi data irf');
    const exportIrf = await srv.req({
      host: panelHost, path: '/api/panel/tenants/irf/database/export', cookie: panelCookie,
    });
    eq(exportIrf.status, 200, 'ekspor DB irf dari panel');
    assert.ok(String(exportIrf.headers['content-disposition'] || '').includes('belink-irf-'),
      'nama file ekspor irf ber-slug');
    assert.ok(exportIrf.text.includes('Pelanggan IRF'), 'ekspor irf berisi pelanggan irf');
    // Gerbang pintu panel untuk ekspor/impor.
    eq((await srv.req({ host: panelHost, path: '/api/panel/tenants/rj/database/export' })).status, 401,
      'ekspor DB panel wajib login panel');
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj/database/export', cookie: rjCookie,
    })).status, 401, 'cookie tenant ditolak ekspor DB panel');
    eq((await srv.req({
      host: 'rj.example.com', path: '/api/panel/tenants/rj/database/export', cookie: panelCookie,
    })).status, 404, 'ekspor DB panel tidak hidup di domain tenant');
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/tidak-ada/database/export', cookie: panelCookie,
    })).status, 404, 'ekspor tenant tidak dikenal 404');
    eq((await srv.req({
      host: 'rj.example.com', path: '/api/panel/tenants/rj/database/import', method: 'POST',
      cookie: panelCookie,
      form: { fileBuf: exportIrf.buf, fields: { confirm: 'IMPOR', password: 'password-panel-dummy' } },
    })).status, 404, 'impor DB panel tidak hidup di domain tenant');

    // Pagar impor: konfirmasi, password panel, file rusak.
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj/database/import', method: 'POST',
      cookie: panelCookie,
      form: { fileBuf: exportIrf.buf, fields: { confirm: 'YA', password: 'password-panel-dummy' } },
    })).status, 400, 'impor tanpa ketik IMPOR ditolak');
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj/database/import', method: 'POST',
      cookie: panelCookie,
      form: { fileBuf: exportIrf.buf, fields: { confirm: 'IMPOR', password: 'password-rj-dummy' } },
    })).status, 403, 'password tenant ditolak untuk impor panel');
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj/database/import', method: 'POST',
      cookie: panelCookie,
      form: { fileBuf: exportIrf.buf, fields: { confirm: 'IMPOR', password: 'salah' } },
    })).status, 403, 'password panel salah ditolak');
    const importRusak = await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj/database/import', method: 'POST',
      cookie: panelCookie,
      form: {
        fileName: 'rusak.sqlite', fileBuf: Buffer.from('bukan sqlite sama sekali'),
        fields: { confirm: 'IMPOR', password: 'password-panel-dummy' },
      },
    });
    eq(importRusak.status, 400, `file rusak ditolak: ${importRusak.text}`);
    eq((await srv.req({
      host: 'rj.example.com', path: '/api/auth/login', method: 'POST',
      body: { username: 'admin', password: 'password-rj-dummy' },
    })).status, 200, 'DB rj tidak berubah setelah impor gagal');

    // Impor DB irf ke rj: hanya rj yang berganti, backup + audit di
    // folder rj, peringatan dekripsi router, login mengikuti DB baru.
    const importIrfKeRj = await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj/database/import', method: 'POST',
      cookie: panelCookie,
      form: { fileBuf: exportIrf.buf, fields: { confirm: 'IMPOR', password: 'password-panel-dummy' } },
    });
    eq(importIrfKeRj.status, 200, `impor DB irf ke rj dari panel: ${importIrfKeRj.text}`);
    assert.ok(importIrfKeRj.json.message.includes('Database tenant rj berhasil diimpor'),
      'pesan impor menyebut tenant tujuan');
    assert.ok(importIrfKeRj.json.message.includes('tidak dapat didekripsi'),
      'peringatan dekripsi router muncul');
    assert.ok(importIrfKeRj.json.message.includes('kunci enkripsi tenant ini'),
      'peringatan menyebut kunci tenant tujuan');
    assert.ok(importIrfKeRj.json.backup, 'nama backup DB lama dikembalikan');
    assert.ok(fs.existsSync(path.join(root, 'rj', 'backups', importIrfKeRj.json.backup)),
      'backup DB lama ada di folder tenant tujuan');
    const auditRj = fs.readFileSync(path.join(root, 'rj', 'db-audit.log'), 'utf8');
    assert.ok(auditRj.includes('import oleh panel:tuan'), 'audit impor panel tercatat di tenant tujuan');
    assert.ok(auditRj.includes('export oleh panel:tuan'), 'audit ekspor panel tercatat di tenant tujuan');
    const listSetelahImpor = await srv.req({ host: panelHost, path: '/api/panel/tenants', cookie: panelCookie });
    eq(listSetelahImpor.json.tenants.find((t) => t.slug === 'rj').ringkasan.pelanggan, 1,
      'rj sekarang berisi pelanggan hasil impor');
    eq(listSetelahImpor.json.tenants.find((t) => t.slug === 'irf').ringkasan.pelanggan, 1,
      'irf tidak tersentuh impor ke rj');
    eq((await srv.req({
      host: 'rj.example.com', path: '/api/auth/login', method: 'POST',
      body: { username: 'admin', password: irf.password },
    })).status, 200, 'login rj mengikuti DB hasil impor');
    eq((await srv.req({
      host: 'rj.example.com', path: '/api/auth/login', method: 'POST',
      body: { username: 'admin', password: 'password-rj-dummy' },
    })).status, 401, 'password admin rj lama tidak berlaku setelah impor');
    eq((await srv.req({
      host: irf.host, path: '/api/auth/login', method: 'POST',
      body: { username: 'admin', password: irf.password },
    })).status, 200, 'login irf tetap jalan setelah impor ke rj');

    // Tenant nonaktif: tetap bisa diekspor/diimpor dari panel, lalu
    // diaktifkan lagi dengan isi DB hasil impor (pulihkan DB rj asli).
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj', method: 'PATCH', cookie: panelCookie,
      body: { active: false },
    })).status, 200, 'nonaktifkan rj sebelum pulihkan DB');
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj/database/export', cookie: panelCookie,
    })).status, 200, 'ekspor DB tenant nonaktif dari panel jalan');
    const pulihkanRj = await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj/database/import', method: 'POST',
      cookie: panelCookie,
      form: { fileBuf: exportRj.buf, fields: { confirm: 'IMPOR', password: 'password-panel-dummy' } },
    });
    eq(pulihkanRj.status, 200, `impor DB tenant nonaktif dari panel: ${pulihkanRj.text}`);
    assert.ok(!pulihkanRj.json.message.includes('tidak dapat didekripsi'),
      'impor DB asli rj tanpa peringatan dekripsi');
    eq((await srv.req({ host: 'rj.example.com', path: '/login' })).status, 503,
      'domain tenant tetap nonaktif setelah impor panel');
    eq((await srv.req({
      host: panelHost, path: '/api/panel/tenants/rj', method: 'PATCH', cookie: panelCookie,
      body: { active: true },
    })).status, 200, 'aktifkan lagi rj setelah pulihkan DB');
    eq((await srv.req({
      host: 'rj.example.com', path: '/api/auth/login', method: 'POST',
      body: { username: 'admin', password: 'password-rj-dummy' },
    })).status, 200, 'login rj asli kembali setelah DB dipulihkan dari panel');

    // Logout + login panel: password salah ditolak, benar diterima.
    eq((await srv.req({ host: panelHost, path: '/api/panel/logout', method: 'POST', cookie: panelCookie, body: {} })).status, 200);
    eq((await srv.req({
      host: panelHost, path: '/api/panel/login', method: 'POST',
      body: { username: 'tuan', password: 'salah' },
    })).status, 401, 'login panel password salah ditolak');
    eq((await srv.req({
      host: panelHost, path: '/api/panel/login', method: 'POST',
      body: { username: 'admin', password: 'password-rj-dummy' },
    })).status, 401, 'akun tenant tidak bisa login panel');
    const relogin = await srv.req({
      host: panelHost, path: '/api/panel/login', method: 'POST',
      body: { username: 'tuan', password: 'password-panel-dummy' },
    });
    eq(relogin.status, 200, 'login panel lagi berhasil');
  } finally {
    await srv.stop();
  }

  // Panel dari awal: HANYA BELINK_PANEL_DOMAIN diisi, tanpa
  // BELINK_TENANTS_FILE dan tanpa file tenants manual. Registry
  // dibuat otomatis kosong di folder data, setup superadmin dari
  // panel, tenant pertama ditambah dari panel dan bisa login.
  const freshDir = path.join(tmp, 'panel-awal-data');
  const fresh = startServer({
    BELINK_TENANTS_FILE: null,
    BELINK_PANEL_DOMAIN: panelHost,
    BELINK_DATA_DIR: freshDir,
    SESSION_SECRET: 'secret-legacy-dummy-0123456789',
    BELINK_WA_BAILEYS_MOCK: 'connected',
  });
  try {
    await fresh.ready(panelHost, '/panel');
    eq((await fresh.req({ host: panelHost, path: '/panel' })).status, 200,
      'panel terbuka dari awal hanya dengan domain panel');
    eq((await fresh.req({ host: 'belum-ada.example.com', path: '/login' })).status, 404,
      'belum ada tenant: domain lain 404');
    const freshMe = await fresh.req({ host: panelHost, path: '/api/panel/me' });
    eq(freshMe.json.setupDone, false, 'panel awal belum di-setup');
    assert.ok(fs.existsSync(path.join(freshDir, 'tenants.json')), 'registry dibuat otomatis');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(freshDir, 'tenants.json'), 'utf8')),
      { tenants: [] }, 'registry awal kosong');
    const freshSetup = await fresh.req({
      host: panelHost, path: '/api/panel/setup', method: 'POST',
      body: { username: 'tuan', password: 'password-panel-dummy', confirmPassword: 'password-panel-dummy' },
    });
    eq(freshSetup.status, 200, `setup panel awal: ${freshSetup.text}`);
    const freshCookie = cookieOf(freshSetup);
    const freshList = await fresh.req({ host: panelHost, path: '/api/panel/tenants', cookie: freshCookie });
    eq(freshList.status, 200, `daftar tenant awal: ${freshList.text}`);
    eq(freshList.json.total.tenant, 0, 'belum ada tenant di panel awal');
    const freshAdd = await fresh.req({
      host: panelHost, path: '/api/panel/tenants', method: 'POST', cookie: freshCookie,
      body: {
        name: 'Tenant Pertama', slug: 'pertama', domains: 'pertama.example.com',
        adminUsername: 'admin', adminPassword: 'password-pertama-dummy',
      },
    });
    eq(freshAdd.status, 200, `tambah tenant pertama dari panel: ${freshAdd.text}`);
    assert.ok(fs.existsSync(path.join(freshDir, 'pertama', 'belink.sqlite')),
      'database tenant pertama dibuat di folder data');
    eq(JSON.parse(fs.readFileSync(path.join(freshDir, 'tenants.json'), 'utf8')).tenants.length, 1,
      'registry otomatis kini berisi tenant pertama');
    eq((await fresh.req({
      host: 'pertama.example.com', path: '/api/auth/login', method: 'POST',
      body: { username: 'admin', password: 'password-pertama-dummy' },
    })).status, 200, 'tenant pertama bisa login di domainnya');
    eq((await fresh.req({ host: 'pertama.example.com', path: '/panel' })).status, 404,
      'panel tidak hidup di domain tenant pertama');
  } finally {
    await fresh.stop();
  }

  // Legacy (satu tenant, panel domain kosong): panel tidak ada,
  // perilaku lama utuh.
  const legacyDir = path.join(tmp, 'legacy-data');
  const legacy = startServer({
    BELINK_TENANTS_FILE: null,
    BELINK_PANEL_DOMAIN: null,
    BELINK_DATA_DIR: legacyDir,
    SESSION_SECRET: 'secret-legacy-dummy-0123456789',
    ADMIN_USERNAME: 'admin',
    ADMIN_PASSWORD: 'password-legacy-dummy',
    BELINK_WA_BAILEYS_MOCK: 'connected',
  });
  try {
    await legacy.ready('localhost');
    eq((await legacy.req({ host: 'localhost', path: '/panel' })).status, 404, 'panel 404 di mode satu tenant');
    eq((await legacy.req({ host: panelHost, path: '/panel' })).status, 404, 'panel 404 di legacy tanpa domain panel');
    eq((await legacy.req({ host: 'localhost', path: '/api/panel/me' })).status, 404, 'API panel 404 di legacy');
    eq((await legacy.req({ host: 'localhost', path: '/api/panel/tenants/rj/database/export' })).status, 404,
      'ekspor DB panel 404 di legacy');
    eq((await legacy.req({
      host: 'localhost', path: '/api/auth/login', method: 'POST',
      body: { username: 'admin', password: 'password-legacy-dummy' },
    })).status, 200, 'login legacy tetap jalan');
    assert.ok(!fs.existsSync(path.join(legacyDir, 'tenants.json')),
      'legacy tanpa panel domain tidak membuat registry');
  } finally {
    await legacy.stop();
  }

  console.log(`test-tenant-panel: OK (${checks} pemeriksaan, panel dari awal tanpa file tenants manual, setup sekali terkunci, pintu panel/tenant terpisah, legacy utuh)`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
