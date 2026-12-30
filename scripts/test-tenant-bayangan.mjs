// Uji bayangan (shadow) multi-tenant Opsi A tahap 6: meniru jalur
// cutover sungguhan dengan data dummy, tanpa menyentuh produksi.
//
//   1. Dua "instance lama" dummy dibuat mode satu tenant (legacy),
//      masing-masing folder data + SESSION_SECRET sendiri (satu juga
//      ENCRYPTION_KEY sendiri), lengkap uploads/ + wa-baileys-auth/.
//   2. Folder data keduanya DISALIN ke struktur tenant (instance lama
//      tidak diubah), tenants.json dibuat dari secret lama, lalu SATU
//      proses mode tenant dijalankan (Baileys mock, cron dimatikan di
//      salinan bayangan seperti panduan cutover).
//   3. Dibuktikan: login kedua domain dengan password lama, angka
//      dashboard + jumlah baris tiap tabel sama persis sebelum/sesudah,
//      penanda tenant sebelah tidak bocor, cookie silang ditolak,
//      upload hanya terbuka di domain pemiliknya, sesi Baileys ikut
//      tersalin, backup sekali jalan menghasilkan kedua DB.
//   4. Rollback disimulasikan: proses tenant dimatikan, instance lama
//      dijalankan lagi dari folder aslinya (legacy), login + data utuh.
//
// Jalankan: node scripts/test-tenant-bayangan.mjs
// (build dijalankan dulu; BELINK_TEST_SKIP_BUILD=1 untuk iterasi lokal.)
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@libsql/client';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
if (!process.env.BELINK_TEST_SKIP_BUILD) {
  const build = spawnSync('npm', ['run', 'build'], { cwd: repo, stdio: 'inherit' });
  assert.equal(build.status, 0, 'build harus lulus sebelum uji bayangan');
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-bayangan-'));
const tenants = [
  {
    slug: 'irf', host: 'irf.example.com', marker: 'BAYANGAN-IRF-51aa',
    password: 'password-irf-dummy', sessionSecret: 'secret-lama-irf-0123456789',
    encryptionKey: '', // turunan sessionSecret, seperti instance lama tanpa ENCRYPTION_KEY
    customers: [['aktif', 'online'], ['aktif', 'offline'], ['isolir', 'offline']],
  },
  {
    slug: 'rj', host: 'rj.example.com', marker: 'BAYANGAN-RJ-77cd',
    password: 'password-rj-dummy', sessionSecret: 'secret-lama-rj-0123456789',
    encryptionKey: 'kunci-enkripsi-rj-0123456789', // instance lama dengan ENCRYPTION_KEY sendiri
    customers: [['aktif', 'online']],
  },
];
for (const t of tenants) {
  t.legacyDir = path.join(tmp, `instance-lama-${t.slug}`, 'data');
  t.shadowDir = path.join(tmp, 'bayangan', t.slug);
}
const registry = path.join(tmp, 'bayangan', 'tenants.json');

// --- 1. Seed dua instance lama, masing-masing proses legacy terpisah. ---
const seedCode = `
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
const repo = process.env.SEED_REPO;
const t = JSON.parse(process.env.SEED_TENANT);
const db = await import(pathToFileURL(path.join(repo, 'src/lib/server/db.ts')).href);
const auth = await import(pathToFileURL(path.join(repo, 'src/lib/server/auth.ts')).href);
await db.ensureDb();
await db.queryExec('INSERT INTO users (id,username,password,name,role) VALUES (1,?,?,?,?)',
  ['admin', await bcrypt.hash(t.password, 10), 'Admin ' + t.marker, 'super_admin']);
await db.queryExec(
  'INSERT INTO routers (id,lokasi_site,ip_address,api_username,api_password,api_port,remote_port) VALUES (1,?,?,?,?,?,18080)',
  ['Router ' + t.marker, '127.0.0.1', 'api', auth.encryptPassword('router-' + t.marker), 9]);
await db.queryExec("INSERT INTO packages (id,nama_paket,harga,profile_mikrotik,tipe,durasi) VALUES (1,?,10000,'default','pppoe','')",
  ['Paket ' + t.marker]);
let i = 0;
for (const [status, koneksi] of t.customers) {
  i++;
  await db.queryExec(
    'INSERT INTO customers (id,nama_pelanggan,alamat,whatsapp,pppoe_username,router_id,package_id,status,status_koneksi,ip,foto_rumah) VALUES (?,?,?,?,?,1,1,?,?,?,?)',
    [i, 'Pelanggan ' + i + ' ' + t.marker, 'Alamat ' + t.marker, '628120000000' + i,
     'user-' + t.slug + '-' + i, status, koneksi, '10.0.0.' + i, '/assets/img/foto-sama.webp']);
  await db.queryExec(
    "INSERT INTO invoices (id,nomor_tagihan,customer_id,periode_bulan,total_tagihan,tanggal_dibuat,batas_bayar,status) VALUES (?,?,?,'2026-12',10000,'2026-12-01','2099-12-11','unpaid')",
    [i, 'INV-' + i + '-' + t.marker, i]);
}
await db.saveSetting('app_name', 'Belink ' + t.marker);
await db.saveSetting('wa_enabled', '0');
fs.mkdirSync(path.join(t.legacyDir, 'uploads'), { recursive: true });
fs.writeFileSync(path.join(t.legacyDir, 'uploads', 'foto-sama.webp'), 'foto ' + t.marker);
fs.mkdirSync(path.join(t.legacyDir, 'wa-baileys-auth'), { recursive: true });
fs.writeFileSync(path.join(t.legacyDir, 'wa-baileys-auth', 'creds.json'), 'sesi-wa-' + t.marker);
console.log('seed-ok');
`;
for (const t of tenants) {
  const env = {
    ...process.env, SEED_REPO: repo,
    SEED_TENANT: JSON.stringify({ ...t, legacyDir: t.legacyDir }),
    BELINK_DATA_DIR: t.legacyDir, BELINK_FORCE_SQLITE: '1',
    SESSION_SECRET: t.sessionSecret,
  };
  delete env.BELINK_TENANTS_FILE;
  delete env.TURSO_DATABASE_URL; delete env.DATABASE_URL; delete env.SUPABASE_DB_URL;
  delete env.ADMIN_PASSWORD;
  if (t.encryptionKey) env.ENCRYPTION_KEY = t.encryptionKey; else delete env.ENCRYPTION_KEY;
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', seedCode],
    { cwd: repo, env, encoding: 'utf8' });
  assert.equal(run.status, 0, `seed instance lama ${t.slug}: ${run.stdout} ${run.stderr}`);
}

async function counts(dbPath) {
  const client = createClient({ url: 'file:' + dbPath });
  try {
    const out = {};
    for (const table of ['users', 'routers', 'packages', 'customers', 'invoices']) {
      const rs = await client.execute(`SELECT COUNT(*) AS n FROM ${table}`);
      out[table] = Number(rs.rows[0].n);
    }
    const total = await client.execute('SELECT COALESCE(SUM(total_tagihan),0) AS n FROM invoices');
    out.totalTagihan = Number(total.rows[0].n);
    const integrity = await client.execute('PRAGMA integrity_check');
    out.integrity = String(integrity.rows[0][0]);
    return out;
  } finally { try { client.close(); } catch { /* sudah tertutup */ } }
}
const hashFile = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');

const before = {};
const legacyHash = {};
for (const t of tenants) {
  before[t.slug] = await counts(path.join(t.legacyDir, 'belink.sqlite'));
  assert.equal(before[t.slug].integrity, 'ok');
  legacyHash[t.slug] = hashFile(path.join(t.legacyDir, 'belink.sqlite'));
}

// --- 2. Salin folder data ke struktur tenant + tenants.json dari secret lama. ---
for (const t of tenants) fs.cpSync(t.legacyDir, t.shadowDir, { recursive: true });
fs.writeFileSync(registry, JSON.stringify({
  tenants: tenants.map((t) => ({
    slug: t.slug, domains: [t.host], dataDir: t.shadowDir,
    sessionSecret: t.sessionSecret,
    ...(t.encryptionKey ? { encryptionKey: t.encryptionKey } : {}),
  })),
}, null, 2), { mode: 0o600 });
// Di salinan bayangan cron dimatikan semua (panduan cutover): proses
// bayangan tidak boleh mengisolir/menghapus voucher/mengirim WA nyata
// selagi instance lama masih hidup.
for (const t of tenants) {
  const client = createClient({ url: 'file:' + path.join(t.shadowDir, 'belink.sqlite') });
  try {
    for (const key of ['wa_queue', 'sync_jobs', 'sync_koneksi', 'auto_isolir', 'voucher_expire']) {
      await client.execute({
        sql: "INSERT INTO settings (kunci,nilai) VALUES (?, '0') ON CONFLICT(kunci) DO UPDATE SET nilai='0'",
        args: [`cron_${key}_enabled`],
      });
    }
  } finally { try { client.close(); } catch { /* sudah tertutup */ } }
}

function startServer(env) {
  const port = 34000 + Math.floor(Math.random() * 2000);
  const serverEnv = { ...process.env, HOSTNAME: '127.0.0.1', PORT: String(port), BELINK_FORCE_SQLITE: '1' };
  for (const [k, v] of Object.entries(env)) {
    if (v === null) delete serverEnv[k]; else serverEnv[k] = v;
  }
  const server = spawn(process.execPath, [path.join(repo, '.output/server/index.mjs')], {
    cwd: repo,
    env: serverEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  const req = ({ host, path: urlPath, method = 'GET', cookie = '', body = null }) => new Promise((resolve, reject) => {
    const data = body === null ? null : JSON.stringify(body);
    const r = http.request({
      hostname: '127.0.0.1', port, path: urlPath, method,
      headers: {
        host,
        ...(cookie ? { cookie } : {}),
        ...(method !== 'GET' ? { origin: `http://${host}`, 'content-type': 'application/json' } : {}),
        ...(data !== null ? { 'content-length': Buffer.byteLength(data) } : {}),
      },
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode, headers: res.headers, buf: Buffer.concat(chunks),
        get text() { return this.buf.toString('utf8'); },
      }));
    });
    r.on('error', reject);
    r.setTimeout(30000, () => r.destroy(new Error(`timeout ${method} ${urlPath}`)));
    if (data !== null) r.write(data);
    r.end();
  });
  const ready = async (host) => {
    for (let i = 0; ; i++) {
      try { const r = await req({ host, path: '/login' }); if (r.status) return; }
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

let checks = 0;
try {
  // --- 3. Satu proses mode tenant melayani salinan kedua tenant. ---
  const shadow = startServer({
    BELINK_TENANTS_FILE: registry, BELINK_WA_BAILEYS_MOCK: 'connected',
    SESSION_SECRET: 'secret-bersama-dummy-tidak-dipakai', ENCRYPTION_KEY: null,
  });
  try {
    await shadow.ready(tenants[0].host);
    assert.equal((await shadow.req({ host: 'asing.example.com', path: '/login' })).status, 404);
    for (const t of tenants) {
      const other = tenants.find((x) => x !== t);
      const login = await shadow.req({
        host: t.host, path: '/api/auth/login', method: 'POST',
        body: { username: 'admin', password: t.password },
      });
      checks++;
      assert.equal(login.status, 200, `login bayangan ${t.slug} pakai password lama: ${login.text}`);
      t.cookie = String(login.headers['set-cookie']?.[0] || '').split(';')[0];
      assert.ok(t.cookie.startsWith('belink_session='));

      const dash = await shadow.req({ host: t.host, path: '/api/dashboard', cookie: t.cookie });
      checks++;
      assert.equal(dash.status, 200, `dashboard ${t.slug}`);
      assert.ok(!dash.buf.includes(other.marker), `penanda ${other.slug} bocor ke dashboard ${t.slug}`);
      const p = JSON.parse(dash.text).pelanggan;
      const aktif = t.customers.filter(([s]) => s === 'aktif').length;
      const online = t.customers.filter(([s, k]) => s === 'aktif' && k === 'online').length;
      assert.deepEqual(
        { aktif: p.aktif, isolir: p.isolir, online: p.online, off: p.off },
        { aktif, isolir: t.customers.length - aktif, online, off: aktif - online },
        `angka dashboard ${t.slug} harus sama seperti instance lama`);

      for (const urlPath of ['/api/customers', '/api/invoices/data', '/api/routers/data']) {
        const res = await shadow.req({ host: t.host, path: urlPath, cookie: t.cookie });
        checks++;
        assert.ok(res.buf.includes(t.marker), `penanda ${t.slug} harus ada di ${urlPath}`);
        assert.ok(!res.buf.includes(other.marker), `penanda ${other.slug} bocor ke ${t.slug} ${urlPath}`);
      }
      // Upload tersalin dan hanya terbuka di domain pemiliknya.
      const foto = await shadow.req({ host: t.host, path: '/assets/img/foto-sama.webp', cookie: t.cookie });
      checks++;
      assert.equal(foto.status, 200);
      assert.ok(foto.buf.includes(t.marker));
      const fotoSilang = await shadow.req({ host: other.host, path: '/assets/img/foto-sama.webp', cookie: t.cookie });
      checks++;
      assert.equal(fotoSilang.status, 401, `cookie ${t.slug} harus ditolak di domain ${other.slug}`);
      // Sesi Baileys ikut tersalin apa adanya (di produksi: tanpa QR ulang).
      assert.equal(
        fs.readFileSync(path.join(t.shadowDir, 'wa-baileys-auth', 'creds.json'), 'utf8'),
        `sesi-wa-${t.marker}`);
    }
    // Jumlah baris + total tagihan salinan sama persis dengan aslinya.
    for (const t of tenants) {
      assert.deepEqual(await counts(path.join(t.shadowDir, 'belink.sqlite')), before[t.slug],
        `hitungan ${t.slug} berubah di bayangan`);
      // Folder instance lama tidak disentuh proses bayangan.
      assert.equal(hashFile(path.join(t.legacyDir, 'belink.sqlite')), legacyHash[t.slug],
        `database instance lama ${t.slug} berubah selama uji bayangan`);
    }
    // Backup sekali jalan dari struktur tenant: kedua DB dalam satu folder.
    const backupDir = path.join(tmp, 'backup-bayangan');
    const backup = spawnSync(process.execPath,
      [path.join(repo, 'scripts/backup-semua-db.mjs'), backupDir],
      { cwd: repo, env: { ...process.env, BELINK_TENANTS_FILE: registry }, encoding: 'utf8' });
    assert.equal(backup.status, 0, `backup bayangan: ${backup.stdout} ${backup.stderr}`);
    const hasil = fs.readdirSync(backupDir);
    assert.equal(hasil.length, 1, 'satu folder backup bertanggal');
    const isi = fs.readdirSync(path.join(backupDir, hasil[0]));
    for (const t of tenants) {
      assert.ok(isi.includes(`${t.slug}.sqlite`), `backup ${t.slug}.sqlite ada`);
      assert.deepEqual(await counts(path.join(backupDir, hasil[0], `${t.slug}.sqlite`)), before[t.slug],
        `isi backup ${t.slug} sama dengan aslinya`);
    }
    assert.ok(isi.includes('manifest.json'));
  } finally {
    await shadow.stop();
  }

  // --- 4. Rollback: instance lama jalan lagi dari folder aslinya. ---
  for (const t of tenants) {
    const env = {
      BELINK_DATA_DIR: t.legacyDir, SESSION_SECRET: t.sessionSecret,
      BELINK_WA_BAILEYS_MOCK: 'connected', BELINK_TENANTS_FILE: null,
      ENCRYPTION_KEY: t.encryptionKey || null,
    };
    const legacy = startServer(env);
    try {
      await legacy.ready('localhost');
      const login = await legacy.req({
        host: 'localhost', path: '/api/auth/login', method: 'POST',
        body: { username: 'admin', password: t.password },
      });
      checks++;
      assert.equal(login.status, 200, `login rollback legacy ${t.slug}: ${login.text}`);
      const cookie = String(login.headers['set-cookie']?.[0] || '').split(';')[0];
      const cust = await legacy.req({ host: 'localhost', path: '/api/customers', cookie });
      checks++;
      assert.ok(cust.buf.includes(t.marker), `data ${t.slug} utuh setelah rollback`);
      const other = tenants.find((x) => x !== t);
      assert.ok(!cust.buf.includes(other.marker));
    } finally {
      await legacy.stop();
    }
  }

  console.log(`test-tenant-bayangan: OK (${checks} respons diperiksa, hitungan kedua tenant sama, rollback legacy utuh)`);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
