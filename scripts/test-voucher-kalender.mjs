// Uji masa berlaku kalender voucher hotspot: parse durasi/uptime,
// keputusan login-pertama/kedaluwarsa, dan processVoucherExpiry dengan
// MikroTik + DB stub (tidak ada router/DB asli yang disentuh).
// Jalankan: node scripts/test-voucher-kalender.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let src = fs.readFileSync(path.join(repo, 'src/lib/server/hotspot.ts'), 'utf8');
src = src
  .replace("import { routerOS, rosTrap, type RouterOSClient } from './routeros';",
    'const routerOS = globalThis.__mockRouterOS; const rosTrap = (rows) => { const t = (rows || []).find(r => r.__trap); return t ? t.message : null; };')
  .replace("import { queryAll, queryExec, queryOne, txRun } from './db';",
    'const queryAll = globalThis.__mockQueryAll; const queryExec = globalThis.__mockQueryExec; const queryOne = globalThis.__mockQueryOne; const txRun = async (fn) => fn({ exec: globalThis.__mockQueryExec, queryOne: globalThis.__mockQueryOne });')
  .replace("import { enqueueSyncJobTx } from './sync';",
    'const enqueueSyncJobTx = async (_tx, kind, payload) => globalThis.__mockEnqueue(kind, payload);');
assert.ok(!src.includes("from './"), 'semua import server harus ter-stub');

const now = Date.parse('2026-12-29T12:00:00.000Z');
const iso = (ms) => { const d = new Date(ms + 7 * 3600e3); const pad = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`; };
let vouchers = [];
let activeRows = [];
let userRows = [];
let talkLog = [];
let enqueued = [];
let connectOk = true;

globalThis.__mockQueryAll = async () => vouchers.filter(v => v.sync_status === 'pending_delete' || v.durasi);
globalThis.__mockQueryOne = async () => ({ id: 1, ip_address: '10.0.0.1' });
globalThis.__mockEnqueue = async (kind, payload) => { enqueued.push({ kind, payload }); return 1; };
globalThis.__mockQueryExec = async (sql, params) => {
  if (sql.startsWith('DELETE FROM hotspot_vouchers')) {
    vouchers = vouchers.filter(v => v.id !== params[0]);
  } else if (sql.includes("sync_status='pending_delete'")) {
    const v = vouchers.find(x => x.id === params[0]); if (v) v.sync_status = 'pending_delete';
  } else if (sql.includes('first_login_at=COALESCE')) {
    const v = vouchers.find(x => x.id === params[2]);
    if (v) { v.first_login_at = v.first_login_at || params[0]; v.expires_at = params[1]; }
  }
  return { changes: 1 };
};
globalThis.__mockRouterOS = () => ({
  connect: async () => connectOk,
  disconnect: () => {},
  comm: async (cmd) => cmd.includes('/active/') ? activeRows : userRows,
  talk: async (args) => { talkLog.push(args); return []; },
});

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-voucher-test-'));
const modPath = path.join(tmp, 'hotspot.ts');
fs.writeFileSync(modPath, src);
const { parseDurasiMs, parseRosUptimeMs, decideVoucherCalendar, processVoucherExpiry } =
  await import(pathToFileURL(modPath).href);

// --- parse ---
assert.equal(parseDurasiMs('1d'), 86400e3);
assert.equal(parseDurasiMs('1w2d3h'), (7 + 2) * 86400e3 + 3 * 3600e3);
assert.equal(parseDurasiMs(''), 0);
assert.equal(parseDurasiMs('abc'), 0);
assert.equal(parseRosUptimeMs('03:04:05'), (3 * 3600 + 4 * 60 + 5) * 1000);
assert.equal(parseRosUptimeMs('1d2h'), 26 * 3600e3);
assert.equal(parseRosUptimeMs('0s'), 0);

// --- keputusan murni ---
// Belum dipakai: tidak ada bukti login.
assert.deepEqual(
  decideVoucherCalendar({ durasi: '1d' }, { activeUptimeMs: null, userUptimeMs: 0 }, now),
  { action: 'none' });
// Login pertama terdeteksi dari sesi aktif 2 jam: berlaku s.d. +1 hari dari login.
let d = decideVoucherCalendar({ durasi: '1d' }, { activeUptimeMs: 2 * 3600e3, userUptimeMs: 2 * 3600e3 }, now);
assert.equal(d.action, 'record');
assert.equal(d.firstLoginAt, iso(now - 2 * 3600e3));
assert.equal(d.expiresAt, iso(now - 2 * 3600e3 + 86400e3));
// Sudah tercatat dan belum habis: tidak ada aksi.
assert.deepEqual(
  decideVoucherCalendar({ durasi: '1d', first_login_at: iso(now - 3600e3), expires_at: iso(now + 23 * 3600e3) },
    { activeUptimeMs: 3600e3, userUptimeMs: 3600e3 }, now),
  { action: 'none' });
// Kedaluwarsa tercatat: hapus.
d = decideVoucherCalendar({ durasi: '1d', first_login_at: iso(now - 2 * 86400e3), expires_at: iso(now - 86400e3) },
  { activeUptimeMs: null, userUptimeMs: 0 }, now);
assert.equal(d.action, 'delete');
// Sesi pertama terlewat cron, uptime kumulatif sudah melewati durasi: hapus.
d = decideVoucherCalendar({ durasi: '12h' }, { activeUptimeMs: null, userUptimeMs: 13 * 3600e3 }, now);
assert.equal(d.action, 'delete');
// Tanpa durasi: tanpa batas, tidak pernah dihapus cron ini.
assert.deepEqual(
  decideVoucherCalendar({ durasi: '' }, { activeUptimeMs: 999 * 3600e3, userUptimeMs: 999 * 3600e3 }, now),
  { action: 'none' });

// --- proses cron dengan mock MikroTik ---
vouchers = [
  { id: 1, router_id: 1, username: 'BARU', durasi: '1d', sync_status: 'synced', first_login_at: null, expires_at: null },
  { id: 2, router_id: 1, username: 'HABIS', durasi: '1d', sync_status: 'synced', first_login_at: iso(now - 2 * 86400e3), expires_at: iso(now - 86400e3) },
  { id: 3, router_id: 1, username: 'BELUM', durasi: '1d', sync_status: 'synced', first_login_at: null, expires_at: null },
  { id: 4, router_id: 1, username: 'LAMA', durasi: '30d', sync_status: 'synced', first_login_at: iso(now - 86400e3), expires_at: iso(now + 29 * 86400e3) },
];
activeRows = [
  { '.id': '*A1', user: 'BARU', uptime: '02:00:00' },
  { '.id': '*A2', user: 'HABIS', uptime: '00:10:00' },
];
userRows = [
  { '.id': '*U1', name: 'BARU', uptime: '2h' },
  { '.id': '*U2', name: 'HABIS', uptime: '5h' },
  { '.id': '*U3', name: 'BELUM', uptime: '0s' },
  { '.id': '*U4', name: 'LAMA', uptime: '3h', 'limit-uptime': '30d' },
];
let out = await processVoucherExpiry(now);
assert.equal(out.tercatat, 1, 'login pertama BARU tercatat');
assert.equal(out.terhapus, 1, 'HABIS dihapus');
assert.equal(vouchers.find(v => v.username === 'BARU').expires_at, iso(now - 2 * 3600e3 + 86400e3));
assert.ok(!vouchers.some(v => v.username === 'HABIS'), 'baris DB HABIS terhapus');
assert.ok(talkLog.some(a => a[0] === '/ip/hotspot/active/remove' && a[1] === '=.id=*A2'), 'sesi HABIS diputus');
assert.ok(talkLog.some(a => a[0] === '/ip/hotspot/user/remove' && a[1] === '=.id=*U2'), 'user HABIS dihapus dari MikroTik');
assert.ok(talkLog.some(a => a[0] === '/ip/hotspot/user/set' && a[1] === '=.id=*U4' && a[2] === '=limit-uptime=0s'),
  'limit-uptime lama LAMA dibersihkan');
assert.equal(vouchers.find(v => v.username === 'BELUM').first_login_at, null, 'BELUM tetap belum dipakai');

// Router tidak terjangkau + sudah kedaluwarsa: menunggu hapus via outbox, baris DB tetap ada.
connectOk = false;
talkLog = []; enqueued = [];
vouchers = [
  { id: 5, router_id: 1, username: 'MATI', durasi: '1d', sync_status: 'synced', first_login_at: iso(now - 2 * 86400e3), expires_at: iso(now - 86400e3) },
];
out = await processVoucherExpiry(now);
assert.equal(out.menungguHapus, 1);
assert.equal(vouchers[0].sync_status, 'pending_delete');
assert.equal(enqueued[0].kind, 'hotspot_remove');

// pending_delete yatim (job hilang, tanpa durasi): diantrekan ulang, tidak yatim selamanya.
connectOk = true;
enqueued = [];
vouchers = [
  { id: 6, router_id: 1, username: 'YATIM', durasi: '', sync_status: 'pending_delete', first_login_at: null, expires_at: null },
];
out = await processVoucherExpiry(now);
assert.equal(out.menungguHapus, 1, 'pending_delete yatim diantrekan ulang');
assert.equal(enqueued[0].kind, 'hotspot_remove');
assert.equal(enqueued[0].payload.voucher_id, 6);

console.log('test-voucher-kalender: OK');
