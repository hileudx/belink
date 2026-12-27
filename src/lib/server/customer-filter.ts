import { escapeLike } from './helpers';

// Filter daftar pelanggan yang dipakai bersama halaman Pelanggan
// (GET /api/customers) dan ekspor CSV (/api/customers/export), supaya
// hasil ekspor selalu sama dengan kategori/filter/pencarian aktif.
export function customerFilter(sp: URLSearchParams) {
  const status = sp.get('status') || '';
  const koneksi = sp.get('koneksi') || '';
  const kata = (sp.get('q') || '').trim();
  const where: string[] = [];
  const params: any[] = [];
  if (status === 'aktif' || status === 'isolir') { where.push('c.status = ?'); params.push(status); }
  if (koneksi === 'online') { where.push('c.status_koneksi = ?'); params.push(koneksi); }
  // Offline = tidak tercatat online, termasuk status_koneksi kosong pada
  // data lama — sama dengan definisi card Pelanggan Off di dashboard.
  if (koneksi === 'offline') { where.push("COALESCE(c.status_koneksi,'') <> 'online'"); }
  if (kata) {
    const like = '%' + escapeLike(kata) + '%';
    where.push("(c.nama_pelanggan ILIKE ? ESCAPE '\\' OR c.pppoe_username ILIKE ? ESCAPE '\\' OR c.whatsapp ILIKE ? ESCAPE '\\' OR c.alamat ILIKE ? ESCAPE '\\')");
    params.push(like, like, like, like);
  }
  return { status, koneksi, kata, whereSql: where.length ? ' WHERE ' + where.join(' AND ') : '', params };
}
