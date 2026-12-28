import { apiSend, useApiMutation, useApiQuery } from '@/lib/client/query';
import * as React from 'react';
import { toast } from 'sonner';
import { RotateCcw } from 'lucide-react';
import { useSearchParams } from '@/lib/router';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import Pagination from '@/components/shared/Pagination';
import CustomerNameLink from '@/components/shared/CustomerNameLink';
import { labelPesanGateway, labelStatusWa, labelTipeWa } from '@/lib/client/labels';
import { formatTanggalWaktu } from '@/lib/client/format';
import { MobileCard, MobileCards, MobileMeta } from '@/components/shared/ui';
import { useDebouncedSearch } from '@/lib/client/useDebouncedSearch';


const TIPE_OPTIONS = [
  { v: '', l: 'Semua tipe' },
  { v: 'tagihan', l: 'Tagihan' },
  { v: 'kwitansi', l: 'Kwitansi' },
  { v: 'aktivasi', l: 'Aktivasi' },
  { v: 'tes', l: 'Tes' },
  { v: 'manual', l: 'Manual' },
];

function Inner() {
  const [sp, setSp] = useSearchParams();
  const q = sp?.get('q') || ''; const status = sp?.get('status') || ''; const tipe = sp?.get('tipe') || '';
  const page = Number(sp?.get('page') || '1') || 1;
  const [pending, setPending] = React.useState<number | null>(null);
  const [statusInput, setStatusInput] = React.useState(status);
  const [tipeInput, setTipeInput] = React.useState(tipe);
  React.useEffect(() => { setStatusInput(status); }, [status]);
  React.useEffect(() => { setTipeInput(tipe); }, [tipe]);
  const search = useDebouncedSearch(q, (value) => {
    const next = new URLSearchParams(sp?.toString() || '');
    next.set('tab', 'log');
    if (value) next.set('q', value); else next.delete('q');
    next.delete('page');
    setSp(next);
  });
  const qInput = search.input;
  const applyFilters = () => {
    search.cancel();
    const next = new URLSearchParams(sp?.toString() || '');
    next.set('tab', 'log');
    if (qInput.trim()) next.set('q', qInput.trim()); else next.delete('q');
    if (statusInput) next.set('status', statusInput); else next.delete('status');
    if (tipeInput) next.set('tipe', tipeInput); else next.delete('tipe');
    next.delete('page');
    setSp(next);
  };

  const qs = new URLSearchParams();
  if (q) qs.set('q', q); if (status) qs.set('status', status); if (tipe) qs.set('tipe', tipe);
  qs.set('page', String(page));
  const { data: d, error: qErr } = useApiQuery(['wa-logs',q,status,tipe,page], '/api/wa/logs/data?' + qs.toString());
  const err = qErr && qErr.status !== 403 ? qErr.message : '';
  React.useEffect(()=>{ if(qErr?.status===403) window.location.replace('/dashboard'); },[qErr]);

  const resendMutation = useApiMutation((r: any) => apiSend('/api/wa/logs/resend', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id }) }), [['wa-logs']]);
  async function resend(r: any) {
    if (pending !== null) return;
    setPending(r.id);
    try { const j = await resendMutation.mutateAsync(r); toast.success(j.message || 'Pesan terkirim ulang.'); }
    catch (e: any) { toast.error(e?.status ? (e.message || 'Gagal kirim ulang.') : 'Gagal menghubungi server.'); }
    finally { setPending(null); }
  }

  const logs = d?.rows || [];
  const total = d?.total || 0; const perPage = d?.perPage || 25; const cur = d?.page || page;
  const adaFilter = !!(q || status || tipe);
  const selectCls = "flex h-11 w-full rounded-[10px] border border-input bg-background px-3 text-base sm:h-9 sm:text-sm";
  return (
    <div className="stagger space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p>
        <h1 className="text-xl leading-tight font-semibold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">Log Pengiriman WA</h1>
        <p className="text-sm text-muted-foreground">{d ? `${total} log${adaFilter ? ' sesuai filter' : ''}` : 'Memuat…'}</p>
      </div>
      {err ? <p className="text-sm text-destructive">{err}</p> : null}
      <form method="get" action="/wa" onSubmit={(e) => { e.preventDefault(); applyFilters(); }} className="flex flex-wrap items-end gap-2">
        <input type="hidden" name="tab" value="log" />
        <div className="min-w-[200px] flex-1 space-y-1"><Label htmlFor="walog-q">Cari</Label><Input id="walog-q" name="q" value={qInput} onChange={(e: any) => search.onChange(e.target.value)} placeholder="Nama pelanggan / nomor WA" /></div>
        <div className="w-[160px] space-y-1"><Label htmlFor="walog-status">Status</Label>
          <select id="walog-status" name="status" value={statusInput} onChange={(e) => setStatusInput(e.target.value)} className={selectCls}>
            <option value="">Semua status</option><option value="terkirim">Terkirim</option><option value="gagal">Gagal</option>
          </select></div>
        <div className="w-[160px] space-y-1"><Label htmlFor="walog-tipe">Tipe</Label>
          <select id="walog-tipe" name="tipe" value={tipeInput} onChange={(e) => setTipeInput(e.target.value)} className={selectCls}>
            {TIPE_OPTIONS.map(o => <option key={o.v} value={o.v}>{o.l}</option>)}
          </select></div>
        <Button type="submit" size="sm">Terapkan</Button>
        {adaFilter ? <a className="text-sm underline" onClick={search.cancel} href="/wa?tab=log">Reset</a> : null}
      </form>
      <Card>
        <CardHeader><CardTitle>Log WA</CardTitle></CardHeader>
        <CardContent>
          {!d && !err ? <p className="text-sm text-muted-foreground">Memuat…</p> : logs.length === 0 ? <p className="text-sm text-muted-foreground">{adaFilter ? 'Tidak ada log yang cocok dengan filter/pencarian ini.' : 'Belum ada log.'}</p> : (
            <><MobileCards>{logs.map((r:any)=>(<MobileCard key={r.id} title={r.nama_pelanggan?<CustomerNameLink id={r.customer_id} name={r.nama_pelanggan}/>:labelTipeWa(r.tipe)} subtitle={<span className="font-mono text-[13px]">{r.target||'-'} • {formatTanggalWaktu(r.created_at)}</span>} badge={r.status==='terkirim'?<Badge>Terkirim</Badge>:<Badge variant="destructive">{labelStatusWa(r.status)}</Badge>} actions={r.status==='terkirim'?null:<Button type="button" variant="outline" title="Kirim ulang pesan yang gagal ini" disabled={pending!==null} onClick={()=>resend(r)}><RotateCcw className="mr-1.5 h-4 w-4"/>{pending===r.id?'Mengirim…':'Kirim ulang'}</Button>}><p className="mt-2 line-clamp-3 text-sm">{r.pesan}</p>{r.respon?<p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{labelPesanGateway(r.respon)}</p>:null}<MobileMeta items={[['Tipe',labelTipeWa(r.tipe)]]}/></MobileCard>))}</MobileCards><div className="hidden overflow-x-auto md:block"><Table>
              <TableHeader><TableRow><TableHead>Waktu</TableHead><TableHead>Tipe</TableHead><TableHead>Pelanggan</TableHead><TableHead>Tujuan</TableHead><TableHead>Status</TableHead><TableHead>Pesan</TableHead><TableHead>Aksi</TableHead></TableRow></TableHeader>
              <TableBody>
                {logs.map((r: any) => (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap text-xs">{formatTanggalWaktu(r.created_at)}</TableCell>
                    <TableCell>{labelTipeWa(r.tipe)}</TableCell>
                    <TableCell>{r.nama_pelanggan?<CustomerNameLink id={r.customer_id} name={r.nama_pelanggan}/>:'-'}</TableCell>
                    <TableCell className="font-mono text-xs">{r.target || '-'}</TableCell>
                    <TableCell>{r.status === 'terkirim' ? <Badge>Terkirim</Badge> : <Badge variant="destructive">{labelStatusWa(r.status)}</Badge>}</TableCell>
                    <TableCell className="max-w-md"><div className="line-clamp-2 text-xs">{r.pesan}</div>{r.respon ? <div className="line-clamp-1 text-xs text-muted-foreground">{labelPesanGateway(r.respon)}</div> : null}</TableCell>
                    <TableCell>{r.status === 'terkirim' ? <span className="text-xs text-muted-foreground">—</span> : <Button type="button" size="sm" variant="outline" title="Kirim ulang pesan yang gagal ini" disabled={pending !== null} onClick={() => resend(r)}><RotateCcw className="mr-1.5 h-3.5 w-3.5" />{pending === r.id ? 'Mengirim…' : 'Kirim ulang'}</Button>}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table></div></>
          )}
          <Pagination basePath="/wa" params={{ tab: 'log', ...(q ? { q } : {}), ...(status ? { status } : {}), ...(tipe ? { tipe } : {}) }} page={cur} perPage={perPage} total={total} />
        </CardContent>
      </Card>
    </div>
  );
}
export default function Page() { return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner /></React.Suspense>; }
