import { createFileRoute } from '@tanstack/react-router'
import bcrypt from 'bcryptjs';
import { queryExec, queryOne } from '@/lib/server/db';
import { fail, ok, requireCap, setSessionCookie } from '@/lib/server/auth';
import { currentScope, scopeKey } from '@/lib/server/tenant';

const MIN_PASSWORD = 6;

// Rate-limit tebakan password lama per pengguna (in-memory, satu instance):
// maks 5 kegagalan per 15 menit, lalu jeda sampai kegagalan tertua keluar
// jendela. Sukses membersihkan bucket. Map dibatasi ukurannya.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;
const MAX_BUCKETS = 10000;
// Kunci per (tenant, user): user id 1 ada di database kedua tenant,
// kegagalan di satu tenant tidak boleh mengunci tenant lain.
const failuresByUser = new Map<string, number[]>();
const bucketKey = (userId: number) => `${scopeKey(currentScope())}:${userId}`;

function recentFailures(userId: number): number[] {
  const key = bucketKey(userId);
  const cut = Date.now() - WINDOW_MS;
  const arr = (failuresByUser.get(key) || []).filter(x => x > cut);
  if (arr.length) failuresByUser.set(key, arr); else failuresByUser.delete(key);
  return arr;
}
function recordFailure(userId: number) {
  const key = bucketKey(userId);
  if (!failuresByUser.has(key) && failuresByUser.size >= MAX_BUCKETS) {
    const cut = Date.now() - WINDOW_MS;
    for (const [k, arr] of [...failuresByUser]) {
      const live = arr.filter(x => x > cut);
      if (live.length) failuresByUser.set(k, live); else failuresByUser.delete(k);
    }
    while (failuresByUser.size >= MAX_BUCKETS) {
      const oldest = failuresByUser.keys().next().value;
      if (oldest === undefined) break;
      failuresByUser.delete(oldest);
    }
  }
  failuresByUser.set(key, [...recentFailures(userId), Date.now()]);
}

async function POST(req: Request) {
  const u = await requireCap(req, 'profile.view');
  if (u instanceof Response) return u;
  const userId = Number((u as any).id);
  const recent = recentFailures(userId);
  if (recent.length >= MAX_FAILURES) {
    const wait = Math.max(1, Math.ceil((recent[0] + WINDOW_MS - Date.now()) / 1000));
    const res = fail(`Terlalu banyak percobaan password lama yang salah. Coba lagi dalam ${wait} detik.`, 429);
    res.headers.set('Retry-After', String(wait));
    return res;
  }
  const b = await req.json().catch(() => ({} as any));
  const oldPw = String(b.old_password || b.current_password || '');
  const newPw = String(b.new_password || b.password || '');
  if (!oldPw || !newPw) return fail('Password lama dan baru wajib diisi.', 400);
  if (newPw.length < MIN_PASSWORD) return fail(`Password baru minimal ${MIN_PASSWORD} karakter.`, 400);
  const row = await queryOne('SELECT password, session_version FROM users WHERE id=?', [userId]);
  if (!row) return fail('User tidak ditemukan.', 404);
  const match = await bcrypt.compare(oldPw, String(row.password || ''));
  if (!match) {
    recordFailure(userId);
    return fail('Password lama salah.', 400);
  }
  failuresByUser.delete(bucketKey(userId));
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
