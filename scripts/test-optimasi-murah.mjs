// Uji paket optimasi murah (audit optimasi 2026-12-30):
// 1. kompresi aset publik aktif di konfigurasi Nitro,
// 2. sinkron koneksi hanya menulis pelanggan yang berubah
//    (transisi online/offline, IP berubah), last_seen segar tidak
//    ditulis ulang, last_seen basi (>10 menit) disegarkan massal,
// 3. index urutan Tagihan + parsial belum lunas dibuat saat init DB.
// RouterOS ditiru mock TCP lokal; DB dummy SQLite sementara.
// Jalankan: node scripts/test-optimasi-murah.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

// cron.ts memakai impor relatif tanpa ekstensi (gaya bundler).
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\\.(ts|js|mjs|json)$/.test(specifier)) {
      try { return await next(specifier + '.ts', context); } catch {}
    }
    return next(specifier, context);
  }
`));

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-optimasi-'));
process.env.BELINK_FORCE_SQLITE = '1';
process.env.BELINK_DATA_DIR = tmp;
delete process.env.BELINK_TENANTS_FILE;
delete process.env.BELINK_PANEL_DOMAIN;
delete process.env.TURSO_DATABASE_URL;
delete process.env.DATABASE_URL;
delete process.env.SUPABASE_DB_URL;

// 1. Kompresi aset publik.
const viteConfig = fs.readFileSync(path.join(repo, 'vite.config.ts'), 'utf8');
assert.ok(viteConfig.includes('compressPublicAssets: true'), 'compressPublicAssets harus aktif');

// Mock RouterOS: login + /ppp/active/print dengan sesi tetap.
const sessions = [
  ['tetap', '10.0.0.2'],
  ['ipberubah', '10.0.0.99'],
  ['baruonline', '10.0.0.4'],
  ['basi', '10.0.0.5'],
  ['asing', '10.0.0.6'],
];
function encodeWord(w) {
  const buf = Buffer.from(w, 'utf8');
  return Buffer.concat([Buffer.from([buf.length]), buf]);
}
const encodeSentence = (words) => Buffer.concat([...words.map(encodeWord), encodeWord('')]);
const server = net.createServer((socket) => {
  let buf = Buffer.alloc(0);
  let words = [];
  socket.on('data', (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (!buf.length) break;
      const len = buf[0];
      if (buf.length < 1 + len) break;
      const word = buf.subarray(1, 1 + len).toString('utf8');
      buf = buf.subarray(1 + len);
      if (word !== '') { words.push(word); continue; }
      const cmd = words[0];
      const tag = words.find((w) => w.startsWith('.tag='));
      const tagWord = tag ? [tag] : [];
      words = [];
      if (cmd === '/ppp/active/print') {
        socket.write(Buffer.concat([
          ...sessions.map(([name, address], i) =>
            encodeSentence(['!re', `=.id=*${i + 1}`, `=name=${name}`, `=address=${address}`, ...tagWord])),
          encodeSentence(['!done', ...tagWord]),
        ]));
      } else {
        socket.write(encodeSentence(['!done', ...tagWord]));
      }
    }
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const fmt = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
});
const jakarta = (offsetMs) => fmt.format(new Date(Date.now() + offsetMs)).replace('T', ' ');

try {
  const db = await import(pathToFileURL(path.join(repo, 'src/lib/server/db.ts')).href);
  const cron = await import(pathToFileURL(path.join(repo, 'src/lib/server/cron.ts')).href);
  await db.ensureDb();

  // 3. Index tagihan ada sesudah init.
  const idx = await db.queryAll(
    "SELECT name FROM sqlite_master WHERE type='index' AND name IN ('idx_invoices_batas_bayar','idx_invoices_belum_lunas')");
  assert.equal(idx.length, 2, 'kedua index tagihan harus dibuat saat init');

  const segar = jakarta(-5 * 60_000);
  const basi = jakarta(-30 * 60_000);
  await db.queryExec(
    "INSERT INTO routers (id,lokasi_site,ip_address,api_username,api_password,api_port,status,last_check) VALUES (1,'tes','127.0.0.1','admin','',?,'online',?)",
    [port, segar]);
  const seed = [
    // username, status_koneksi, ip, last_seen
    ['tetap', 'online', '10.0.0.2', segar],
    ['ipberubah', 'online', '10.0.0.3', segar],
    ['baruonline', 'offline', '', basi],
    ['putus', 'online', '10.0.0.7', segar],
    ['basi', 'online', '10.0.0.5', basi],
  ];
  for (const [username, koneksi, ip, lastSeen] of seed) {
    await db.queryExec(
      'INSERT INTO customers (nama_pelanggan,pppoe_username,router_id,status,status_koneksi,ip,last_seen) VALUES (?,?,1,?,?,?,?)',
      [username, username, 'aktif', koneksi, ip, lastSeen]);
  }

  // 2. Sinkron pertama: 3 berubah (ip, baru online, putus).
  const out1 = await cron.runCronJob('sync_koneksi');
  assert.equal(out1.updated, 3, `run pertama harus memperbarui 3 pelanggan, dapat ${out1.updated}: ${out1.message}`);

  const rows = {};
  for (const r of await db.queryAll('SELECT pppoe_username,status_koneksi,ip,last_seen FROM customers')) {
    rows[r.pppoe_username] = r;
  }
  assert.equal(rows.tetap.last_seen, segar, 'pelanggan tidak berubah tidak boleh ditulis ulang');
  assert.equal(rows.ipberubah.ip, '10.0.0.99', 'IP berubah harus diperbarui');
  assert.ok(rows.ipberubah.last_seen > segar, 'IP berubah menyegarkan last_seen');
  assert.equal(rows.baruonline.status_koneksi, 'online', 'transisi online harus tercatat');
  assert.equal(rows.putus.status_koneksi, 'offline', 'transisi offline harus tercatat');
  assert.equal(rows.putus.last_seen, segar, 'last_seen pelanggan putus tetap waktu terakhir terlihat');
  assert.ok(rows.basi.last_seen > basi, 'last_seen basi harus disegarkan massal');

  // Run kedua tanpa perubahan: nol pelanggan diperbarui.
  const out2 = await cron.runCronJob('sync_koneksi');
  assert.equal(out2.updated, 0, `run tanpa perubahan harus 0 update, dapat ${out2.updated}: ${out2.message}`);

  console.log('test-optimasi-murah: OK (kompresi aset, sinkron hanya-yang-berubah, index tagihan)');
} finally {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
}
