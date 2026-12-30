import { createFileRoute } from '@tanstack/react-router'
import { fail, ok } from '@/lib/server/auth';
import { PanelError, requirePanel, updateTenantUserFromPanel } from '@/lib/server/panel';

// Edit pengguna tenant dari panel: nama/username/peran/permission,
// nonaktifkan/aktifkan (active), dan reset password (password terisi).
async function PATCH(req: Request, slug: string, id: string) {
  const user = requirePanel(req);
  if (user instanceof Response) return user;
  try {
    const b = await req.json().catch(() => ({}));
    const updated = await updateTenantUserFromPanel(slug, id, b);
    return ok(
      updated.active
        ? `Pengguna ${updated.username} di tenant ${slug} diperbarui.`
        : `Pengguna ${updated.username} di tenant ${slug} dinonaktifkan.`,
      { user: updated },
    );
  } catch (e) {
    if (e instanceof PanelError) return fail(e.message, e.status);
    console.error('[panel] edit pengguna tenant error', e);
    return fail('Terjadi kesalahan server.', 500);
  }
}

export const Route = createFileRoute('/api/panel/tenants/$slug/users/$id')({
  server: {
    handlers: {
      PATCH: ({ request, params }) => PATCH(request, params.slug, params.id),
    },
  },
})
