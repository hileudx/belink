// Tujuan remote yang sedang ditunggu: pelanggan terdaftar
// (customer_id) atau sesi PPPoE belum terdaftar (username+router_id).
// back = halaman asal untuk tombol Kembali (hanya path internal).
export type RemoteTarget = {
  routerId: number;
  customerId?: number;
  username?: string;
  back: string;
};

export function remoteWaitHref(t: RemoteTarget): string {
  const qs = new URLSearchParams({ router_id: String(t.routerId), back: t.back });
  if (t.customerId) qs.set('customer_id', String(t.customerId));
  if (t.username) qs.set('username', t.username);
  return `/remote-tunggu?${qs.toString()}`;
}

// Respons locked dari /api/remote_customer atau /api/remote_release:
// router sedang dipakai user lain (termasuk sesi kita yang diambil
// alih di tengah jalan) -> alihkan ke halaman tunggu hitung mundur.
export function isLockedResponse(d: any): boolean {
  return !!d && d.success === false && d.locked === true;
}
