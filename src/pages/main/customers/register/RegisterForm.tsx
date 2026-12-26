import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { useRouter } from '@/lib/router';
import { toast } from 'sonner';
import { Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useForm, useStore } from '@tanstack/react-form';
import { TextField, FieldError, wajib, nomorWa } from '@/lib/client/form';
import SecretPicker from '@/components/shared/SecretPicker';

export default function RegisterForm({ packages, routers, prefillPppoe, prefillRouterId }: any){
  const router = useRouter();
  // Prefill username PPPoE + router asal (dari PPPoE Belum Terdaftar);
  // router hanya dipilih bila ID-nya benar ada di daftar router.
  const validPrefillRouter = prefillRouterId && (routers||[]).some((r:any)=>String(r.id)===String(prefillRouterId)) ? String(prefillRouterId) : '';
  const [secrets, setSecrets] = React.useState<any[]>([]);
  const [loadingSecrets, setLoadingSecrets] = React.useState(false);
  const [foto, setFoto] = React.useState<File | null>(null);
  const [fotoPreview, setFotoPreview] = React.useState('');
  const [secretOpen, setSecretOpen] = React.useState(false);
  function pilihFoto(e: any) { const file = e.target.files?.[0] || null; setFoto(file); if (fotoPreview) URL.revokeObjectURL(fotoPreview); setFotoPreview(file ? URL.createObjectURL(file) : ''); }
  async function loadSecrets(rid:string){
    if(!rid){ setSecrets([]); return; }
    setLoadingSecrets(true);
    try{ const r=await apiFetch(`/api/ppp_secrets?router_id=${rid}`); const d=await r.json().catch(()=>({}));
      if(d.success) setSecrets(d.secrets||[]); else { toast.error(d.message||'Gagal ambil secret'); setSecrets([]); }
    }catch{ toast.error('Gagal konek server'); } finally{ setLoadingSecrets(false); }
  }
  const form = useForm({
    defaultValues: { name:'', address:'', phone:'', username_pppoe: prefillPppoe||'', router_id: validPrefillRouter, package_id:'' },
    onSubmit: async ({ value }) => {
      const fd = new FormData();
      fd.append('name', value.name); fd.append('address', value.address||''); fd.append('phone', value.phone||'');
      // Password PPPoE tidak dikirim: password default sama dengan username
      // (keputusan pemilik); secret lama passwordnya tidak diubah.
      fd.append('username_pppoe', value.username_pppoe||''); fd.append('password_pppoe', '');
      if (value.router_id) fd.append('router_id', String(value.router_id));
      fd.append('package_id', String(value.package_id||''));
      if (foto) fd.append('foto_rumah', foto);
      const res = await apiFetch('/api/customers', { method: 'POST', body: fd }).catch(() => null);
      const data = res ? await res.json().catch(() => ({})) : {};
      const ok = !!res?.ok;
      if(!ok||data.success===false){ toast.error(data.message||'Gagal menambahkan'); return; }
      const newId = data.id ?? data.customer_id;
      toast.success(data.message||'Pelanggan ditambahkan');
      if(newId){ window.location.replace(`/customers/detail?id=${newId}`); } else { router.push('/customers?status=aktif'); }
    },
  });
  const routerId = useStore(form.store, (s:any)=>s.values.router_id);
  return (
    <Card className="max-w-3xl">
      <CardHeader><CardTitle>Form Registrasi</CardTitle><CardDescription>WA aktivasi otomatis diantrekan bila gateway aktif.</CardDescription></CardHeader>
      <CardContent>
        <form onSubmit={e=>{e.preventDefault(); void form.handleSubmit();}} className="grid gap-4 sm:grid-cols-2" noValidate>
          {prefillPppoe?<p className="rounded-md border bg-muted/50 px-3 py-2 text-sm sm:col-span-2">Mendaftarkan sesi PPPoE <span className="font-mono font-medium">{prefillPppoe}</span>{validPrefillRouter?' dari router asal sesi tersebut':''} — lengkapi nama &amp; paket, lalu simpan.</p>:null}
          <TextField form={form} name="name" id="r-name" label="Nama Pelanggan *" className="sm:col-span-2" validators={{onChange:wajib('Nama Pelanggan')}}/>
          <TextField form={form} name="address" id="r-address" label="Alamat" className="sm:col-span-2"/>
          <TextField form={form} name="phone" id="r-phone" label="WhatsApp" placeholder="08xxxxxxxxxx" validators={{onChange:nomorWa}}/>
          <form.Field name="package_id" validators={{onChange:wajib('Paket')}}>{(field:any)=>(
            <div className="space-y-1.5"><Label htmlFor="r-paket">Paket *</Label><Select value={field.state.value||undefined} onValueChange={v=>field.handleChange(v)}><SelectTrigger id="r-paket"><SelectValue placeholder="Pilih paket" /></SelectTrigger><SelectContent>{packages.map((p:any)=><SelectItem key={p.id} value={String(p.id)}>{p.nama_paket}</SelectItem>)}</SelectContent></Select><FieldError field={field}/></div>
          )}</form.Field>
          <form.Field name="router_id">{(field:any)=>(
            <div className="space-y-1.5"><Label htmlFor="r-router">Router</Label><Select value={field.state.value||undefined} onValueChange={v=>{ field.handleChange(v); loadSecrets(v); }}><SelectTrigger id="r-router"><SelectValue placeholder="Pilih router (opsional)" /></SelectTrigger><SelectContent>{routers.map((r:any)=><SelectItem key={r.id} value={String(r.id)}>{r.lokasi_site||r.ip_address}</SelectItem>)}</SelectContent></Select></div>
          )}</form.Field>
          <form.Field name="username_pppoe">{(field:any)=>(
            <div className="relative space-y-1.5">
              <Label htmlFor="r-pppoe">ID Pelanggan</Label>
              <div className="flex gap-2">
                <Input id="r-pppoe" value={field.state.value} onBlur={()=>{ field.handleBlur(); setSecretOpen(false); }} onFocus={()=>{ if(secrets.length) setSecretOpen(true); }} onChange={e=>{ field.handleChange(e.target.value); if(secrets.length) setSecretOpen(true); }} placeholder="Kosong = otomatis / pilih dari MikroTik" autoComplete="off" />
                <Button type="button" variant="outline" size="icon" title="Muat secret dari MikroTik" aria-label="Muat secret dari MikroTik" disabled={loadingSecrets||!routerId} onClick={()=>loadSecrets(routerId)}>{loadingSecrets?<Loader2 className="animate-spin h-4 w-4"/>:<RefreshCw className="h-4 w-4"/>}</Button>
              </div>
              {secretOpen && secrets.length ? (
                <div className="absolute left-0 right-10 top-full z-20 mt-1 rounded-md border bg-popover shadow-md">
                  <SecretPicker secrets={secrets} filter={field.state.value} onPick={(name)=>{ field.handleChange(name); setSecretOpen(false); }} />
                </div>
              ) : null}
              {secrets.length?<p className="text-xs text-muted-foreground">{secrets.length} secret termuat dari MikroTik — pilih yang sudah ada, atau kosongkan agar sistem membuat secret baru saat registrasi.</p>:null}
            </div>
          )}</form.Field>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="r-foto">Foto Rumah Pelanggan <span className="font-normal text-muted-foreground">(opsional)</span></Label>
            <Input id="r-foto" type="file" accept="image/png,image/jpeg,image/gif,image/webp" onChange={pilihFoto} />
            <p className="text-xs text-muted-foreground">PNG/JPG/GIF/WebP, maks 5 MB. Boleh dikosongkan.</p>
            {fotoPreview ? <div className="flex items-center gap-3 pt-1"><img src={fotoPreview} alt="Preview foto rumah" className="h-20 w-28 rounded-md border object-cover" /><Button type="button" size="sm" variant="outline" onClick={() => { setFoto(null); setFotoPreview(''); const el = document.getElementById('r-foto') as HTMLInputElement | null; if (el) el.value = ''; }}>Hapus foto</Button></div> : null}
          </div>
          <p className="text-xs text-muted-foreground sm:col-span-2">ID Pelanggan adalah username PPPoE di MikroTik, dan password PPPoE-nya sama dengan ID tersebut. Kosongkan ID bila ingin dibuat otomatis dengan format tahunbulantanggaljammenitdetik (mis. 20261224133009); passwordnya mengikuti ID itu. Bila secret sudah ada di MikroTik, password lamanya tidak diubah.</p>
          <form.Subscribe selector={(s:any)=>s.isSubmitting}>{(busy:boolean)=>(<div className="flex gap-2 sm:col-span-2 pt-2"><Button type="submit" disabled={busy}>{busy?<Loader2 className="animate-spin"/>:null}Tambah Pelanggan</Button></div>)}</form.Subscribe>
        </form>
      </CardContent>
    </Card>
  );
}
