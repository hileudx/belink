import { createFileRoute } from '@tanstack/react-router'
import { queryAll, queryOne } from '@/lib/server/db';
import { fail, hasCapability, json, requireCap } from '@/lib/server/auth';
import { escapeLike } from '@/lib/server/helpers';

// Batch tidak disimpan sebagai tabel nama tersendiri: setiap voucher
// menyimpan batch_id + nama paket + created_at sejak generate, jadi
// daftar batch (termasuk batch lama sebelum fitur cetak ulang ini)
// diturunkan dari baris voucher yang masih tercatat. Jumlah pada nama
// batch adalah voucher yang masih ada/diprint, bukan jumlah awal bila
// sebagian sudah dihapus/kedaluwarsa.
async function listBatches(batchQ = '') {
  const where = ["v.batch_id IS NOT NULL", "v.batch_id <> ''"];
  const params: any[] = [];
  const q = batchQ.trim();
  if (q) {
    const like = '%' + escapeLike(q) + '%';
    where.push("(v.nama_paket ILIKE ? ESCAPE '\\' OR v.batch_id ILIKE ? ESCAPE '\\' OR v.created_at ILIKE ? ESCAPE '\\')");
    params.push(like, like, like);
  }
  return queryAll(
    `SELECT v.batch_id,
            COUNT(*) AS jumlah,
            SUM(CASE WHEN v.status='aktif' THEN 1 ELSE 0 END) AS aktif,
            MIN(v.created_at) AS created_at,
            MAX(v.nama_paket) AS nama_paket,
            MAX(v.harga) AS harga,
            MAX(v.durasi) AS durasi,
            MAX(r.lokasi_site) AS router_name,
            MAX(r.ip_address) AS router_ip,
            MAX(v.id) AS last_id
       FROM hotspot_vouchers v
       LEFT JOIN routers r ON r.id=v.router_id
      WHERE ${where.join(' AND ')}
      GROUP BY v.batch_id
      ORDER BY MAX(v.id) DESC
      LIMIT 100`,
    params,
  );
}

async function GET(req: Request) {
  const me = await requireCap(req, 'hotspot.view');
  if (me instanceof Response) return me;
  const sp = new URL(req.url).searchParams;

  // Cetak ulang satu batch: ambil seluruh voucher batch itu (bukan
  // halaman daftar 25 baris), urut seperti saat generate.
  const batchId = (sp.get('batch_id') || '').trim();
  if (batchId) {
    const vouchers = await queryAll(
      'SELECT v.id, v.router_id, v.package_id, v.batch_id, v.username, v.password, v.mode, v.profile, v.nama_paket, v.harga, v.durasi, v.status, v.sync_status, v.first_login_at, v.expires_at, v.created_at, r.lokasi_site AS router_name, r.ip_address AS router_ip FROM hotspot_vouchers v LEFT JOIN routers r ON r.id=v.router_id WHERE v.batch_id=? ORDER BY v.id ASC',
      [batchId],
    );
    if (!vouchers.length) return fail('Batch tidak ditemukan atau vouchernya sudah tidak ada.', 404);
    const first: any = vouchers[0];
    return json({
      success: true,
      batch: {
        batch_id: batchId,
        jumlah: vouchers.length,
        aktif: vouchers.filter((v: any) => v.status === 'aktif').length,
        created_at: first.created_at,
        nama_paket: first.nama_paket,
        harga: first.harga,
        durasi: first.durasi,
        router_name: first.router_name,
        router_ip: first.router_ip,
      },
      vouchers,
    });
  }

  // Pencarian batch lama di luar 100 batch terakhir.
  if (sp.get('batches_only') === '1') {
    return json({ success: true, batches: await listBatches(sp.get('batch_q') || '') });
  }
  const q = (sp.get('q') || '').trim();
  const status = sp.get('status') || '';
  const routerId = Number(sp.get('router_id') || 0);

  const where: string[] = [];
  const params: any[] = [];
  if (q) {
    const like = '%' + escapeLike(q) + '%';
    where.push("(v.username ILIKE ? ESCAPE '\\' OR v.nama_paket ILIKE ? ESCAPE '\\')");
    params.push(like, like);
  }
  if (status === 'aktif' || status === 'nonaktif') { where.push('v.status = ?'); params.push(status); }
  if (routerId) { where.push('v.router_id = ?'); params.push(routerId); }
  const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';

  const counts = await queryOne(
    "SELECT COUNT(*) as total, SUM(CASE WHEN v.status='aktif' THEN 1 ELSE 0 END) as aktif FROM hotspot_vouchers v" + whereSql,
    params
  );
  // Pagination nyata (25/halaman) menggantikan batas diam-diam 500 baris.
  const perPage = 25;
  const total = Number(counts?.total || 0);
  let page = Math.max(1, Math.trunc(Number(sp.get('page') || 1)) || 1);
  page = Math.min(page, Math.max(1, Math.ceil(total / perPage)));
  const rows = await queryAll(
    'SELECT v.id, v.router_id, v.package_id, v.batch_id, v.username, v.password, v.mode, v.profile, v.nama_paket, v.harga, v.durasi, v.status, v.sync_status, v.first_login_at, v.expires_at, v.created_at, r.lokasi_site AS router_name, r.ip_address AS router_ip FROM hotspot_vouchers v LEFT JOIN routers r ON r.id=v.router_id' +
      whereSql + ' ORDER BY v.id DESC LIMIT ? OFFSET ?',
    [...params, perPage, (page - 1) * perPage]
  );
  const routers = await queryAll('SELECT id, lokasi_site, ip_address, status FROM routers ORDER BY lokasi_site ASC, id DESC');
  const packages = await queryAll(
    "SELECT id, nama_paket, harga, profile_mikrotik, tipe, durasi FROM packages WHERE tipe='hotspot' ORDER BY nama_paket ASC, id DESC"
  );
  const batches = await listBatches();
  return json({
    success: true,
    rows,
    batches,
    routers,
    packages,
    counts: { total, aktif: Number(counts?.aktif || 0) },
    total,
    page,
    perPage,
    canGenerate: hasCapability(me, 'hotspot.generate'),
  });
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/hotspot/data')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
