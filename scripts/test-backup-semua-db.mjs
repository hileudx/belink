// Uji backup sekali jalan semua database: mode multi-tenant membackup
// kedua DB tenant dalam satu perintah (termasuk data WAL yang belum
// checkpoint), tenant yang DB-nya hilang dilaporkan gagal tanpa
// menghalangi tenant lain, dan mode satu tenant tetap jalan.
// Jalankan: node scripts/test-backup-semua-db.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@libsql/client';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const script = path.join(repo, 'scripts', 'backup-semua-db.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-backup-'));

async function buatDb(dir, penanda) {
  fs.mkdirSync(dir, { recursive: true });
  const client = createClient({ url: 'file:' + path.join(dir, 'belink.sqlite') });
  await client.execute('PRAGMA journal_mode=WAL');
  await client.execute('CREATE TABLE penanda (nilai TEXT)');
  await client.execute({ sql: 'INSERT INTO penanda (nilai) VALUES (?)', args: [penanda] });
  return client; // sengaja tidak ditutup: data masih di WAL
}

async function bacaPenanda(file) {
  const client = createClient({ url: 'file:' + file });
  try {
    const integrity = await client.execute('PRAGMA integrity_check');
    assert.equal(String(integrity.rows[0]?.integrity_check), 'ok');
    const rows = await client.execute('SELECT nilai FROM penanda');
    return String(rows.rows[0]?.nilai);
  } finally {
    try { client.close(); } catch { /* abaikan */ }
  }
}

function jalankan(env, tujuan) {
  return spawnSync(process.execPath, [script, tujuan], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  });
}

function folderBackup(tujuan) {
  const folders = fs.readdirSync(tujuan).filter((f) => f.startsWith('belink-backup-'));
  assert.equal(folders.length, 1, `harus ada satu folder backup di ${tujuan}`);
  return path.join(tujuan, folders[0]);
}

const clients = [];
try {
  const dirA = path.join(tmp, 'irf');
  const dirB = path.join(tmp, 'rj');
  clients.push(await buatDb(dirA, 'data-irf'));
  clients.push(await buatDb(dirB, 'data-rj'));
  const registry = path.join(tmp, 'tenants.json');
  fs.writeFileSync(registry, JSON.stringify({
    tenants: [
      { slug: 'irf', domains: ['irf.example.com'], dataDir: dirA, sessionSecret: 'secret-irf-dummy-0123456789' },
      { slug: 'rj', domains: ['rj.example.com'], dataDir: dirB, sessionSecret: 'secret-rj-dummy-0123456789' },
    ],
  }));

  // Satu perintah: kedua database tenant terbackup + manifest.
  const tujuan = path.join(tmp, 'hasil');
  const run = jalankan({ BELINK_TENANTS_FILE: registry }, tujuan);
  assert.equal(run.status, 0, run.stderr || run.stdout);
  const folder = folderBackup(tujuan);
  assert.equal(await bacaPenanda(path.join(folder, 'irf.sqlite')), 'data-irf');
  assert.equal(await bacaPenanda(path.join(folder, 'rj.sqlite')), 'data-rj');
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'manifest.json'), 'utf8'));
  assert.deepEqual(manifest.database.map((d) => d.slug), ['irf', 'rj']);
  assert.ok(manifest.database.every((d) => d.integrity === 'ok' && d.bytes > 0));

  // Tenant yang DB-nya hilang: exit gagal, tenant lain tetap terbackup.
  const registryHilang = path.join(tmp, 'tenants-hilang.json');
  fs.writeFileSync(registryHilang, JSON.stringify({
    tenants: [
      { slug: 'irf', domains: ['irf.example.com'], dataDir: dirA, sessionSecret: 'secret-irf-dummy-0123456789' },
      { slug: 'hilang', domains: ['hilang.example.com'], dataDir: path.join(tmp, 'hilang'), sessionSecret: 'secret-hilang-dummy-0123456789' },
    ],
  }));
  const tujuan2 = path.join(tmp, 'hasil2');
  const run2 = jalankan({ BELINK_TENANTS_FILE: registryHilang }, tujuan2);
  assert.equal(run2.status, 1, 'backup sebagian gagal harus exit 1');
  const folder2 = folderBackup(tujuan2);
  assert.equal(await bacaPenanda(path.join(folder2, 'irf.sqlite')), 'data-irf');
  const manifest2 = JSON.parse(fs.readFileSync(path.join(folder2, 'manifest.json'), 'utf8'));
  assert.match(String(manifest2.database.find((d) => d.slug === 'hilang')?.error), /tidak ditemukan/);

  // Mode satu tenant: satu file belink.sqlite dari BELINK_DATA_DIR.
  const dirLegacy = path.join(tmp, 'legacy');
  clients.push(await buatDb(dirLegacy, 'data-legacy'));
  const tujuan3 = path.join(tmp, 'hasil3');
  const run3 = jalankan(
    { BELINK_TENANTS_FILE: '', BELINK_DATA_DIR: dirLegacy, BELINK_FORCE_SQLITE: '1' },
    tujuan3,
  );
  assert.equal(run3.status, 0, run3.stderr || run3.stdout);
  assert.equal(await bacaPenanda(path.join(folderBackup(tujuan3), 'belink.sqlite')), 'data-legacy');

  console.log('test-backup-semua-db: OK (dua tenant sekali jalan, gagal sebagian dilaporkan, legacy utuh)');
} finally {
  for (const client of clients) {
    try { client.close(); } catch { /* abaikan */ }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
}
