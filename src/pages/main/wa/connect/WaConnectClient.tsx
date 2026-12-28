import { apiFetch } from '@/lib/client/api';
import { useApiMutation, useApiQuery } from '@/lib/client/query';
import * as React from 'react'; import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"; import { labelPesanGateway } from '@/lib/client/labels'; import { Button } from "@/components/ui/button"; import { Badge } from "@/components/ui/badge"; import { Alert, AlertDescription } from "@/components/ui/alert"; import { Loader2, RefreshCw } from 'lucide-react';
async function call(action:string){ const r=await apiFetch('/api/gowa_qr?action='+encodeURIComponent(action)); const d=await r.json().catch(()=>({})); return {status:r.status,data:d}; }
export default function WaConnectClient({initial}:any){
 const [qr,setQr]=React.useState<string|null>(null); const [msg,setMsg]=React.useState('');
 // Polling status QR lewat TanStack Query: tiap 5 detik, berhenti saat
 // komponen lepas; refetchIntervalInBackground dimatikan di lapisan query
 // khusus opsi ini agar tab tersembunyi tidak memanggil gateway terus.
 const statusQuery=useApiQuery(['wa-qr-status'],'/api/gowa_qr?action=status',true,{refetchInterval:5000,staleTime:0});
 const data=statusQuery.data;
 const status=data?.status?{...data.status,ok:data.status.connected,message:data.status.message}:(initial||null);
 const actMutation=useApiMutation(async(action:string)=>call(action),[['wa-qr-status'],['wa-connect']]);
 const busy=actMutation.isPending;
 async function act(action:string){ try{ const {status:s,data}=await actMutation.mutateAsync(action); if(data.message) setMsg(data.message); if(data.qr_image_url) setQr(data.qr_image_url); if(s>=400||data.success===false){ toast.error(data.message||'Gagal'); } else if(data.message){ toast.success(data.message); } if(action==='logout'||action==='stop'){ setQr(null); } }catch{ toast.error('Gagal menghubungi server'); } }
 const connected=status?.ok||status?.connected;
 const qrTampil=connected?null:(data?.status?.qr_image_url||qr); const msgTampil=msg||(data?.success===false?data.message:'');
 return (<div className="space-y-4">
 <Card><CardHeader><CardTitle className="flex items-center gap-2">Status Koneksi {connected?<Badge>Terhubung</Badge>:<Badge variant="destructive">Belum terhubung</Badge>}</CardTitle><CardDescription>{labelPesanGateway(status?.message)||'Memuat status...'}</CardDescription></CardHeader><CardContent>
 <div className="flex flex-wrap gap-2"><Button disabled={busy} onClick={()=>act('start')}>{busy?<Loader2 className="animate-spin"/>:null}Buat QR / Hubungkan</Button><Button variant="outline" disabled={busy} onClick={()=>act('status')}>Muat Ulang Status</Button><Button variant="outline" disabled={busy} onClick={()=>act('logout')}>Keluar / Ganti Nomor</Button></div>
 {msgTampil?<Alert className="mt-4"><AlertDescription>{labelPesanGateway(msgTampil)}</AlertDescription></Alert>:null}
 </CardContent></Card>
 <Card><CardHeader><CardTitle>Scan QR</CardTitle><CardDescription>Pindai dengan WhatsApp &gt; Perangkat Tertaut. QR berganti berkala — klik Buat QR bila kedaluwarsa.</CardDescription></CardHeader><CardContent>
 {qrTampil?<div className="flex flex-col items-center gap-3"><img src={qrTampil} alt="QR WhatsApp" className="w-64 rounded-lg border bg-white p-2"/><Button variant="outline" size="sm" onClick={()=>{setQr(null); act('start');}}><RefreshCw className="h-4 w-4"/>QR Baru</Button></div>:<p className="text-sm text-muted-foreground">QR belum tersedia. Klik “Buat QR / Hubungkan”.</p>}
 </CardContent></Card></div>);
}
