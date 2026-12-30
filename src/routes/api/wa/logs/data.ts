import { createFileRoute } from '@tanstack/react-router'
import { queryAll, queryOne } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';
import { escapeLike } from '@/lib/server/helpers';

// Log WA dengan cari nama/nomor, filter status & tipe, pagination
// server-side (25/halaman). Capability sama dengan halaman: wa.logs.
const STATUSES = ['terkirim', 'gagal'];
const TYPES = ['aktivasi', 'tagihan', 'kwitansi', 'tes', 'manual'];

async function GET(req: Request) {
  const u = await requireCap(req, 'wa.logs');
  if (u instanceof Response) return u;
  const sp = new URL(req.url).searchParams;
  const q = (sp.get('q') || '').trim();
  const status = sp.get('status') || '';
  const tipe = sp.get('tipe') || '';

  const where: string[] = [];
  const params: any[] = [];
  if (q) {
    const like = '%' + escapeLike(q) + '%';
    where.push("(c.nama_pelanggan ILIKE ? ESCAPE '\\' OR l.target ILIKE ? ESCAPE '\\')");
    params.push(like, like);
  }
  if (STATUSES.includes(status)) { where.push('l.status = ?'); params.push(status); }
  if (TYPES.includes(tipe)) { where.push('l.tipe = ?'); params.push(tipe); }
  const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';
  const fromSql = ' FROM wa_logs l LEFT JOIN customers c ON c.id=l.customer_id';

  const perPage = 25;
  let page = Math.max(1, Math.trunc(Number(sp.get('page') || 1)) || 1);
  // COUNT tanpa JOIN pelanggan bila tidak mencari nama: JOIN hanya
  // dibutuhkan klausa pencarian (audit optimasi 2026-12-30).
  const count = await queryOne('SELECT COUNT(*) as c' + (q ? fromSql : ' FROM wa_logs l') + whereSql, params);
  const total = Number(count?.c || 0);
  page = Math.min(page, Math.max(1, Math.ceil(total / perPage)));

  const rows = await queryAll(
    'SELECT l.id, l.customer_id, l.tipe, l.target, l.pesan, l.status, l.respon, l.created_at, c.nama_pelanggan AS nama_pelanggan' +
      fromSql + whereSql + ' ORDER BY l.id DESC LIMIT ? OFFSET ?',
    [...params, perPage, (page - 1) * perPage]
  );
  return json({ success: true, rows, total, page, perPage });
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/wa/logs/data')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
