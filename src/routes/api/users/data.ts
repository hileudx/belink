import { createFileRoute } from '@tanstack/react-router'
import { queryAll } from '@/lib/server/db';
import { hasCapability, json, requireCap } from '@/lib/server/auth';

async function GET(req: Request) {
  const me = await requireCap(req, 'users.view');
  if (me instanceof Response) return me;
  const canManage = hasCapability(me, 'users.manage');
  // Hash password tidak pernah dipilih. Detail permission hanya untuk
  // pengelola (dipakai form edit); penonton cukup nama/username/role.
  const rows = await queryAll(
    canManage
      ? 'SELECT id, username, name, role, permissions, is_active FROM users ORDER BY name ASC, id ASC'
      : 'SELECT id, username, name, role, is_active FROM users ORDER BY name ASC, id ASC'
  );
  return json({ success: true, rows, meId: me.id, canManage });
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/users/data')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
