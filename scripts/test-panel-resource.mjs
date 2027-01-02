#!/usr/bin/env node
// Tes resource server di panel (CPU, RAM, penyimpanan):
// - Parser /proc/stat, /proc/meminfo, /proc/loadavg + persen CPU dari
//   selisih dua bacaan; bacaan rusak/kosong = null, bukan error.
// - Runtime dummy mode panel: endpoint hanya hidup di domain panel
//   dengan sesi panel (tanpa cookie 401, domain tenant/asing 404),
//   bentuk respons CPU/RAM/disk masuk akal, panggilan kedua (cache /
//   delta CPU) tetap jalan.
//
// Jalankan: node scripts/test-panel-resource.mjs
// (build dijalankan dulu; BELINK_TEST_SKIP_BUILD=1 untuk iterasi lokal.)
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let checks = 0;
const eq = (actual, expected, msg) => { checks++; assert.equal(actual, expected, msg); };
const ok = (value, msg) => { checks++; assert.ok(value, msg); };

// --- unit parser ---
const mod = await import(pathToFileURL(path.join(repo, 'src/lib/server/server-resource.ts')).href);

const stat1 = 'cpu  100 0 100 800 0 0 0 0 0 0\ncpu0 50 0 50 400 0 0 0 0 0 0\ncpu1 50 0 50 400 0 0 0 0 0 0\nintr 123\n';
const stat2 = 'cpu  150 0 150 900 0 0 0 0 0 0\ncpu0 75 0 75 450 0 0 0 0 0 0\ncpu1 75 0 75 450 0 0 0 0 0 0\n';
const s1 = mod.parseProcStat(stat1);
const s2 = mod.parseProcStat(stat2);
eq(s1.cores, 2, 'jumlah core dari baris cpuN');
eq(s1.idle, 800, 'idle /proc/stat');
eq(s1.total, 1000, 'total /proc/stat');
// Delta total 200, idle 100 -> 50% sibuk.
eq(mod.cpuPercent(s1, s2), 50, 'persen CPU dari delta');
eq(mod.cpuPercent(s1, s1), null, 'delta nol = persen tidak diketahui');
eq(mod.parseProcStat('bukan proc stat'), null, '/proc/stat rusak = null');
eq(mod.parseProcStat('cpu  a b c d\n'), null, '/proc/stat non-angka = null');

const ram = mod.parseMeminfo(
  'MemTotal:        8192000 kB\nMemFree:          512000 kB\nMemAvailable:    6144000 kB\nBuffers:          128000 kB\nCached:          1024000 kB\n',
);
eq(ram.totalBytes, 8192000 * 1024, 'RAM total dari MemTotal');
eq(ram.availableBytes, 6144000 * 1024, 'RAM sisa dari MemAvailable');
eq(ram.usedBytes, ram.totalBytes - ram.availableBytes, 'RAM terpakai = total - tersedia');
eq(ram.percent, 25, 'persen RAM');
const ramLama = mod.parseMeminfo('MemTotal: 4096000 kB\nMemFree: 1024000 kB\nBuffers: 0 kB\nCached: 1024000 kB\n');
eq(ramLama.percent, 50, 'kernel tanpa MemAvailable memakai Free+Buffers+Cached');
eq(mod.parseMeminfo('tidak ada memori'), null, 'meminfo rusak = null');

assert.deepEqual(mod.parseLoadavg('0.32 0.28 0.25 1/234 5678\n'), [0.32, 0.28, 0.25]);
checks++;
eq(mod.parseLoadavg('rusak'), null, 'loadavg rusak = null');

// --- runtime dummy mode panel ---
if (!process.env.BELINK_TEST_SKIP_BUILD) {
  const build = spawnSync('npm', ['run', 'build'], { cwd: repo, stdio: 'inherit' });
  assert.equal(build.status, 0, 'build harus lulus sebelum tes resource panel');
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-panel-resource-'));
const panelHost = 'panel.example.com';
const port = 36000 + Math.floor(Math.random() * 2000);
const env = {
  ...process.env,
  HOSTNAME: '127.0.0.1',
  PORT: String(port),
  BELINK_FORCE_SQLITE: '1',
  BELINK_PANEL_DOMAIN: panelHost,
  BELINK_DATA_DIR: path.join(tmp, 'data'),
  BELINK_WA_BAILEYS_MOCK: 'connected',
  SESSION_SECRET: 'secret-dummy-tes-resource-panel-0123456789',
};
delete env.BELINK_TENANTS_FILE;
delete env.ADMIN_PASSWORD;
const server = spawn(process.execPath, [path.join(repo, '.output/server/index.mjs')], {
  cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'],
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
      get json() { try { return JSON.parse(this.text); } catch { return {}; } },
    }));
  });
  r.on('error', reject);
  r.setTimeout(30000, () => r.destroy(new Error(`timeout ${method} ${urlPath}`)));
  if (data !== null) r.write(data);
  r.end();
});

try {
  for (let i = 0; ; i++) {
    try { const r = await req({ host: panelHost, path: '/panel' }); if (r.status) break; }
    catch { if (i > 60) throw new Error(`server tidak siap:\n${log}`); }
    await new Promise((r) => setTimeout(r, 500));
  }

  // Belum setup / belum login: terkunci.
  eq((await req({ host: panelHost, path: '/api/panel/resource' })).status, 409,
    'resource terkunci sebelum setup panel');
  const setup = await req({
    host: panelHost, path: '/api/panel/setup', method: 'POST',
    body: { username: 'tuan', password: 'password-panel-dummy', confirmPassword: 'password-panel-dummy' },
  });
  eq(setup.status, 200, `setup panel: ${setup.text}`);
  const cookie = String(setup.headers['set-cookie']?.[0] || '').split(';')[0];
  ok(cookie.startsWith('belink_panel_session='), 'cookie panel terpasang');

  eq((await req({ host: panelHost, path: '/api/panel/resource' })).status, 401,
    'resource tanpa sesi panel = 401');
  eq((await req({ host: 'tenant.example.com', path: '/api/panel/resource', cookie })).status, 404,
    'resource tidak hidup di domain tenant');
  eq((await req({ host: 'asing.example.com', path: '/api/panel/resource', cookie })).status, 404,
    'resource tidak hidup di domain asing');

  const first = await req({ host: panelHost, path: '/api/panel/resource', cookie });
  eq(first.status, 200, `resource panel: ${first.text}`);
  const r = first.json.resource;
  ok(r && typeof r.sampledAt === 'string', 'resource punya sampledAt');
  if (process.platform === 'linux') {
    ok(r.cpu && (r.cpu.percent === null || (r.cpu.percent >= 0 && r.cpu.percent <= 100)),
      `persen CPU masuk akal: ${JSON.stringify(r.cpu)}`);
    ok(r.cpu.cores >= 1, 'jumlah core terbaca');
    ok(r.ram && r.ram.totalBytes > 0 && r.ram.usedBytes >= 0
      && r.ram.usedBytes <= r.ram.totalBytes && r.ram.percent >= 0 && r.ram.percent <= 100,
    `RAM masuk akal: ${JSON.stringify(r.ram)}`);
    ok(r.disk && r.disk.totalBytes > 0 && r.disk.usedBytes >= 0
      && r.disk.freeBytes >= 0 && r.disk.percent >= 0 && r.disk.percent <= 100,
    `penyimpanan masuk akal: ${JSON.stringify(r.disk)}`);
    ok(r.uptimeSeconds > 0, 'uptime terbaca');
  }

  // Panggilan kedua: cache/delta CPU tetap jalan, tidak error.
  const second = await req({ host: panelHost, path: '/api/panel/resource', cookie });
  eq(second.status, 200, 'resource panggilan kedua');
  ok(second.json.resource, 'resource kedua ada isinya');

  console.log(`test-panel-resource: ${checks} pemeriksaan lulus.`);
} finally {
  server.kill('SIGTERM');
  await Promise.race([
    new Promise((res) => server.on('exit', res)),
    new Promise((res) => setTimeout(res, 5000)).then(() => server.kill('SIGKILL')),
  ]);
  fs.rmSync(tmp, { recursive: true, force: true });
}
