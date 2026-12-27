import { useApiQuery } from '@/lib/client/query';
import * as React from 'react';
import RegisterForm from './RegisterForm';
import { useSearchParams } from '@/lib/router';
function Inner(){
  const sp = useSearchParams()[0];
  // Prefill dari halaman PPPoE Belum Terdaftar: ?pppoe=<username>&router_id=<id>.
  // Hanya username + router asal; password tidak pernah diisi dari query.
  const prefillPppoe=(sp?.get('pppoe')||'').slice(0,64);
  const prefillRouterId=sp?.get('router_id')||'';
  const { data: d, error: qErr } = useApiQuery(['register-data'], '/api/register/data');
  const err = qErr && qErr.status !== 403 ? qErr.message : '';
  React.useEffect(()=>{ if(qErr?.status===403) window.location.replace('/dashboard'); },[qErr]);
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pelanggan</p><h1 className="text-[28px] leading-tight font-bold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">Register Pelanggan</h1><p className="text-sm text-muted-foreground">Tambah pelanggan baru — username PPPoE kosong = dibuat otomatis.</p></div>{err?<p className="text-sm text-destructive">{err}</p>:!d?<p className="text-sm text-muted-foreground">Memuat…</p>:<RegisterForm packages={d.packages||[]} routers={d.routers||[]} prefillPppoe={prefillPppoe} prefillRouterId={prefillRouterId}/>}</div>);
}
export default function Page(){ return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner/></React.Suspense>; }
