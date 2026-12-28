import { createFileRoute } from '@tanstack/react-router'
import { queryAll, queryOne } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';
import { invoiceFilter } from '@/lib/server/invoice-filter';

async function GET(req: Request) {
  const u = await requireCap(req, 'invoices.view');
  if (u instanceof Response) return u;
  const sp = new URL(req.url).searchParams;
  const { whereSql, params, orderSql } = invoiceFilter(sp);
  const fromSql = ' FROM invoices i JOIN customers c ON c.id=i.customer_id';

  const perPage = 25;
  let page = Math.max(1, Math.trunc(Number(sp.get('page') || 1)) || 1);
  const count = await queryOne('SELECT COUNT(*) as c' + fromSql + whereSql, params);
  const total = Number(count?.c || 0);
  page = Math.min(page, Math.max(1, Math.ceil(total / perPage)));

  const rows = await queryAll(
    'SELECT i.id, i.customer_id, i.nomor_tagihan, i.periode_bulan, i.total_tagihan, i.batas_bayar, i.tanggal_lunas, i.status, c.nama_pelanggan AS cname, c.whatsapp, py.tanggal_bayar, py.metode, adm.name AS admin_name' +
      fromSql +
      ' LEFT JOIN payments py ON py.id=(SELECT MAX(p2.id) FROM payments p2 WHERE p2.invoice_id=i.id) LEFT JOIN users adm ON adm.id=py.diproses_oleh' +
      whereSql + orderSql + ' LIMIT ? OFFSET ?',
    [...params, perPage, (page - 1) * perPage]
  );

  const periodeRows = await queryAll('SELECT DISTINCT periode_bulan FROM invoices ORDER BY periode_bulan DESC LIMIT 24');

  return json({
    success: true,
    rows,
    total,
    page,
    perPage,
    periodes: periodeRows.map(r => String(r.periode_bulan)),
  });
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/invoices/data')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
