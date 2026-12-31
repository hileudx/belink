import { createFileRoute } from '@tanstack/react-router'
import bcrypt from 'bcryptjs';
import { queryExec, queryOne } from '@/lib/server/db';
import { fail, ok, requireCap, setSessionCookie } from '@/lib/server/auth';
import { verifyOwnPassword } from '@/lib/server/password-guard';

const MIN_PASSWORD = 6;

// Rate-limit tebakan password lama: verifyOwnPassword (password-guard.ts)
// mereservasi percobaan sinkron sebelum bcrypt, maks 5 per 15 menit
// per (tenant, pengguna) — request paralel tidak bisa melewatinya.

async function POST(req: Request) {
  const u = await requireCap(req, 'profile.view');
  if (u instanceof Response) return u;
  const userId = Number((u as any).id);
  const b = await req.json().catch(() => ({} as any));
  const oldPw = String(b.old_password || b.current_password || '');
  const newPw = String(b.new_password || b.password || '');
  if (!oldPw || !newPw) return fail('Password lama dan baru wajib diisi.', 400);
  if (newPw.length < MIN_PASSWORD) return fail(`Password baru minimal ${MIN_PASSWORD} karakter.`, 400);
  const v = await verifyOwnPassword(userId, oldPw, 'profile-password');
  if (v.waitSec > 0) {
    const res = fail(`Terlalu banyak percobaan password lama yang salah. Coba lagi dalam ${v.waitSec} detik.`, 429);
    res.headers.set('Retry-After', String(v.waitSec));
    return res;
  }
  if (v.missing) return fail('User tidak ditemukan.', 404);
  if (!v.ok) return fail('Password lama salah.', 400);
  const hash = await bcrypt.hash(newPw, 10);
  await queryExec("UPDATE users SET password=?, session_version=COALESCE(session_version,0)+1 WHERE id=?", [hash, userId]);
  const fresh = await queryOne('SELECT id,username,name,role,session_version FROM users WHERE id=?', [userId]);
  const res = ok('Password berhasil diubah.');
  if (fresh) {
    setSessionCookie(res, req, { id: Number(fresh.id), username: String(fresh.username), name: String(fresh.name), role: String(fresh.role), session_version: Number(fresh.session_version || 0) });
  }
  return res;
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/profile/password')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
