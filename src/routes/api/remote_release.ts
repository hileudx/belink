import { createFileRoute } from '@tanstack/react-router'
import { json, requireCap } from '@/lib/server/auth';
import { releaseRemote } from '@/lib/server/remote';
async function POST(req: Request) {
  const me=await requireCap(req,'remote.customer'); if(me instanceof Response)return me;
  const b=await req.json().catch(()=>({} as any));
  return json(await releaseRemote(Number(b.router_id||0),me));
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/remote_release')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
