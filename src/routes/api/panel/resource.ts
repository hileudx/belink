import { createFileRoute } from '@tanstack/react-router'
import { fail, json } from '@/lib/server/auth';
import { requirePanel } from '@/lib/server/panel';
import { serverResource } from '@/lib/server/server-resource';

// Resource server (CPU, RAM, penyimpanan) untuk panel pengatur
// keseluruhan. Gerbang sama seperti API panel lain: hanya domain
// panel + sesi panel; tenant tidak bisa membacanya.
async function GET(req: Request) {
  const user = requirePanel(req);
  if (user instanceof Response) return user;
  try {
    return json({ success: true, resource: await serverResource() });
  } catch (e) {
    console.error('[panel] resource server error', e);
    return fail('Terjadi kesalahan server.', 500);
  }
}

export const Route = createFileRoute('/api/panel/resource')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
