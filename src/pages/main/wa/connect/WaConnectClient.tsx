import { apiFetch } from '@/lib/client/api';
import { useApiMutation, useApiQuery } from '@/lib/client/query';
import * as React from 'react'; import { toast } from 'sonner';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"; import { labelPesanWa } from '@/lib/client/labels'; import { Button } from "@/components/ui/button"; import { Badge } from "@/components/ui/badge"; import { Loader2 } from 'lucide-react';
async function call(action:string){ const r=await apiFetch('/api/wa_qr?action='+encodeURIComponent(action)); const d=await r.json().catch(()=>({})); return {status:r.status,data:d}; }
export default function WaConnectClient({initial}:any){
 const [qr,setQr]=React.useState<string|null>(null);
 // Status dipolling tiap 5 detik; QR yang berganti ikut terbarui sendiri,
 // jadi tidak perlu tombol muat ulang / QR baru.
 const statusQuery=useApiQuery(['wa-qr-status'],'/api/wa_qr?action=status',true,{refetchInterval:5000,staleTime:0});
 const data=statusQuery.data;
 const status=data?.status||initial||null;
 const actMutation=useApiMutation(async(action:string)=>call(action),[['wa-qr-status'],['wa-connect'],['wa-settings']]);
 const busy=actMutation.isPending;
 async function act(action:string){ try{ const {status:s,data}=await actMutation.mutateAsync(action); if(data.qr_image_url) setQr(data.qr_image_url); if(s>=400||data.success===false){ toast.error(data.message||'Gagal'); } else if(action==='logout'&&data.message){ toast.success(data.message); } if(action==='logout'){ setQr(null); } }catch{ toast.error('Gagal menghubungi server'); } }
 const connected=!!status?.connected;
 const qrTampil=connected?null:(data?.status?.qr_image_url||qr);
 return (<div className="space-y-4">
 <Card><CardHeader><CardTitle className="flex items-center gap-2">Status Koneksi {connected?<Badge>Terhubung</Badge>:<Badge variant="destructive">Belum terhubung</Badge>}</CardTitle><CardDescription>{labelPesanWa(status?.message)||'Memuat status...'}</CardDescription></CardHeader>
 {connected||!qrTampil?<CardContent>
 {connected
  ?<Button variant="outline" disabled={busy} onClick={()=>act('logout')}>{busy?<Loader2 className="animate-spin"/>:null}Keluar / Ganti Nomor</Button>
  :<Button disabled={busy} onClick={()=>act('start')}>{busy?<Loader2 className="animate-spin"/>:null}Hubungkan WhatsApp</Button>}
 </CardContent>:null}</Card>
 {!connected&&qrTampil?<Card><CardHeader><CardTitle>Scan QR</CardTitle><CardDescription>Pindai dengan WhatsApp &gt; Perangkat Tertaut.</CardDescription></CardHeader><CardContent>
 <div className="flex flex-col items-center"><img src={qrTampil} alt="QR WhatsApp" className="w-64 rounded-lg border bg-white p-2"/></div>
 </CardContent></Card>:null}</div>);
}
