import { createFileRoute } from '@tanstack/react-router'
import { fail, json } from '@/lib/server/auth';
import { isPanelHost } from '@/lib/server/tenant';
import { panelEnabled, panelSessionUser, panelSetupDone, requestHost } from '@/lib/server/panel';

// Status panel untuk halaman /panel: sudah di-setup atau belum, dan
// sesi panel yang sedang login. Hanya hidup di domain panel.
async function GET(req: Request) {
  if (!panelEnabled() || !isPanelHost(requestHost(req))) return fail('Tidak ditemukan.', 404);
  try {
    const user = panelSessionUser(req);
    return json({ success: true, setupDone: panelSetupDone(), user });
  } catch (e) {
    console.error('[panel] me error', e);
    return fail('Terjadi kesalahan server.', 500);
  }
}

export const Route = createFileRoute('/api/panel/me')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
