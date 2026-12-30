// Uji background per tenant Opsi A tahap 3: cron, antrean WA, dan
// Baileys berjalan per tenant (runtime/socket/flag sibuk/folder sesi
// terpisah), kwitansi masuk folder tenant aktif, konteks kosong error
// keras, dan mode satu tenant tidak berubah. WhatsApp mock
// 'connected', tanpa menyentuh jaringan sungguhan.
// Jalankan: node scripts/test-tenant-background.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

// wa.ts/cron.ts memakai impor relatif tanpa ekstensi (gaya bundler).
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\\.(ts|js|mjs|json)$/.test(specifier)) {
      try { return await next(specifier + '.ts', context); } catch {}
    }
    return next(specifier, context);
  }
`));

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-tenant-bg-'));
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
process.env.BELINK_WA_BAILEYS_MOCK = 'connected';
delete process.env.TURSO_DATABASE_URL;
delete process.env.DATABASE_URL;
delete process.env.SUPABASE_DB_URL;
delete process.env.ADMIN_PASSWORD;

const tidur = (ms) => new Promise((r) => setTimeout(r, ms));
async function tunggu(fn, label) {
  for (let i = 0; i < 100; i++) {
    if (await fn()) return;
    await tidur(100);
  }
  throw new Error(`timeout menunggu: ${label}`);
}

try {
  const tenant = await import(pathToFileURL(path.join(repo, 'src/lib/server/tenant.ts')).href);
  const db = await import(pathToFileURL(path.join(repo, 'src/lib/server/db.ts')).href);
  const baileys = await import(pathToFileURL(path.join(repo, 'src/lib/server/baileys.ts')).href);
  const wa = await import(pathToFileURL(path.join(repo, 'src/lib/server/wa.ts')).href);
  const cron = await import(pathToFileURL(path.join(repo, 'src/lib/server/cron.ts')).href);
  const receipt = await import(pathToFileURL(path.join(repo, 'src/lib/server/receipt.ts')).href);

  const irf = tenant.resolveTenantByHost('irf.example.com');
  const rj = tenant.resolveTenantByHost('rj.example.com');
  assert.ok(irf && rj);

  // Tanpa konteks tenant: background error keras, tidak menempel ke
  // tenant mana pun.
  await assert.rejects(() => baileys.baileysStatus(), /Konteks tenant kosong/);
  await assert.rejects(() => wa.processWaQueue(true), /Konteks tenant kosong/);
  await assert.rejects(() => cron.runCronJob('wa_queue'), /Konteks tenant kosong/);

  // Siapkan kedua tenant: WA aktif, jam kirim lebar, tanpa delay,
  // satu antrean ber-ID sama dengan penanda tenant masing-masing.
  for (const t of [irf, rj]) {
    await tenant.runWithTenant(t, async () => {
      await db.ensureDb();
      await db.saveSetting('wa_enabled', '1');
      await db.saveSetting('wa_jam_mulai', '00:00');
      await db.saveSetting('wa_jam_selesai', '23:59');
      await db.saveSetting('wa_delay_detik', '0');
      await db.saveSetting('wa_jitter_detik', '0');
      await db.saveSetting('cron_wa_queue_enabled', '1');
      await db.saveSetting('cron_wa_queue_interval_min', '1');
      await db.queryExec(
        "INSERT INTO wa_queue (id,customer_id,tipe,target,pesan,status,attempts,scheduled_at,created_at) VALUES (1,NULL,'manual','628123456789',?,'pending',0,datetime('now','-1 minute'),datetime('now'))",
        [`halo dari ${t.slug}`],
      );
    });
  }

  // Baileys: dua socket/runtime terpisah, folder sesi per tenant.
  await tenant.runWithTenant(irf, () => baileys.startBaileys());
  await tenant.runWithTenant(rj, () => baileys.startBaileys());
  assert.equal((await tenant.runWithTenant(irf, () => baileys.baileysStatus())).connected, true);
  assert.equal((await tenant.runWithTenant(rj, () => baileys.baileysStatus())).connected, true);
  const authIrf = tenant.runWithTenant(irf, () => baileys.baileysAuthDir());
  const authRj = tenant.runWithTenant(rj, () => baileys.baileysAuthDir());
  assert.equal(authIrf, path.join(dirA, 'wa-baileys-auth'));
  assert.equal(authRj, path.join(dirB, 'wa-baileys-auth'));
  fs.mkdirSync(authIrf, { recursive: true });
  fs.mkdirSync(authRj, { recursive: true });
  fs.writeFileSync(path.join(authIrf, 'creds.json'), 'sesi-irf');
  fs.writeFileSync(path.join(authRj, 'creds.json'), 'sesi-rj');

  // Logout tenant A: sesi + folder A hilang, tenant B tetap terhubung.
  await tenant.runWithTenant(irf, () => baileys.stopBaileys(true));
  assert.equal((await tenant.runWithTenant(irf, () => baileys.baileysStatus())).connected, false);
  assert.equal(fs.existsSync(authIrf), false, 'folder sesi irf harus terhapus saat logout');
  assert.equal((await tenant.runWithTenant(rj, () => baileys.baileysStatus())).connected, true, 'logout irf tidak boleh mengganggu rj');
  assert.equal(fs.readFileSync(path.join(authRj, 'creds.json'), 'utf8'), 'sesi-rj');
  assert.equal((await tenant.runWithTenant(rj, () => baileys.sendBaileysText('628123456789', 'tes'))).ok, true);
  assert.equal((await tenant.runWithTenant(irf, () => baileys.sendBaileysText('628123456789', 'tes'))).ok, false);
  await tenant.runWithTenant(irf, () => baileys.startBaileys());

  // Kwitansi WA masuk folder uploads tenant aktif.
  const kwIrf = await tenant.runWithTenant(irf, () => receipt.renderReceipt(
    { number: 'INV-1', paidDate: '2026-12-30', customer: 'A', period: '2026-12', amount: 10000, admin: 'admin' }));
  const kwRj = await tenant.runWithTenant(rj, () => receipt.renderReceipt(
    { number: 'INV-1', paidDate: '2026-12-30', customer: 'B', period: '2026-12', amount: 10000, admin: 'admin' }));
  assert.ok(kwIrf.fullPath.startsWith(path.join(dirA, 'uploads') + path.sep), kwIrf.fullPath);
  assert.ok(kwRj.fullPath.startsWith(path.join(dirB, 'uploads') + path.sep), kwRj.fullPath);

  // Antrean WA diproses bersamaan: flag sibuk per tenant, baris dan
  // log masing-masing hanya di database tenant itu.
  const [hasilIrf, hasilRj] = await Promise.all([
    tenant.runWithTenant(irf, () => wa.processWaQueue(true)),
    tenant.runWithTenant(rj, () => wa.processWaQueue(true)),
  ]);
  assert.equal(hasilIrf.sent, 1);
  assert.equal(hasilRj.sent, 1);
  for (const t of [irf, rj]) {
    await tenant.runWithTenant(t, async () => {
      const row = await db.queryOne('SELECT status,pesan FROM wa_queue WHERE id=1');
      assert.equal(row.status, 'sent');
      assert.equal(row.pesan, `halo dari ${t.slug}`);
      const logs = await db.queryAll('SELECT pesan FROM wa_logs');
      assert.equal(logs.length, 1);
      assert.equal(logs[0].pesan, `halo dari ${t.slug}`);
    });
  }

  // Cron: refresh setelah impor hanya mengecek tenant itu. Antrean
  // baru di kedua tenant; refresh irf mengirim antrean irf saja,
  // antrean rj tetap pending sampai giliran tick/refresh-nya.
  for (const t of [irf, rj]) {
    await tenant.runWithTenant(t, async () => {
      await db.queryExec(
        "INSERT INTO wa_queue (id,customer_id,tipe,target,pesan,status,attempts,scheduled_at,created_at) VALUES (2,NULL,'manual','628123456789',?,'pending',0,datetime('now','-1 minute'),datetime('now'))",
        [`cron ${t.slug}`],
      );
      await db.saveSetting('cron_wa_queue_last_run', '');
    });
  }
  tenant.runWithTenant(irf, () => cron.refreshCronScheduler());
  await tunggu(
    () => tenant.runWithTenant(irf, async () => (await db.queryOne('SELECT status FROM wa_queue WHERE id=2'))?.status === 'sent'),
    'cron irf mengirim antrean irf',
  );
  const statusRj = await tenant.runWithTenant(rj, async () => (await db.queryOne('SELECT status FROM wa_queue WHERE id=2'))?.status);
  assert.equal(statusRj, 'pending', 'refresh cron irf tidak boleh menyentuh antrean rj');
  tenant.runWithTenant(rj, () => cron.refreshCronScheduler());
  await tunggu(
    () => tenant.runWithTenant(rj, async () => (await db.queryOne('SELECT status FROM wa_queue WHERE id=2'))?.status === 'sent'),
    'cron rj mengirim antrean rj',
  );
  cron.stopCronScheduler();

  // Data cron per tenant terbaca dari DB masing-masing.
  const cronIrf = await tenant.runWithTenant(irf, () => cron.getCronData());
  assert.equal(cronIrf.jobs.find((j) => j.key === 'wa_queue').enabled, true);
  assert.ok(cronIrf.jobs.find((j) => j.key === 'wa_queue').lastRun);

  // Shutdown: semua socket berhenti.
  await baileys.stopAllBaileys();
  assert.equal((await tenant.runWithTenant(irf, () => baileys.baileysStatus())).connected, false);
  assert.equal((await tenant.runWithTenant(rj, () => baileys.baileysStatus())).connected, false);

  // Mode satu tenant: runtime legacy terpisah, perilaku lama.
  delete process.env.BELINK_TENANTS_FILE;
  process.env.BELINK_DATA_DIR = path.join(tmp, 'legacy');
  assert.equal((await baileys.baileysStatus()).connected, false);
  await baileys.startBaileys();
  assert.equal((await baileys.baileysStatus()).connected, true);
  assert.equal(baileys.baileysAuthDir(), path.join(tmp, 'legacy', 'wa-baileys-auth'));
  const antreLegacy = await wa.processWaQueue(true);
  assert.equal(antreLegacy.skipped, true, 'WA legacy nonaktif harus skip seperti sebelumnya');
  const cronLegacy = await cron.getCronData();
  assert.equal(cronLegacy.jobs.length, 5);
  await baileys.stopAllBaileys();
  assert.equal((await baileys.baileysStatus()).connected, false);

  console.log('test-tenant-background: OK (cron/antrean WA/Baileys per tenant, logout terisolasi, legacy utuh)');
} finally {
  delete process.env.BELINK_TENANTS_FILE;
  fs.rmSync(tmp, { recursive: true, force: true });
}
