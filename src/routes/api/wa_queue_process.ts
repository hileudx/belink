import { createFileRoute } from '@tanstack/react-router'
import { json, requireCap } from '@/lib/server/auth';
import { processWaQueue } from '@/lib/server/wa';
async function POST(req: Request) {
  const u = await requireCap(req,'wa.queue'); if (u instanceof Response) return u;
  const b = await req.json().catch(()=>({} as any));
  return json(await processWaQueue(b.force === true || b.force === 1 || b.force === '1'));
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/wa_queue_process')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
