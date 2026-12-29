// Uji impor DB aman pada SQLite dummy (direktori sementara, bukan data
// produksi): impor tidak boleh merusak database walau ada transaksi
// berjalan, WAL lama belum checkpoint, atau file kandidat rusak.
// Akar masalah lama: koneksi transaksi libsql terpisah dari client
// utama dan tidak ikut tertutup oleh client.close(); file yang diganti
// selagi transaksi jalan bisa kedatangan WAL database lama -> malformed.
// Jalankan: node scripts/test-impor-db-aman.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-impor-test-'));
process.env.BELINK_FORCE_SQLITE = '1';
process.env.BELINK_DATA_DIR = tmp;
delete process.env.TURSO_DATABASE_URL;
delete process.env.DATABASE_URL;
delete process.env.SUPABASE_DB_URL;
delete process.env.ADMIN_PASSWORD;

const db = await import(pathToFileURL(path.join(repo, 'src/lib/server/db.ts')).href);
await db.ensureDb();
await db.queryExec('PRAGMA journal_mode=WAL');
await db.queryExec("INSERT INTO packages (nama_paket,harga,tipe) VALUES ('LAMA',1,'pppoe')");

async function paketNames() {
  const rows = await db.queryAll('SELECT nama_paket FROM packages ORDER BY id');
  return rows.map((r) => String(r.nama_paket));
}
async function integrity() {
  const rows = await db.queryAll('PRAGMA integrity_check');
  return String(rows[0].integrity_check);
}
// Kandidat impor: salinan skema Belink dummy dengan isi paket tertentu.
// checkpoint=false meninggalkan -wal berisi frame yang belum masuk file
// utama (libsql close() tidak checkpoint).
async function makeCandidate(name, { checkpoint = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-impor-src-'));
  const src = path.join(dir, 'impor.sqlite');
  const seed = createClient({ url: 'file:' + path.join(tmp, 'belink.sqlite') });
  await seed.execute(`VACUUM INTO '${src}'`);
  seed.close();
  const c = createClient({ url: 'file:' + src });
  await c.execute('PRAGMA journal_mode=WAL');
  await c.execute('DELETE FROM packages');
  await c.execute({ sql: 'INSERT INTO packages (nama_paket,harga,tipe) VALUES (?,1,?)', args: [name, 'pppoe'] });
  if (checkpoint) await c.execute('PRAGMA wal_checkpoint(TRUNCATE)');
  c.close();
  if (checkpoint) for (const s of ['-wal', '-shm']) fs.rmSync(src + s, { force: true });
  return src;
}

// 1. Transaksi berjalan saat impor: impor menunggu, tulisan transaksi
// masuk backup, DB baru terpasang utuh.
{
  let releaseTx; let txReady;
  const gate = new Promise((r) => { releaseTx = r; });
  const ready = new Promise((r) => { txReady = r; });
  const txPromise = db.txRun(async (tx) => {
    await tx.exec("INSERT INTO packages (nama_paket,harga,tipe) VALUES ('TX-LAMA',2,'pppoe')");
    txReady();
    await gate;
  });
  await ready;
  const src = await makeCandidate('BARU');
  const backup = path.join(tmp, 'backups', 'backup-1.sqlite');
  let importDone = false;
  const importPromise = db.importLocalSqlite(src, backup)
    .then(() => { importDone = true; });
  await new Promise((r) => setTimeout(r, 400));
  assert.equal(importDone, false, 'impor menunggu transaksi berjalan selesai');
  // Query baru selama impor ditolak, bukan menyentuh file yang diganti.
  await assert.rejects(db.queryAll('SELECT 1'), /sedang diganti/);
  releaseTx();
  await txPromise;
  await importPromise;
  assert.deepEqual(await paketNames(), ['BARU']);
  assert.equal(await integrity(), 'ok');
  const b = createClient({ url: 'file:' + backup });
  const rows = await b.execute('SELECT nama_paket FROM packages ORDER BY id');
  b.close();
  assert.deepEqual(rows.rows.map((r) => String(r.nama_paket)), ['LAMA', 'TX-LAMA'],
    'backup memuat tulisan transaksi yang ditunggu');
  console.log('OK: impor menunggu transaksi, query ditolak selama impor, backup utuh.');
}

// 2. WAL lama belum checkpoint + kandidat WAL-nya belum checkpoint:
// isi kandidat (termasuk frame WAL-nya) terpasang, data lama tidak
// bangkit, tidak ada sidecar sisa dari file lama.
{
  await db.queryExec("INSERT INTO packages (nama_paket,harga,tipe) VALUES ('SISA-WAL-LAMA',3,'pppoe')");
  const src = await makeCandidate('DARI-WAL', { checkpoint: false });
  assert.ok(fs.existsSync(src + '-wal'), 'kandidat memang punya WAL belum checkpoint');
  const backup = path.join(tmp, 'backups', 'backup-2.sqlite');
  await db.importLocalSqlite(src, backup);
  assert.deepEqual(await paketNames(), ['DARI-WAL']);
  assert.equal(await integrity(), 'ok');
  console.log('OK: WAL lama dibersihkan, WAL kandidat di-checkpoint masuk.');
}

// 3. Kandidat rusak: impor gagal, database lama dipulihkan utuh.
{
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-impor-rusak-'));
  const src = path.join(dir, 'rusak.sqlite');
  const good = await makeCandidate('TIDAK-JADI');
  const buf = fs.readFileSync(good);
  buf.fill(0xaa, 4096, 8192); // rusak halaman data, header tetap SQLite
  fs.writeFileSync(src, buf);
  const backup = path.join(tmp, 'backups', 'backup-3.sqlite');
  await assert.rejects(db.importLocalSqlite(src, backup), /dipulihkan dari backup/);
  assert.deepEqual(await paketNames(), ['DARI-WAL'], 'DB lama utuh setelah rollback');
  assert.equal(await integrity(), 'ok');
  console.log('OK: kandidat rusak -> rollback, DB lama utuh.');
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log('Semua uji impor DB aman lulus.');
