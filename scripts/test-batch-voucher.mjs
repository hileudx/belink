// Uji cetak ulang batch voucher hotspot.
// Batch lama yang sudah tersimpan sebagai batch_id pada baris voucher
// harus muncul di daftar batch dan seluruh vouchernya bisa diambil lagi
// untuk dicetak setelah pindah halaman. DB dummy lokal, tanpa MikroTik.
// Jalankan: node scripts/test-batch-voucher.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-batch-voucher-'));
process.env.BELINK_FORCE_SQLITE = '1';
process.env.BELINK_DATA_DIR = tmp;
delete process.env.TURSO_DATABASE_URL;
delete process.env.DATABASE_URL;
delete process.env.SUPABASE_DB_URL;
delete process.env.ADMIN_PASSWORD;

try {
  const db = await import(pathToFileURL(path.join(repo, 'src/lib/server/db.ts')).href);
  await db.ensureDb();
  const router = await db.queryExec(
    "INSERT INTO routers (lokasi_site, ip_address, api_username) VALUES ('Router Uji','192.0.2.1','uji')",
  );
  const paket = await db.queryExec(
    "INSERT INTO packages (nama_paket, harga, profile_mikrotik, tipe, durasi) VALUES ('Paket 5 Ribu',5000,'hs-5ribu','hotspot','1d')",
  );
  const insertVoucher = (batchId, username, status, createdAt) => db.queryExec(
    `INSERT INTO hotspot_vouchers
       (router_id, package_id, batch_id, username, password, mode, profile,
        nama_paket, harga, durasi, status, sync_status, created_at)
     VALUES (?,?,?,?,?,'voucher','hs-5ribu','Paket 5 Ribu',5000,'1d',?,'synced',?)`,
    [router.lastInsertId, paket.lastInsertId, batchId, username, username, status, createdAt],
  );
  // Batch lama (sebelum fitur cetak ulang) + batch lebih baru + voucher
  // tanpa batch yang tidak boleh masuk daftar batch.
  await insertVoucher('HSBATCHLAMA', 'LAMA001', 'aktif', '2026-12-20 08:00:00');
  await insertVoucher('HSBATCHLAMA', 'LAMA002', 'nonaktif', '2026-12-20 08:00:00');
  await insertVoucher('HSBATCHLAMA', 'LAMA003', 'aktif', '2026-12-20 08:00:00');
  await insertVoucher('HSBATCHBARU', 'BARU001', 'aktif', '2026-12-30 09:35:12');
  await insertVoucher('', 'TANPABATCH', 'aktif', '2026-12-30 09:36:00');

  // Muat handler route asli dengan auth/router framework di-stub; query
  // DB tetap query asli ke SQLite dummy di atas.
  let src = fs.readFileSync(path.join(repo, 'src/routes/api/hotspot/data.ts'), 'utf8');
  src = src
    .replace("import { createFileRoute } from '@tanstack/react-router'",
      'const createFileRoute = () => (cfg) => cfg;')
    .replace("import { queryAll, queryOne } from '@/lib/server/db';",
      `import { queryAll, queryOne } from ${JSON.stringify(pathToFileURL(path.join(repo, 'src/lib/server/db.ts')).href)};`)
    .replace("import { fail, hasCapability, json, requireCap } from '@/lib/server/auth';",
      `const fail = (message, status = 400) => Response.json({ success: false, message }, { status });
       const json = (data, status = 200) => Response.json(data, { status });
       const hasCapability = () => true;
       const requireCap = async () => ({ id: 1, role: 'super_admin' });`)
    .replace("import { escapeLike } from '@/lib/server/helpers';",
      "const escapeLike = (s) => String(s).replace(/\\\\/g, '\\\\\\\\').replace(/%/g, '\\\\%').replace(/_/g, '\\\\_');");
  assert.ok(!src.includes("from '@/"), 'semua import alias route harus ter-stub/diarahkan');
  const routePath = path.join(tmp, 'hotspot-data.ts');
  fs.writeFileSync(routePath, src);
  const { Route } = await import(pathToFileURL(routePath).href);
  const get = async (qs) => {
    const res = await Route.server.handlers.GET({ request: new Request('http://belink.test/api/hotspot/data' + qs) });
    return { status: res.status, body: await res.json() };
  };

  const daftar = await get('');
  assert.equal(daftar.status, 200);
  assert.equal(daftar.body.batches.length, 2, 'batch lama + baru muncul, voucher tanpa batch tidak ikut');
  assert.equal(daftar.body.batches[0].batch_id, 'HSBATCHBARU', 'batch terbaru di atas');
  const lama = daftar.body.batches.find((b) => b.batch_id === 'HSBATCHLAMA');
  assert.ok(lama, 'batch lama harus bisa dipilih lagi');
  assert.equal(Number(lama.jumlah), 3);
  assert.equal(Number(lama.aktif), 2);
  assert.equal(lama.nama_paket, 'Paket 5 Ribu');
  assert.equal(lama.created_at, '2026-12-20 08:00:00');
  assert.equal(lama.router_name, 'Router Uji');

  const cari = await get('?batches_only=1&batch_q=' + encodeURIComponent('2026-12-20'));
  assert.deepEqual(cari.body.batches.map((b) => b.batch_id), ['HSBATCHLAMA'], 'cari batch lama berdasarkan tanggal');

  const isi = await get('?batch_id=HSBATCHLAMA');
  assert.equal(isi.status, 200);
  assert.equal(isi.body.batch.jumlah, 3);
  assert.deepEqual(isi.body.vouchers.map((v) => v.username), ['LAMA001', 'LAMA002', 'LAMA003'],
    'seluruh voucher batch lama kembali urut untuk dicetak ulang');

  const hilang = await get('?batch_id=TIDAKADA');
  assert.equal(hilang.status, 404);
  assert.equal(hilang.body.success, false);

  // Kontrak nama batch di UI: paket + tanggal + jumlah.
  const page = fs.readFileSync(path.join(repo, 'src/pages/main/hotspot/page.tsx'), 'utf8');
  assert.ok(page.includes('Cetak Ulang Batch'), 'kartu cetak ulang batch harus ada');
  assert.ok(page.includes('`${jumlah} voucher`'), 'nama batch harus memuat jumlah voucher');
  assert.ok(page.includes('formatTanggal(b.created_at'), 'nama batch harus memuat tanggal generate');

  console.log('test-batch-voucher: OK (batch lama muncul, bisa dicari, isi batch utuh)');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
