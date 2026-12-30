import { createFileRoute } from '@tanstack/react-router'
import { fail, json, ok } from '@/lib/server/auth';
import { PanelError, createTenantFromPanel, panelTenantsData, requirePanel } from '@/lib/server/panel';

// Daftar tenant + ringkasan datanya untuk panel pengatur keseluruhan.
async function GET(req: Request) {
  const user = requirePanel(req);
  if (user instanceof Response) return user;
  try {
    return json({ success: true, ...(await panelTenantsData()) });
  } catch (e) {
    console.error('[panel] daftar tenant error', e);
    return fail('Terjadi kesalahan server.', 500);
  }
}

// Tambah tenant baru dari panel (folder data, secret, database, dan
// super_admin tenant pertama dibuatkan).
async function POST(req: Request) {
  const user = requirePanel(req);
  if (user instanceof Response) return user;
  try {
    const b = await req.json().catch(() => ({}));
    const tenant = await createTenantFromPanel(b);
    return ok(`Tenant ${tenant.slug} dibuat. Arahkan domainnya ke server ini, lalu login di domain tenant itu.`, { tenant });
  } catch (e) {
    if (e instanceof PanelError) return fail(e.message, e.status);
    console.error('[panel] tambah tenant error', e);
    return fail(String((e as Error)?.message || 'Terjadi kesalahan server.').slice(0, 300), 500);
  }
}

export const Route = createFileRoute('/api/panel/tenants')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
      POST: ({ request }) => POST(request),
    },
  },
})
