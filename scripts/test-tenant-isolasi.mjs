// Uji fondasi multi-tenant Opsi A tahap 1: registry tenant, resolusi
// domain, konteks AsyncLocalStorage, runtime DB per tenant.
// Bukti yang dituntut audit: dua DB dummy, request ke dua domain
// membaca data masing-masing, domain asing tidak dapat tenant,
// query tanpa konteks error keras, panel domain saja mengaktifkan
// mode tenant dengan registry otomatis kosong (tenant pertama dari
// panel, tanpa file tenants manual), dan mode satu tenant (tanpa
// panel domain dan tanpa BELINK_TENANTS_FILE) seperti sebelumnya.
// Jalankan: node scripts/test-tenant-isolasi.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-tenant-'));
const dirA = path.join(tmp, 'irf');
const dirB = path.join(tmp, 'rj');
const registry = path.join(tmp, 'tenants.json');
fs.writeFileSync(registry, JSON.stringify({
  tenants: [
    { slug: 'irf', domains: ['irf.example.com'], dataDir: dirA, sessionSecret: 'secret-irf-dummy-0123456789' },
    { slug: 'rj', domains: ['rj.example.com', 'www.rj.example.com'], dataDir: dirB, sessionSecret: 'secret-rj-dummy-0123456789' },
  ],
}));

process.env.BELINK_TENANTS_FILE = registry;
process.env.BELINK_FORCE_SQLITE = '1';
delete process.env.TURSO_DATABASE_URL;
delete process.env.DATABASE_URL;
delete process.env.SUPABASE_DB_URL;
delete process.env.ADMIN_PASSWORD;
delete process.env.BELINK_PANEL_DOMAIN;

try {
  const tenant = await import(pathToFileURL(path.join(repo, 'src/lib/server/tenant.ts')).href);
  // Salinan modul kedua seperti bundle produksi: konteks yang dipasang
  // lewat salinan tenant di atas harus terlihat oleh salinan db ini
  // (state bersama di globalThis).
  const db = await import(pathToFileURL(path.join(repo, 'src/lib/server/db.ts')).href + '?salinan=route');

  assert.equal(tenant.tenantModeEnabled(), true);
  assert.equal(tenant.listTenants().length, 2);

  // Resolusi domain: port dan huruf besar tidak mengganggu, domain
  // asing tidak dapat tenant (tidak ada fallback tenant pertama).
  assert.equal(tenant.resolveTenantByHost('irf.example.com')?.slug, 'irf');
  assert.equal(tenant.resolveTenantByHost('RJ.Example.COM:8080')?.slug, 'rj');
  assert.equal(tenant.resolveTenantByHost('www.rj.example.com')?.slug, 'rj');
  assert.equal(tenant.resolveTenantByHost('asing.example.com'), null);
  assert.equal(tenant.resolveTenantByHost(''), null);
  assert.equal(tenant.resolveTenantByHost(null), null);

  const irf = tenant.resolveTenantByHost('irf.example.com');
  const rj = tenant.resolveTenantByHost('rj.example.com');

  // Query tanpa konteks tenant = error keras, bukan DB tenant lain.
  await assert.rejects(() => db.queryAll('SELECT 1'), /Konteks tenant kosong/);
  assert.throws(() => db.localSqlitePaths(), /Konteks tenant kosong/);

  // Tulis data ber-ID sama di kedua tenant, baca kembali masing-masing.
  await tenant.runWithTenant(irf, async () => {
    await db.ensureDb();
    await db.queryExec("INSERT INTO packages (id,nama_paket,harga,tipe) VALUES (1,'Paket IRF',10000,'pppoe')");
    await db.saveSetting('penanda', 'irf');
  });
  await tenant.runWithTenant(rj, async () => {
    await db.ensureDb();
    await db.queryExec("INSERT INTO packages (id,nama_paket,harga,tipe) VALUES (1,'Paket RJ',20000,'pppoe')");
    await db.saveSetting('penanda', 'rj');
  });
  assert.ok(fs.existsSync(path.join(dirA, 'belink.sqlite')), 'file DB tenant irf harus ada');
  assert.ok(fs.existsSync(path.join(dirB, 'belink.sqlite')), 'file DB tenant rj harus ada');

  const baca = (t) => tenant.runWithTenant(t, async () => ({
    paket: await db.queryOne('SELECT nama_paket FROM packages WHERE id = 1'),
    penanda: await db.getSetting('penanda'),
    mode: db.dbMode(),
    paths: db.localSqlitePaths(),
  }));
  const hasilIrf = await baca(irf);
  const hasilRj = await baca(rj);
  assert.equal(hasilIrf.paket.nama_paket, 'Paket IRF');
  assert.equal(hasilRj.paket.nama_paket, 'Paket RJ');
  assert.equal(hasilIrf.penanda, 'irf');
  assert.equal(hasilRj.penanda, 'rj');
  assert.equal(hasilIrf.mode, 'sqlite');
  assert.equal(hasilIrf.paths.dataDir, dirA);
  assert.equal(hasilRj.paths.dataDir, dirB);

  // Konteks bersamaan tidak bocor: sisip + baca bergantian antar tenant.
  await Promise.all([irf, rj].map((t) => tenant.runWithTenant(t, async () => {
    for (let i = 0; i < 10; i++) {
      await db.queryExec('INSERT INTO packages (nama_paket,harga,tipe) VALUES (?,?,?)', [`${t.slug}-${i}`, i, 'pppoe']);
      const rows = await db.queryAll('SELECT nama_paket FROM packages');
      for (const row of rows) {
        assert.ok(!row.nama_paket.startsWith(t.slug === 'irf' ? 'rj-' : 'irf-'),
          `data tenant lain bocor ke ${t.slug}: ${row.nama_paket}`);
      }
    }
  })));

  // Registry rusak (domain dobel) = error keras, bukan diam-diam jalan.
  const registryRusak = path.join(tmp, 'tenants-rusak.json');
  fs.writeFileSync(registryRusak, JSON.stringify({
    tenants: [
      { slug: 'a', domains: ['sama.example.com'], dataDir: path.join(tmp, 'a'), sessionSecret: 'secret-a-dummy-0123456789' },
      { slug: 'b', domains: ['sama.example.com'], dataDir: path.join(tmp, 'b'), sessionSecret: 'secret-b-dummy-0123456789' },
    ],
  }));
  process.env.BELINK_TENANTS_FILE = registryRusak;
  assert.throws(() => tenant.listTenants(), /dipakai lebih dari satu tenant/);
  process.env.BELINK_TENANTS_FILE = path.join(tmp, 'tidak-ada.json');
  assert.throws(() => tenant.listTenants(), /tidak ditemukan/);

  // Panel dari awal: hanya BELINK_PANEL_DOMAIN diisi, tanpa file
  // tenants manual. Registry bawaan dibuat otomatis kosong di folder
  // data, mode tenant aktif, belum ada tenant yang bisa dibuka.
  delete process.env.BELINK_TENANTS_FILE;
  const dirPanelAwal = path.join(tmp, 'panel-awal');
  process.env.BELINK_DATA_DIR = dirPanelAwal;
  process.env.BELINK_PANEL_DOMAIN = 'panel.example.com';
  assert.equal(tenant.tenantModeEnabled(), true, 'panel domain saja mengaktifkan mode tenant');
  assert.equal(tenant.panelDomain(), 'panel.example.com');
  assert.equal(tenant.tenantsFile(), path.join(dirPanelAwal, 'tenants.json'));
  assert.deepEqual(tenant.listTenants(), [], 'registry awal kosong, belum ada tenant');
  assert.ok(fs.existsSync(path.join(dirPanelAwal, 'tenants.json')), 'registry dibuat otomatis');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dirPanelAwal, 'tenants.json'), 'utf8')), { tenants: [] });
  assert.deepEqual(tenant.tenantScopes(), [], 'belum ada tenant = tidak ada background tenant');
  assert.equal(tenant.resolveTenantByHost('panel.example.com'), null);
  assert.equal(tenant.isPanelHost('panel.example.com'), true);
  // BELINK_TENANTS_FILE eksplisit yang belum ada + panel domain:
  // tetap dibuat otomatis kosong di path itu.
  const registryEksplisit = path.join(tmp, 'baru', 'tenants.json');
  process.env.BELINK_TENANTS_FILE = registryEksplisit;
  assert.deepEqual(tenant.listTenants(), []);
  assert.ok(fs.existsSync(registryEksplisit), 'registry eksplisit dibuat otomatis saat panel domain diisi');
  // Path registry menunjuk folder = error keras yang jelas.
  process.env.BELINK_TENANTS_FILE = tmp;
  assert.throws(() => tenant.listTenants(), /adalah folder, bukan file/);
  delete process.env.BELINK_TENANTS_FILE;
  delete process.env.BELINK_PANEL_DOMAIN;

  // Mode satu tenant (tanpa registry): perilaku lama, DB dari
  // BELINK_DATA_DIR, query tanpa konteks jalan seperti sebelumnya.
  delete process.env.BELINK_TENANTS_FILE;
  const dirLegacy = path.join(tmp, 'legacy');
  process.env.BELINK_DATA_DIR = dirLegacy;
  assert.equal(tenant.tenantModeEnabled(), false);
  assert.equal(tenant.resolveTenantByHost('apa-saja.example.com'), null);
  await db.ensureDb();
  await db.queryExec("INSERT INTO packages (nama_paket,harga,tipe) VALUES ('Paket Legacy',5000,'pppoe')");
  const legacy = await db.queryOne("SELECT nama_paket FROM packages WHERE nama_paket = 'Paket Legacy'");
  assert.equal(legacy.nama_paket, 'Paket Legacy');
  assert.equal(db.dbMode(), 'sqlite');
  assert.equal(db.localSqlitePaths().dataDir, dirLegacy);
  assert.ok(fs.existsSync(path.join(dirLegacy, 'belink.sqlite')));

  console.log('test-tenant-isolasi: OK (domain, isolasi DB, konteks kosong error, panel dari awal registry otomatis, legacy utuh)');
} finally {
  delete process.env.BELINK_TENANTS_FILE;
  delete process.env.BELINK_PANEL_DOMAIN;
  fs.rmSync(tmp, { recursive: true, force: true });
}
