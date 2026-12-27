import { useApiQuery } from '@/lib/client/query';
import * as React from 'react';
import OltForm from './OltForm';
import OltActions from './OltActions';
import AddDialog from '@/components/shared/AddDialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { MobileCard, MobileCards, MobileMeta } from '@/components/shared/ui';

export default function Page(){
  const { data: d, error: qErr } = useApiQuery(['olts'], '/api/olts/data');
  const err = qErr && qErr.status !== 403 ? qErr.message : '';
  React.useEffect(()=>{ if(qErr?.status===403) window.location.replace('/dashboard'); },[qErr]);
  const rows=d?.rows||[];
  return (<div className="stagger space-y-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pengaturan</p><h1 className="text-[28px] leading-tight font-bold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">OLT</h1><p className="text-sm text-muted-foreground">Daftar OLT dan akses remote lewat URL masing-masing.</p></div><AddDialog buttonLabel="Tambah OLT" title="Tambah OLT">{({close}:any)=><OltForm onSuccess={close} onCancel={close}/>}</AddDialog></div>
    {err?<p className="text-sm text-destructive">{err}</p>:null}
    <Card><CardHeader><CardTitle>Daftar OLT</CardTitle><CardDescription>{rows.length} OLT</CardDescription></CardHeader><CardContent>
    {!d&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:rows.length===0?<p className="text-sm text-muted-foreground">Belum ada OLT.</p>:<><MobileCards>{rows.map((r:any)=>(<MobileCard key={r.id} title={r.nama_olt} subtitle={r.lokasi||'-'} actions={<OltActions row={r}/> }><MobileMeta items={[['URL Remote',<span className="font-mono text-[13px] break-all">{r.url_remote||'-'}</span>]]}/></MobileCard>))}</MobileCards><div className="hidden overflow-x-auto md:block"><Table><TableHeader><TableRow><TableHead>Nama OLT</TableHead><TableHead>Lokasi</TableHead><TableHead>URL Remote</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>
    {rows.map((r:any)=>(<TableRow key={r.id}><TableCell className="font-medium">{r.nama_olt}</TableCell><TableCell>{r.lokasi||'-'}</TableCell><TableCell className="max-w-[280px] truncate font-mono text-xs">{r.url_remote||'-'}</TableCell><TableCell className="text-right"><OltActions row={r}/></TableCell></TableRow>))}
    </TableBody></Table></div></>}
    </CardContent></Card></div>);
}
