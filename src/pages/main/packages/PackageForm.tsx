import { apiFetch } from '@/lib/client/api';
import { toast } from 'sonner'; import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"; import { Loader2 } from 'lucide-react';
import { useForm, useStore } from '@tanstack/react-form';
import { TextField, wajib, angkaRentang } from '@/lib/client/form';
import { refreshPage } from '@/lib/refresh';

const kosong = { name:'', price:'', mikrotik_profile:'default', tipe:'pppoe', durasi:'' };

export default function PackageForm({profiles, hotspotProfiles, onSuccess, onCancel}:any){
 const form = useForm({
  defaultValues: kosong,
  onSubmit: async ({ value }) => {
   try{ const r=await apiFetch('/api/packages',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'Paket disimpan'); form.reset(); onSuccess?.(); refreshPage(); }catch{toast.error('Gagal')}
  },
 });
 const tipe = useStore(form.store, (s:any)=>s.values.tipe);
 const isHotspot = tipe==='hotspot';
 const profileList = isHotspot ? (hotspotProfiles||[]) : (profiles||[]);
 return (<form onSubmit={e=>{e.preventDefault(); void form.handleSubmit();}} className="grid gap-3 sm:grid-cols-2" noValidate>
 <TextField form={form} name="name" id="p-name" label="Nama Paket" placeholder="Paket 10 Mbps / Hotspot 12 Jam" validators={{onChange:wajib('Nama Paket')}}/>
 <TextField form={form} name="price" id="p-price" label="Harga (Rp)" type="number" min="0" validators={{onChange:angkaRentang('Harga',0,Number.MAX_SAFE_INTEGER)}}/>
 <form.Field name="tipe">{(field:any)=>(
  <div className="space-y-1.5"><Label>Tipe Paket</Label><Select value={field.state.value} onValueChange={v=>{ field.handleChange(v); form.setFieldValue('mikrotik_profile','default'); if(v!=='hotspot') form.setFieldValue('durasi',''); }}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent><SelectItem value="pppoe">PPPoE (pelanggan bulanan)</SelectItem><SelectItem value="hotspot">Hotspot (voucher)</SelectItem></SelectContent></Select></div>
 )}</form.Field>
 <form.Field name="mikrotik_profile">{(field:any)=>(
  <div className="space-y-1.5"><Label>{isHotspot?'Profile Hotspot (User Profile)':'Profile MikroTik (PPP)'}</Label>{profileList?.length?<Select value={field.state.value} onValueChange={v=>field.handleChange(v)}><SelectTrigger><SelectValue/></SelectTrigger><SelectContent>{profileList.map((p:string)=><SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent></Select>:<Input value={field.state.value} onChange={e=>field.handleChange(e.target.value)} placeholder="default"/>}{isHotspot?<p className="text-xs text-muted-foreground">Profile user hotspot di MikroTik (/ip hotspot user profile).</p>:null}</div>
 )}</form.Field>
 {isHotspot?<div className="space-y-1.5"><TextField form={form} name="durasi" id="p-durasi" label="Masa Berlaku (kalender)" placeholder="12h, 1d, 30d"/><p className="text-xs text-muted-foreground">Sejak login pertama. Format: w=minggu, d=hari, h=jam, m=menit. Kosongkan untuk tanpa batas.</p></div>:null}
 <form.Subscribe selector={(s:any)=>s.isSubmitting}>{(b:boolean)=>(<div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={b}>{b?<Loader2 className="animate-spin"/>:null}Tambah Paket</Button>{onCancel?<Button type="button" variant="outline" disabled={b} onClick={onCancel}>Batal</Button>:null}</div>)}</form.Subscribe>
 </form>);
}
