// Regresi audit 2026-12-31 tingkat menengah:
// - rate-limit reservasi sinkron: request paralel tidak melewati batas
// - batas body global 413 sebelum handler
// - logout panel mencabut token beredar
// - validasi impor DB: kolom inti kurang / trigger asing ditolak
// - SQLite WAL aktif
// Jalankan: node scripts/test-audit-menengah.mjs
// (build dijalankan dulu; BELINK_TEST_SKIP_BUILD=1 untuk iterasi lokal.)
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// Salinan modul server dengan import relatif berekstensi .ts agar bisa
// diimpor langsung Node (kode produksi memakai import tanpa ekstensi
// yang hanya dipahami bundler). Dihapus di akhir tes.
const serverCopy = fs.mkdtempSync(path.join(repo, '.tmp-audit-menengah-'));
for (const f of fs.readdirSync(path.join(repo, 'src/lib/server'))) {
  if (!f.endsWith('.ts')) continue;
  const src = fs.readFileSync(path.join(repo, 'src/lib/server', f), 'utf8')
    .replace(/from '(\.\/[a-zA-Z0-9_-]+)'/g, "from '$1.ts'");
  fs.writeFileSync(path.join(serverCopy, f), src);
}
const serverImport = (name) => import(pathToFileURL(path.join(serverCopy, name)).href);
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// --- 1. Reservasi rate-limit paralel (unit) ---
{
  const { reserveAttempts } = await serverImport('rate-limit.ts');
  // 20 percobaan "paralel": semuanya reservasi sebelum ada yang commit.
  const results = Array.from({ length: 20 }, () => reserveAttempts([
    { key: 'tes-paralel', rule: { windowMs: 15 * 60 * 1000, maxFailures: 5 } },
  ]));
  const allowed = results.filter((r) => r.waitSec === 0).length;
  ok(allowed === 5, `maks 5 reservasi paralel lolos, dapat ${allowed}`);
  ok(results.filter((r) => r.waitSec > 0).length === 15, 'sisanya 429');
  // Sukses mencabut reservasi: slot bebas lagi.
  results[0].commit(true, true);
  const again = reserveAttempts([
    { key: 'tes-paralel', rule: { windowMs: 15 * 60 * 1000, maxFailures: 5 } },
  ]);
  ok(again.waitSec === 0, 'setelah sukses+clear, percobaan baru lolos');
  // Mode backoff: 3 bebas, ke-5 kena jeda.
  const backoff = Array.from({ length: 6 }, () => reserveAttempts([
    { key: 'tes-backoff', rule: { windowMs: 15 * 60 * 1000, freeFailures: 3, capSec: 120 } },
  ]));
  ok(backoff.slice(0, 4).every((r) => r.waitSec === 0), 'backoff: 4 pertama lolos');
  ok(backoff[4].waitSec > 0 && backoff[5].waitSec > 0, 'backoff: berikutnya kena jeda');
}

// --- 2. Validasi impor DB (unit) ---
{
  process.env.BELINK_FORCE_SQLITE = '1';
  const { validateSqliteBelink } = await serverImport('database.ts');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-validasi-'));
  const mkDb = (name, ddl) => {
    const file = path.join(tmp, name);
    const db = new DatabaseSync(file);
    db.exec(ddl);
    db.close();
    return file;
  };
  const core = `
    CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, password TEXT, name TEXT, role TEXT);
    INSERT INTO users VALUES (1,'admin','x','Admin','super_admin');
    CREATE TABLE routers (id INTEGER PRIMARY KEY, lokasi_site TEXT, ip_address TEXT, api_username TEXT, api_password TEXT, api_port INTEGER, status TEXT, last_check TEXT, remote_port INTEGER);
    CREATE TABLE packages (id INTEGER PRIMARY KEY, nama_paket TEXT, harga REAL, profile_mikrotik TEXT);
    CREATE TABLE invoices (id INTEGER PRIMARY KEY, nomor_tagihan TEXT, customer_id INTEGER, periode_bulan TEXT, total_tagihan REAL, tanggal_dibuat TEXT, batas_bayar TEXT, tanggal_lunas TEXT, status TEXT);
    CREATE TABLE payments (id INTEGER PRIMARY KEY, invoice_id INTEGER, nominal_bayar REAL, tanggal_bayar TEXT, diproses_oleh INTEGER, keterangan TEXT);
    CREATE TABLE settings (kunci TEXT PRIMARY KEY, nilai TEXT);
    CREATE TABLE wa_logs (id INTEGER PRIMARY KEY, customer_id INTEGER, tipe TEXT, target TEXT, pesan TEXT, status TEXT, respon TEXT, created_at TEXT);
    CREATE TABLE wa_queue (id INTEGER PRIMARY KEY, customer_id INTEGER, tipe TEXT, target TEXT, pesan TEXT, status TEXT, attempts INTEGER, respon TEXT, scheduled_at TEXT, sent_at TEXT, created_at TEXT);
    CREATE TABLE odp (id INTEGER PRIMARY KEY, nama_odp TEXT, koordinat TEXT, latitude REAL, longitude REAL, created_at TEXT);
    CREATE TABLE olts (id INTEGER PRIMARY KEY, nama_olt TEXT, lokasi TEXT, url_remote TEXT, created_at TEXT);
  `;
  const customersOk = `CREATE TABLE customers (id INTEGER PRIMARY KEY, nama_pelanggan TEXT, alamat TEXT, whatsapp TEXT, pppoe_username TEXT, router_id INTEGER, package_id INTEGER, status TEXT, status_koneksi TEXT, ip TEXT, last_seen TEXT, created_at TEXT);`;
  const good = mkDb('bagus.sqlite', core + customersOk);
  const info = await validateSqliteBelink(good);
  ok(info.users === 1, 'DB lengkap lolos validasi');

  const missingCol = mkDb('kurang-kolom.sqlite', core +
    `CREATE TABLE customers (id INTEGER PRIMARY KEY, nama_pelanggan TEXT, status TEXT);`);
  await assert.rejects(validateSqliteBelink(missingCol), /status_koneksi/,
    'DB kurang kolom customers ditolak');
  checks++;

  const withTrigger = mkDb('trigger.sqlite', core + customersOk +
    `CREATE TRIGGER jahat AFTER INSERT ON customers BEGIN SELECT 1; END;`);
  await assert.rejects(validateSqliteBelink(withTrigger), /trigger/,
    'DB ber-trigger asing ditolak');
  checks++;
  fs.rmSync(tmp, { recursive: true, force: true });
}

// --- 3. Logout panel mencabut token (unit) ---
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-panel-revoke-'));
  process.env.BELINK_PANEL_DOMAIN = 'panel.example.com';
  process.env.BELINK_DATA_DIR = tmp;
  delete process.env.BELINK_TENANTS_FILE;
  const panel = await serverImport('panel.ts');
  await panel.setupPanelAdmin('adminpanel', 'password-panel-123');
  const admin = panel.panelAdmin();
  const token = panel.createPanelToken(admin);
  const req = new Request('http://panel.example.com/panel', {
    headers: { cookie: `belink_panel_session=${token}` },
  });
  ok(panel.panelSessionUser(req)?.username === 'adminpanel', 'token panel berlaku sebelum logout');
  panel.revokePanelSessions();
  ok(panel.panelSessionUser(req) === null, 'token lama dicabut setelah logout');
  const fresh = panel.createPanelToken(panel.panelAdmin());
  const req2 = new Request('http://panel.example.com/panel', {
    headers: { cookie: `belink_panel_session=${fresh}` },
  });
  ok(panel.panelSessionUser(req2)?.username === 'adminpanel', 'login baru sesudah logout berlaku');
  delete process.env.BELINK_PANEL_DOMAIN;
  delete process.env.BELINK_DATA_DIR;
  fs.rmSync(tmp, { recursive: true, force: true });
}

// --- 4. Runtime: batas body + login paralel + WAL ---
if (!process.env.BELINK_TEST_SKIP_BUILD) {
  const build = spawnSync('npm', ['run', 'build'], { cwd: repo, stdio: 'inherit' });
  assert.equal(build.status, 0, 'build harus lulus sebelum tes runtime');
}
{
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-menengah-'));
  const dataDir = path.join(tmp, 'data');
  const port = 36000 + Math.floor(Math.random() * 2000);
  const env = {
    ...process.env,
    HOSTNAME: '127.0.0.1', PORT: String(port),
    BELINK_FORCE_SQLITE: '1', BELINK_DATA_DIR: dataDir,
    SESSION_SECRET: 'secret-tes-menengah-0123456789',
    ADMIN_USERNAME: 'admin', ADMIN_PASSWORD: 'password-admin-123',
    BELINK_WA_BAILEYS_MOCK: 'offline',
  };
  delete env.BELINK_PANEL_DOMAIN;
  delete env.BELINK_TENANTS_FILE;
  const server = spawn(process.execPath, [path.join(repo, '.output/server/index.mjs')], {
    cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  const req = ({ path: urlPath, method = 'GET', body = null, raw = null, chunked = false }) =>
    new Promise((resolve, reject) => {
      const data = raw !== null ? raw : (body === null ? null : JSON.stringify(body));
      const r = http.request({
        hostname: '127.0.0.1', port, path: urlPath, method,
        headers: {
          host: 'localhost',
          ...(method !== 'GET' ? { origin: 'http://localhost', 'content-type': 'application/json' } : {}),
          ...(data !== null && !chunked ? { 'content-length': Buffer.byteLength(data) } : {}),
        },
      }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString('utf8') }));
      });
      r.on('error', reject);
      r.setTimeout(30000, () => r.destroy(new Error(`timeout ${method} ${urlPath}`)));
      if (data !== null) r.write(data);
      r.end();
    });
  try {
    for (let i = 0; ; i++) {
      try { const r = await req({ path: '/login' }); if (r.status) break; }
      catch { if (i > 60) throw new Error(`server tidak siap:\n${log}`); }
      await new Promise((r) => setTimeout(r, 500));
    }
    // Body raksasa ke login publik: 413 sebelum handler/bcrypt.
    const big = JSON.stringify({ username: 'admin', password: 'x'.repeat(5 * 1024 * 1024) });
    const bigRes = await req({ path: '/api/auth/login', method: 'POST', raw: big });
    ok(bigRes.status === 413, `body 5 MiB ke login ditolak 413, dapat ${bigRes.status}`);
    const bigChunked = await req({ path: '/api/auth/login', method: 'POST', raw: big, chunked: true });
    ok(bigChunked.status === 411, `body chunked tanpa Content-Length ditolak 411, dapat ${bigChunked.status}`);

    // Login salah paralel: reservasi membuat mayoritas kena 429,
    // bukan semuanya menjalankan bcrypt.
    const attempts = await Promise.all(Array.from({ length: 20 }, () =>
      req({ path: '/api/auth/login', method: 'POST', body: { username: 'admin', password: 'salah' } })));
    const statuses = attempts.map((a) => a.status);
    const limited = statuses.filter((s) => s === 429).length;
    const unauthorized = statuses.filter((s) => s === 401).length;
    ok(unauthorized <= 4, `login paralel yang sampai bcrypt <=4, dapat ${unauthorized} (${statuses})`);
    ok(limited >= 16, `login paralel mayoritas 429, dapat ${limited}`);

    // WAL aktif di file DB.
    const db = new DatabaseSync(path.join(dataDir, 'belink.sqlite'), { readOnly: true });
    const mode = db.prepare('PRAGMA journal_mode').get();
    db.close();
    ok(String(mode.journal_mode).toLowerCase() === 'wal', `journal_mode=wal, dapat ${mode.journal_mode}`);
  } finally {
    server.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 1000));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

fs.rmSync(serverCopy, { recursive: true, force: true });
console.log(`test-audit-menengah: ${checks} pemeriksaan lulus`);
