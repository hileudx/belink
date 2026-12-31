import { createFileRoute } from '@tanstack/react-router'
import { queryExec, queryOne } from '@/lib/server/db';
import { fail, ok, parsePermissions, requireCap } from '@/lib/server/auth';
import { verifyOwnPassword } from '@/lib/server/password-guard';

async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireCap(req, 'users.manage');
  if (me instanceof Response) return me;
  const { id } = await ctx.params;
  const targetId = Number(id);
  if (!targetId) return fail('ID tidak valid.', 400);
  if (targetId === (me as any).id) return fail('Tidak bisa menghapus akun sendiri.', 400);
  const body = await req.json().catch(() => ({}));
  const v = await verifyOwnPassword(Number((me as any).id), String(body?.current_password || ''), 'users-manage');
  if (v.waitSec > 0) return fail(`Terlalu banyak percobaan password salah. Coba lagi dalam ${v.waitSec} detik.`, 429);
  if (!v.ok) {
    return fail('Password Anda saat ini tidak sesuai. Menghapus pengguna wajib konfirmasi password Anda.', 400);
  }
  const target = await queryOne('SELECT id, role, permissions FROM users WHERE id=?', [targetId]);
  if (!target) return fail('User tidak ditemukan.', 404);
  if (String(target.role) === 'super_admin' && (me as any).role !== 'super_admin') {
    return fail('Hanya Super Admin yang dapat mengelola akun Super Admin.', 403);
  }
  if ((me as any).role !== 'super_admin') {
    const own = (me as any).permissions || {};
    const exceeding = Object.keys(parsePermissions(String(target.role || ''), String(target.permissions || '')))
      .filter(k => !own[k]);
    if (exceeding.length) {
      return fail(`Akun ini memiliki capability yang tidak Anda miliki (${exceeding.join(', ')}); tidak dapat dihapus.`, 403);
    }
  }
  if (String(target.role) === 'super_admin') {
    const c = await queryOne("SELECT COUNT(*) as c FROM users WHERE role='super_admin'");
    if (Number(c?.c || 0) <= 1) return fail('Super Admin terakhir tidak dapat dihapus.', 400);
  }
  await queryExec('DELETE FROM users WHERE id=?', [targetId]);
  return ok('User dihapus.');
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/users/$id')({
  server: {
    handlers: {
      DELETE: ({ request, params }) => DELETE(request, { params: Promise.resolve(params) }),
    },
  },
})
