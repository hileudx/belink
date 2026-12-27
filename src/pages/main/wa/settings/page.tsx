import { useApiQuery } from '@/lib/client/query';
import * as React from 'react';
import WaSettingsForm from './WaSettingsForm';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { labelPesanGateway } from '@/lib/client/labels';
export default function Page(){
  const { data: d, error: qErr } = useApiQuery(['wa-settings'], '/api/wa/settings/data');
  const err = qErr && qErr.status !== 403 ? qErr.message : '';
  React.useEffect(()=>{ if(qErr?.status===403) window.location.replace('/dashboard'); },[qErr]);
  const gateway=d?.gatewayStatus||{};
  return (<div className="stagger space-y-6"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">WhatsApp</p><h1 className="text-[28px] leading-tight font-bold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">Pengaturan WA</h1><p className="text-sm text-muted-foreground">Gateway GOWA eksternal (full).</p></div>
  {err?<p className="text-sm text-destructive">{err}</p>:null}
  <Card><CardHeader><CardTitle>Status Gateway</CardTitle><CardDescription>Mode: GOWA</CardDescription></CardHeader><CardContent><div className="flex flex-wrap items-center gap-2">{gateway.ok?<Badge>Terhubung</Badge>:<Badge variant="destructive">Belum terhubung</Badge>}<span className="text-sm text-muted-foreground">{labelPesanGateway(gateway.message)}</span><Badge variant="outline">{d?.pending||0} antrean menunggu</Badge></div></CardContent></Card>
  {d?<WaSettingsForm cfg={d.cfg}/>:<p className="text-sm text-muted-foreground">Memuat…</p>}</div>);
}
