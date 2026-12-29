import { apiFetch } from '@/lib/client/api';
import { apiSend, useApiMutation, useApiQuery } from '@/lib/client/query';
import { useForm, useStore } from '@tanstack/react-form';
import { useDebouncer } from '@tanstack/react-pacer';
import { FieldError, angkaRentang, wajib } from '@/lib/client/form';
import { useSearchParams } from '@/lib/router';
import { useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { toast } from 'sonner';
import { Link } from '@/lib/router';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { Loader2, Printer, Copy, Download, Power, Ticket, Trash2 } from 'lucide-react';
import { rupiah, formatTanggalWaktu } from '@/lib/client/format';
import { MobileCard, MobileCards, MobileMeta } from '@/components/shared/ui';

function durasiLabel(v: any) {
  const s = String(v || '').trim().toLowerCase();
  if (!s) return '';
  const unit: any = { w: 'minggu', d: 'hari', h: 'jam', m: 'menit', s: 'detik' };
  const parts: string[] = [];
  const re = /(\d+)(w|d|h|m|s)/g;
  let m: any;
  while ((m = re.exec(s)) !== null) parts.push(`${m[1]} ${unit[m[2]] || m[2]}`);
  return parts.length ? parts.join(' ') : s;
}

function masaBerlakuLabel(v: any) {
  if (!String(v.durasi || '').trim()) return 'Tanpa batas';
  if (v.expires_at) {
    return Date.parse(String(v.expires_at).replace(' ', 'T') + '+07:00') <= Date.now()
      ? 'Kedaluwarsa, menunggu hapus'
      : `Berlaku s.d. ${formatTanggalWaktu(v.expires_at)}`;
  }
  return 'Belum dipakai';
}

function VoucherCard({ v, appName }: any) {
  const single = String(v.username) === String(v.password);
  return (
    <div className="rounded-lg border-2 border-dashed border-primary/40 bg-card p-3 text-card-foreground">
      <div className="flex items-start justify-between gap-2">
        <span className="font-semibold leading-tight">{v.nama_paket || 'Voucher Hotspot'}</span>
        <Badge>{rupiah(v.harga)}</Badge>
      </div>
      <div className="mt-0.5 text-xs text-muted-foreground">
        {[durasiLabel(v.durasi) ? `Masa berlaku ${durasiLabel(v.durasi)} sejak login pertama` : '', v.profile ? `Profile ${v.profile}` : '', v.router_name || ''].filter(Boolean).join(' • ')}
      </div>
      {single ? (
        <div className="mt-2">
          <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Kode Voucher</div>
          <div className="font-mono text-xl font-bold tracking-[0.15em]">{v.username}</div>
        </div>
      ) : (
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Username</div>
            <div className="font-mono text-base font-bold tracking-wider">{v.username}</div>
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Password</div>
            <div className="font-mono text-base font-bold tracking-wider">{v.password}</div>
          </div>
        </div>
      )}
      <div className="mt-2 h-4 opacity-70" style={{ background: 'repeating-linear-gradient(90deg, currentColor 0 2px, transparent 2px 5px, currentColor 5px 6px, transparent 6px 10px)' }} />
      <div className="mt-1 flex items-center justify-between text-[10px] text-muted-foreground">
        <span>{appName || 'Belink'}</span>
        <span>{formatTanggalWaktu(v.created_at, '')}</span>
      </div>
    </div>
  );
}

export default function Page() {
  const qc = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const [filters, setFilters] = React.useState({ q: sp?.get('q') || '', status: sp?.get('status') || '', router_id: sp?.get('router_id') || '' });
  const voucherForm = useForm({ defaultValues: { router_id: '', package_id: '', jumlah: '10', mode: 'voucher', panjang: '6', prefix: '' },
    onSubmit: async ({ value }) => { await generate(value); } });
  const form = useStore(voucherForm.store, (st) => st.values);
  const busy = useStore(voucherForm.store, (st) => st.isSubmitting);
  const [busyId, setBusyId] = React.useState(0);
  const [result, setResult] = React.useState<any>(null);
  const [printList, setPrintList] = React.useState<any[]>([]);
  const [page, setPageState] = React.useState(Number(sp?.get('page') || '1') || 1);

  const setF = (k: string, v: string) => voucherForm.setFieldValue(k as any, k === 'prefix' ? v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) : v);
  const tulisUrl = (patch: Record<string, string>) => { const q2 = new URLSearchParams(sp?.toString() || ''); for (const [k, v] of Object.entries(patch)) { if (v && !(k === 'page' && v === '1')) q2.set(k, v); else q2.delete(k); } setSp(q2); };
  const setPage = (n: number) => { setPageState(n); tulisUrl({ page: String(n) }); };
  // Debounce pencarian voucher 350ms dengan TanStack Pacer: API baru
  // ditembak setelah berhenti mengetik, bukan tiap huruf.
  const [qDebounced, setQDebounced] = React.useState(() => filters.q.trim());
  const qDebouncer = useDebouncer((value: string) => {
    setQDebounced(value);
    setPageState(1);
    tulisUrl({ q: value, page: '1' });
  }, { wait: 350 });
  const setFilter = (k: string, v: string) => {
    setFilters((s: any) => ({ ...s, [k]: v }));
    if (k === 'q') {
      qDebouncer.maybeExecute(v.trim());
      if (!v.trim()) qDebouncer.flush();
    } else {
      setPageState(1);
      tulisUrl({ [k]: v, page: '1' });
    }
  };
  const qs = new URLSearchParams();
  if (qDebounced) qs.set('q', qDebounced);
  if (filters.status) qs.set('status', filters.status);
  if (filters.router_id) qs.set('router_id', filters.router_id);
  qs.set('page', String(page));
  const { data: d, error: qErr } = useApiQuery(['hotspot',qDebounced,filters.status,filters.router_id,page], '/api/hotspot/data?' + qs.toString());
  const err = qErr && qErr.status !== 403 ? qErr.message : '';
  React.useEffect(()=>{ if(qErr?.status===403) window.location.replace('/dashboard'); },[qErr]);
  React.useEffect(()=>{ if(d?.page && d.page !== page) setPageState(d.page); },[d?.page]);
  React.useEffect(()=>{ if(d) { if (!voucherForm.getFieldValue('router_id')) voucherForm.setFieldValue('router_id', String(d.routers?.[0]?.id || '')); if (!voucherForm.getFieldValue('package_id')) voucherForm.setFieldValue('package_id', String(d.packages?.[0]?.id || '')); } },[d]);
  const { data: pub } = useApiQuery(['public-settings'], '/api/public-settings');
  const appName = pub?.app_name || 'Belink';
  const load = () => qc.invalidateQueries({ queryKey: ['hotspot'] });

  const routers = d?.routers || [];
  const packages = d?.packages || [];
  const rows = d?.rows || [];
  const canGenerate = d ? d.canGenerate !== false : false;
  const pickedPackage = packages.find((p: any) => String(p.id) === String(form.package_id));

  async function generate(form: any) {
    try {
      const r = await apiFetch('/api/hotspot/generate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        // UUID per klik: double-click/retry jaringan tidak membuat batch kedua.
        body: JSON.stringify({ router_id: form.router_id, package_id: form.package_id, jumlah: form.jumlah, mode: form.mode, panjang: form.panjang, prefix: form.prefix, idempotency_key: crypto.randomUUID() }),
      });
      const j = await r.json().catch(() => ({}));
      if (j.gagal && j.gagal.length && !(j.vouchers && j.vouchers.length)) setResult({ vouchers: [], gagal: j.gagal, batch_id: j.batch_id, message: j.message });
      if (!r.ok || j.success === false) { toast.error(j.message || 'Gagal generate voucher.'); return; }
      toast.success(j.message || 'Voucher dibuat.');
      setResult(j);
      setPrintList(j.vouchers || []);
      load();
    } catch { toast.error('Gagal menghubungi server.'); }
  }

  async function copyText(text: string, msg = 'Disalin ke clipboard.') {
    try { await navigator.clipboard.writeText(text); toast.success(msg); }
    catch { toast.error('Gagal menyalin.'); }
  }

  function downloadTxt(list: any[], batch?: string) {
    const text = list.map((v: any) => `${v.username}/${v.password}`).join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `voucher-hotspot${batch ? '-' + batch : ''}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function printNow(list: any[]) {
    setPrintList(list);
    setTimeout(() => window.print(), 60);
  }

  const toggleMutation = useApiMutation((row: any) => apiSend(`/api/hotspot/${row.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ disabled: row.status === 'aktif' }) }), [['hotspot']]);
  async function toggle(row: any) {
    setBusyId(row.id);
    try { const j = await toggleMutation.mutateAsync(row); toast.success(j.message || 'Status voucher diubah.'); }
    catch (e: any) { toast.error(e?.status ? (e.message || 'Gagal mengubah voucher.') : 'Gagal menghubungi server.'); }
    finally { setBusyId(0); }
  }
  const removeMutation = useApiMutation((row: any) => apiSend(`/api/hotspot/${row.id}`, { method: 'DELETE' }), [['hotspot']]);
  async function remove(row: any) {
    setBusyId(row.id);
    try { const j = await removeMutation.mutateAsync(row); toast.success(j.message || 'Voucher dihapus.');
      setPrintList((l: any[]) => l.filter((x: any) => x.id !== row.id));
      setResult((res: any) => res ? { ...res, vouchers: (res.vouchers || []).filter((x: any) => x.id !== row.id) } : res); }
    catch (e: any) { toast.error(e?.status ? (e.message || 'Gagal menghapus voucher.') : 'Gagal menghubungi server.'); }
    finally { setBusyId(0); }
  }

  return (
    <div className="stagger space-y-6">
      <style>{`@media print { aside, header, footer, [data-slot="sidebar"] { display: none !important; } main { padding: 0 !important; } @page { margin: 10mm; } }`}</style>
      <div className="print:hidden">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Hotspot</p>
        <h1 className="text-xl leading-tight font-semibold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">Voucher Hotspot</h1>
      </div>
      {err ? <p className="text-sm text-destructive print:hidden">{err}</p> : null}

      {d && routers.length === 0 ? (
        <Alert variant="destructive" className="print:hidden"><AlertTitle>Belum ada router</AlertTitle><AlertDescription>Tambahkan router MikroTik dulu di menu <Link to="/routers" className="font-medium underline underline-offset-4">Router</Link>.</AlertDescription></Alert>
      ) : null}
      {d && packages.length === 0 ? (
        <Alert className="print:hidden"><AlertTitle>Belum ada paket hotspot</AlertTitle><AlertDescription>Voucher memakai paket dari menu <Link to="/packages" className="font-medium underline underline-offset-4">Paket</Link> dengan tipe Hotspot (isi harga, profile hotspot, dan durasi).</AlertDescription></Alert>
      ) : null}
      {d && !canGenerate ? (
        <Alert className="print:hidden"><AlertTitle>Hanya lihat</AlertTitle><AlertDescription>Akun Anda hanya bisa melihat daftar voucher. Izin <b>Generate voucher hotspot</b> perlu diberikan di menu Pengguna untuk membuat/menghapus voucher.</AlertDescription></Alert>
      ) : null}

      {canGenerate ? (
        <Card className="print:hidden">
          <CardHeader><CardTitle className="flex items-center gap-2"><Ticket className="h-4 w-4" />Generate Voucher</CardTitle></CardHeader>
          <CardContent>
            <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void voucherForm.handleSubmit(); }} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" noValidate>
              <div className="space-y-1.5"><Label htmlFor="v-router">Router MikroTik</Label>
                <voucherForm.Field name="router_id" validators={{ onSubmit: wajib('Router MikroTik') }}>{(field) => (<><Select value={field.state.value} onValueChange={v => field.handleChange(v)} disabled={!routers.length}><SelectTrigger id="v-router"><SelectValue placeholder="Pilih router" /></SelectTrigger>
                  <SelectContent>{routers.map((r: any) => <SelectItem key={r.id} value={String(r.id)}>{r.lokasi_site || r.ip_address} ({r.ip_address})</SelectItem>)}</SelectContent></Select><FieldError field={field} /></>)}</voucherForm.Field>
              </div>
              <div className="space-y-1.5"><Label htmlFor="v-paket">Paket Hotspot</Label>
                <voucherForm.Field name="package_id" validators={{ onSubmit: wajib('Paket Hotspot') }}>{(field) => (<><Select value={field.state.value} onValueChange={v => field.handleChange(v)} disabled={!packages.length}><SelectTrigger id="v-paket"><SelectValue placeholder="Pilih paket" /></SelectTrigger>
                  <SelectContent>{packages.map((p: any) => <SelectItem key={p.id} value={String(p.id)}>{p.nama_paket} — {rupiah(p.harga)}{p.durasi ? ` • ${durasiLabel(p.durasi)}` : ''}</SelectItem>)}</SelectContent></Select>
                {pickedPackage ? <p className="text-xs text-muted-foreground">Profile hotspot: {pickedPackage.profile_mikrotik || 'default'}{pickedPackage.durasi ? ` • masa berlaku ${durasiLabel(pickedPackage.durasi)} sejak login pertama` : ' • tanpa batas masa berlaku'}</p> : null}<FieldError field={field} /></>)}</voucherForm.Field>
              </div>
              <voucherForm.Field name="jumlah" validators={{ onChange: angkaRentang('Jumlah Voucher', 1, 200), onSubmit: angkaRentang('Jumlah Voucher', 1, 200) }}>{(field) => (<div className="space-y-1.5"><Label htmlFor="v-jumlah">Jumlah Voucher</Label><Input id="v-jumlah" type="number" min="1" max="200" value={field.state.value} onBlur={field.handleBlur} onChange={e => field.handleChange(e.target.value)} aria-invalid={field.state.meta.errors.length > 0} /><FieldError field={field} /></div>)}</voucherForm.Field>
              <div className="space-y-1.5"><Label htmlFor="v-mode">Mode Kode</Label>
                <Select value={form.mode} onValueChange={v => setF('mode', v)}><SelectTrigger id="v-mode"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="voucher">Kode voucher (username = password)</SelectItem><SelectItem value="random">Username &amp; password berbeda</SelectItem></SelectContent></Select>
              </div>
              <div className="space-y-1.5"><Label htmlFor="v-panjang">Panjang Kode</Label>
                <Select value={form.panjang} onValueChange={v => setF('panjang', v)}><SelectTrigger id="v-panjang"><SelectValue /></SelectTrigger>
                  <SelectContent>{[4, 6, 8, 10].map(n => <SelectItem key={n} value={String(n)}>{n} karakter</SelectItem>)}</SelectContent></Select>
              </div>
              <div className="space-y-1.5"><Label htmlFor="v-prefix">Prefix (opsional)</Label><Input id="v-prefix" value={form.prefix} onChange={e => setF('prefix', e.target.value)} placeholder="cth: HS" maxLength={6} /></div>
              <div><Button type="submit" disabled={busy || !routers.length || !packages.length}>{busy ? <Loader2 className="animate-spin" /> : <Ticket className="h-4 w-4" />}Generate Voucher</Button></div>
            </form>
          </CardContent>
        </Card>
      ) : null}

      {result ? (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle>Hasil Generate{result.batch_id ? ` • ${result.batch_id}` : ''}</CardTitle>
            <CardDescription>
              {(result.vouchers || []).length} voucher dibuat{result.gagal?.length ? `, ${result.gagal.length} gagal` : ''}. {result.message || ''}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {(result.vouchers || []).length ? (
              <>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => printNow(result.vouchers)}><Printer className="h-4 w-4" />Cetak</Button>
                  <Button type="button" variant="outline" onClick={() => copyText((result.vouchers || []).map((v: any) => `${v.username}/${v.password}`).join('\n'))}><Copy className="h-4 w-4" />Salin Semua</Button>
                  <Button type="button" variant="outline" onClick={() => downloadTxt(result.vouchers, result.batch_id)}><Download className="h-4 w-4" />Unduh TXT</Button>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {(result.vouchers || []).map((v: any) => <VoucherCard key={v.id || v.username} v={v} appName={appName} />)}
                </div>
              </>
            ) : <p className="text-sm text-muted-foreground">Tidak ada voucher yang berhasil dibuat.</p>}
            {result.gagal?.length ? (
              <Alert variant="destructive">
                <AlertTitle>Gagal dibuat di MikroTik ({result.gagal.length})</AlertTitle>
                <AlertDescription>
                  <div className="max-h-32 overflow-y-auto font-mono text-xs">
                    {result.gagal.slice(0, 20).map((g: any, i: number) => <div key={i}>{g.username}: {g.message}</div>)}
                    {result.gagal.length > 20 ? <div>…dan {result.gagal.length - 20} lainnya</div> : null}
                  </div>
                </AlertDescription>
              </Alert>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card className="print:hidden">
        <CardHeader>
          <CardTitle>Daftar Voucher</CardTitle>
          <CardDescription>{d ? `${d.counts?.total ?? rows.length} voucher • ${d.counts?.aktif ?? 0} aktif • halaman ${d.page || page} dari ${Math.max(1, Math.ceil((d.total || 0) / (d.perPage || 25)))}` : 'Memuat…'}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5 sm:col-span-1"><Label htmlFor="v-q">Cari voucher</Label><Input id="v-q" value={filters.q} onChange={e => setFilter('q', e.target.value)} placeholder="Username / kode / paket…" /></div>
            <div className="space-y-1.5"><Label htmlFor="v-filter-router">Router</Label>
              <Select value={filters.router_id || 'all'} onValueChange={v => setFilter('router_id', v === 'all' ? '' : v)}><SelectTrigger id="v-filter-router"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="all">Semua router</SelectItem>{routers.map((r: any) => <SelectItem key={r.id} value={String(r.id)}>{r.lokasi_site || r.ip_address}</SelectItem>)}</SelectContent></Select>
            </div>
            <div className="space-y-1.5"><Label htmlFor="v-filter-status">Status</Label>
              <Select value={filters.status || 'all'} onValueChange={v => setFilter('status', v === 'all' ? '' : v)}><SelectTrigger id="v-filter-status"><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="all">Semua status</SelectItem><SelectItem value="aktif">Aktif</SelectItem><SelectItem value="nonaktif">Nonaktif</SelectItem></SelectContent></Select>
            </div>
          </div>
          {!d && !err ? <p className="text-sm text-muted-foreground">Memuat…</p> : rows.length === 0 ? <p className="text-sm text-muted-foreground">Belum ada voucher{filters.q || filters.status || filters.router_id ? ' yang cocok dengan filter.' : '. Generate voucher baru di atas.'}</p> : (
<><MobileCards>{rows.map((r:any)=>(<MobileCard key={r.id} title={<span className="font-mono text-[15px] break-all">{r.username}</span>} subtitle={(r.nama_paket||'-')+' • '+rupiah(r.harga)+(r.durasi?` • ${durasiLabel(r.durasi)}`:'')} badge={<>{r.status==='aktif'?<Badge>Aktif</Badge>:<Badge variant="secondary">Nonaktif</Badge>}{r.sync_status&&r.sync_status!=='synced'?<Badge variant="destructive">{r.sync_status==='pending_delete'?'Menunggu hapus':r.sync_status==='pending'?'Sinkron pending':'Sinkron gagal'}</Badge>:null}</>} actions={<><Button variant="outline" title="Cetak ulang" aria-label={`Cetak ulang voucher ${r.username}`} onClick={()=>printNow([r])}><Printer className="h-4 w-4"/>Cetak</Button><Button variant="outline" title="Salin" aria-label={`Salin voucher ${r.username}`} onClick={()=>copyText(`${r.username}/${r.password}`,'Voucher disalin.')}><Copy className="h-4 w-4"/>Salin</Button>{canGenerate?<><Button variant="outline" title={r.status==='aktif'?'Nonaktifkan':'Aktifkan'} aria-label={`${r.status==='aktif'?'Nonaktifkan':'Aktifkan'} voucher ${r.username}`} disabled={busyId===r.id} onClick={()=>toggle(r)}>{busyId===r.id?<Loader2 className="h-4 w-4 animate-spin"/>:<Power className="h-4 w-4"/>}{r.status==='aktif'?'Nonaktifkan':'Aktifkan'}</Button><AlertDialog><AlertDialogTrigger asChild><Button variant="outline" title="Hapus" aria-label={`Hapus voucher ${r.username}`} disabled={busyId===r.id}><Trash2 className="h-4 w-4 text-destructive"/>Hapus</Button></AlertDialogTrigger><AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Hapus voucher?</AlertDialogTitle><AlertDialogDescription>Voucher <span className="font-mono">{r.username}</span> akan dihapus dari aplikasi dan MikroTik.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Batal</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={()=>remove(r)}>Hapus</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog></>:null}</>}><MobileMeta items={[['Router',r.router_name||'-'],['IP Router',r.router_ip||'-'],['Dibuat',formatTanggalWaktu(r.created_at)],['Masa berlaku',masaBerlakuLabel(r)],['Password',String(r.username)===String(r.password)?'user = password':r.password]]}/></MobileCard>))}</MobileCards>
            <div className="hidden overflow-x-auto md:block">
              <Table>
                <TableHeader><TableRow><TableHead>Voucher</TableHead><TableHead>Paket</TableHead><TableHead>Router</TableHead><TableHead>Dibuat</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader>
                <TableBody>
                  {rows.map((r: any) => (
                    <TableRow key={r.id}>
                      <TableCell>
                        <div className="font-mono font-medium">{r.username}</div>
                        <div className="font-mono text-xs text-muted-foreground">{String(r.username) === String(r.password) ? 'user = password' : r.password}</div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{r.nama_paket || '-'}</div>
                        <div className="text-xs text-muted-foreground">{rupiah(r.harga)}{r.durasi ? ` • ${durasiLabel(r.durasi)}` : ''}</div>
                      </TableCell>
                      <TableCell>{r.router_name || '-'}<div className="font-mono text-xs text-muted-foreground">{r.router_ip || ''}</div></TableCell>
                      <TableCell className="whitespace-nowrap text-xs">{formatTanggalWaktu(r.created_at)}</TableCell>
                      <TableCell><div className="flex flex-wrap gap-1">{r.status === 'aktif' ? <Badge>Aktif</Badge> : <Badge variant="secondary">Nonaktif</Badge>}{r.sync_status && r.sync_status !== 'synced' ? <Badge variant="destructive">{r.sync_status === 'pending_delete' ? 'Menunggu hapus' : r.sync_status === 'pending' ? 'Sinkron pending' : 'Sinkron gagal'}</Badge> : null}</div><div className="mt-1 text-xs text-muted-foreground">{masaBerlakuLabel(r)}</div></TableCell>
                      <TableCell>
                        <div className="flex items-center justify-end gap-1">
                          <Button size="icon-sm" variant="outline" title="Cetak ulang" aria-label={`Cetak ulang voucher ${r.username}`} onClick={() => printNow([r])}><Printer className="h-4 w-4" /></Button>
                          <Button size="icon-sm" variant="outline" title="Salin" aria-label={`Salin voucher ${r.username}`} onClick={() => copyText(`${r.username}/${r.password}`, 'Voucher disalin.')}><Copy className="h-4 w-4" /></Button>
                          {canGenerate ? (
                            <>
                              <Button size="icon-sm" variant="outline" title={r.status === 'aktif' ? 'Nonaktifkan' : 'Aktifkan'} aria-label={`${r.status === 'aktif' ? 'Nonaktifkan' : 'Aktifkan'} voucher ${r.username}`} disabled={busyId === r.id} onClick={() => toggle(r)}>{busyId === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />}</Button>
                              <AlertDialog>
                                <AlertDialogTrigger asChild><Button size="icon-sm" variant="outline" title="Hapus" aria-label={`Hapus voucher ${r.username}`} disabled={busyId === r.id}><Trash2 className="h-4 w-4 text-destructive" /></Button></AlertDialogTrigger>
                                <AlertDialogContent>
                                  <AlertDialogHeader><AlertDialogTitle>Hapus voucher?</AlertDialogTitle><AlertDialogDescription>Voucher <span className="font-mono">{r.username}</span> akan dihapus dari aplikasi dan MikroTik.</AlertDialogDescription></AlertDialogHeader>
                                  <AlertDialogFooter><AlertDialogCancel>Batal</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={() => remove(r)}>Hapus</AlertDialogAction></AlertDialogFooter>
                                </AlertDialogContent>
                              </AlertDialog>
                            </>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div></>
          )}
          {d && (d.total || 0) > (d.perPage || 25) ? (
            <nav className="flex flex-wrap items-center justify-between gap-2 pt-2" aria-label="Navigasi halaman voucher">
              <p className="text-sm text-muted-foreground">Menampilkan {(d.page - 1) * d.perPage + 1}–{Math.min(d.total, d.page * d.perPage)} dari {d.total} voucher</p>
              <div className="flex items-center gap-2">
                <Button type="button" size="sm" variant="outline" disabled={d.page <= 1} onClick={() => setPage(d.page - 1)}>« Sebelumnya</Button>
                <span className="text-sm font-medium" aria-current="page">Hal. {d.page} / {Math.ceil(d.total / d.perPage)}</span>
                <Button type="button" size="sm" variant="outline" disabled={d.page >= Math.ceil(d.total / d.perPage)} onClick={() => setPage(d.page + 1)}>Berikutnya »</Button>
              </div>
            </nav>
          ) : null}
        </CardContent>
      </Card>

      <div className="hidden print:block">
        <div className="mb-3 text-center">
          <div className="text-lg font-bold">{appName}</div>
          <div className="text-xs text-muted-foreground">Voucher Hotspot • {printList[0]?.nama_paket || ''} • {printList[0]?.router_name || ''}</div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {printList.map((v: any) => <VoucherCard key={v.id || v.username} v={v} appName={appName} />)}
        </div>
      </div>
    </div>
  );
}
