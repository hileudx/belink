import { createFileRoute } from '@tanstack/react-router'
import bcrypt from 'bcryptjs';
import { queryOne } from '@/lib/server/db';
import { checkSameOrigin, fail, ok, setSessionCookie } from '@/lib/server/auth';
import { currentTenant, tenantModeEnabled } from '@/lib/server/tenant';
import { reserveAttempts } from '@/lib/server/rate-limit';

const dummyHash = bcrypt.hashSync('belink-dummy-password-bukan-asli', 10);

// Rate-limit login (in-memory, satu instance): bucket per
// tenant+IP+username dan per tenant+IP saja, backoff progresif.
// Percobaan direservasi sinkron SEBELUM bcrypt.compare (rate-limit.ts)
// agar banjir request paralel tidak bisa melewati cek sebelum ada
// kegagalan tercatat (audit 2026-12-31). Login sukses membersihkan
// bucket IP+username; TIDAK ada bucket per-username global agar
// penyerang dari IP lain tidak bisa mengunci akun pemilik sah.
const WINDOW_MS = 15 * 60 * 1000;

function clientIp(req: Request) {
  // Header proxy hanya dipercaya bila TRUST_PROXY=1 (aplikasi di belakang
  // reverse proxy/tunnel tepercaya yang menimpa header ini). Tanpa itu,
  // x-forwarded-for/x-real-ip dapat dipalsukan penyerang untuk memutar bucket.
  if (process.env.TRUST_PROXY === '1') {
    const xff = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
    if (xff) return xff.slice(0, 64);
    const xr = (req.headers.get('x-real-ip') || '').trim();
    if (xr) return xr.slice(0, 64);
  }
  return 'unknown';
}

async function POST(req: Request) {
  const originError = checkSameOrigin(req);
  if (originError) return originError;
  try {
    const ip = clientIp(req);
    // Login hanya JSON (UI memang JSON): form-encoded lintas situs
    // (CSRF login) ditolak.
    const ct = req.headers.get('content-type') || '';
    if (!ct.includes('application/json')) return fail('Login harus memakai JSON.', 415);
    const b = await req.json().catch(() => ({}));
    let username = String(b.username || '');
    const password = String(b.password || '');
    username = username.trim();
    const tenantKey = tenantModeEnabled() ? (currentTenant()?.slug || 'tanpa-tenant') : 'legacy';
    const pairKey = `${tenantKey}:pair:${ip}|${username.toLowerCase().slice(0, 64)}`;
    // IP tak diketahui (tanpa proxy tepercaya): semua klien berbagi kunci
    // 'unknown', jadi bucket IP murni dilewati agar tidak mengunci semua orang;
    // bucket IP+username tetap membatasi tebakan per akun dari sumber yang sama.
    const ipKey = ip === 'unknown' ? null : `${tenantKey}:ip:${ip}`;
    const reservation = reserveAttempts([
      { key: pairKey, rule: { windowMs: WINDOW_MS, freeFailures: 3, capSec: 120 } },
      ...(ipKey ? [{ key: ipKey, rule: { windowMs: WINDOW_MS, freeFailures: 10, capSec: 300 } }] : []),
    ]);
    if (reservation.waitSec > 0) {
      const res = fail(`Terlalu banyak percobaan login gagal. Coba lagi dalam ${reservation.waitSec} detik.`, 429);
      res.headers.set('Retry-After', String(reservation.waitSec));
      return res;
    }

    const row = await queryOne('SELECT * FROM users WHERE username=?', [username]);
    if (!row) {
      await bcrypt.compare(password, dummyHash);
      reservation.commit(false);
      return fail('Username / password salah.', 401);
    }
    const match = await bcrypt.compare(password, String(row.password || ''));
    // Pengguna dinonaktifkan (dari panel): ditolak seperti password salah,
    // tidak membocorkan status akun ke penebak password.
    if (!match || Number(row.is_active ?? 1) === 0) {
      reservation.commit(false);
      return fail('Username / password salah.', 401);
    }
    reservation.commit(true, true);
    const u = { id: Number(row.id), username: String(row.username), name: String(row.name), role: String(row.role), session_version: Number(row.session_version || 0) };
    const res = ok('Login berhasil.');
    setSessionCookie(res, req, u);
    return res;
  } catch (e: any) {
    console.error('login error', e);
    return fail('Terjadi kesalahan server.', 500);
  }
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/auth/login')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
