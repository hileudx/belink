import { useApiQuery } from '@/lib/client/query';
import * as React from 'react';
import TopologiForm from './TopologiForm';
import TopologiActions from './TopologiActions';
import AddDialog from '@/components/shared/AddDialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
export default function Page(){
  const { data: d, error: qErr } = useApiQuery(['topologi'], '/api/topologi/data');
  const err = qErr && qErr.status !== 403 ? qErr.message : '';
  React.useEffect(()=>{ if(qErr?.status===403) window.location.replace('/dashboard'); },[qErr]);
  const rows=d?.rows||[];
  return (<div className="stagger space-y-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Jaringan</p><h1 className="text-[28px] leading-tight font-bold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">Topologi ODP</h1><p className="text-sm text-muted-foreground">Titik ODP beserta koordinat lokasi.</p></div><AddDialog buttonLabel="Tambah ODP" title="Tambah ODP">{({close}:any)=><TopologiForm onSuccess={close} onCancel={close}/>}</AddDialog></div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  <Card><CardHeader><CardTitle>Daftar ODP</CardTitle><CardDescription>{rows.length} ODP</CardDescription></CardHeader><CardContent>
  {!d&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<p className="text-sm text-muted-foreground">Belum ada ODP.</p>:<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{rows.map((r:any)=>(<div key={r.id} className="rounded-3xl border border-sky-100 bg-white/80 p-4 shadow-[0_2px_10px_rgba(2,132,199,0.06)] dark:border-sky-900/50 dark:bg-white/5 sm:rounded-lg sm:border-border sm:bg-transparent sm:shadow-none sm:dark:bg-transparent"><div className="flex items-start justify-between gap-2"><div><div className="font-medium">{r.nama_odp}</div><div className="text-xs text-muted-foreground">{r.koordinat||'Koordinat belum diisi'}</div>{r.latitude?<div className="font-mono text-xs text-muted-foreground">{r.latitude}, {r.longitude}</div>:null}</div><TopologiActions row={r}/></div>{r.koordinat?<Button className="mt-3" size="sm" variant="outline" asChild><a href={'https://www.google.com/maps?q='+encodeURIComponent(r.koordinat)} target="_blank" rel="noreferrer">Buka di Maps</a></Button>:null}</div>))}</div>}
  </CardContent></Card></div>);
}
