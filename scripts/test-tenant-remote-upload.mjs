// Uji remote modem + upload/aset per tenant Opsi A tahap 4: lock
// remote dikunci per (tenant, router_id) sehingga router id 1 di dua
// tenant tidak saling mengunci, penutupan lock di luar request
// (shutdown/sweep) mendekripsi password router dengan kunci tenant
// asal, sweep NAT startup menyapu semua tenant, folder uploads per
// tenant, konteks kosong error keras, dan mode satu tenant tidak
// berubah. DB + enkripsi asli; hanya koneksi MikroTik yang di-stub
// (mencatat rule NAT per IP router dan password hasil dekripsi).
// Jalankan: node scripts/test-tenant-remote-upload.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

// Modul server memakai impor relatif tanpa ekstensi (gaya bundler).
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\\.(ts|js|mjs|json)$/.test(specifier)) {
      try { return await next(specifier + '.ts', context); } catch {}
    }
    return next(specifier, context);
  }
`));

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-tenant-remote-'));
const dirA = path.join(tmp, 'irf');
const dirB = path.join(tmp, 'rj');
const registry = path.join(tmp, 'tenants.json');
fs.writeFileSync(registry, JSON.stringify({
  tenants: [
    { slug: 'irf', domains: ['irf.example.com'], dataDir: dirA, sessionSecret: 'secret-irf-dummy-0123456789' },
    { slug: 'rj', domains: ['rj.example.com'], dataDir: dirB, sessionSecret: 'secret-rj-dummy-0123456789' },
  ],
}));

process.env.BELINK_TENANTS_FILE = registry;
process.env.BELINK_FORCE_SQLITE = '1';
delete process.env.TURSO_DATABASE_URL;
delete process.env.DATABASE_URL;
delete process.env.SUPABASE_DB_URL;
delete process.env.ADMIN_PASSWORD;
delete process.env.ENCRYPTION_KEY;

// Stub MikroTik: rule NAT dipelihara per IP router (tiap tenant router
// id 1 dengan IP berbeda), dan password router didekripsi memakai
// decryptRouter asli — salah konteks tenant = dekripsi gagal.
const authUrl = pathToFileURL(path.join(repo, 'src/lib/server/auth.ts')).href;
const dbUrl = pathToFileURL(path.join(repo, 'src/lib/server/db.ts')).href;
const tenantUrl = pathToFileURL(path.join(repo, 'src/lib/server/tenant.ts')).href;
let src = fs.readFileSync(path.join(repo, 'src/lib/server/remote.ts'), 'utf8');
const stub = `
import { decryptRouter } from '${authUrl}';
const __nat = { rulesByIp: new Map(), decrypted: [] };
globalThis.__nat = __nat;
const rosTrap = (rows) => (rows || []).find(r => r && r.__trap)?.__trap || '';
const routerOS = (router) => {
  const r = decryptRouter(router);
  __nat.decrypted.push({ ip: r.ip_address, password: r.api_password });
  if (!__nat.rulesByIp.has(r.ip_address)) __nat.rulesByIp.set(r.ip_address, []);
  const rules = __nat.rulesByIp.get(r.ip_address);
  return {
    connect: async () => true,
    disconnect: () => {},
    comm: async (cmd, params) => {
      if (cmd === '/ip/firewall/nat/print') return rules.map(x => ({ ...x }));
      if (cmd === '/ip/firewall/nat/add') {
        rules.push({ '.id': '*NEW' + rules.length, comment: params.comment, disabled: 'no', ...params });
        return [{}];
      }
      return [{}];
    },
    talk: async (words) => {
      const id = (words.find(w => w.startsWith('=.id=')) || '').slice(5);
      if (words[0] === '/ip/firewall/nat/remove') {
        const i = rules.findIndex(x => x['.id'] === id);
        if (i >= 0) rules.splice(i, 1);
      }
      if (words[0] === '/ip/firewall/nat/set') {
        const rule = rules.find(x => x['.id'] === id);
        if (rule && words.includes('=disabled=yes')) rule.disabled = 'yes';
      }
      return [{}];
    },
  };
};
`;
src = src
  .replace("import { queryAll, queryOne } from './db';", `import { queryAll, queryOne } from '${dbUrl}';`)
  .replace("import { routerOS, rosTrap } from './routeros';", stub)
  .replace(
    "import { currentScope, runWithScope, scopeKey, tenantScopes, type TenantScope } from './tenant';",
    `import { currentScope, runWithScope, scopeKey, tenantScopes, type TenantScope } from '${tenantUrl}';`,
  )
  .replace("import type { SessionUser } from './auth';", 'type SessionUser = any;');
assert.ok(!src.includes("from './db'") && !src.includes("from './routeros'") && !src.includes("from './tenant'"), 'stub terpasang');
const modPath = path.join(tmp, 'remote.ts');
fs.writeFileSync(modPath, src);

const tidur = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  const tenant = await import(tenantUrl);
  const db = await import(dbUrl);
  const auth = await import(authUrl);
  const remote = await import(pathToFileURL(modPath).href);
  const nat = globalThis.__nat;

  const irf = tenant.resolveTenantByHost('irf.example.com');
  const rj = tenant.resolveTenantByHost('rj.example.com');
  assert.ok(irf && rj);
  const admin = { username: 'admin', role: 'admin' };
  const operatorLain = { username: 'operator2', role: 'admin' };

  // Tanpa konteks tenant: remote + uploads error keras.
  await assert.rejects(() => remote.startRemote(1, 'pelanggan', '10.5.0.10', admin), /Konteks tenant kosong/);
  await assert.rejects(() => remote.releaseRemote(1, admin), /Konteks tenant kosong/);
  assert.throws(() => tenant.currentUploadsDir(), /Konteks tenant kosong/);

  // Router id 1 di kedua tenant, IP + password terenkripsi berbeda.
  const ipIrf = '103.10.20.30';
  const ipRj = '103.10.20.31';
  for (const [t, ip] of [[irf, ipIrf], [rj, ipRj]]) {
    await tenant.runWithTenant(t, async () => {
      await db.ensureDb();
      await db.queryExec(
        "INSERT INTO routers (id,lokasi_site,ip_address,api_username,api_password,remote_port) VALUES (1,?,?,?,?,18080)",
        [`Router ${t.slug}`, ip, 'admin', auth.encryptPassword(`pass-${t.slug}`)],
      );
    });
  }

  // Remote router 1 di kedua tenant bersamaan: tidak saling mengunci,
  // URL + NAT masing-masing, password terdekripsi kunci tenant asal.
  const startIrf = await tenant.runWithTenant(irf, () => remote.startRemote(1, 'pelanggan-irf', '10.5.0.10', admin));
  assert.equal(startIrf.success, true);
  assert.equal(startIrf.url, `http://${ipIrf}:18080/`);
  const startRj = await tenant.runWithTenant(rj, () => remote.startRemote(1, 'pelanggan-rj', '10.5.0.10', admin));
  assert.equal(startRj.success, true, 'lock router 1 tenant irf tidak boleh mengunci tenant rj');
  assert.equal(startRj.url, `http://${ipRj}:18080/`);
  assert.ok(nat.rulesByIp.get(ipIrf).some((r) => r.disabled === 'no'));
  assert.ok(nat.rulesByIp.get(ipRj).some((r) => r.disabled === 'no'));
  assert.ok(nat.decrypted.some((d) => d.ip === ipIrf && d.password === 'pass-irf'));
  assert.ok(nat.decrypted.some((d) => d.ip === ipRj && d.password === 'pass-rj'));

  // Di dalam tenant yang sama lock tetap berlaku.
  const bentrok = await tenant.runWithTenant(irf, () => remote.startRemote(1, 'pelanggan-irf', '10.5.0.10', operatorLain));
  assert.equal(bentrok.success, false);
  assert.equal(bentrok.locked, true);
  const releaseBukanPemilik = await tenant.runWithTenant(rj, () => remote.releaseRemote(1, operatorLain));
  assert.equal(releaseBukanPemilik.success, false);

  // Release tenant irf mematikan NAT irf saja; sesi rj tetap aktif.
  const released = await tenant.runWithTenant(irf, () => remote.releaseRemote(1, admin));
  assert.equal(released.success, true);
  assert.ok(nat.rulesByIp.get(ipIrf).every((r) => r.disabled === 'yes'));
  assert.ok(nat.rulesByIp.get(ipRj).some((r) => r.disabled === 'no'), 'release irf tidak boleh mematikan NAT rj');

  // Shutdown di luar konteks tenant: lock rj yang masih aktif ditutup
  // dan NAT-nya dimatikan dengan kunci tenant rj (scope tersimpan di
  // lock), bukan gagal dekripsi karena konteks kosong.
  nat.decrypted.length = 0;
  await remote.closeAllRemoteLocks();
  assert.ok(nat.rulesByIp.get(ipRj).every((r) => r.disabled === 'yes'), 'NAT rj mati saat shutdown');
  assert.ok(nat.decrypted.some((d) => d.ip === ipRj && d.password === 'pass-rj'));

  // Kedaluwarsa timer per tenant: sesi baru kedua tenant, paksa
  // kedaluwarsa rj saja, NAT irf tetap aktif.
  await tenant.runWithTenant(irf, () => remote.startRemote(1, 'pelanggan-irf', '10.5.0.10', admin));
  await tenant.runWithTenant(rj, () => remote.startRemote(1, 'pelanggan-rj', '10.5.0.10', admin));
  assert.equal(tenant.runWithTenant(rj, () => remote.__expireRemoteLockForTest(1)), true);
  await tidur(80);
  assert.ok(nat.rulesByIp.get(ipRj).every((r) => r.disabled === 'yes'), 'NAT rj mati saat kedaluwarsa');
  assert.ok(nat.rulesByIp.get(ipIrf).some((r) => r.disabled === 'no'), 'kedaluwarsa rj tidak menyentuh NAT irf');
  await remote.closeAllRemoteLocks();

  // Sweep startup tanpa konteks request: router kedua tenant disapu
  // (rule orphan aktif dimatikan), panggilan kedua tidak mengulang.
  for (const ip of [ipIrf, ipRj]) {
    nat.rulesByIp.get(ip).push({ '.id': '*ORPHAN', comment: 'BELINK-REMOTE', disabled: 'no' });
  }
  nat.decrypted.length = 0;
  await remote.sweepRemoteNatOnStartup();
  assert.ok(nat.rulesByIp.get(ipIrf).every((r) => r.disabled === 'yes'), 'sweep mematikan orphan irf');
  assert.ok(nat.rulesByIp.get(ipRj).every((r) => r.disabled === 'yes'), 'sweep mematikan orphan rj');
  assert.ok(nat.decrypted.some((d) => d.ip === ipIrf && d.password === 'pass-irf'));
  assert.ok(nat.decrypted.some((d) => d.ip === ipRj && d.password === 'pass-rj'));
  const sweepCalls = nat.decrypted.length;
  await remote.sweepRemoteNatOnStartup();
  assert.equal(nat.decrypted.length, sweepCalls, 'sweep kedua tidak mengulang');

  // Uploads per tenant: folder terpisah, file tenant A tidak ada di
  // folder tenant B (route aset melayani dari folder tenant domain).
  const upIrf = tenant.runWithTenant(irf, () => tenant.currentUploadsDir());
  const upRj = tenant.runWithTenant(rj, () => tenant.currentUploadsDir());
  assert.equal(upIrf, path.join(dirA, 'uploads'));
  assert.equal(upRj, path.join(dirB, 'uploads'));
  fs.mkdirSync(upIrf, { recursive: true });
  fs.writeFileSync(path.join(upIrf, 'customer-foto-irf.webp'), 'foto-irf');
  assert.equal(fs.existsSync(path.join(upRj, 'customer-foto-irf.webp')), false);

  // Mode satu tenant: uploads + remote legacy persis seperti sebelumnya.
  delete process.env.BELINK_TENANTS_FILE;
  process.env.BELINK_DATA_DIR = path.join(tmp, 'legacy');
  process.env.SESSION_SECRET = 'secret-legacy-dummy-0123456789';
  assert.equal(tenant.currentUploadsDir(), path.join(tmp, 'legacy', 'uploads'));
  await db.ensureDb();
  await db.queryExec(
    "INSERT INTO routers (id,lokasi_site,ip_address,api_username,api_password,remote_port) VALUES (1,'Router legacy','103.10.20.40','admin',?,18080)",
    [auth.encryptPassword('pass-legacy')],
  );
  const startLegacy = await remote.startRemote(1, 'pelanggan-legacy', '10.5.0.20', admin);
  assert.equal(startLegacy.success, true);
  assert.equal(startLegacy.url, 'http://103.10.20.40:18080/');
  const bentrokLegacy = await remote.startRemote(1, 'pelanggan-legacy', '10.5.0.20', operatorLain);
  assert.equal(bentrokLegacy.locked, true);
  const releaseLegacy = await remote.releaseRemote(1, admin);
  assert.equal(releaseLegacy.success, true);
  assert.ok(nat.rulesByIp.get('103.10.20.40').every((r) => r.disabled === 'yes'));
  assert.ok(nat.decrypted.some((d) => d.ip === '103.10.20.40' && d.password === 'pass-legacy'));

  console.log('test-tenant-remote-upload: OK (lock remote + sweep + uploads per tenant, legacy utuh)');
} finally {
  delete process.env.BELINK_TENANTS_FILE;
  fs.rmSync(tmp, { recursive: true, force: true });
}
