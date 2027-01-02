#!/usr/bin/env node
// Tes mode tampilan terang/gelap/sistem KHUSUS panel (sisi server/HTML):
// - Script penentu tema panel ada di <head> SEBELUM isi <body>, jadi
//   class 'dark' terpasang sebelum cat pertama (tanpa kedip).
// - Script itu hanya jalan di path /panel; halaman tenant (login)
//   tidak disentuh — opsi mode hanya untuk panel, bukan keseluruhan.
// Pilihan Terang/Gelap/Sistem + tersimpan di perangkat diverifikasi
// di browser dummy saat fitur dibuat (localStorage 'belink-theme'
// pada origin panel).
//
// Jalankan: node scripts/test-tema-panel.mjs
// (build dijalankan dulu; BELINK_TEST_SKIP_BUILD=1 untuk iterasi lokal.)
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let checks = 0;
const ok = (value, msg) => { checks++; assert.ok(value, msg); };

if (!process.env.BELINK_TEST_SKIP_BUILD) {
  const build = spawnSync('npm', ['run', 'build'], { cwd: repo, stdio: 'inherit' });
  assert.equal(build.status, 0, 'build harus lulus sebelum tes tema');
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-tema-panel-'));
const port = 38000 + Math.floor(Math.random() * 2000);
const env = {
  ...process.env,
  HOSTNAME: '127.0.0.1',
  PORT: String(port),
  BELINK_FORCE_SQLITE: '1',
  BELINK_PANEL_DOMAIN: 'panel.example.com',
  BELINK_DATA_DIR: path.join(tmp, 'data'),
  BELINK_WA_BAILEYS_MOCK: 'connected',
  SESSION_SECRET: 'dummy-secret-tema-1234567890',
};
delete env.BELINK_TENANTS_FILE;
delete env.ADMIN_PASSWORD;
const server = spawn(process.execPath, [path.join(repo, '.output/server/index.mjs')], {
  cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
server.stdout.on('data', (d) => { log += d; });
server.stderr.on('data', (d) => { log += d; });

const get = (host, urlPath, { method = 'GET', cookie = '', body = null } = {}) =>
  new Promise((resolve, reject) => {
  const data = body === null ? null : JSON.stringify(body);
  const r = http.request(
    {
      hostname: '127.0.0.1', port, path: urlPath, method,
      headers: {
        host,
        ...(cookie ? { cookie } : {}),
        ...(method !== 'GET'
          ? { origin: `http://${host}`, 'content-type': 'application/json' } : {}),
        ...(data ? { 'content-length': Buffer.byteLength(data) } : {}),
      },
    },
    (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({
        status: res.statusCode, headers: res.headers, text: Buffer.concat(chunks).toString('utf8'),
      }));
    },
  );
  r.on('error', reject);
  r.setTimeout(30000, () => r.destroy(new Error(`timeout ${urlPath}`)));
  r.end(data || undefined);
});

try {
  for (let i = 0; ; i++) {
    try { const r = await get('panel.example.com', '/panel'); if (r.status) break; }
    catch { if (i > 60) throw new Error(`server tidak siap:\n${log}`); }
    await new Promise((r) => setTimeout(r, 500));
  }

  const setup = await get('panel.example.com', '/api/panel/setup', {
    method: 'POST',
    body: { username: 'tuan', password: 'password-panel-dummy', confirmPassword: 'password-panel-dummy' },
  });
  ok(setup.status === 200, `setup panel dummy (${setup.status})`);
  const cookie = String(setup.headers['set-cookie']?.[0] || '').split(';')[0];
  const tenant = await get('panel.example.com', '/api/panel/tenants', {
    method: 'POST', cookie,
    body: {
      name: 'Tenant Dummy', slug: 'dummy', domains: 'tenant.example.com',
      adminUsername: 'admin', adminPassword: 'belink123',
    },
  });
  ok(tenant.status === 200, `buat tenant dummy (${tenant.status})`);

  const panel = await get('panel.example.com', '/panel');
  ok(panel.status === 200, `panel terbuka (${panel.status})`);
  const scriptAt = panel.text.indexOf("localStorage.getItem('belink-theme')");
  ok(scriptAt > -1, 'panel: script penentu tema panel ada');
  ok(scriptAt < panel.text.indexOf('</head>')
    && scriptAt < panel.text.indexOf('<body'),
    'panel: script tema di head sebelum body (anti-kedip)');
  ok(panel.text.includes("location.pathname!=='/panel'"),
    'panel: script tema hanya jalan di /panel');
  ok(panel.text.includes('prefers-color-scheme: dark'),
    'panel: opsi Sistem mengikuti perangkat');

  const login = await get('tenant.example.com', '/login');
  ok(login.status === 200, `login tenant terbuka (${login.status})`);
  ok(!login.text.includes('Mode tampilan panel'),
    'tenant: tidak ada opsi mode tampilan panel di login tenant');
  ok(!login.text.includes('Tampilan</p>'),
    'tenant: tidak ada bagian Tampilan baru di login tenant');

  console.log(`test-tema-panel: ${checks} pemeriksaan lulus.`);
} finally {
  server.kill('SIGTERM');
  await Promise.race([
    new Promise((res) => server.on('exit', res)),
    new Promise((res) => setTimeout(res, 5000)).then(() => server.kill('SIGKILL')),
  ]);
  fs.rmSync(tmp, { recursive: true, force: true });
}
