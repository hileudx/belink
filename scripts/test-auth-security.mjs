// Uji regresi keamanan PR #4 (temuan high) + penghapusan Reminder WA:
// - enkripsi/dekripsi password router (AES-256-GCM, ENCRYPTION_KEY)
// - migrasi baca ciphertext kunci lama via BELINK_LEGACY_ROUTER_KEY
// - kunci salah -> error jelas (tidak ada fallback tertanam)
// - capability: admin/teknisi default tidak punya users.manage,
//   permission tak dikenal dibuang, super_admin penuh
// - token sesi: valid diterima, diubah ditolak
// - backoff rate-limit login: bebas di awal, membesar, ter-cap
// - tidak ada sisa kode Reminder WA di app/lib/src/components
//
// Kode yang diuji adalah lib/server/auth.ts asli (import next/db di-stub,
// tipe TS di-strip Node >= 22.6). Semua kunci di sini dummy khusus test.
// Jalankan: node scripts/test-auth-security.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

process.env.SESSION_SECRET = 'test-dummy-session-secret-0123456789';
process.env.ENCRYPTION_KEY = 'test-dummy-encryption-key-0123456789';
process.env.BELINK_LEGACY_ROUTER_KEY = 'test-dummy-legacy-key-0123456789';

let src = fs.readFileSync(path.join(repo, 'src/lib/server/auth.ts'), 'utf8');
src = src
  .replace("import { cookies } from 'next/headers';", 'const cookies = () => ({ get: () => undefined });')
  .replace(
    "import { NextRequest, NextResponse } from 'next/server';",
    'class NextResponse { constructor(body, init) { this.body = body; this.status = init?.status ?? 200; this.headers = new Map(); } static json(data, init) { return new NextResponse(data, init); } } const NextRequest = class {};',
  )
  .replace(
    "import { queryExec, queryOne } from './db.ts';",
    'const queryExec = async () => ({ changes: 0 }); const queryOne = async () => null;',
  )
  .replace(
    "import { currentTenant, runWithTenant, tenantModeEnabled, type Tenant } from './tenant.ts';",
    'const currentTenant = () => null; const runWithTenant = (_t, fn) => fn(); const tenantModeEnabled = () => false;',
  )
  .replace(
    "import bcrypt from 'bcryptjs';",
    'const bcrypt = { compare: async () => false };',
  )
  .replace(
    "import { reserveAttempts } from './rate-limit.ts';",
    'const reserveAttempts = () => ({ waitSec: 0, commit: () => {} });',
  );
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-auth-test-'));
const modPath = path.join(tmp, 'auth.ts');
fs.writeFileSync(modPath, src);
const auth = await import(pathToFileURL(modPath).href);

// --- enkripsi router: roundtrip ---
const cipher = auth.encryptPassword('rahasia-router');
assert.match(cipher, /^[0-9a-f]+:[0-9a-f]+:[0-9a-f]+$/, 'format iv:tag:cipher hex');
assert.equal(auth.decryptRouter({ id: 1, api_password: cipher }).api_password, 'rahasia-router');
assert.equal(auth.encryptPassword(''), '', 'password kosong tetap kosong');
assert.equal(auth.decryptRouter({ id: 1, api_password: 'plaintext-lama' }).api_password, 'plaintext-lama');
console.log('OK: enkripsi/dekripsi password router roundtrip.');

// --- migrasi legacy: ciphertext dari kunci lama terbaca ---
function encryptWith(keyValue, pt) {
  const key = crypto.createHash('sha256').update(keyValue).digest();
  const iv = crypto.randomBytes(16);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(pt, 'utf8'), c.final()]);
  return iv.toString('hex') + ':' + c.getAuthTag().toString('hex') + ':' + enc.toString('hex');
}
const legacyCipher = encryptWith(process.env.BELINK_LEGACY_ROUTER_KEY, 'password-era-lama');
assert.equal(
  auth.decryptRouter({ id: 2, api_password: legacyCipher }).api_password,
  'password-era-lama',
  'ciphertext kunci lama harus terbaca untuk migrasi',
);
// Ciphertext kunci yang tidak dikenal sama sekali -> error, bukan fallback.
const unknownCipher = encryptWith('kunci-asing-tidak-dikenal-0123456789', 'x');
assert.throws(
  () => auth.decryptRouter({ id: 3, api_password: unknownCipher }),
  /tidak dapat didekripsi/,
  'kunci asing harus error jelas',
);
console.log('OK: migrasi legacy terbaca, kunci asing ditolak tanpa fallback.');

// --- capability / eskalasi ---
const adminPerms = auth.parsePermissions('admin', '');
assert.equal(adminPerms['users.manage'], undefined, 'admin default tidak boleh users.manage');
const teknisiPerms = auth.parsePermissions('teknisi', '');
assert.equal(teknisiPerms['users.manage'], undefined, 'teknisi default tidak boleh users.manage');
const parsed = auth.parsePermissions('admin', JSON.stringify(['invoices.view', 'capability.ngawur']));
assert.equal(parsed['invoices.view'], true);
assert.equal(parsed['capability.ngawur'], undefined, 'capability tak dikenal dibuang');
assert.equal(auth.hasCapability({ role: 'super_admin' }, 'users.manage'), true);
assert.equal(auth.hasCapability({ role: 'admin', permissions: adminPerms }, 'users.manage'), false);
assert.equal(auth.hasCapability(null, 'invoices.view'), false);
console.log('OK: capability default aman, tak dikenal dibuang.');

// --- token sesi ---
const user = { id: 1, username: 'admin', name: 'Admin', role: 'super_admin', session_version: 0 };
const token = auth.createSessionToken(user);
assert.equal(auth.verifySessionToken(token)?.username, 'admin');
const tampered = token.slice(0, -2) + (token.endsWith('aa') ? 'bb' : 'aa');
assert.equal(auth.verifySessionToken(tampered), null, 'token diubah harus ditolak');
assert.equal(auth.verifySessionToken('bukan-token'), null);
console.log('OK: token sesi valid diterima, diubah ditolak.');

// --- backoff rate-limit login (modul reservasi sinkron, audit menengah) ---
const rlPath = path.join(tmp, 'rate-limit.ts');
fs.copyFileSync(path.join(repo, 'src/lib/server/rate-limit.ts'), rlPath);
const { reserveAttempts } = await import(pathToFileURL(rlPath).href);
const rule = { windowMs: 15 * 60 * 1000, freeFailures: 3, capSec: 120 };
// 4 reservasi pertama lolos (3 bebas + 1 yang mulai kena jeda di
// percobaan berikutnya), sesudah itu jeda progresif ter-cap.
const tries = Array.from({ length: 8 }, () =>
  reserveAttempts([{ key: 'tes-login', rule }]));
assert.deepEqual(tries.slice(0, 4).map((t) => t.waitSec), [0, 0, 0, 0]);
assert.ok(tries[4].waitSec >= 5, 'percobaan ke-5 kena jeda');
assert.ok(tries[7].waitSec <= 120, 'jeda ter-cap, bukan lockout permanen');
// Sukses membersihkan bucket pasangan: login benar tidak dihukum
// kegagalan lama.
tries[0].commit(true, true);
assert.equal(reserveAttempts([{ key: 'tes-login', rule }]).waitSec, 0);
console.log('OK: backoff login progresif, ter-cap, dan reservasi paralel.');

// --- Reminder WA benar-benar hilang dari kode aktif ---
const hits = [];
for (const dir of ['src']) {
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(e.name) && !p.endsWith('routes/_main/reminder.tsx') && !p.endsWith('routeTree.gen.ts') && /reminder/i.test(fs.readFileSync(p, 'utf8'))) hits.push(p); // pengecualian: route redirect /reminder -> /wa + file generate
    }
  };
  walk(path.join(repo, dir));
}
assert.deepEqual(hits, [], `sisa kode reminder: ${hits.join(', ')}`);
console.log('OK: tidak ada sisa kode Reminder WA.');

console.log('Semua uji keamanan auth lolos.');
