import { escapeLike } from './helpers';
import { todayJakarta } from './time';

// Filter daftar tagihan yang dipakai bersama halaman Tagihan
// (/api/invoices/data) dan ekspor CSV (/api/invoices/export), supaya
// hasil ekspor selalu sama dengan filter/kategori/pencarian aktif.
export { todayJakarta };

export function invoiceFilter(sp: URLSearchParams) {
  const filter = sp.get('filter') || '';
  const q = (sp.get('q') || '').trim();
  const periode = sp.get('periode') || '';
  const today = todayJakarta();
  // Perbandingan rentang string tanggal: berlaku untuk kolom TEXT
  // (SQLite/Turso) maupun date/timestamp (Postgres), tanpa date()/substr().
  const where: string[] = [];
  const params: any[] = [];
  if (filter === 'berjalan') { where.push("i.status NOT IN ('paid','lunas') AND i.batas_bayar >= ?"); params.push(today); }
  else if (filter === 'nunggak') { where.push("i.status NOT IN ('paid','lunas') AND i.batas_bayar < ?"); params.push(today); }
  else if (filter === 'lunas') { where.push("i.status IN ('paid','lunas')"); }
  if (/^\d{4}-\d{2}$/.test(periode)) { where.push('i.periode_bulan = ?'); params.push(periode); }
  if (q) {
    const like = '%' + escapeLike(q) + '%';
    where.push("(c.nama_pelanggan ILIKE ? ESCAPE '\\' OR i.nomor_tagihan ILIKE ? ESCAPE '\\' OR c.whatsapp ILIKE ? ESCAPE '\\')");
    params.push(like, like, like);
  }
  // Sorting TanStack Table (server-side, whitelist kolom; nilai lain
  // jatuh ke urutan bawaan). Ekspor CSV tanpa sort = urutan lama.
  const sortCols: Record<string, string> = {
    nomor: 'i.nomor_tagihan', pelanggan: 'c.nama_pelanggan',
    jatuh_tempo: 'i.batas_bayar', nominal: 'i.total_tagihan', status: 'i.status',
  };
  const sortCol = sortCols[sp.get('sort') || ''];
  const orderSql = sortCol
    ? ` ORDER BY ${sortCol} ${sp.get('dir') === 'desc' ? 'DESC' : 'ASC'}, i.id ASC`
    : filter === 'berjalan' || filter === 'nunggak'
      ? ' ORDER BY i.batas_bayar ASC, i.id ASC'
      : ' ORDER BY i.batas_bayar DESC, i.id DESC';
  return { filter, q, periode, today, whereSql: where.length ? ' WHERE ' + where.join(' AND ') : '', params, orderSql };
}
