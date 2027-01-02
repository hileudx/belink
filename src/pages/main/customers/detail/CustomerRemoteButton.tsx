import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { toast } from 'sonner';
import { MonitorSmartphone, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useRouter } from '@/lib/router';
import { isLockedResponse, remoteWaitHref } from '@/lib/client/remote-wait';

export default function CustomerRemoteButton({ row }: any) {
  const router = useRouter();
  // Router sedang dipakai user lain (termasuk sesi kita diambil alih
  // di tengah): alihkan ke halaman tunggu hitung mundur.
  function toWait(d: any) { router.push(remoteWaitHref({ routerId: Number(d.router_id || row.router_id || 0), customerId: row.id, back: `/customers/detail?id=${row.id}` })); }
  const [pendingRemote, setPendingRemote] = React.useState(false);
  const [activeRouter, setActiveRouter] = React.useState(null);
  async function remote() {
    if (row.status_koneksi !== 'online') { toast.warning('Pelanggan sedang offline — remote tidak tersedia.'); return; }
    setPendingRemote(true);
    try {
      const res = await apiFetch('/api/remote_customer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: row.id }) });
      const d = await res.json().catch(() => ({}));
      if (isLockedResponse(d)) { toWait(d); }
      else if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal remote'); }
      else { toast.success(d.message); setActiveRouter(d.router_id || null); if (d.url) window.open(d.url, '_blank', 'noopener,noreferrer'); }
    } catch { toast.error('Gagal menghubungi server'); } finally { setPendingRemote(false); }
  }
  async function release() {
    try {
      const res = await apiFetch('/api/remote_release', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ router_id: activeRouter }) });
      const d = await res.json().catch(() => ({}));
      if (isLockedResponse(d)) { setActiveRouter(null); toWait(d); }
      else if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal melepas remote'); }
      else { toast.success(d.message); setActiveRouter(null); }
    } catch { toast.error('Gagal menghubungi server'); }
  }
  return (
    <div className="col-span-3 grid grid-cols-2 gap-2 md:mr-auto md:flex md:items-center"><Button type="button" size="sm" className={(activeRouter ? '' : 'col-span-2 md:col-span-1 ') + 'min-w-0 px-1.5 text-xs md:px-4 md:text-sm'} title="Remote modem pelanggan" onClick={remote} disabled={pendingRemote}><MonitorSmartphone className="h-3.5 w-3.5 shrink-0 md:h-4 md:w-4" /><span className="truncate">{pendingRemote ? 'Menghubungkan…' : 'Remote Pelanggan'}</span></Button>{activeRouter ? <Button type="button" variant="outline" size="sm" className="min-w-0 px-1.5 text-xs md:px-4 md:text-sm" title="Selesai remote: lepas lock dan matikan rule NAT" onClick={release}><Square className="h-3.5 w-3.5 shrink-0" /><span className="truncate">Selesai Remote</span></Button> : null}</div>
  );
}
