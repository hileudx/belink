import { createFileRoute } from '@tanstack/react-router'
import { queryExec, queryOne } from '@/lib/server/db';
import bcrypt from 'bcryptjs';
import { fail, ok, parsePermissions, requireCap } from '@/lib/server/auth';

async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const me = await requireCap(req, 'users.manage');
  if (me instanceof Response) return me;
  const { id } = await ctx.params;
  const targetId = Number(id);
  if (!targetId) return fail('ID tidak valid.', 400);
  if (targetId === (me as any).id) return fail('Tidak bisa menghapus akun sendiri.', 400);
  const body = await req.json().catch(() => ({}));
  const actorRow = await queryOne('SELECT password FROM users WHERE id=?', [(me as any).id]);
  if (!actorRow || !(await bcrypt.compare(String(body?.current_password || ''), String(actorRow.password || '')))) {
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
