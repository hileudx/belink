import { useApiQuery } from '@/lib/client/query';
import * as React from 'react';
import PackageForm from './PackageForm';
import PackageActions from './PackageActions';
import AddDialog from '@/components/shared/AddDialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { rupiah } from '@/lib/client/format';
import { MobileCard, MobileCards, MobileMeta } from '@/components/shared/ui';

function durasiLabel(v:any){
  const s=String(v||'').trim().toLowerCase(); if(!s) return '-';
  const parts:string[]=[];
  const re=/(\d+)(w|d|h|m|s)/g; let m:any;
  const unit:any={w:'minggu',d:'hari',h:'jam',m:'menit',s:'detik'};
  while((m=re.exec(s))!==null) parts.push(`${m[1]} ${unit[m[2]]||m[2]}`);
  return parts.length?parts.join(' '):s;
}
export default function Page(){
  const { data: d, error: qErr } = useApiQuery(['packages'], '/api/packages/data');
  const err = qErr && qErr.status !== 403 ? qErr.message : '';
  React.useEffect(()=>{ if(qErr?.status===403) window.location.replace('/dashboard'); },[qErr]);
  const rows=d?.rows||[], profiles=d?.profiles||[], hotspotProfiles=d?.hotspotProfiles||[];
  return (<div className="stagger space-y-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pengaturan</p><h1 className="text-[28px] leading-tight font-bold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">Paket Internet</h1><p className="text-sm text-muted-foreground">Profil PPP &amp; hotspot di MikroTik disinkronkan sebagai pilihan paket. Paket hotspot dipakai untuk voucher.</p></div><AddDialog buttonLabel="Tambah Paket" title="Tambah Paket" description="Paket hotspot dipakai untuk generate voucher di menu Voucher Hotspot.">{({close}:any)=><PackageForm profiles={profiles} hotspotProfiles={hotspotProfiles} onSuccess={close} onCancel={close}/>}</AddDialog></div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  {d?.error?<Alert variant="destructive"><AlertTitle>Profil PPP MikroTik belum terbaca</AlertTitle><AlertDescription>{String(d.error)}</AlertDescription></Alert>:null}
  {profiles.length?<Alert><AlertTitle>Profil PPP ditemukan: {profiles.length}</AlertTitle><AlertDescription>Sumber: {d.source||'-'}</AlertDescription></Alert>:null}
  {d?.hotspotError?<Alert variant="destructive"><AlertTitle>Profil hotspot MikroTik belum terbaca</AlertTitle><AlertDescription>{String(d.hotspotError)}</AlertDescription></Alert>:null}
  {hotspotProfiles.length?<Alert><AlertTitle>Profil hotspot ditemukan: {hotspotProfiles.length}</AlertTitle><AlertDescription>Sumber: {d.hotspotSource||'-'}</AlertDescription></Alert>:null}
  <Card><CardHeader><CardTitle>Daftar Paket</CardTitle><CardDescription>{rows.length} paket</CardDescription></CardHeader><CardContent>
  {!d&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<p className="text-sm text-muted-foreground">Belum ada paket.</p>:<><MobileCards>{rows.map((r:any)=>{ const hs=r.tipe==='hotspot'; return (<MobileCard key={r.id} title={r.nama_paket} subtitle={rupiah(r.harga)+(hs&&r.durasi?` • ${durasiLabel(r.durasi)}`:'')} badge={<Badge variant={hs?'default':'secondary'}>{hs?'Hotspot':'PPPoE'}</Badge>} actions={<PackageActions row={r} profiles={profiles} hotspotProfiles={hotspotProfiles}/> }><MobileMeta items={[['Profile MikroTik',r.profile_mikrotik||'default'],['Tipe',hs?'Hotspot':'PPPoE']]}/></MobileCard>); })}</MobileCards><div className="hidden overflow-x-auto md:block"><Table><TableHeader><TableRow><TableHead>Nama Paket</TableHead><TableHead>Tipe</TableHead><TableHead>Harga</TableHead><TableHead>Durasi</TableHead><TableHead>Profile MikroTik</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>
  {rows.map((r:any)=>{ const hs=r.tipe==='hotspot'; return (<TableRow key={r.id}><TableCell className="font-medium">{r.nama_paket}</TableCell><TableCell><Badge variant={hs?'default':'secondary'}>{hs?'Hotspot':'PPPoE'}</Badge></TableCell><TableCell>{rupiah(r.harga)}</TableCell><TableCell>{hs?durasiLabel(r.durasi):'-'}</TableCell><TableCell><Badge variant="secondary">{r.profile_mikrotik||'default'}</Badge></TableCell><TableCell className="text-right"><PackageActions row={r} profiles={profiles} hotspotProfiles={hotspotProfiles}/></TableCell></TableRow>); })}
  </TableBody></Table></div></>}
  </CardContent></Card></div>);
}
