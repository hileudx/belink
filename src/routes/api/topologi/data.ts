import { createFileRoute } from '@tanstack/react-router'
import { queryAll } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';

async function GET(req: Request) {
  const u = await requireCap(req, 'topologi.view');
  if (u instanceof Response) return u;
  const rows = await queryAll('SELECT id, nama_odp, koordinat, latitude, longitude FROM odp ORDER BY nama_odp ASC, id DESC');
  return json({ success: true, rows });
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/topologi/data')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
