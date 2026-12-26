import { createFileRoute } from '@tanstack/react-router'
import { queryAll } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';

async function GET(req: Request) {
  const u = await requireCap(req, 'customers.register');
  if (u instanceof Response) return u;
  const packages = await queryAll(
    "SELECT id, nama_paket, harga, profile_mikrotik, tipe FROM packages WHERE COALESCE(tipe,'pppoe') <> 'hotspot' ORDER BY nama_paket ASC"
  );
  const routers = await queryAll('SELECT id, lokasi_site, ip_address, status FROM routers ORDER BY lokasi_site ASC, id DESC');
  return json({ success: true, packages, routers });
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/register/data')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
