import * as React from 'react'; import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"; import { Button } from "@/components/ui/button"; import { Input } from "@/components/ui/input"; import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"; import { Switch } from "@/components/ui/switch"; import { Loader2 } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useForm, useStore } from '@tanstack/react-form';
import { FieldError, angkaRentang } from '@/lib/client/form';
import { apiSend, useApiMutation } from '@/lib/client/query';
import { formatTanggal, rupiah } from '@/lib/client/format';

// Form terkendali dari halaman: `preview` selalu hasil fetch untuk
// periode/scope yang sama dengan `fields` (lihat page.tsx). Selama
// `stale` (memuat/gagal/parameter baru berubah) eksekusi dinonaktifkan.
export default function MassForm({opts,tglDefault,waOn,fields,setFields,preview,loading,stale,previewErr,onRetry}:any){

 const [confirmOpen,setConfirmOpen]=React.useState(false);
 const dueForm=useForm({defaultValues:{tgl:String(tglDefault)},onSubmit:async({value})=>{await saveDue(value.tgl);}});
 const due=useStore(dueForm.store,(st)=>st.isSubmitting);
 const f=fields; const setF=(patch:any)=>setFields((s:any)=>({...s,...patch}));
 const count=preview?.count||0; const total=preview?.total||0; const waCount=preview?.waCount||0;
 const scopeLabel={aktif:'Aktif saja',isolir:'Isolir saja',semua:'Aktif + Isolir'}[f.scope as 'aktif'|'isolir'|'semua']||f.scope;
 const executeMutation=useApiMutation(async()=>apiSend('/api/inv_mass_generate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(f)}),[['invoices'],['dashboard'],['customers'],['wa-logs'],['invoices-massdata']]);
 const b=executeMutation.isPending;
 const bisaEksekusi=!b&&!stale&&count>0&&!!f.batas_bayar;
 async function execute(){
   if(!bisaEksekusi) return;
   try{ const d=await executeMutation.mutateAsync(); setConfirmOpen(false); toast.success(d.message||'Tagihan dibuat.'); }
   catch(e:any){ toast.error(e?.status? (e.message||'Gagal membuat tagihan.') : 'Gagal menghubungi server. Periksa daftar tagihan sebelum mencoba lagi.'); }
 }
 async function saveDue(tgl:string){ try{ const d=await apiSend('/api/inv_mass_default_due',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({batas_tgl:Number(tgl),periode:f.periode})}); toast.success(d.message||'OK'); const t=Math.max(1,Math.min(28,Number(tgl)||1)); setF({batas_bayar:`${f.periode}-${String(t).padStart(2,'0')}`}); }catch(e:any){toast.error(e?.message||'Gagal')} }
 return (<div className="space-y-4">
 <Card><CardHeader><CardTitle>Buat tagihan ({stale?'…':count} pelanggan)</CardTitle></CardHeader><CardContent><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
 <div className="space-y-1.5"><Label>Periode</Label><Select value={f.periode} onValueChange={v=>setF({periode:v})}><SelectTrigger aria-label="Periode tagihan"><SelectValue/></SelectTrigger><SelectContent>{opts.map((o:string)=><SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent></Select></div>
 <div className="space-y-1.5"><Label htmlFor="m-batas">Jatuh Tempo</Label><Input id="m-batas" type="date" value={f.batas_bayar} onChange={e=>setF({batas_bayar:e.target.value})} required/>{f.batas_bayar?<p className="text-xs text-muted-foreground">Jatuh tempo: {formatTanggal(f.batas_bayar)}</p>:<p className="text-xs text-destructive" role="alert">Jatuh Tempo wajib diisi</p>}</div>
 <div className="space-y-1.5"><Label>Scope Pelanggan</Label><Select value={f.scope} onValueChange={v=>setF({scope:v})}><SelectTrigger aria-label="Scope pelanggan"><SelectValue/></SelectTrigger><SelectContent><SelectItem value="aktif">Aktif saja</SelectItem><SelectItem value="isolir">Isolir saja</SelectItem><SelectItem value="semua">Aktif + Isolir</SelectItem></SelectContent></Select></div>
 <div className="space-y-1.5"><Label>Kirim WA Tagihan</Label><div className="flex h-9 items-center gap-2"><Switch checked={f.wa===1} onCheckedChange={v=>setF({wa:v?1:0})} aria-label="Antrekan WA tagihan"/><span className="text-sm text-muted-foreground">Antrekan WA</span></div>{!waOn?<p className="text-xs text-muted-foreground">Gateway WA nonaktif — pesan tetap masuk antrean dan terkirim setelah WA diaktifkan.</p>:null}</div>
 <div>
   <Button type="button" disabled={!bisaEksekusi} onClick={()=>setConfirmOpen(true)}>{loading?<Loader2 className="animate-spin"/>:null}Buat {stale?'…':count} Tagihan</Button>
   {previewErr?<p className="mt-1 text-xs text-destructive">Pratinjau gagal dimuat. <button type="button" className="underline" onClick={onRetry}>Coba lagi</button></p>
    :stale?<p className="mt-1 text-xs text-muted-foreground">Menunggu pratinjau sinkron dengan periode/scope…</p>
    :!count?<p className="mt-1 text-xs text-muted-foreground">Tidak ada pelanggan yang perlu dibuatkan tagihan pada pratinjau ini.</p>:null}
 </div>
 </div></CardContent></Card>
 <Card><CardHeader><CardTitle>Tanggal Jatuh Tempo Default</CardTitle></CardHeader><CardContent><form onSubmit={(e)=>{e.preventDefault();e.stopPropagation();void dueForm.handleSubmit();}} className="flex flex-wrap items-end gap-3" noValidate><dueForm.Field name="tgl" validators={{onChange:angkaRentang('Tanggal jatuh tempo default',1,28),onSubmit:angkaRentang('Tanggal jatuh tempo default',1,28)}}>{(field)=>(<div className="space-y-1.5"><Label htmlFor="m-tgl">Setiap tanggal</Label><Input id="m-tgl" type="number" min="1" max="28" className="w-28" value={field.state.value} onBlur={field.handleBlur} onChange={e=>field.handleChange(e.target.value)} aria-invalid={field.state.meta.errors.length>0}/><FieldError field={field}/></div>)}</dueForm.Field><Button type="submit" variant="outline" disabled={due}>Simpan Default</Button></form></CardContent></Card>
 <Dialog open={confirmOpen} onOpenChange={(o:boolean)=>{ if(!b) setConfirmOpen(o); }}>
  <DialogContent>
   <DialogHeader><DialogTitle>Buat Tagihan Massal?</DialogTitle>
   <DialogDescription>Periksa ringkasan berikut — sesuai pratinjau yang sedang tampil.</DialogDescription></DialogHeader>
   <dl className="space-y-1.5 text-sm">
    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Periode</dt><dd className="font-medium">{f.periode}</dd></div>
    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Scope pelanggan</dt><dd className="font-medium">{scopeLabel}</dd></div>
    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Jatuh tempo</dt><dd className="font-medium">{formatTanggal(f.batas_bayar)}</dd></div>
    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Jumlah tagihan dibuat</dt><dd className="font-medium">{count} tagihan</dd></div>
    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">Total nominal</dt><dd className="font-medium">{rupiah(total)}</dd></div>
    <div className="flex justify-between gap-4"><dt className="text-muted-foreground">WA tagihan</dt><dd className="font-medium">{f.wa===1?`Diantrekan ke ${waCount} penerima`:'Tidak dikirim'}</dd></div>
   </dl>
   {f.wa===1&&count>waCount?<p className="text-xs text-muted-foreground">{count-waCount} pelanggan tanpa nomor WA valid tidak menerima pesan.</p>:null}
   {f.wa===1&&!waOn?<p className="text-xs text-muted-foreground">Gateway WA sedang nonaktif — pesan tetap masuk antrean dan terkirim setelah WA diaktifkan.</p>:null}
   <DialogFooter>
    <Button type="button" variant="outline" disabled={b} onClick={()=>setConfirmOpen(false)}>Batal</Button>
    <Button type="button" disabled={!bisaEksekusi} onClick={execute}>{b?<Loader2 className="animate-spin"/>:null}Ya, Buat {count} Tagihan</Button>
   </DialogFooter>
  </DialogContent>
 </Dialog>
 </div>);
}
