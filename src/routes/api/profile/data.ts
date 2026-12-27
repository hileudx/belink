import { createFileRoute } from '@tanstack/react-router'
import { json, requireCap } from '@/lib/server/auth';

async function GET(req: Request) {
  const u = await requireCap(req, 'profile.view');
  if (u instanceof Response) return u;
  return json({ success: true, user: { id: u.id, username: u.username, name: u.name, role: u.role } });
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/profile/data')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
