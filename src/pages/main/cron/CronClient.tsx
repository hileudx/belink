import { apiSend, useApiMutation } from '@/lib/client/query';
import * as React from 'react'; import { toast } from 'sonner'; import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label"; import { Switch } from "@/components/ui/switch"; import { Badge } from "@/components/ui/badge"; import { Loader2, Play } from 'lucide-react';
import { formatTanggalWaktu } from '@/lib/client/format';
export default function CronClient({jobs,syncJobs}:any){ const [b,setB]=React.useState(false); const [runKey,setRunKey]=React.useState(''); const [retryId,setRetryId]=React.useState(0); const [retryAll,setRetryAll]=React.useState(false);
 const [vals,setVals]=React.useState(()=>Object.fromEntries(jobs.map((j:any)=>[j.key,{enabled:!!j.enabled,interval:String(j.interval||5),jam:String(j.jam||'01:00')}])));
 const set=(k:string,field:string,v:any)=>setVals((s:any)=>({...s,[k]:{...s[k],[field]:v}}));
 const cronMutation=useApiMutation((body:any)=>apiSend('/api/cron',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),[['cron'],['wa-logs'],['customers'],['hotspot']]);
 async function save(){ setB(true); const body:any={}; for(const j of jobs){ body[`cron_${j.key}_enabled`]=vals[j.key]?.enabled?1:0; body[`cron_${j.key}_interval_min`]=vals[j.key]?.interval; if(j.key==='auto_isolir') body.cron_auto_isolir_jam=vals[j.key]?.jam; } try{ const d=await cronMutation.mutateAsync(body); toast.success(d.message||'OK'); }catch(e:any){toast.error(e?.message||'Gagal')} finally{setB(false);} }
 async function run(key:string){ setRunKey(key); try{ const d=await cronMutation.mutateAsync({action:'run',key}); toast.success(d.message||'Job selesai'); }catch(e:any){toast.error(e?.message||'Gagal')} finally{setRunKey('');} }
 async function retrySync(jobId:number){ setRetryId(jobId); try{ const d=await cronMutation.mutateAsync({action:'retry_sync',job_id:jobId}); toast.success(d.message||'Retry selesai'); }catch(e:any){toast.error(e?.message||'Retry gagal')} finally{setRetryId(0);} }
 async function retrySyncAll(){ setRetryAll(true); try{ const d=await cronMutation.mutateAsync({action:'retry_sync_all'}); toast.success(d.message||'Retry semua selesai'); }catch(e:any){toast.error(e?.message||'Retry gagal')} finally{setRetryAll(false);} }
 const syncList=syncJobs?.jobs||[];
 return (<div className="space-y-4">
  <Card><CardHeader><CardTitle className="flex items-center justify-between gap-2"><span>Sinkronisasi MikroTik (Outbox)</span><span className="flex items-center gap-2">{syncJobs&&(syncJobs.pending||syncJobs.failed)?<><Badge variant="destructive">{syncJobs.pending||0} pending • {syncJobs.failed||0} gagal</Badge><Button type="button" size="sm" variant="outline" disabled={retryAll} onClick={retrySyncAll}>{retryAll?<Loader2 className="animate-spin"/>:null}Retry Semua</Button></>:<Badge variant="secondary">Bersih</Badge>}</span></CardTitle></CardHeader>
  {syncList.length?<CardContent><div className="space-y-2">{syncList.map((j:any)=>(
   <div key={j.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
    <div className="min-w-0 flex-1"><span className="font-mono text-xs">{j.kind}</span>{j.nama_pelanggan?<span> • {j.nama_pelanggan}</span>:null} <Badge variant={j.status==='failed'?'destructive':'secondary'}>{j.status}</Badge>
    <p className="whitespace-pre-wrap break-words text-xs text-muted-foreground">Percobaan {j.attempts}{j.last_error?` • ${j.last_error}`:''}</p></div>
    <Button type="button" size="sm" variant="outline" disabled={retryId===j.id} onClick={()=>retrySync(j.id)}>{retryId===j.id?<Loader2 className="animate-spin"/>:null}Retry</Button>
   </div>))}</div></CardContent>:null}
  </Card><div className="grid gap-4 lg:grid-cols-2">{jobs.map((j:any)=>(
  <Card key={j.key}><CardHeader><CardTitle className="flex items-center justify-between gap-2"><span>{j.name}</span>{j.running?<Badge variant="secondary">Berjalan...</Badge>:j.lastStatus==='ok'?<Badge>Terakhir OK</Badge>:j.lastStatus==='error'?<Badge variant="destructive">Terakhir Error</Badge>:null}</CardTitle></CardHeader><CardContent>
  <div className="flex flex-wrap items-end gap-4">
   <div><Label htmlFor={"cron-aktif-"+j.key}>Aktif</Label><div className="mt-2"><Switch id={"cron-aktif-"+j.key} aria-label={`Aktif — ${j.name}`} checked={!!vals[j.key]?.enabled} onCheckedChange={v=>set(j.key,'enabled',v)}/></div></div>
   {j.key==='auto_isolir'?<div className="space-y-1.5"><Label htmlFor="cron-auto-isolir-jam">Jam harian (WIB)</Label><Input id="cron-auto-isolir-jam" type="time" className="w-32" value={vals[j.key]?.jam} onChange={e=>set(j.key,'jam',e.target.value)}/></div>:<div className="space-y-1.5"><Label htmlFor={"cron-"+j.key}>Interval (menit)</Label><Input id={"cron-"+j.key} type="number" min={1} max="10080" className="w-32" value={vals[j.key]?.interval} onChange={e=>set(j.key,'interval',e.target.value)}/></div>}
   <Button type="button" variant="outline" disabled={runKey===j.key} onClick={()=>run(j.key)}>{runKey===j.key?<Loader2 className="animate-spin"/>:<Play className="h-4 w-4"/>}Jalankan Sekarang</Button>
  </div>
  <p className="mt-3 text-xs text-muted-foreground">Terakhir: {formatTanggalWaktu(j.lastRun)}{j.lastStatus?` • ${j.lastStatus}`:''}{j.nextRun?` • ${j.nextRun}`:''}</p>
  {j.lastResult?<p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">{j.lastResult}</p>:null}
  </CardContent></Card>
 ))}</div><Button disabled={b} onClick={save}>{b?<Loader2 className="animate-spin"/>:null}Simpan Pengaturan Cron</Button></div>);
}
