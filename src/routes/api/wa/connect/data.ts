import { createFileRoute } from '@tanstack/react-router'
import { getSetting } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';
import { gowaStatus } from '@/lib/server/wa';

async function GET(req: Request) {
  const u = await requireCap(req, 'wa.connect');
  if (u instanceof Response) return u;
  const status = await gowaStatus();
  return json({
    success: true,
    mode: 'gowa',
    initial: {
      base: await getSetting('wa_api_url', ''),
      device: await getSetting('wa_device_id', ''),
      // Hanya ringkasan status; payload mentah gateway tidak diteruskan.
      gateway: { ok: status.ok, connected: status.connected, message: status.message },
    },
  });
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/wa/connect/data')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
