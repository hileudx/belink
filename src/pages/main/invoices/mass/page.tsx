import { apiGet, useApiQuery } from '@/lib/client/query';
import * as React from 'react';
import { useSearchParams } from '@/lib/router';
import { rupiah } from '@/lib/client/format';
import MassForm from './MassForm';
import CustomerNameLink from '@/components/shared/CustomerNameLink';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2 } from 'lucide-react';
import { MobileCard, MobileCards, MobileMeta } from '@/components/shared/ui';


// Pratinjau WAJIB sinkron dengan periode/scope yang dipilih: setiap
// perubahan memicu fetch ulang (debounce 400ms). Selama pratinjau belum
// sinkron (memuat / gagal / parameter berubah) tombol eksekusi di
// MassForm nonaktif, supaya yang dibuat selalu yang terlihat operator.
function Inner(){
  const sp = useSearchParams()[0];
  const [meta,setMeta]=React.useState<any>(null); // opts, tglDefault, waOn
  const [err,setErr]=React.useState('');
  const [fields,setFields]=React.useState<any>(null); // periode, batas_bayar, scope, wa
  const [preview,setPreview]=React.useState<any>(null); // {key,count,total,waCount,belum,periode,scope}
  const [loading,setLoading]=React.useState(false);
  const [previewErr,setPreviewErr]=React.useState('');
  const seqRef=React.useRef(0);
  const initialQs=sp?.toString()||'';

  const applyData=React.useCallback((j:any, adoptBatas:boolean)=>{
    setMeta({opts:j.opts||[],tglDefault:j.tglDefault,waOn:!!j.waOn});
    setPreview({key:j.periode+'|'+j.scope,count:j.count||0,total:j.belumTotal||0,waCount:j.waCount||0,belum:j.belum||[],periode:j.periode,scope:j.scope});
    setFields((f:any)=> f
      ? {...f, ...(adoptBatas?{batas_bayar:j.batas}:{})}
      : {periode:j.periode,batas_bayar:j.batas,scope:j.scope,wa:1});
  },[]);

  // Muat awal dari parameter URL (bila ada) lewat TanStack Query.
  const { data: initialData, error: initialErr } = useApiQuery(['invoices-massdata',initialQs], '/api/invoices/massdata?'+initialQs);
  React.useEffect(()=>{ if(initialData) applyData(initialData,true); },[initialData,applyData]);
  React.useEffect(()=>{ if(initialErr?.status===403) window.location.replace('/dashboard'); else if(initialErr) setErr(initialErr.message); },[initialErr]);

  const currentKey=fields?fields.periode+'|'+fields.scope:'';
  const stale=!!fields&&(!preview||preview.key!==currentKey);
  const fetchPreview=React.useCallback(async()=>{
    if(!fields) return;
    const seq=++seqRef.current;
    // Periode berubah -> jatuh tempo mengikuti default periode baru
    // (server menghitungnya); scope saja berubah -> pertahankan batas pilihan operator.
    const periodeBerubah=!preview||preview.periode!==fields.periode;
    const qs=new URLSearchParams({periode:fields.periode,scope:fields.scope});
    if(!periodeBerubah&&fields.batas_bayar) qs.set('batas',fields.batas_bayar);
    setLoading(true); setPreviewErr('');
    try{
      const j=await apiGet('/api/invoices/massdata?'+qs.toString());
      if(seq!==seqRef.current) return; // respons lama, abaikan
      applyData(j,periodeBerubah);
    }catch(e:any){ if(seq===seqRef.current) setPreviewErr(e?.status===0?'Tidak dapat menghubungi server untuk memperbarui pratinjau.':(e?.message||'Gagal memperbarui pratinjau.')); }
    finally{ if(seq===seqRef.current) setLoading(false); }
  },[fields,preview,applyData]);

  // Sinkron otomatis saat periode/scope berubah.
  React.useEffect(()=>{
    if(!fields||!stale) return;
    const t=setTimeout(fetchPreview,400);
    return ()=>clearTimeout(t);
  },[fields,stale,fetchPreview]);

  const belum=preview?.belum||[];
  const belumSinkron=stale||loading||!!previewErr;
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Keuangan</p><h1 className="text-[28px] leading-tight font-bold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">Buat Tagihan</h1><p className="text-sm text-muted-foreground">Buat tagihan untuk pelanggan yang belum memiliki tagihan pada periode terpilih.</p></div>
  {err?<p className="text-sm text-destructive">{err}</p>:!fields||!meta?<p className="text-sm text-muted-foreground">Memuat…</p>:(<>
  <MassForm opts={meta.opts} tglDefault={meta.tglDefault} waOn={meta.waOn} fields={fields} setFields={setFields} preview={preview} loading={loading} stale={belumSinkron} previewErr={previewErr} onRetry={fetchPreview}/>
  <Card><CardHeader><CardTitle>Belum Ada Tagihan — {preview?.periode||fields.periode}</CardTitle><CardDescription>{preview?`${preview.count} pelanggan • total ${rupiah(preview.total)} • scope: ${preview.scope}`:'Memuat pratinjau…'}</CardDescription></CardHeader><CardContent>
  {loading?<p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground" role="status"><Loader2 className="h-4 w-4 animate-spin"/>Memperbarui pratinjau…</p>:null}
  {previewErr?<Alert variant="destructive" className="mb-3"><AlertTitle>Pratinjau gagal diperbarui</AlertTitle><AlertDescription><span>{previewErr} Data di bawah mungkin basi dan tombol buat tagihan dinonaktifkan sampai pratinjau sinkron lagi. </span><Button type="button" size="sm" variant="outline" className="ml-1" onClick={fetchPreview}>Coba lagi</Button></AlertDescription></Alert>
  :stale?<Alert className="mb-3"><AlertTitle>Pratinjau belum sinkron</AlertTitle><AlertDescription>Periode/scope berubah — menunggu pratinjau terbaru sebelum tagihan bisa dibuat.</AlertDescription></Alert>:null}
  <div className={belumSinkron?'opacity-60':''} aria-busy={loading}>
  {belum.length===0?<p className="text-sm text-muted-foreground">Semua pelanggan dalam scope sudah memiliki tagihan periode ini.</p>:<><MobileCards>{belum.map((r:any)=>(<MobileCard key={r.id} title={<CustomerNameLink id={r.id} name={r.nama_pelanggan}/>} subtitle={r.nama_paket} badge={<Badge variant={r.cstatus==='isolir'?'destructive':'default'}>{r.cstatus==='isolir'?'Isolir':'Aktif'}</Badge>}><MobileMeta items={[['Harga',rupiah(r.harga)],['WA',r.whatsapp||'-']]}/></MobileCard>))}</MobileCards><div className="hidden overflow-x-auto md:block"><Table><TableHeader><TableRow><TableHead>Pelanggan</TableHead><TableHead>Paket</TableHead><TableHead>Harga</TableHead><TableHead>Status</TableHead><TableHead>WA</TableHead></TableRow></TableHeader><TableBody>
  {belum.map((r:any)=>(<TableRow key={r.id}><TableCell><CustomerNameLink id={r.id} name={r.nama_pelanggan}/></TableCell><TableCell>{r.nama_paket}</TableCell><TableCell>{rupiah(r.harga)}</TableCell><TableCell>{r.cstatus==='isolir'?'Isolir':'Aktif'}</TableCell><TableCell>{r.whatsapp||'-'}</TableCell></TableRow>))}
  </TableBody></Table></div></>}
  </div>
  </CardContent></Card></>)}</div>);
}
export default function Page(){ return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner/></React.Suspense>; }
