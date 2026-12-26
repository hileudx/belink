import { createFileRoute } from '@tanstack/react-router'
import { queryAll } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';

async function GET(req: Request) {
  const u = await requireCap(req, 'olt.view');
  if (u instanceof Response) return u;
  const rows = await queryAll('SELECT id, nama_olt, lokasi, url_remote FROM olts ORDER BY nama_olt ASC, id DESC');
  return json({ success: true, rows });
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/olts/data')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
