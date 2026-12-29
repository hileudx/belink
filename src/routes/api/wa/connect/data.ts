import { createFileRoute } from '@tanstack/react-router'
import { json, requireCap } from '@/lib/server/auth';
import { waStatus } from '@/lib/server/wa';

async function GET(req: Request) {
  const u = await requireCap(req, 'wa.connect');
  if (u instanceof Response) return u;
  const status = await waStatus();
  return json({
    success: true,
    initial: { ok: status.ok, connected: status.connected, message: status.message, qr_image_url: status.qr_image_url || '', phone: status.phone || '' },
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
