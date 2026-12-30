import { useApiQuery } from '@/lib/client/query';
import * as React from 'react';
import { useSearchParams } from '@/lib/router';
import { rupiah, formatTanggal, formatTanggalWaktu } from '@/lib/client/format';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import CustomerEditForm from './CustomerEditForm';
import CustomerDeleteButton from './CustomerDeleteButton';
import CustomerRemoteButton from './CustomerRemoteButton';
import CustomerInvoiceButton from './CustomerInvoiceButton';
import { MobileCard, MobileCards, MobileMeta } from '@/components/shared/ui';
import { House } from 'lucide-react';

function DetailRow({label,children,className=''}:any){ return (<div className={`grid grid-cols-[7.25rem_minmax(0,1fr)] items-start gap-3 border-b py-3 last:border-b-0 sm:flex sm:items-center sm:justify-between sm:py-2.5 ${className}`}><span className="text-[13px] leading-5 text-muted-foreground sm:text-sm">{label}</span><span className="min-w-0 break-words text-sm leading-5 font-medium sm:text-right">{children}</span></div>); }
function Inner(){
  const sp = useSearchParams()[0]; const id=sp?.get('id')||'';
  const { data: d, error: qErr } = useApiQuery(['customer-detail',id], '/api/customers/detail?id='+encodeURIComponent(id), !!id);
  const err = !id ? 'ID pelanggan tidak ada.' : qErr ? (qErr.message==='Gagal memuat data.'?'Gagal memuat detail.':qErr.message) : '';
  if(err) return <p className="text-sm text-destructive">{err}</p>;
  if(!d) return <p className="text-sm text-muted-foreground">Memuat…</p>;
  const c=d.customer, invoices=d.invoices||[];
  const totalTagihan=invoices.reduce((s:number,i:any)=>s+Number(i.total_tagihan||0),0);
  const totalLunas=invoices.filter((i:any)=>['paid','lunas'].includes(i.status)).reduce((s:number,i:any)=>s+Number(i.total_tagihan||0),0);
  return (<div className="stagger space-y-4 sm:space-y-6">
    <div>
      <div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground sm:text-xs sm:tracking-wide">Pelanggan</p><h1 className="mt-0.5 text-xl leading-tight font-semibold tracking-tight sm:text-2xl sm:tracking-normal">{c.nama_pelanggan}</h1><div className="mt-1.5 flex flex-wrap items-center gap-2"><span className="font-mono text-[13px] text-muted-foreground sm:text-sm">{c.pppoe_username||'-'}</span>{c.status==='isolir'?<Badge variant="destructive">Isolir</Badge>:<Badge>Aktif</Badge>}{c.status_koneksi==='online'?<Badge variant="light" color="success">Online</Badge>:<Badge variant="light" color="error">Offline</Badge>}</div></div>
    </div>
    <Card className="max-sm:rounded-[1.75rem]"><CardHeader className="max-sm:pb-0"><CardTitle className="text-base sm:text-lg">Informasi Pelanggan</CardTitle></CardHeader><CardContent>
        <div className="flex flex-col gap-4 sm:gap-6 lg:flex-row"><div className="shrink-0">{c.foto_rumah?(<img src={c.foto_rumah} alt={'Foto rumah '+c.nama_pelanggan} className="h-44 w-full rounded-2xl border object-cover sm:h-44 sm:w-64 sm:rounded-lg"/>):(<div className="flex h-28 w-full flex-col items-center justify-center gap-2 rounded-2xl border border-dashed bg-muted/30 text-sm text-muted-foreground sm:h-44 sm:w-64 sm:rounded-lg"><House className="h-6 w-6 opacity-60"/><span>Belum ada foto rumah</span></div>)}</div>
        <div className="min-w-0 flex-1">
          <DetailRow label="Nama Pelanggan" className="max-sm:hidden">{c.nama_pelanggan||'-'}</DetailRow><DetailRow label="Alamat">{c.alamat||'-'}</DetailRow><DetailRow label="WhatsApp">{c.whatsapp||'-'}</DetailRow>
          <DetailRow label="Username PPPoE"><span className="font-mono text-xs">{c.pppoe_username||'-'}</span></DetailRow>
          <DetailRow label="Status">{c.status==='isolir'?<Badge variant="destructive">Isolir</Badge>:<Badge>Aktif</Badge>}</DetailRow>
          <DetailRow label="Koneksi">{c.status_koneksi==='online'?<Badge variant="light" color="success">Online</Badge>:<Badge variant="light" color="error">Offline</Badge>}{c.ip?<span className="ml-2 text-xs text-muted-foreground">{c.ip}</span>:null}</DetailRow>
          <DetailRow label="Terakhir Terlihat">{formatTanggalWaktu(c.last_seen)}</DetailRow></div></div>
        <div className="mt-1 sm:mt-6"><DetailRow label="Router">{c.router_name||'-'}{c.router_ip?<span className="text-xs text-muted-foreground"> ({c.router_ip})</span>:null}</DetailRow>
        <DetailRow label="Paket">{c.package_name||'-'}{c.package_price?<span className="text-xs text-muted-foreground"> • {rupiah(c.package_price)}</span>:null}</DetailRow>
        <DetailRow label="Profil MikroTik">{c.package_profile||'-'}</DetailRow><DetailRow label="Terdaftar">{formatTanggalWaktu(c.created_at)}</DetailRow></div>
      </CardContent></Card>
    <Card className="max-sm:rounded-[1.75rem]"><CardHeader className="max-sm:pb-0"><CardTitle className="text-base sm:text-lg">Riwayat Tagihan</CardTitle><CardDescription>Total tagihan {rupiah(totalTagihan)} • Lunas {rupiah(totalLunas)} • {invoices.length} tagihan</CardDescription></CardHeader><CardContent>
      {invoices.length===0?<p className="text-sm text-muted-foreground">Belum ada tagihan untuk pelanggan ini.</p>:(<><MobileCards>{invoices.map((i:any)=>{ const paid=['paid','lunas'].includes(i.status); return (<MobileCard key={i.id} title={rupiah(i.total_tagihan)} subtitle={<span className="font-mono text-[13px]">{i.nomor_tagihan} • {i.periode_bulan}</span>} badge={paid?<Badge>Lunas</Badge>:<Badge variant="destructive">Belum Lunas</Badge>}><MobileMeta items={[['Jatuh Tempo',formatTanggal(i.batas_bayar)],['Lunas',formatTanggalWaktu(i.tanggal_bayar||i.tanggal_lunas)],['Oleh',i.admin_name||'-']]}/></MobileCard>); })}</MobileCards>
      <div className="hidden overflow-x-auto md:block"><Table><TableHeader><TableRow><TableHead>Nomor / Periode</TableHead><TableHead>Jatuh Tempo</TableHead><TableHead>Nominal</TableHead><TableHead>Status</TableHead><TableHead>Lunas</TableHead><TableHead>Oleh</TableHead></TableRow></TableHeader>
      <TableBody>{invoices.map((i:any)=>{ const paid=['paid','lunas'].includes(i.status); return (<TableRow key={i.id}><TableCell><div className="font-mono text-xs">{i.nomor_tagihan}</div><div className="text-xs text-muted-foreground">{i.periode_bulan}</div></TableCell><TableCell>{formatTanggal(i.batas_bayar)}</TableCell><TableCell>{rupiah(i.total_tagihan)}</TableCell><TableCell>{paid?<Badge>Lunas</Badge>:<Badge variant="destructive">Belum Lunas</Badge>}</TableCell><TableCell>{formatTanggalWaktu(i.tanggal_bayar||i.tanggal_lunas)}</TableCell><TableCell>{i.admin_name||'-'}</TableCell></TableRow>); })}</TableBody></Table></div></>)}
    </CardContent></Card>
    {/* Bar aksi menempel di bawah (varian 1): HP di atas bottom nav, desktop di dalam kolom konten agar tidak menimpa sidebar */}
    <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-2 rounded-[1.75rem] border bg-card/95 p-2.5 shadow-lg shadow-sky-900/10 backdrop-blur [&_button]:min-h-11 max-md:[&_button]:rounded-2xl md:bottom-6 md:flex md:rounded-2xl md:p-3"><CustomerRemoteButton row={c}/><CustomerInvoiceButton row={c}/><CustomerEditForm row={c} routers={d.routers||[]} packages={d.packages||[]}/><CustomerDeleteButton row={c}/></div>
  </div>);
}
export default function CustomerDetailPage(){ return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner/></React.Suspense>; }
