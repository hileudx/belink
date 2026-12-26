import { apiFetch } from '@/lib/client/api';
import { toast } from 'sonner';
import { useForm, useStore } from '@tanstack/react-form';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';
import { TextareaField, wajib } from '@/lib/client/form';
export default function WaTemplatesForm({ cfg }: any) {
  const form = useForm({ defaultValues: { wa_tpl_tagihan: cfg.tpl_tagihan || '', wa_tpl_kwitansi: cfg.tpl_kwitansi || '', wa_tpl_aktivasi: cfg.tpl_aktivasi || '', wa_salam_list: cfg.salam || '' },
    onSubmit: async ({ value }) => { try {
      const r = await apiFetch('/api/wa_templates', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.success === false) { toast.error(d.message || 'Gagal'); return; }
      toast.success(d.message || 'Template disimpan'); refreshPage();
    } catch { toast.error('Gagal'); } } });
  const b = useStore(form.store, (s) => s.isSubmitting);
  const req = (label: string) => ({ onChange: wajib(label), onSubmit: wajib(label) });
  return (<Card><CardHeader><CardTitle>Template Pesan</CardTitle></CardHeader><CardContent>
    <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void form.handleSubmit(); }} className="space-y-4" noValidate>
      <TextareaField form={form} name="wa_tpl_tagihan" id="tpl-tagihan" label="Template Tagihan" rows={4} validators={req('Template Tagihan')} hint="Dikirim ke pelanggan saat tagihan dibuat / dikirim manual." />
      <TextareaField form={form} name="wa_tpl_kwitansi" id="tpl-kwitansi" label="Template Kwitansi" rows={4} validators={req('Template Kwitansi')} hint="Dikirim setelah tagihan lunas." />
      <TextareaField form={form} name="wa_tpl_aktivasi" id="tpl-aktivasi" label="Template Aktivasi" rows={4} validators={req('Template Aktivasi')} hint="Dikirim saat pelanggan baru terdaftar." />
      <TextareaField form={form} name="wa_salam_list" id="tpl-salam" label="Sapaan Pembuka (per baris)" rows={4} />
      <Button type="submit" disabled={b}>{b ? <Loader2 className="animate-spin" /> : null}Simpan Template</Button>
    </form></CardContent></Card>);
}
