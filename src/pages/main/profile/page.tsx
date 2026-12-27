import { useApiQuery } from '@/lib/client/query';
import * as React from 'react';
import ProfileForms from './ProfileForms';
export default function Page(){
  const { data: d, error: qErr } = useApiQuery(['profile'], '/api/profile/data');
  const err = qErr && qErr.status !== 403 ? qErr.message : '';
  React.useEffect(()=>{ if(qErr?.status===403) window.location.replace('/dashboard'); },[qErr]);
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Akun</p><h1 className="text-[28px] leading-tight font-bold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">Profil & Pengaturan</h1><p className="text-sm text-muted-foreground">Ubah password akun Anda.</p></div>{err?<p className="text-sm text-destructive">{err}</p>:!d?<p className="text-sm text-muted-foreground">Memuat…</p>:<ProfileForms user={d.user}/>}</div>);
}
