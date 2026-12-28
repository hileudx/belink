// Uji Baileys mode mock: QR/status/kirim teks+gambar/logout tanpa
// menyentuh WhatsApp sungguhan (BELINK_WA_BAILEYS_MOCK=1).
// Jalankan: node scripts/test-baileys-mock.mjs
process.env.BELINK_WA_BAILEYS_MOCK = '1';
import assert from 'node:assert/strict';

const m = await import('../src/lib/server/baileys.ts');

let status = await m.baileysStatus();
assert.equal(status.connected, false);
assert.equal(m.baileysConnected(), false);
assert.equal((await m.sendBaileysText('628123456789', 'halo')).ok, false, 'belum start harus gagal');

await m.startBaileys();
status = await m.baileysStatus();
assert.equal(status.state, 'qr');
assert.ok(status.qr_image_url.startsWith('data:image/png;base64,'), 'QR harus jadi gambar data URL');
assert.equal(m.baileysConnected(), true, 'mock terhubung untuk uji dispatch');
assert.equal((await m.sendBaileysText('628123456789', 'halo')).ok, true);
assert.equal((await m.sendBaileysImage('628123456789', 'kwitansi', '/tidak/ada.png')).ok, true, 'mock gambar tidak membaca file');

await m.stopBaileys(true);
status = await m.baileysStatus();
assert.equal(status.state, 'disconnected');
assert.equal(status.qr_image_url, '');
console.log('OK: Baileys mock QR/status/kirim/logout.');
