import { createFileRoute } from '@tanstack/react-router'
import { ok } from '@/lib/server/auth';
import { clearPanelCookie, requirePanel, revokePanelSessions } from '@/lib/server/panel';

async function POST(req: Request) {
  const user = requirePanel(req);
  if (user instanceof Response) return user;
  // Cabut token yang beredar (sessionVersion naik), bukan hanya
  // menghapus cookie di browser ini.
  revokePanelSessions();
  const res = ok('Logout panel berhasil.');
  clearPanelCookie(res);
  return res;
}

export const Route = createFileRoute('/api/panel/logout')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
