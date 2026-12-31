import { createFileRoute } from '@tanstack/react-router'
import fs from 'node:fs/promises';
import path from 'node:path';
import { queryOne, txRun } from '@/lib/server/db';
import { fail, ok, requireCap } from '@/lib/server/auth';
import { applyPppoeRemove, completeSyncJob, enqueueSyncJobTx } from '@/lib/server/sync';
import { currentUploadsDir } from '@/lib/server/tenant';

async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireCap(req, 'customers.delete');
  if (me instanceof Response) return me;
  const { id } = await ctx.params;
  const n = Number(id);
  if (!n) return fail('ID tidak valid.', 400);
  try {
    const customer = await queryOne('SELECT foto_rumah, router_id, pppoe_username FROM customers WHERE id=?',[n]);
    if (!customer) return fail('Pelanggan tidak ditemukan.', 404);
    // Snapshot secret tercatat sebelum baris dihapus (T5): penghapusan
    // pelanggan harus menghapus/menonaktifkan secret-nya di MikroTik,
    // bukan meninggalkan kredensial aktif.
    const routerId = Number(customer.router_id || 0);
    const username = String(customer.pppoe_username || '').trim();
    // Outbox transaksional: hapus baris + batalkan WA + job hapus secret
    // satu transaksi. Crash sesudah commit = secret yatim tetap tercatat
    // sebagai job pending, bukan kredensial aktif tanpa jejak.
    const job = await txRun(async (tx) => {
      await tx.exec('DELETE FROM customers WHERE id=?', [n]);
      await tx.exec(
        "UPDATE wa_queue SET status='cancelled', respon='Dibatalkan: pelanggan dihapus.' WHERE status='pending' AND customer_id=?",
        [n],
      ).catch(() => {});
      return routerId && username
        ? enqueueSyncJobTx(tx, 'pppoe_remove', { router_id: routerId, username }, {
            routerId, dedupKey: `pppoe_remove:${routerId}:${username}`,
          })
        : null;
    });
    let microMsg = '';
    if (routerId && username) {
      const removed = await applyPppoeRemove(routerId, username);
      microMsg = ' ' + removed.message;
      if (removed.ok) await completeSyncJob(job);
      else microMsg += ' Penghapusan secret dijadwalkan ulang otomatis; lihat menu Cron.';
    }
    const photo = String(customer?.foto_rumah || '');
    if (photo.startsWith('/assets/img/')) {
      const name = path.basename(photo.split('?')[0]);
      if (name.startsWith('customer-')) {
        // Hanya file di folder uploads tenant aktif yang dihapus.
        const uploads = currentUploadsDir();
        await fs.unlink(path.join(uploads,name)).catch(()=>{});
      }
    }
    return ok('Pelanggan berhasil dihapus.' + microMsg);
  } catch (e) {
    console.error('delete customer error', e);
    return fail('Gagal menghapus pelanggan.', 500);
  }
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/customers/$id')({
  server: {
    handlers: {
      DELETE: ({ request, params }) => DELETE(request, { params: Promise.resolve(params) }),
    },
  },
})
