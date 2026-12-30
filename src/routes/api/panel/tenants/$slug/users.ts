import { createFileRoute } from '@tanstack/react-router'
import { fail, json, ok } from '@/lib/server/auth';
import {
  PanelError, createTenantUserFromPanel, panelTenantUsers, requirePanel,
} from '@/lib/server/panel';

// Daftar pengguna satu tenant untuk panel pengatur keseluruhan.
// Hash password tidak pernah dikirim.
async function GET(req: Request, slug: string) {
  const user = requirePanel(req);
  if (user instanceof Response) return user;
  try {
    return json({ success: true, ...(await panelTenantUsers(slug)) });
  } catch (e) {
    if (e instanceof PanelError) return fail(e.message, e.status);
    console.error('[panel] daftar pengguna tenant error', e);
    return fail('Terjadi kesalahan server.', 500);
  }
}

// Tambah pengguna ke tenant itu (peran + permission seperti menu
// Pengguna tenant). Pengguna langsung bisa login di domain tenant.
async function POST(req: Request, slug: string) {
  const user = requirePanel(req);
  if (user instanceof Response) return user;
  try {
    const b = await req.json().catch(() => ({}));
    const created = await createTenantUserFromPanel(slug, b);
    return ok(`Pengguna ${created.username} dibuat di tenant ${slug}.`, { user: created });
  } catch (e) {
    if (e instanceof PanelError) return fail(e.message, e.status);
    console.error('[panel] tambah pengguna tenant error', e);
    return fail('Terjadi kesalahan server.', 500);
  }
}

export const Route = createFileRoute('/api/panel/tenants/$slug/users')({
  server: {
    handlers: {
      GET: ({ request, params }) => GET(request, params.slug),
      POST: ({ request, params }) => POST(request, params.slug),
    },
  },
})
