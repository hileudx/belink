// Uji bug pencarian angka: ketik "202" di pencarian Pelanggan dulu
// berubah jadi "\"202\"6" karena serialisasi search param bawaan
// TanStack Router menebak tipe JSON (q=%22202%22) sedangkan halaman
// membaca URL mentah. Semua search param Belink string, jadi
// parse/stringify harus polos ala URLSearchParams untuk semua halaman
// berpencarian (Pelanggan, Tagihan, Log WA, Voucher Hotspot, header).
// Jalankan: node scripts/test-pencarian-angka.mjs
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const {
  parseSearchParams,
  stringifySearchParams,
  validateCustomersSearch,
  validateInvoicesSearch,
  validateWaSearch,
  validateHotspotSearch,
  validateUnmanagedSearch,
} = await import(pathToFileURL(path.join(repo, 'src/lib/client/search.ts')).href);

// Nilai pencarian yang dulu rusak: angka murni, nol di depan (no. WA),
// desimal, negatif, dan kata yang mirip literal JSON.
for (const q of ['2026', '081234567890', '1.5', '-5', 'true', 'false', 'null', '2026-12', 'budi 2026']) {
  const url = stringifySearchParams({ q });
  assert.ok(!url.includes('%22'), `q=${q} tidak boleh berkutip di URL: ${url}`);
  assert.equal(new URLSearchParams(url).get('q'), q, `URL mentah q=${q}`);
  assert.equal(parseSearchParams(url).q, q, `roundtrip q=${q}`);
}

// Param lain tetap normal: page angka dari validateSearch, undefined
// dibuang, filter teks utuh.
assert.equal(
  stringifySearchParams({ status: 'aktif', q: '2026', page: 2, sort: undefined, dir: null }),
  '?status=aktif&q=2026&page=2',
);
assert.equal(stringifySearchParams({}), '');
assert.deepEqual(parseSearchParams('?status=aktif&q=2026&page=2'), {
  status: 'aktif', q: '2026', page: '2',
});

// URL lama yang sudah terlanjur berkutip sembuh saat dibaca, termasuk
// bentuk screenshot q="202"6 (ketikan dilanjutkan setelah rusak).
assert.equal(parseSearchParams('?q=%222026%22').q, '2026');
assert.equal(parseSearchParams('?q=%22202%226').q, '2026');
assert.equal(parseSearchParams('?page=%222%22').page, '2');
assert.equal(parseSearchParams('?id=%22123%22').id, '123');
// Kutip yang memang diketik pengguna mengelilingi kata tidak diubah.
assert.equal(parseSearchParams('?q=%22budi%22').q, '"budi"');

// validateSearch semua halaman berpencarian mempertahankan q angka
// sebagai string dan page sebagai angka.
assert.equal(validateCustomersSearch({ q: '2026', page: '2' }).q, '2026');
assert.equal(validateCustomersSearch({ q: '2026', page: '2' }).page, 2);
assert.equal(validateInvoicesSearch({ q: '0812', periode: '2026-12' }).q, '0812');
assert.equal(validateInvoicesSearch({ q: '0812', periode: '2026-12' }).periode, '2026-12');
assert.equal(validateWaSearch({ tab: 'log', q: '2026' }).q, '2026');
assert.equal(validateHotspotSearch({ q: '2026', router_id: '3' }).q, '2026');
assert.equal(validateHotspotSearch({ q: '2026', router_id: '3' }).router_id, '3');
assert.equal(validateUnmanagedSearch({ page: '3' }).page, 3);

console.log('test-pencarian-angka: OK');
