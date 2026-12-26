import { createFileRoute } from '@tanstack/react-router'
import { queryExec } from '@/lib/server/db';
import { fail, ok, requireCap, serverError } from '@/lib/server/auth';
async function DELETE(req: Request, ctx:{params:Promise<{id:string}>}) {
  const u = await requireCap(req, 'olt.manage'); if (u instanceof Response) return u;
  const { id } = await ctx.params;
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return fail('ID tidak valid.', 400);
  try {
    // Tidak ada tabel yang mereferensikan olts (tidak ada olt_id), jadi
    // cukup cek changes: ID tak ada -> 404, bukan sukses palsu.
    const res = await queryExec('DELETE FROM olts WHERE id=?',[n]);
    if (!res.changes) return fail('OLT tidak ditemukan.', 404);
    return ok('OLT dihapus.');
  } catch (e) {
    return serverError('[olts delete]', e, 'Gagal menghapus OLT.');
  }
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/olts/$id')({
  server: {
    handlers: {
      DELETE: ({ request, params }) => DELETE(request, { params: Promise.resolve(params) }),
    },
  },
})
