import { apiFetch } from '@/lib/client/api';
import { toast } from 'sonner';
import { useForm, useStore } from '@tanstack/react-form';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';
import { TextField, urlOpsional, wajib } from '@/lib/client/form';
export default function OltForm({ onSuccess, onCancel }: any) {
  const form = useForm({ defaultValues: { nama: '', lokasi: '', url: '' },
    onSubmit: async ({ value }) => { try {
      const r = await apiFetch('/api/olts', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.success === false) { toast.error(d.message || 'Gagal'); return; }
      toast.success(d.message || 'OLT disimpan'); form.reset(); onSuccess?.(); refreshPage();
    } catch { toast.error('Gagal'); } } });
  const b = useStore(form.store, (s) => s.isSubmitting);
  return (<form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void form.handleSubmit(); }} className="grid gap-3 sm:grid-cols-2" noValidate>
    <TextField form={form} name="nama" id="o-nama" label="Nama OLT" placeholder="OLT Site A" validators={{ onChange: wajib('Nama OLT'), onSubmit: wajib('Nama OLT') }} />
    <TextField form={form} name="lokasi" id="o-lokasi" label="Lokasi" placeholder="RT 02 / Kelurahan" />
    <TextField form={form} name="url" id="o-url" label="URL Remote" placeholder="http://192.168.8.50:8080" className="sm:col-span-2" validators={{ onChange: urlOpsional('URL Remote'), onSubmit: urlOpsional('URL Remote') }} />
    <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={b}>{b ? <Loader2 className="animate-spin" /> : null}Tambah OLT</Button>{onCancel ? <Button type="button" variant="outline" disabled={b} onClick={onCancel}>Batal</Button> : null}</div>
  </form>);
}
