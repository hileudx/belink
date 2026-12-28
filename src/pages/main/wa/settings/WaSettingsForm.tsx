import { apiFetch } from '@/lib/client/api';
import * as React from 'react'; import { toast } from 'sonner'; import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch"; import { Loader2 } from 'lucide-react';
import { useForm } from '@tanstack/react-form';
import { TextField, angkaRentang, urlOpsional } from '@/lib/client/form';
import { refreshPage } from '@/lib/refresh';

export default function WaSettingsForm({cfg}:any){ const [test,setTest]=React.useState('');
 const form = useForm({
  defaultValues: { wa_gateway_mode:cfg.mode||'gowa', wa_enabled:!!cfg.enabled, wa_api_url:cfg.url||'', wa_api_token:cfg.token||'', wa_device_id:cfg.device||'', wa_delay_detik:String(cfg.delay??15), wa_jitter_detik:String(cfg.jitter??10), wa_max_per_run:String(cfg.maxrun??20), wa_jam_mulai:cfg.mulai||'07:00', wa_jam_selesai:cfg.selesai||'21:00', wa_public_base:cfg.public_base||'', wa_kwitansi_image:!!cfg.img },
  onSubmit: async ({ value }) => {
   try{ const r=await apiFetch('/api/wa_settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Gagal');return;} toast.success(d.message||'Pengaturan disimpan'); refreshPage(); }catch{toast.error('Gagal')}
  },
 });
 async function sendTest(){ if(!test.trim()){toast.error('Isi nomor tujuan tes.');return;} try{ const r=await apiFetch('/api/wa_settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'test',test_target:test})}); const d=await r.json().catch(()=>({})); if(!r.ok||d.success===false){toast.error(d.message||'Tes gagal');return;} toast.success(d.message||'Terkirim'); }catch{toast.error('Gagal')} }
 return (<div className="space-y-4">
 <Card><CardHeader><CardTitle>Konfigurasi Gateway</CardTitle></CardHeader><CardContent><form onSubmit={e=>{e.preventDefault(); void form.handleSubmit();}} className="space-y-4" noValidate>
 <form.Field name="wa_gateway_mode">{(field:any)=>(<div className="space-y-1.5"><Label htmlFor="wa-mode">Mode Gateway</Label><select id="wa-mode" aria-label="Mode gateway WhatsApp" className="flex h-11 w-full rounded-lg border border-input bg-transparent px-3 text-base sm:h-10 sm:text-sm" value={field.state.value} onChange={e=>field.handleChange(e.target.value)}><option value="gowa">GOWA (gateway terpisah)</option><option value="baileys">Baileys langsung di Belink</option></select><p className="text-sm text-muted-foreground">Baileys: scan QR di tab Sambungkan, sesi tersimpan di server Belink. Selama Baileys belum terhubung, kiriman otomatis fallback ke GOWA di bawah.</p></div>)}</form.Field>
 <form.Field name="wa_enabled">{(field:any)=>(<div className="space-y-1.5"><Label htmlFor="wa-enabled">Gateway WhatsApp Aktif</Label><div className="flex h-9 items-center"><Switch id="wa-enabled" aria-label="Gateway WhatsApp aktif" checked={field.state.value} onCheckedChange={v=>field.handleChange(v)}/></div></div>)}</form.Field>
 <div className="grid gap-3 sm:grid-cols-2">
 <TextField form={form} name="wa_api_url" id="wa-url" label="Base URL GOWA" placeholder="http://127.0.0.1:3000" validators={{onChange:urlOpsional('Base URL GOWA')}}/>
 <TextField form={form} name="wa_api_token" id="wa-token" label="Token / Basic Auth" type="password" autoComplete="off" placeholder={cfg.has_token?'Token tersimpan — isi hanya bila ingin mengganti':'Isi token / basic auth GOWA'}/>
 <TextField form={form} name="wa_device_id" id="wa-dev" label="Device ID"/>
 </div>
 <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
 <TextField form={form} name="wa_delay_detik" id="wa-delay" label="Jeda antar pesan (detik)" type="number" min="0" max="3600" validators={{onChange:angkaRentang('Jeda antar pesan',0,3600)}}/>
 <TextField form={form} name="wa_jitter_detik" id="wa-jit" label="Jitter (detik)" type="number" min="0" max="3600" validators={{onChange:angkaRentang('Jitter',0,3600)}}/>
 <TextField form={form} name="wa_max_per_run" id="wa-max" label="Maks. per run" type="number" min="1" max="500" validators={{onChange:angkaRentang('Maks. per run',1,500)}}/>
 <TextField form={form} name="wa_public_base" id="wa-base" label="Public Base URL" placeholder="https://domain-anda" validators={{onChange:urlOpsional('Public Base URL')}}/>
 <TextField form={form} name="wa_jam_mulai" id="wa-mulai" label="Jam Mulai Kirim" type="time"/>
 <TextField form={form} name="wa_jam_selesai" id="wa-selesai" label="Jam Selesai Kirim" type="time"/>
 <form.Field name="wa_kwitansi_image">{(field:any)=>(<div className="space-y-1.5"><Label htmlFor="wa-kwitansi-image">Kwitansi Gambar</Label><div className="flex h-9 items-center"><Switch id="wa-kwitansi-image" aria-label="Kwitansi gambar" checked={field.state.value} onCheckedChange={v=>field.handleChange(v)}/></div></div>)}</form.Field>
 </div>
 <form.Subscribe selector={(s:any)=>s.isSubmitting}>{(b:boolean)=>(<Button type="submit" disabled={b}>{b?<Loader2 className="animate-spin"/>:null}Simpan Pengaturan</Button>)}</form.Subscribe>
 </form></CardContent></Card>
 <Card><CardHeader><CardTitle>Tes Kirim</CardTitle></CardHeader><CardContent><div className="flex flex-wrap items-end gap-3"><div className="space-y-1.5"><Label htmlFor="wa-test">Nomor Tujuan</Label><Input id="wa-test" value={test} onChange={e=>setTest(e.target.value)} placeholder="081234567890"/></div><Button type="button" variant="outline" onClick={sendTest}>Kirim Tes</Button></div></CardContent></Card>
 </div>);
}
