import { createFileRoute } from '@tanstack/react-router'
import { fail, ok } from '@/lib/server/auth';
import { PanelError, requirePanel, updateTenantFromPanel } from '@/lib/server/panel';

// Edit tenant dari panel: nama, domain, aktif/nonaktif.
async function PATCH(req: Request, slug: string) {
  const user = requirePanel(req);
  if (user instanceof Response) return user;
  try {
    const b = await req.json().catch(() => ({}));
    const tenant = await updateTenantFromPanel(slug, b);
    return ok(
      tenant.active ? `Tenant ${tenant.slug} diperbarui.` : `Tenant ${tenant.slug} dinonaktifkan. Datanya tetap utuh.`,
      { tenant },
    );
  } catch (e) {
    if (e instanceof PanelError) return fail(e.message, e.status);
    console.error('[panel] edit tenant error', e);
    return fail(String((e as Error)?.message || 'Terjadi kesalahan server.').slice(0, 300), 500);
  }
}

export const Route = createFileRoute('/api/panel/tenants/$slug')({
  server: {
    handlers: {
      PATCH: ({ request, params }) => PATCH(request, params.slug),
    },
  },
})
