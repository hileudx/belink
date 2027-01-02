// PPPoE Belum Terdaftar hanya menampilkan sesi online (keputusan tuan
// 2027-01-02): secret offline/disabled tidak tampil, yang sudah
// terdaftar tidak tampil, duplikat sesi satu baris.
// Jalankan: node scripts/test-pppoe-belum-terdaftar-online.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let src = fs.readFileSync(path.join(repo, 'src/routes/api/unmanaged/data.ts'), 'utf8');

const stub = `
const createFileRoute = () => (opts) => opts;
const queryAll = async (sql) => sql.includes('FROM routers')
  ? [{ id: 1, lokasi_site: 'Router Dummy', ip_address: '10.0.0.1' }]
  : [{ router_id: 1, pppoe_username: 'sudahterdaftar' }];
const json = (body) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } });
const requireCap = async () => ({ username: 'admin' });
const rosTrap = () => '';
const routerOS = () => ({
  connect: async () => true,
  disconnect: () => {},
  comm: async (cmd) => {
    if (cmd === '/ppp/active/print') return [
      { name: 'onlinebelumdaftar', address: '10.5.0.10', service: 'pppoe', uptime: '1h2m' },
      { name: 'OnlineBelumDaftar', address: '10.5.0.10', service: 'pppoe', uptime: '1h2m' },
      { name: 'sudahterdaftar', address: '10.5.0.11', service: 'pppoe', uptime: '2h' },
      { name: 'onlinedisabled', address: '10.5.0.12', service: 'pppoe', uptime: '3h' },
    ];
    if (cmd === '/ppp/secret/print') return [
      { name: 'onlinebelumdaftar', service: 'pppoe', disabled: 'no' },
      { name: 'sudahterdaftar', service: 'pppoe', disabled: 'no' },
      { name: 'onlinedisabled', service: 'pppoe', disabled: 'yes' },
      { name: 'offlinebelumdaftar', service: 'any', disabled: 'no', 'remote-address': '10.5.0.20' },
      { name: 'offlinedisabled', service: 'pppoe', disabled: 'yes' },
    ];
    return [];
  },
});
`;
src = src
  .replace("import { createFileRoute } from '@tanstack/react-router'", stub)
  .replace("import { queryAll } from '@/lib/server/db';", '')
  .replace("import { json, requireCap } from '@/lib/server/auth';", '')
  .replace("import { routerOS, rosTrap } from '@/lib/server/routeros';", '');
assert.ok(!src.includes("from '@/lib/server"), 'stub terpasang');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-unmanaged-online-'));
const modPath = path.join(tmp, 'data.ts');
fs.writeFileSync(modPath, src);
const mod = await import(pathToFileURL(modPath).href);
const res = await mod.Route.server.handlers.GET({ request: new Request('http://localhost/api/unmanaged/data') });
const body = await res.json();

let checks = 0;
const ok = (v, m) => { checks++; assert.ok(v, m); };
ok(body.success === true, 'respons sukses');
ok(body.total === 1, `total hanya 1 sesi online belum terdaftar (dapat ${body.total})`);
ok(body.rows.length === 1 && body.rows[0].username === 'onlinebelumdaftar', 'barisnya sesi online belum terdaftar');
ok(body.rows[0].status_koneksi === 'online' && body.rows[0].uptime === '1h2m', 'status online + uptime sesi');
ok(!body.rows.some((r) => r.username.toLowerCase().includes('offline')), 'secret offline tidak tampil');
ok(!body.rows.some((r) => r.username === 'onlinedisabled'), 'secret disabled tidak tampil');
ok(!body.rows.some((r) => r.username === 'sudahterdaftar'), 'yang sudah terdaftar tidak tampil');
console.log(`test-pppoe-belum-terdaftar-online: ${checks} pemeriksaan lulus`);
