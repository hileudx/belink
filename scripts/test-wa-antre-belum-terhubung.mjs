// WhatsApp sepenuhnya Baileys: saat belum terhubung, proses antrean
// tidak mengklaim baris apa pun — antrean tetap pending, attempts tidak
// naik, dan terkirim setelah QR di-scan. Diuji dengan mock offline,
// tanpa menyentuh WhatsApp sungguhan.
// Jalankan: node scripts/test-wa-antre-belum-terhubung.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'belink-wa-antre-'));
process.env.BELINK_FORCE_SQLITE = '1';
process.env.BELINK_DATA_DIR = tmp;
process.env.BELINK_WA_BAILEYS_MOCK = 'offline';
delete process.env.TURSO_DATABASE_URL;
delete process.env.DATABASE_URL;
delete process.env.SUPABASE_DB_URL;

// wa.ts memakai impor relatif tanpa ekstensi (gaya bundler); daftarkan
// hook resolusi kecil agar Node bisa memuatnya langsung untuk tes ini.
import { register } from 'node:module';
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && !/\\.(ts|js|mjs|json)$/.test(specifier)) {
      try { return await next(specifier + '.ts', context); } catch {}
    }
    return next(specifier, context);
  }
`));
const db = await import('../src/lib/server/db.ts');
const wa = await import('../src/lib/server/wa.ts');

await db.saveSetting('wa_enabled', '1');
await db.saveSetting('wa_jam_mulai', '00:00');
await db.saveSetting('wa_jam_selesai', '23:59');
await db.queryExec(
  "INSERT INTO wa_queue (customer_id, tipe, target, pesan, status, attempts, scheduled_at, created_at) VALUES (NULL,'manual','628123456789','Halo','pending',0,datetime('now','-1 minute'),datetime('now'))",
);

const hasil = await wa.processWaQueue(true);
assert.equal(hasil.skipped, true, 'belum terhubung harus skip, bukan gagal');
assert.equal(hasil.processed, 0);
assert.match(hasil.message, /belum terhubung/);

const row = await db.queryOne('SELECT status, attempts FROM wa_queue LIMIT 1');
assert.equal(row.status, 'pending', 'antrean tetap pending');
assert.equal(Number(row.attempts), 0, 'attempts tidak naik saat menunggu koneksi');

const langsung = await wa.sendWa(0, 'tes', '08123456789', 'tes');
assert.equal(langsung.ok, false);
assert.match(langsung.message, /belum terhubung/);

console.log('OK: antrean WA menunggu saat WhatsApp belum terhubung.');
fs.rmSync(tmp, { recursive: true, force: true });
