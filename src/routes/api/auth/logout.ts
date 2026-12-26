import { createFileRoute } from '@tanstack/react-router'
import { queryExec } from '@/lib/server/db';
import { checkSameOrigin, clearSessionCookie, fail, getSessionFromRequest, ok } from '@/lib/server/auth';

async function doLogout(req: Request) {
  try {
    const u = getSessionFromRequest(req);
    if (u) {
      try {
        await queryExec('UPDATE users SET session_version=COALESCE(session_version,0)+1 WHERE id=? AND COALESCE(session_version,0)=?', [u.id, u.session_version || 0]);
      } catch (e) {
        console.error('[auth] gagal mencabut sesi logout', e);
        return fail('Gagal logout. Silakan coba lagi.', 500);
      }
    }
    const res = ok('Logout berhasil.');
    clearSessionCookie(res);
    return res;
  } catch (e) {
    console.error('logout error', e);
    return fail('Terjadi kesalahan server.', 500);
  }
}

// Logout hanya POST (UI sudah POST): GET logout bisa dipicu lintas
// situs lewat <img> dan mencabut sesi korban.
async function POST(req: Request) {
  const originError = checkSameOrigin(req);
  if (originError) return originError;
  return doLogout(req);
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/auth/logout')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
