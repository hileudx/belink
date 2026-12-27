import { useApiQuery } from '@/lib/client/query';
import * as React from 'react';
import CronClient from './CronClient';
export default function Page(){
  const { data: d, error: qErr } = useApiQuery(['cron'], '/api/cron/data');
  const err = qErr && qErr.status !== 403 ? qErr.message : '';
  React.useEffect(()=>{ if(qErr?.status===403) window.location.replace('/dashboard'); },[qErr]);
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sistem</p><h1 className="text-[28px] leading-tight font-bold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">Cron / Scheduler</h1><p className="text-sm text-muted-foreground">Scheduler aktif sejak {d?.state?.startedAt||'-'} — cek tiap 30 detik.</p></div>{err?<p className="text-sm text-destructive">{err}</p>:!d?<p className="text-sm text-muted-foreground">Memuat…</p>:<CronClient jobs={d.jobs||[]} syncJobs={d.syncJobs||null}/>}</div>);
}
