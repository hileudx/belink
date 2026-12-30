import { createFileRoute } from '@tanstack/react-router'
import { fail } from '@/lib/server/auth';
import { PanelError, exportTenantDatabaseFromPanel, requirePanel } from '@/lib/server/panel';

// Ekspor database satu tenant dari panel: unduh salinan SQLite
// konsisten (VACUUM INTO) database tenant itu saja, nama file
// belink-<slug>-<stamp>.sqlite. Hanya login panel di domain panel.
// Isi file seluruh data tenant itu (hash password + password router
// terenkripsi): perlakukan seperti backup rahasia.
async function GET(req: Request, slug: string) {
  const user = requirePanel(req);
  if (user instanceof Response) return user;
  try {
    const { body, filename } = await exportTenantDatabaseFromPanel(slug, user.username);
    return new Response(body, {
      headers: {
        'Content-Type': 'application/vnd.sqlite3',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String(body.length),
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    if (e instanceof PanelError) return fail(e.message, e.status);
    console.error('[panel] ekspor database tenant error', e);
    return fail('Ekspor database tenant gagal.', 500);
  }
}

export const Route = createFileRoute('/api/panel/tenants/$slug/database/export')({
  server: {
    handlers: {
      GET: ({ request, params }) => GET(request, params.slug),
    },
  },
})
