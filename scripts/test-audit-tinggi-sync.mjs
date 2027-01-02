// Regresi audit 2026-12-31 tingkat tinggi (sinkronisasi MikroTik):
// koalesi job berversi, retry tanpa menyerah, secret asing tidak
// diadopsi/dihapus, username terpakai ulang tidak dihapus job lama,
// serialisasi per pelanggan. DB + MikroTik mock, tanpa perangkat asli.
// Jalankan: node scripts/test-audit-tinggi-sync.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// --- state mock ---
let customers = new Map();
let vouchers = new Map();
let jobs = [];
let leases = new Map();
let secrets = new Map(); // name -> row
let hotspotUsers = new Map();
let nextJobId = 1;
let connectOk = true;
let onConnect = null;

const norm = (sql) => sql.replace(/\s+/g, ' ').trim();

globalThis.__qOne = async (sqlRaw, params = []) => {
  const sql = norm(sqlRaw);
  if (sql.startsWith('SELECT token, expires_at FROM cron_leases')) return leases.get(params[0]) || null;
  if (sql.includes('FROM sync_jobs') && sql.includes('dedup_key=?')) {
    const rows = jobs.filter(j => j.dedup_key === params[0] && j.status === 'pending');
    rows.sort((a, b) => sql.includes('DESC') ? b.id - a.id : a.id - b.id);
    return rows[0] ? { id: rows[0].id, version: rows[0].version } : null;
  }
  if (sql.startsWith('SELECT id, version FROM sync_jobs')) {
    const j = [...jobs].sort((a, b) => b.id - a.id)[0];
    return j ? { id: j.id, version: j.version } : null;
  }
  if (sql.startsWith('SELECT COUNT(*) as c FROM sync_jobs')) {
    return { c: jobs.filter(j => j.status === 'pending').length };
  }
  if (sql.startsWith('SELECT id, status FROM sync_jobs')) {
    const j = jobs.find(x => x.id === params[0]);
    return j ? { id: j.id, status: j.status } : null;
  }
  if (sql.startsWith('SELECT * FROM customers WHERE id=?')) return customers.get(params[0]) || null;
  if (sql.startsWith('SELECT router_id, pppoe_username FROM customers')) return customers.get(params[0]) || null;
  if (sql.includes('FROM customers WHERE router_id=?')) {
    const c = [...customers.values()].find(x => x.router_id === params[0]
      && String(x.pppoe_username).toLowerCase() === String(params[1]).toLowerCase());
    return c ? { id: c.id } : null;
  }
  if (sql.startsWith('SELECT * FROM routers WHERE id=?')) return { id: params[0], ip_address: '10.0.0.1' };
  if (sql.startsWith('SELECT profile_mikrotik FROM packages')) return { profile_mikrotik: 'paket-10m' };
  if (sql.startsWith('SELECT * FROM hotspot_vouchers WHERE id=?')) return vouchers.get(params[0]) || null;
  if (sql.includes('FROM hotspot_vouchers WHERE router_id=?')) {
    const v = [...vouchers.values()].find(x => x.router_id === params[0]
      && x.username === params[1] && x.id !== params[2]);
    return v ? { id: v.id } : null;
  }
  if (sql.startsWith('SELECT password, batch_id FROM hotspot_vouchers')) {
    const v = vouchers.get(params[0]);
    return v ? { password: v.password, batch_id: v.batch_id } : null;
  }
  throw new Error('mock queryOne tidak dikenal: ' + sql);
};
globalThis.__qAll = async (sqlRaw, params = []) => {
  const sql = norm(sqlRaw);
  if (sql.includes('FROM sync_jobs') && sql.includes("status IN ('pending','failed')")) {
    if (sql.includes('WHERE id=?')) return jobs.filter(j => j.id === params[0] && ['pending', 'failed'].includes(j.status));
    return jobs.filter(j => ['pending', 'failed'].includes(j.status)
      && (!j.next_attempt_at || j.next_attempt_at <= params[0])).slice(0, params[1]);
  }
  throw new Error('mock queryAll tidak dikenal: ' + sql);
};
globalThis.__qExec = async (sqlRaw, params = []) => {
  const sql = norm(sqlRaw);
  if (sql.startsWith('INSERT INTO cron_leases')) {
    if (!leases.has(params[0])) leases.set(params[0], { token: '', expires_at: params[2] });
    return { changes: 1 };
  }
  if (sql.startsWith('UPDATE cron_leases SET token=?, expires_at=?, acquired_at=?')) {
    const row = leases.get(params[3]);
    if (row && (row.expires_at <= params[4] || row.token === '')) {
      row.token = params[0]; row.expires_at = params[1];
      return { changes: 1 };
    }
    return { changes: 0 };
  }
  if (sql.startsWith('UPDATE cron_leases')) {
    const row = leases.get(params[2]);
    if (row && row.token === params[3]) { row.token = ''; row.expires_at = params[1]; return { changes: 1 }; }
    return { changes: 0 };
  }
  if (sql.startsWith('UPDATE sync_jobs SET kind=?')) {
    const j = jobs.find(x => x.dedup_key === params[6] && x.status === 'pending');
    if (!j) return { changes: 0 };
    j.kind = params[0]; j.payload = params[1]; j.customer_id = params[2]; j.router_id = params[3];
    j.next_attempt_at = params[4]; j.updated_at = params[5]; j.version = (j.version || 0) + 1;
    return { changes: 1 };
  }
  if (sql.startsWith('INSERT INTO sync_jobs')) {
    jobs.push({
      id: nextJobId++, kind: params[0], payload: params[1], dedup_key: params[2],
      customer_id: params[3], router_id: params[4], status: 'pending', attempts: 0,
      last_error: '', next_attempt_at: params[5], created_at: params[6], updated_at: params[7], version: 0,
    });
    return { changes: 1 };
  }
  if (sql.startsWith("UPDATE sync_jobs SET status='done'")) {
    const id = sql.includes('status=\'pending\'') ? params[1] : params[2];
    const version = sql.includes('status=\'pending\'') ? params[2] : params[3];
    const job = jobs.find(x => x.id === id);
    if (job && (job.version || 0) === version && (!sql.includes("status='pending'") || job.status === 'pending')) {
      job.status = 'done'; return { changes: 1 };
    }
    return { changes: 0 };
  }
  if (sql.startsWith("UPDATE sync_jobs SET status='pending', attempts=?")) {
    const job = jobs.find(x => x.id === params[4]);
    if (job && (job.version || 0) === params[5]) {
      job.status = 'pending'; job.attempts = params[0]; job.last_error = params[1];
      job.next_attempt_at = params[2]; job.updated_at = params[3];
      return { changes: 1 };
    }
    return { changes: 0 };
  }
  if (sql.startsWith("UPDATE sync_jobs SET status='pending', next_attempt_at=?")) {
    const job = jobs.find(x => x.id === params[2]);
    if (job) { job.status = 'pending'; job.next_attempt_at = params[0]; return { changes: 1 }; }
    return { changes: 0 };
  }
  if (sql.startsWith("UPDATE sync_jobs SET status='pending', attempts=0")) {
    let n = 0;
    for (const j of jobs) if (['pending', 'failed'].includes(j.status)) {
      j.status = 'pending'; j.attempts = 0; j.next_attempt_at = params[0]; n++;
    }
    return { changes: n };
  }
  if (sql.startsWith('DELETE FROM hotspot_vouchers')) { vouchers.delete(params[0]); return { changes: 1 }; }
  if (sql.startsWith('UPDATE hotspot_vouchers')) {
    const v = vouchers.get(params[params.length - 1]);
    if (v && sql.includes("status='aktif'")) { v.status = 'aktif'; v.sync_status = 'synced'; }
    if (v && sql.includes('status=?, sync_status=?')) { v.status = params[0]; v.sync_status = params[1]; }
    return { changes: v ? 1 : 0 };
  }
  throw new Error('mock queryExec tidak dikenal: ' + sql);
};

globalThis.__routerOS = () => ({
  connect: async () => { if (onConnect) await onConnect(); return connectOk; },
  disconnect: () => {},
  comm: async (cmd, params) => {
    if (cmd === '/ppp/secret/print') {
      const r = secrets.get(params['?name']);
      return r ? [r] : [];
    }
    if (cmd === '/ppp/secret/add') {
      secrets.set(params.name, { '.id': '*S' + secrets.size, ...params });
      return [];
    }
    if (cmd === '/ppp/active/print' || cmd === '/ip/hotspot/active/print') return [];
    if (cmd === '/ip/hotspot/user/print') {
      const r = hotspotUsers.get(params['?name']);
      return r ? [r] : [];
    }
    if (cmd === '/ip/hotspot/user/add') {
      hotspotUsers.set(params.name, { '.id': '*U' + hotspotUsers.size, ...params });
      return [];
    }
    return [];
  },
  talk: async (args) => {
    const kv = Object.fromEntries(args.slice(1).map(a => {
      const i = a.indexOf('=', 1);
      return [a.slice(1, i), a.slice(i + 1)];
    }));
    const findSecret = () => [...secrets.values()].find(r => r['.id'] === kv['.id']);
    const findUser = () => [...hotspotUsers.values()].find(r => r['.id'] === kv['.id']);
    if (args[0] === '/ppp/secret/set') { const r = findSecret(); if (r) Object.assign(r, kv); }
    if (args[0] === '/ppp/secret/remove') { const r = findSecret(); if (r) secrets.delete(r.name); }
    if (args[0] === '/ip/hotspot/user/set') { const r = findUser(); if (r) Object.assign(r, kv); }
    if (args[0] === '/ip/hotspot/user/remove') { const r = findUser(); if (r) hotspotUsers.delete(r.name); }
    return [];
  },
});

let src = fs.readFileSync(path.join(repo, 'src/lib/server/sync.ts'), 'utf8');
src = src
  .replace("import { queryAll, queryExec, queryOne, type Tx } from './db';",
    'const queryAll = globalThis.__qAll; const queryExec = globalThis.__qExec; const queryOne = globalThis.__qOne;')
  .replace("import { currentScope, scopeKey } from './tenant';",
    "const currentScope = () => null; const scopeKey = () => 'legacy';")
  .replace("import { routerOS, rosTrap, type RouterOSClient } from './routeros';",
    'const routerOS = globalThis.__routerOS; const rosTrap = () => null;')
  .replace("import { decryptRouter, encryptPassword } from './auth';",
    'const encryptPassword = (s) => s; const decryptRouter = (r) => r;');
assert.ok(!src.includes("from './"), 'semua import server harus ter-stub');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-sync-test-'));
const modPath = path.join(tmp, 'sync.ts');
fs.writeFileSync(modPath, src);
const sync = await import(pathToFileURL(modPath).href);

function reset() {
  customers = new Map(); vouchers = new Map(); jobs = []; leases = new Map();
  secrets = new Map(); hotspotUsers = new Map(); nextJobId = 1;
  connectOk = true; onConnect = null;
}
const cust = (id, status = 'aktif') => ({ id, nama_pelanggan: 'Budi', pppoe_username: '20260101000001', router_id: 1, package_id: 1, status });

// 1. Koalesi: version naik, satu baris, payload terbaru.
reset();
let j1 = await sync.enqueueSyncJob('pppoe_ensure', { customer_id: 1 }, { customerId: 1, dedupKey: 'pppoe_ensure:1' });
let j2 = await sync.enqueueSyncJob('pppoe_ensure', { customer_id: 1 }, { customerId: 1, dedupKey: 'pppoe_ensure:1' });
assert.equal(jobs.length, 1);
assert.equal(j1.version, 0); assert.equal(j2.version, 1); assert.equal(j1.id, j2.id);
console.log('OK koalesi berversi');

// 2. Payload berubah di tengah proses: job tidak ditandai done, jalan lagi.
reset();
customers.set(1, cust(1, 'aktif'));
await sync.enqueueSyncJob('pppoe_ensure', { customer_id: 1 }, { customerId: 1, dedupKey: 'pppoe_ensure:1' });
let flipped = false;
onConnect = async () => {
  if (flipped) return; flipped = true;
  customers.get(1).status = 'isolir';
  await sync.enqueueSyncJob('pppoe_ensure', { customer_id: 1 }, { customerId: 1, dedupKey: 'pppoe_ensure:1' });
};
await sync.processSyncJobs();
assert.equal(jobs[0].status, 'pending', 'keadaan terbaru tidak hilang');
onConnect = null;
await sync.processSyncJobs();
assert.equal(jobs[0].status, 'done');
assert.equal(secrets.get('20260101000001').disabled, 'yes', 'keadaan terbaru (isolir) diterapkan');
assert.match(secrets.get('20260101000001').comment, /^belink:1 /);
console.log('OK koalesi tengah jalan tidak menghilangkan keadaan terbaru');

// 3. Retry tanpa menyerah: attempts besar tetap pending, backoff maks 60 mnt.
reset();
customers.set(1, cust(1));
connectOk = false;
await sync.enqueueSyncJob('pppoe_ensure', { customer_id: 1 }, { customerId: 1, dedupKey: 'pppoe_ensure:1' });
jobs[0].attempts = 20;
await sync.processSyncJobs();
assert.equal(jobs[0].status, 'pending', 'tidak failed permanen');
assert.equal(jobs[0].attempts, 21);
const delayMin = (Date.parse(jobs[0].next_attempt_at) - Date.now()) / 60000;
assert.ok(delayMin > 50 && delayMin <= 61, `backoff maks 60 mnt (${delayMin})`);
console.log('OK retry lambat terus');

// 4. Adopsi longgar (2027-01-02): service any/pppoe username sama
// diterima comment apa pun; service lain & penanda pelanggan lain ditolak.
reset();
customers.set(1, cust(1));
secrets.set('20260101000001', { '.id': '*S1', name: '20260101000001', service: 'l2tp', profile: 'vpn', comment: '', disabled: 'no' });
let res = await sync.applyPppoeEnsure(1);
assert.equal(res.ok, false);
assert.equal(secrets.get('20260101000001').profile, 'vpn', 'secret l2tp tidak ditimpa');
secrets.set('20260101000001', { '.id': '*S1', name: '20260101000001', service: 'hotspot', profile: 'hs', comment: '', disabled: 'no' });
res = await sync.applyPppoeEnsure(1);
assert.equal(res.ok, false, 'secret hotspot ditolak');
assert.equal(secrets.get('20260101000001').profile, 'hs', 'secret hotspot tidak ditimpa');
secrets.set('20260101000001', { '.id': '*S1', name: '20260101000001', service: 'pppoe', profile: 'manual', comment: 'belink:99 Lain', disabled: 'no' });
res = await sync.applyPppoeEnsure(1);
assert.equal(res.ok, false, 'penanda pelanggan lain ditolak');
assert.equal(secrets.get('20260101000001').profile, 'manual', 'secret penanda lain tidak ditimpa');
// Kasus screenshot pending 2027-01-02: comment OLT/Port, teknisi, ODP.
for (const comment of ['OLT_Utama Port 9-ceri', 'elis/Jajang (cikareo)', 'nia 004/002', 'Kamal.odp Kadus ojos']) {
  secrets.set('20260101000001', { '.id': '*S1', name: '20260101000001', service: 'pppoe', profile: 'manual', comment, disabled: 'no' });
  res = await sync.applyPppoeEnsure(1);
  assert.equal(res.ok, true, `comment lama "${comment}" diadopsi`);
  assert.equal(secrets.get('20260101000001').profile, 'paket-10m');
  assert.match(String(secrets.get('20260101000001').comment || ''), /^belink:1 /, 'comment diganti penanda Belink');
}
// Service any (secret lama) diadopsi dan dijadikan pppoe.
secrets.set('20260101000001', { '.id': '*S1', name: '20260101000001', service: 'any', profile: 'manual', comment: 'ODP-CJR1 Port 7', disabled: 'no' });
res = await sync.applyPppoeEnsure(1);
assert.equal(res.ok, true, 'service any diadopsi');
assert.equal(secrets.get('20260101000001').service, 'pppoe', 'service any dijadikan pppoe');
assert.match(String(secrets.get('20260101000001').comment || ''), /^belink:1 /);
secrets.set('20260101000001', { '.id': '*S1', name: '20260101000001', service: 'pppoe', profile: 'manual', comment: 'Budi', disabled: 'no' });
res = await sync.applyPppoeEnsure(1);
assert.equal(res.ok, true, 'secret lama buatan Belink (comment=nama) lolos');
assert.equal(secrets.get('20260101000001').profile, 'paket-10m');
console.log('OK adopsi secret longgar any/pppoe, service lain & penanda lain ditolak');

// 5. Job hapus: username sudah dipakai pelanggan baru -> secret tidak dihapus.
reset();
customers.set(2, { ...cust(2), nama_pelanggan: 'Baru' });
secrets.set('20260101000001', { '.id': '*S1', name: '20260101000001', service: 'pppoe', comment: 'belink:2 Baru', disabled: 'no' });
res = await sync.applyPppoeRemove(1, '20260101000001');
assert.equal(res.ok, true);
assert.ok(secrets.has('20260101000001'), 'secret pelanggan baru tidak dihapus job lama');
customers.clear();
await sync.applyPppoeRemove(1, '20260101000001');
assert.ok(!secrets.has('20260101000001'), 'tanpa pemilik baru secret terhapus');
console.log('OK hapus cek kepemilikan PPPoE');

// 6. Hotspot remove: user asing (password/batch beda) tidak dihapus.
reset();
vouchers.set(1, { id: 1, router_id: 1, username: 'KODE1', password: 'KODE1', batch_id: 'HS1', status: 'aktif', sync_status: 'pending_delete' });
hotspotUsers.set('KODE1', { '.id': '*U1', name: 'KODE1', password: 'LAIN', comment: 'manual' });
res = await sync.applyHotspotRemove(1, 1, 'KODE1');
assert.equal(res.ok, false);
assert.ok(hotspotUsers.has('KODE1'), 'user hotspot asing tidak dihapus');
assert.ok(vouchers.has(1), 'baris DB tetap ada untuk terlihat operator');
hotspotUsers.set('KODE1', { '.id': '*U1', name: 'KODE1', password: 'KODE1', comment: 'Paket | HS1' });
res = await sync.applyHotspotRemove(1, 1, 'KODE1');
assert.equal(res.ok, true);
assert.ok(!hotspotUsers.has('KODE1') && !vouchers.has(1));
console.log('OK hapus cek kepemilikan hotspot');

// 7. Serialisasi per pelanggan: ensure konkuren, keadaan terakhir menang.
reset();
customers.set(1, cust(1, 'isolir'));
let releaseFirst;
let firstConnect = true;
onConnect = async () => {
  if (!firstConnect) return; firstConnect = false;
  await new Promise(r => { releaseFirst = r; });
};
const p1 = sync.applyPppoeEnsure(1); // isolir, tertahan di connect
await new Promise(r => setTimeout(r, 20));
customers.get(1).status = 'aktif'; // pelanggan membayar
const p2 = sync.applyPppoeEnsure(1); // harus menunggu kunci, lalu membaca aktif
await new Promise(r => setTimeout(r, 20));
releaseFirst();
await Promise.all([p1, p2]);
assert.equal(secrets.get('20260101000001').disabled, 'no', 'pelanggan lunas tidak tetap terisolir');
console.log('OK serialisasi per pelanggan');

// 8. Outbox transaksional + eskalasi users.manage: pagar di kode pemanggil.
const read = (f) => fs.readFileSync(path.join(repo, f), 'utf8');
for (const f of ['src/routes/api/customers.ts', 'src/routes/api/customers/$id.ts',
  'src/routes/api/pay_invoice.ts', 'src/lib/server/cron.ts',
  'src/routes/api/hotspot/generate.ts', 'src/routes/api/hotspot/$id.ts',
  'src/lib/server/hotspot.ts']) {
  const code = read(f);
  assert.ok(code.includes('enqueueSyncJobTx'), `${f} memakai outbox transaksional`);
  assert.ok(!/[^x]enqueueSyncJob\(/.test(code.replaceAll('enqueueSyncJobTx(', '')), `${f} tidak enqueue non-transaksional`);
}
const users = read('src/routes/api/users.ts');
assert.ok(users.includes('targetExceeding'), 'users.manage tidak menyentuh akun ber-capability lebih tinggi');
assert.ok(!users.includes('existing.has(k)'), 'pengecualian capability lama target sudah hilang');
console.log('OK outbox transaksional + pagar users.manage');

console.log('test-audit-tinggi-sync: OK');
