import { useApiQuery } from '@/lib/client/query';
import * as React from 'react';
import WaConnectClient from './WaConnectClient';
export default function Page(){
  const { data: d, error: qErr } = useApiQuery(['wa-connect'], '/api/wa/connect/data');
  const err = qErr && qErr.status !== 403 ? qErr.message : '';
  React.useEffect(()=>{ if(qErr?.status===403) window.location.replace('/dashboard'); },[qErr]);
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p><h1 className="text-xl leading-tight font-semibold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">Sambungkan WhatsApp</h1><p className="text-sm text-muted-foreground">{d?.mode==='baileys'?'Mode: Baileys langsung di Belink':'Mode: GOWA'+(d?.initial?.base?' • '+d.initial.base:'')+(d?.initial?.device?' • device '+d.initial.device:'')}</p></div>{err?<p className="text-sm text-destructive">{err}</p>:!d?<p className="text-sm text-muted-foreground">Memuat…</p>:<WaConnectClient mode={d.mode} initial={d.initial?.gateway||d.initial}/>}</div>);
}
