import { apiFetch } from '@/lib/client/api';
import { toast } from 'sonner'; import { Button } from "@/components/ui/button"; import { Loader2 } from 'lucide-react';
import { useForm } from '@tanstack/react-form';
import { TextField, wajib, angkaRentang } from '@/lib/client/form';
import { refreshPage } from '@/lib/refresh';

const kosong = { name:'', ip:'', username:'', password:'', port:'8728', remote_port:'18080' };

export default function RouterForm({onSuccess,onCancel}:any){
 const form = useForm({
  defaultValues: kosong,
  onSubmit: async ({ value }) => {
   try{ const r=await apiFetch('/api/routers',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'Router disimpan'); form.reset(); onSuccess?.(); refreshPage(); }catch{toast.error('Gagal')}
  },
 });
 return (<form onSubmit={e=>{e.preventDefault(); void form.handleSubmit();}} className="grid gap-3 sm:grid-cols-2" noValidate>
 <TextField form={form} name="name" id="r-name" label="Lokasi / Site" placeholder="Router Utama" validators={{onChange:wajib('Lokasi / Site')}}/>
 <TextField form={form} name="ip" id="r-ip" label="IP Address" placeholder="192.168.88.1" validators={{onChange:wajib('IP Address')}}/>
 <TextField form={form} name="username" id="r-user" label="Username API" validators={{onChange:wajib('Username API')}}/>
 <TextField form={form} name="password" id="r-pass" label="Password API" type="password" validators={{onChange:wajib('Password API')}}/>
 <TextField form={form} name="port" id="r-port" label="Port API" type="number" min="1" max="65535" validators={{onChange:angkaRentang('Port API',1,65535)}}/>
 <TextField form={form} name="remote_port" id="r-rport" label="Port Remote Pelanggan" type="number" min="1024" max="65535" validators={{onChange:angkaRentang('Port Remote Pelanggan',1024,65535)}}/>
 <form.Subscribe selector={(s:any)=>s.isSubmitting}>{(b:boolean)=>(<div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={b}>{b?<Loader2 className="animate-spin"/>:null}Tambah Router</Button>{onCancel?<Button type="button" variant="outline" disabled={b} onClick={onCancel}>Batal</Button>:null}</div>)}</form.Subscribe>
 </form>);
}
