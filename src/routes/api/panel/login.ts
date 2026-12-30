import { createFileRoute } from '@tanstack/react-router'
import { checkSameOrigin, fail, ok } from '@/lib/server/auth';
import { isPanelHost } from '@/lib/server/tenant';
import { PanelError, loginPanel, panelEnabled, requestHost, setPanelCookie } from '@/lib/server/panel';

// Login superadmin panel. Akunnya dibuat sekali lewat setup panel,
// bukan dari .env dan bukan user tenant mana pun.
async function POST(req: Request) {
  if (!panelEnabled() || !isPanelHost(requestHost(req))) return fail('Tidak ditemukan.', 404);
  const originError = checkSameOrigin(req);
  if (originError) return originError;
  try {
    const ct = req.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return fail('Login harus memakai JSON.', 415);
    const b = await req.json().catch(() => ({}));
    const admin = await loginPanel(req, String(b.username || ''), String(b.password || ''));
    const res = ok('Login panel berhasil.', { user: { username: admin.username } });
    setPanelCookie(res, req, admin);
    return res;
  } catch (e) {
    if (e instanceof PanelError) {
      const res = fail(e.message, e.status);
      if (e.status === 429) {
        const m = /dalam (\d+) detik/.exec(e.message);
        if (m) res.headers.set('Retry-After', m[1]);
      }
      return res;
    }
    console.error('[panel] login error', e);
    return fail('Terjadi kesalahan server.', 500);
  }
}

export const Route = createFileRoute('/api/panel/login')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
