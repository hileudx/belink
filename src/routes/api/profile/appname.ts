import { createFileRoute } from '@tanstack/react-router'
import { fail, requireUser } from '@/lib/server/auth';

async function POST(req: Request) {
  const u = await requireUser(req);
  if (u instanceof Response) return u;
  return fail('Nama aplikasi dan logo bersifat tetap.', 403);
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/profile/appname')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
