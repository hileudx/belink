import { createFileRoute } from '@tanstack/react-router'
import { checkSameOrigin, fail, ok } from '@/lib/server/auth';
import { isPanelHost } from '@/lib/server/tenant';
import { PanelError, panelAdmin, panelEnabled, requestHost, setPanelCookie, setupPanelAdmin } from '@/lib/server/panel';

// Setup sekali akun superadmin panel, dibuat dari halaman panel itu
// sendiri saat pertama dibuka. Tidak ada akun panel di .env. Setelah
// panel.json ada, endpoint ini terkunci (409) selamanya.
async function POST(req: Request) {
  if (!panelEnabled() || !isPanelHost(requestHost(req))) return fail('Tidak ditemukan.', 404);
  const originError = checkSameOrigin(req);
  if (originError) return originError;
  try {
    const ct = req.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return fail('Setup harus memakai JSON.', 415);
    const b = await req.json().catch(() => ({}));
    if (String(b.password || '') !== String(b.confirmPassword || '')) {
      return fail('Konfirmasi password tidak sama.', 400);
    }
    const { username } = await setupPanelAdmin(String(b.username || ''), String(b.password || ''));
    const res = ok('Akun superadmin panel dibuat. Setup panel sekarang terkunci.', { user: { username } });
    setPanelCookie(res, req, panelAdmin()!);
    return res;
  } catch (e) {
    if (e instanceof PanelError) return fail(e.message, e.status);
    console.error('[panel] setup error', e);
    return fail('Terjadi kesalahan server.', 500);
  }
}

export const Route = createFileRoute('/api/panel/setup')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
