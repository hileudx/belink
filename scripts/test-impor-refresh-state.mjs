// Uji refresh state setelah impor DB.
// Akar masalah: bundle produksi memuat kode server dalam beberapa
// salinan modul (plugin Nitro di index.mjs untuk cron, chunk SSR untuk
// route). State modul (koneksi SQLite, gerbang impor, scheduler cron)
// di tiap salinan terpisah: impor lewat route menutup koneksinya
// sendiri, tetapi salinan cron tetap memegang koneksi ke file DB lama
// (inode lama) -> cron membaca DB lama/rusak dan tampak mati, klik
// manual lewat route jalan. Restart menyembuhkan karena semua salinan
// membuka file baru.
// Tes ini meniru dua salinan modul dengan query string berbeda, lalu
// mengimpor DB lewat salinan "route" dan memastikan salinan "cron"
// membaca DB baru, lease basi dari DB impor dibersihkan, dan password
// router terenkripsi kunci saat ini tetap terbaca tanpa restart.
// Jalankan: node scripts/test-impor-refresh-state.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-impor-refresh-'));
process.env.BELINK_FORCE_SQLITE = '1';
process.env.BELINK_DATA_DIR = tmp;
process.env.SESSION_SECRET = 'test-session-secret-0123456789';
delete process.env.TURSO_DATABASE_URL;
delete process.env.DATABASE_URL;
delete process.env.SUPABASE_DB_URL;
delete process.env.ADMIN_PASSWORD;
delete process.env.ENCRYPTION_KEY;

const dbUrl = pathToFileURL(path.join(repo, 'src/lib/server/db.ts')).href;
// Dua salinan modul seperti bundle produksi.
const routeDb = await import(dbUrl + '?salinan=route');
const cronDb = await import(dbUrl + '?salinan=cron');
// auth.ts asli dengan import db di-stub (pola test-auth-security.mjs).
let authSrc = fs.readFileSync(path.join(repo, 'src/lib/server/auth.ts'), 'utf8');
authSrc = authSrc
  .replace(
    "import { queryExec, queryOne } from './db.ts';",
    'const queryExec = async () => ({ changes: 0 }); const queryOne = async () => null;',
  )
  .replace(
    "import { currentTenant, runWithTenant, tenantModeEnabled, type Tenant } from './tenant.ts';",
    'const currentTenant = () => null; const runWithTenant = (_t, fn) => fn(); const tenantModeEnabled = () => false;',
  );
const authPath = path.join(tmp, 'auth.ts');
fs.writeFileSync(authPath, authSrc);
const auth = await import(pathToFileURL(authPath).href);

await routeDb.ensureDb();
await cronDb.ensureDb();
await routeDb.queryExec("INSERT INTO packages (nama_paket,harga,tipe) VALUES ('LAMA',1,'pppoe')");
// Salinan cron membuka koneksinya (membaca DB lama) sebelum impor.
assert.deepEqual(
  (await cronDb.queryAll('SELECT nama_paket FROM packages')).map((r) => String(r.nama_paket)),
  ['LAMA'],
);

// Kandidat impor: DB baru berisi paket BARU, router berpassword
// terenkripsi kunci saat ini, lease cron basi (masih aktif) dan
// last_run cron dari instance sumber.
const srcDir = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-impor-refresh-src-'));
const src = path.join(srcDir, 'impor.sqlite');
{
  const seed = createClient({ url: 'file:' + path.join(tmp, 'belink.sqlite') });
  await seed.execute(`VACUUM INTO '${src}'`);
  seed.close();
  const c = createClient({ url: 'file:' + src });
  await c.execute('DELETE FROM packages');
  await c.execute("INSERT INTO packages (nama_paket,harga,tipe) VALUES ('BARU',1,'pppoe')");
  await c.execute({
    sql: "INSERT INTO routers (lokasi_site,ip_address,api_port,api_username,api_password) VALUES ('tes','10.0.0.1',8728,'admin',?)",
    args: [auth.encryptPassword('password-router-tes')],
  });
  const future = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  await c.execute({
    sql: "INSERT INTO cron_leases (name,token,expires_at,acquired_at) VALUES ('cron:sync_koneksi','token-instance-sumber',?,?)",
    args: [future, new Date().toISOString()],
  });
  await c.execute({
    sql: "INSERT INTO settings (kunci,nilai) VALUES ('cron_sync_koneksi_last_run','2999-01-01 00:00:00') ON CONFLICT(kunci) DO UPDATE SET nilai=excluded.nilai",
  });
  await c.execute('PRAGMA wal_checkpoint(TRUNCATE)');
  c.close();
  for (const s of ['-wal', '-shm']) fs.rmSync(src + s, { force: true });
}

await routeDb.importLocalSqlite(src, path.join(tmp, 'backups', 'backup.sqlite'));

// Salinan cron harus membaca DB BARU tanpa restart.
assert.deepEqual(
  (await cronDb.queryAll('SELECT nama_paket FROM packages')).map((r) => String(r.nama_paket)),
  ['BARU'],
  'salinan cron membaca DB baru setelah impor, bukan file lama',
);
// Password router dari DB baru terbaca (dekripsi kunci saat ini).
const router = await cronDb.queryOne('SELECT * FROM routers');
assert.equal(auth.decryptRouter(router).api_password, 'password-router-tes');
// Lease basi dari instance sumber dibersihkan agar cron tidak terkunci.
const lease = await cronDb.queryOne("SELECT token FROM cron_leases WHERE name='cron:sync_koneksi'");
assert.ok(!lease || !lease.token, 'lease cron basi dibersihkan setelah impor');
// last_run masa depan dari DB impor direset agar scheduler langsung due.
const lastRun = await cronDb.getSetting('cron_sync_koneksi_last_run', '');
assert.ok(!lastRun || lastRun < '2999', 'last_run cron direset setelah impor');

fs.rmSync(tmp, { recursive: true, force: true });
fs.rmSync(srcDir, { recursive: true, force: true });
console.log('OK: state bersama antar salinan modul, cron membaca DB baru, lease/last_run basi dibersihkan.');
