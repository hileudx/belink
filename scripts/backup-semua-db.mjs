// Backup sekali jalan semua database Belink.
//
//   node scripts/backup-semua-db.mjs [folder-tujuan]
//   npm run backup -- /path/ke/folder-backup
//
// Mode multi-tenant (BELINK_PANEL_DOMAIN terisi, registry bawaan di
// folder data; atau BELINK_TENANTS_FILE menunjuk registry lain):
// backup database
// SEMUA tenant dalam satu perintah — satu folder bertanggal berisi
// <slug>.sqlite per tenant + manifest.json. Mode satu tenant: satu
// file belink.sqlite dari BELINK_DATA_DIR (default ./data).
//
// Salinan dibuat dengan VACUUM INTO, jadi konsisten walau aplikasi
// sedang jalan (termasuk data WAL yang belum checkpoint), lalu tiap
// hasil dicek integrity_check-nya. Folder tujuan default
// ./backups-semua; simpan hasil backup di tempat lain juga (disk
// server yang sama bukan backup).
//
// Yang TIDAK ikut: tenants.json/.env (secret sesi + kunci enkripsi),
// folder uploads, dan sesi Baileys. Database tanpa secret tenant-nya
// tidak bisa membuka password router, jadi backup tenants.json
// secara terpisah dan aman (izin 600).
//
// Skrip tidak menghapus backup lama; rotasi/retensi urusan operator.
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';

function stampJakarta() {
  // YYYYMMDD-HHMMSS Asia/Jakarta, sama seperti nama ekspor DB di web.
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value || '00';
  return `${get('year')}${get('month')}${get('day')}-${get('hour')}${get('minute')}${get('second')}`;
}

function daftarTarget() {
  // Sama seperti aplikasi: domain panel terisi = mode multi-tenant,
  // registry bawaan <BELINK_DATA_DIR atau ./data>/tenants.json.
  const registryFile = process.env.BELINK_TENANTS_FILE?.trim()
    || (process.env.BELINK_PANEL_DOMAIN?.trim()
      ? path.join(path.resolve(process.env.BELINK_DATA_DIR || path.join(process.cwd(), 'data')), 'tenants.json')
      : '');
  if (registryFile) {
    const file = path.resolve(registryFile);
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (e) {
      throw new Error(`Registry tenant ${file} tidak bisa dibaca: ${e?.message || e}`, { cause: e });
    }
    const list = Array.isArray(parsed) ? parsed : parsed?.tenants;
    if (!Array.isArray(list)) {
      throw new Error(`Registry tenant ${file} tidak berisi daftar "tenants".`);
    }
    if (list.length === 0) {
      throw new Error(`Registry tenant ${file} masih kosong: belum ada tenant, tidak ada database yang dibackup. Tambah tenant dari panel dulu.`);
    }
    const baseDir = path.dirname(file);
    return list.map((entry) => {
      const slug = String(entry?.slug || '').trim();
      const dataDir = String(entry?.dataDir || '').trim();
      if (!/^[a-z0-9][a-z0-9-]*$/.test(slug) || !dataDir) {
        throw new Error(`Registry tenant ${file}: entri slug/dataDir tidak valid ("${slug}").`);
      }
      return { slug, dbPath: path.join(path.resolve(baseDir, dataDir), 'belink.sqlite') };
    });
  }
  if (process.env.BELINK_FORCE_SQLITE !== '1'
    && (process.env.TURSO_DATABASE_URL?.trim() || process.env.SUPABASE_DB_URL || process.env.DATABASE_URL)) {
    throw new Error('Database mode Turso/Postgres: backup lewat penyedia database, bukan skrip file ini.');
  }
  const dataDir = path.resolve(process.env.BELINK_DATA_DIR || path.join(process.cwd(), 'data'));
  return [{ slug: 'belink', dbPath: path.join(dataDir, 'belink.sqlite') }];
}

async function backupSatu(target, destFile) {
  if (!fs.existsSync(target.dbPath)) {
    throw new Error(`file database tidak ditemukan: ${target.dbPath}`);
  }
  const source = createClient({ url: 'file:' + target.dbPath });
  try {
    await source.execute(`VACUUM INTO '${destFile.replace(/'/g, "''")}'`);
  } finally {
    try { source.close(); } catch { /* sudah tertutup */ }
  }
  fs.chmodSync(destFile, 0o600);
  const check = createClient({ url: 'file:' + destFile });
  try {
    const integrity = await check.execute('PRAGMA integrity_check');
    const verdict = String(integrity.rows[0]?.integrity_check || '');
    if (verdict !== 'ok') throw new Error(`integrity_check gagal: ${verdict}`);
  } finally {
    try { check.close(); } catch { /* sudah tertutup */ }
  }
  // Sidecar hasil buka-tutup verifikasi tidak boleh ikut tersimpan
  // sebagai bagian backup; file .sqlite-nya berdiri sendiri.
  for (const suffix of ['-wal', '-shm', '-journal']) {
    fs.rmSync(destFile + suffix, { force: true });
  }
  return fs.statSync(destFile).size;
}

const tujuanArg = process.argv[2];
if (tujuanArg === '--help' || tujuanArg === '-h') {
  console.log('Pakai: node scripts/backup-semua-db.mjs [folder-tujuan]');
  process.exit(0);
}
const tujuan = path.resolve(tujuanArg || process.env.BELINK_BACKUP_DIR || path.join(process.cwd(), 'backups-semua'));
const folder = path.join(tujuan, `belink-backup-${stampJakarta()}`);
fs.mkdirSync(folder, { recursive: true, mode: 0o700 });

const targets = daftarTarget();
const hasil = [];
let gagal = 0;
for (const target of targets) {
  const destFile = path.join(folder, `${target.slug}.sqlite`);
  try {
    const bytes = await backupSatu(target, destFile);
    hasil.push({ slug: target.slug, file: `${target.slug}.sqlite`, bytes, integrity: 'ok' });
    console.log(`OK  ${target.slug}: ${destFile} (${bytes} byte)`);
  } catch (e) {
    gagal++;
    hasil.push({ slug: target.slug, file: null, error: String(e?.message || e) });
    console.error(`GAGAL ${target.slug}: ${e?.message || e}`);
  }
}
fs.writeFileSync(
  path.join(folder, 'manifest.json'),
  JSON.stringify({ dibuat: new Date().toISOString(), folder, database: hasil }, null, 2) + '\n',
  { mode: 0o600 },
);
console.log(`Backup selesai: ${hasil.length - gagal}/${hasil.length} database di ${folder}`);
if (gagal > 0) process.exit(1);
