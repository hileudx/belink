import { createFileRoute } from '@tanstack/react-router'
import { json, requireCap } from '@/lib/server/auth';
import { remoteStatus } from '@/lib/server/remote';
// Status sesi remote satu router untuk halaman tunggu: bebas / milik
// sendiri / dipakai user lain (nama user + sisa waktu saja, tanpa
// data pelanggan yang sedang diremote).
async function GET(req: Request) {
  const me = await requireCap(req, 'remote.customer'); if (me instanceof Response) return me;
  const routerId = Number(new URL(req.url).searchParams.get('router_id') || 0);
  if (!routerId) return json({ success: false, message: 'Router tidak valid.' });
  return json(remoteStatus(routerId, me));
}

export const Route = createFileRoute('/api/remote_status')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
