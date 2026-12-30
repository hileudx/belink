import { useApiQuery } from '@/lib/client/query';
import * as React from 'react';
import UserForm from './UserForm';
import UserActions from './UserActions';
import AddDialog from '@/components/shared/AddDialog';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { MobileCard, MobileCards, MobileMeta } from '@/components/shared/ui';

export default function Page(){
  const { data: d, error: qErr } = useApiQuery(['users'], '/api/users/data');
  const err = qErr && qErr.status !== 403 ? qErr.message : '';
  React.useEffect(()=>{ if(qErr?.status===403) window.location.replace('/dashboard'); },[qErr]);
  const rows=d?.rows||[], meId=d?.meId;
  return (<div className="stagger space-y-6"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pengguna</p><h1 className="text-xl leading-tight font-semibold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">Pengguna</h1></div>{d&&d.canManage!==false?<AddDialog buttonLabel="Tambah Pengguna" title="Tambah Pengguna" contentClassName="sm:max-w-3xl">{({close}:any)=><UserForm onSuccess={close} onCancel={close}/>}</AddDialog>:null}</div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  <Card><CardHeader><CardTitle>Daftar Pengguna</CardTitle><CardDescription>{rows.length} pengguna</CardDescription></CardHeader><CardContent>
  {!d&&!err?<p className="text-sm text-muted-foreground">Memuat…</p>:<><MobileCards>{rows.map((r:any)=>(<MobileCard key={r.id} title={<>{r.name}{r.id===meId?' (Anda)':''}</>} subtitle={<span className="font-mono text-[13px]">{r.username}</span>} badge={<>{r.role==='super_admin'?<Badge>Super Admin</Badge>:r.role==='admin'?<Badge variant="outline">Admin</Badge>:<Badge variant="secondary">Teknisi</Badge>}{Number(r.is_active ?? 1)===0?<Badge variant="light" color="error">Nonaktif</Badge>:null}</>} actions={r.id!==meId&&d.canManage!==false?<UserActions row={r}/>:null}/>))}</MobileCards><div className="hidden overflow-x-auto md:block"><Table><TableHeader><TableRow><TableHead>Nama</TableHead><TableHead>Username</TableHead><TableHead>Role</TableHead><TableHead className="text-right">Aksi</TableHead></TableRow></TableHeader><TableBody>
  {rows.map((r:any)=>(<TableRow key={r.id}><TableCell className="font-medium">{r.name}{r.id===meId?' (Anda)':''}</TableCell><TableCell className="font-mono text-xs">{r.username}</TableCell><TableCell><span className="flex flex-wrap gap-1">{r.role==='super_admin'?<Badge>Super Admin</Badge>:r.role==='admin'?<Badge variant="outline">Admin</Badge>:<Badge variant="secondary">Teknisi</Badge>}{Number(r.is_active ?? 1)===0?<Badge variant="light" color="error">Nonaktif</Badge>:null}</span></TableCell><TableCell className="text-right">{r.id!==meId&&d.canManage!==false?<UserActions row={r}/>:<span className="text-xs text-muted-foreground">—</span>}</TableCell></TableRow>))}
  </TableBody></Table></div></>}</CardContent></Card></div>);
}
