import { createFileRoute } from '@tanstack/react-router'
import { queryExec, queryOne, txRun } from '@/lib/server/db';
import { enqueueSyncJobTx } from '@/lib/server/sync';
import { fail, ok, requireCap } from '@/lib/server/auth';
import { isValidDurasi, parseDurasiMs } from '@/lib/server/hotspot';
import { isRupiahInteger } from '@/lib/server/validate';

async function POST(req: Request) {
  const u = await requireCap(req, 'packages.manage');
  if (u instanceof Response) return u;
  const b = await req.json().catch(() => ({} as any));
  const id = Number(b.id || 0);
  const nama = String(b.nama_paket || b.name || '').trim();
  const harga = Number(b.harga ?? b.price ?? 0);
  const profile = String(b.profile_mikrotik || b.mikrotik_profile || 'default').trim() || 'default';
  const tipe = String(b.tipe || b.type || 'pppoe').toLowerCase() === 'hotspot' ? 'hotspot' : 'pppoe';
  const durasi = tipe === 'hotspot' ? String(b.durasi || '').trim().toLowerCase() : '';
  if (!nama) return fail('Nama paket wajib diisi.', 400);
  // Rupiah integer >= 0 di jalur tulis (kolom REAL lama tidak dimigrasi
  // berisiko; pecahan sen tidak dipakai billing ini).
  if (!isRupiahInteger(harga)) return fail('Harga tidak valid (harus rupiah integer >= 0).', 400);
  if (!isValidDurasi(durasi)) return fail('Durasi hotspot tidak valid. Contoh format MikroTik: 12h, 1d, 30d.', 400);
  // Durasi paket hotspot wajib > 0 (audit 2026-12-31): kosong/0 berarti
  // voucher tidak pernah kedaluwarsa, tanpa peringatan apa pun.
  if (tipe === 'hotspot' && parseDurasiMs(durasi) <= 0) {
    return fail('Durasi paket hotspot wajib diisi dan lebih dari 0. Contoh: 12h, 1d, 30d.', 400);
  }
  try {
    if (id) {
      const old = await queryOne('SELECT * FROM packages WHERE id=?', [id]);
      if (!old) return fail('Paket tidak ditemukan.', 404);
      // Ganti tipe paket yang sedang dipakai ditolak: pelanggan
      // tertagih paket hotspot / voucher paket PPPoE jadi kacau.
      if (String(old.tipe || 'pppoe') !== tipe) {
        const cust = await queryOne('SELECT COUNT(*) AS c FROM customers WHERE package_id=?', [id]);
        const vouch = await queryOne('SELECT COUNT(*) AS c FROM hotspot_vouchers WHERE package_id=?', [id]).catch(() => ({ c: 0 }));
        if (Number(cust?.c || 0) > 0 || Number((vouch as any)?.c || 0) > 0) {
          return fail('Tipe paket tidak dapat diubah selagi paket dipakai pelanggan/voucher. Buat paket baru untuk tipe lain.', 409);
        }
      }
      const profileChanged = String(old.profile_mikrotik || 'default') !== profile;
      // Update paket + job sinkronisasi profile dalam satu transaksi
      // (audit 2026-12-31): edit profile sebelumnya tidak menyentuh
      // secret existing sama sekali.
      const queued = await txRun(async (tx) => {
        await tx.exec('UPDATE packages SET nama_paket=?, harga=?, profile_mikrotik=?, tipe=?, durasi=? WHERE id=?', [nama, harga, profile, tipe, durasi, id]);
        let n = 0;
        if (profileChanged && tipe === 'pppoe') {
          const customers = await tx.queryAll(
            "SELECT id, router_id FROM customers WHERE package_id=? AND router_id IS NOT NULL AND pppoe_username IS NOT NULL AND pppoe_username<>''", [id]);
          for (const c of customers) {
            await enqueueSyncJobTx(tx, 'pppoe_ensure', { customer_id: Number(c.id) }, {
              customerId: Number(c.id), routerId: Number(c.router_id),
              dedupKey: `pppoe_ensure:${c.id}`,
            });
            n++;
          }
        }
        if (profileChanged && tipe === 'hotspot') {
          await tx.exec('UPDATE hotspot_vouchers SET profile=? WHERE package_id=?', [profile, id]);
          const vouchers = await tx.queryAll(
            "SELECT id, router_id FROM hotspot_vouchers WHERE package_id=? AND router_id IS NOT NULL AND sync_status<>'pending_delete'", [id]);
          for (const v of vouchers) {
            await enqueueSyncJobTx(tx, 'hotspot_create', { voucher_id: Number(v.id) }, {
              routerId: Number(v.router_id), dedupKey: `hotspot_create:${v.id}`,
            });
            n++;
          }
        }
        return n;
      });
      return ok(queued
        ? `Paket diperbarui. Profile baru dijadwalkan diterapkan ke ${queued} ${tipe === 'hotspot' ? 'voucher' : 'pelanggan'} oleh sinkronisasi MikroTik.`
        : 'Paket diperbarui.');
    }
    await queryExec('INSERT INTO packages (nama_paket, harga, profile_mikrotik, tipe, durasi) VALUES (?,?,?,?,?)', [nama, harga, profile, tipe, durasi]);
    return ok('Paket ditambahkan.');
  } catch (e) {
    console.error('packages POST', e);
    return fail('Gagal menyimpan paket.', 500);
  }
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/packages')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
