// Uji auth per tenant Opsi A tahap 2: secret sesi + kunci enkripsi
// router per tenant dari registry, token membawa slug tenant, login
// silang ditolak walau id+username user sama persis di kedua tenant,
// dan mode satu tenant (tanpa BELINK_TENANTS_FILE) tidak berubah.
// Jalankan: node scripts/test-tenant-auth.mjs
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-tenant-auth-'));
const dirA = path.join(tmp, 'irf');
const dirB = path.join(tmp, 'rj');
const registry = path.join(tmp, 'tenants.json');
// irf: encryptionKey sendiri. rj: tanpa encryptionKey (turunan
// sessionSecret, seperti instance lama tanpa ENCRYPTION_KEY).
fs.writeFileSync(registry, JSON.stringify({
  tenants: [
    { slug: 'irf', domains: ['irf.example.com'], dataDir: dirA, sessionSecret: 'secret-sesi-irf-dummy-0123456789', encryptionKey: 'kunci-enkripsi-irf-dummy-0123456789' },
    { slug: 'rj', domains: ['rj.example.com'], dataDir: dirB, sessionSecret: 'secret-sesi-rj-dummy-0123456789' },
  ],
}));

process.env.BELINK_TENANTS_FILE = registry;
process.env.BELINK_FORCE_SQLITE = '1';
// Secret .env bersama sengaja beda dari kedua tenant: di mode tenant
// nilai ini tidak boleh dipakai sama sekali.
process.env.SESSION_SECRET = 'secret-env-bersama-dummy-0123456789';
process.env.ENCRYPTION_KEY = 'kunci-env-bersama-dummy-0123456789';
delete process.env.TURSO_DATABASE_URL;
delete process.env.DATABASE_URL;
delete process.env.SUPABASE_DB_URL;
delete process.env.ADMIN_PASSWORD;
delete process.env.BELINK_LEGACY_ROUTER_KEY;

const user = { id: 1, username: 'admin', name: 'Admin', role: 'super_admin', session_version: 0 };

try {
  const tenant = await import(pathToFileURL(path.join(repo, 'src/lib/server/tenant.ts')).href);
  const db = await import(pathToFileURL(path.join(repo, 'src/lib/server/db.ts')).href + '?salinan=route');
  const auth = await import(pathToFileURL(path.join(repo, 'src/lib/server/auth.ts')).href);

  const irf = tenant.resolveTenantByHost('irf.example.com');
  const rj = tenant.resolveTenantByHost('rj.example.com');
  assert.ok(irf && rj);

  // User id+username sama persis di kedua tenant (keadaan nyata dua
  // instance lama): isolasi tidak boleh bergantung pada beda id.
  for (const t of [irf, rj]) {
    await tenant.runWithTenant(t, async () => {
      await db.ensureDb();
      await db.queryExec("INSERT INTO users (id,username,password,name,role,session_version) VALUES (1,'admin','x','Admin','super_admin',0)");
    });
  }

  // Token tenant A berlaku di A, ditolak di B (secret beda + slug beda).
  const tokenIrf = tenant.runWithTenant(irf, () => auth.createSessionToken(user));
  const tokenRj = tenant.runWithTenant(rj, () => auth.createSessionToken(user));
  assert.notEqual(tokenIrf, tokenRj);
  const payloadIrf = JSON.parse(Buffer.from(tokenIrf.split('.')[0], 'base64url').toString('utf8'));
  assert.equal(payloadIrf.ten, 'irf');
  assert.equal(tenant.runWithTenant(irf, () => auth.verifySessionToken(tokenIrf))?.username, 'admin');
  assert.equal(tenant.runWithTenant(rj, () => auth.verifySessionToken(tokenIrf)), null, 'cookie tenant A harus ditolak di tenant B');
  assert.equal(tenant.runWithTenant(irf, () => auth.verifySessionToken(tokenRj)), null, 'cookie tenant B harus ditolak di tenant A');

  // Token lama tanpa slug, ditandatangani secret tenant A sendiri
  // (sesi dari instance sebelum multi-tenant): tetap ditolak di mode
  // tenant, login ulang sekali setelah cutover.
  const payloadLama = Buffer.from(JSON.stringify({ user: { id: 1, username: 'admin', name: 'Admin', role: 'super_admin' }, exp: Date.now() + 60000, sv: 0 })).toString('base64url');
  const tokenLama = payloadLama + '.' + crypto.createHmac('sha256', irf.sessionSecret).update(payloadLama).digest('hex');
  assert.equal(tenant.runWithTenant(irf, () => auth.verifySessionToken(tokenLama)), null);

  // Tanpa konteks tenant: verifikasi ditolak, pembuatan token error keras.
  assert.equal(auth.verifySessionToken(tokenIrf), null);
  assert.throws(() => auth.createSessionToken(user), /Konteks tenant kosong/);

  // freshUser end-to-end: cookie A di domain B = belum login, di A = ok.
  const reqCookie = (tok) => new Request('http://x/api/me', { headers: { cookie: `belink_session=${tok}` } });
  const diB = await tenant.runWithTenant(rj, () => auth.freshUser(reqCookie(tokenIrf)));
  assert.equal(diB.status, 'unauthenticated');
  const diA = await tenant.runWithTenant(irf, () => auth.freshUser(reqCookie(tokenIrf)));
  assert.equal(diA.status, 'ok');
  assert.equal(diA.user.username, 'admin');

  // Cookie yang disetel di mode tenant membawa token tenant itu.
  const res = new Response('ok');
  tenant.runWithTenant(rj, () => auth.setSessionCookie(res, new Request('http://rj.example.com/api/auth/login'), user));
  const setCookie = res.headers.get('set-cookie') || '';
  assert.ok(setCookie.startsWith('belink_session='));
  const cookieToken = setCookie.split(';')[0].split('=')[1];
  assert.equal(tenant.runWithTenant(rj, () => auth.verifySessionToken(cookieToken))?.username, 'admin');
  assert.equal(tenant.runWithTenant(irf, () => auth.verifySessionToken(cookieToken)), null);

  // Kunci enkripsi router per tenant: ciphertext A hanya terbaca di A.
  const cipherIrf = tenant.runWithTenant(irf, () => auth.encryptPassword('password-router-irf'));
  const cipherRj = tenant.runWithTenant(rj, () => auth.encryptPassword('password-router-rj'));
  assert.equal(tenant.runWithTenant(irf, () => auth.decryptRouter({ id: 1, api_password: cipherIrf })).api_password, 'password-router-irf');
  assert.equal(tenant.runWithTenant(rj, () => auth.decryptRouter({ id: 1, api_password: cipherRj })).api_password, 'password-router-rj');
  assert.throws(() => tenant.runWithTenant(rj, () => auth.decryptRouter({ id: 1, api_password: cipherIrf })), /tidak dapat didekripsi/);
  assert.throws(() => tenant.runWithTenant(irf, () => auth.decryptRouter({ id: 1, api_password: cipherRj })), /tidak dapat didekripsi/);
  assert.throws(() => auth.encryptPassword('x'), /Konteks tenant kosong/);

  // Registry tanpa sessionSecret / secret sama antar tenant = error keras.
  const registryTanpaSecret = path.join(tmp, 'tenants-tanpa-secret.json');
  fs.writeFileSync(registryTanpaSecret, JSON.stringify({ tenants: [{ slug: 'a', domains: ['a.example.com'], dataDir: path.join(tmp, 'a') }] }));
  process.env.BELINK_TENANTS_FILE = registryTanpaSecret;
  assert.throws(() => tenant.listTenants(), /sessionSecret wajib/);
  const registrySecretSama = path.join(tmp, 'tenants-secret-sama.json');
  fs.writeFileSync(registrySecretSama, JSON.stringify({
    tenants: [
      { slug: 'a', domains: ['a.example.com'], dataDir: path.join(tmp, 'a'), sessionSecret: 'secret-sama-dummy-0123456789' },
      { slug: 'b', domains: ['b.example.com'], dataDir: path.join(tmp, 'b'), sessionSecret: 'secret-sama-dummy-0123456789' },
    ],
  }));
  process.env.BELINK_TENANTS_FILE = registrySecretSama;
  assert.throws(() => tenant.listTenants(), /wajib secret sesi sendiri/);

  // Mode satu tenant: format token persis seperti semula (tanpa slug),
  // secret dari .env, token tenant ditolak, enkripsi dari ENCRYPTION_KEY.
  delete process.env.BELINK_TENANTS_FILE;
  process.env.BELINK_DATA_DIR = path.join(tmp, 'legacy');
  const tokenLegacy = auth.createSessionToken(user);
  const payloadLegacy = JSON.parse(Buffer.from(tokenLegacy.split('.')[0], 'base64url').toString('utf8'));
  assert.equal(payloadLegacy.ten, undefined);
  assert.equal(auth.verifySessionToken(tokenLegacy)?.username, 'admin');
  assert.equal(auth.verifySessionToken(tokenIrf), null, 'token mode tenant tidak berlaku di mode satu tenant');
  const cipherLegacy = auth.encryptPassword('password-router-legacy');
  assert.equal(auth.decryptRouter({ id: 1, api_password: cipherLegacy }).api_password, 'password-router-legacy');

  console.log('test-tenant-auth: OK (secret per tenant, cookie silang ditolak, enkripsi per tenant, legacy utuh)');
} finally {
  delete process.env.BELINK_TENANTS_FILE;
  fs.rmSync(tmp, { recursive: true, force: true });
}
