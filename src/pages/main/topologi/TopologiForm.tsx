import { apiFetch } from '@/lib/client/api';
import { toast } from 'sonner';
import { useForm, useStore } from '@tanstack/react-form';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';
import { TextField, koordinatOpsional, wajib } from '@/lib/client/form';
export default function TopologiForm({ onSuccess, onCancel }: any) {
  const form = useForm({ defaultValues: { nama_odp: '', koordinat: '' },
    onSubmit: async ({ value }) => { try {
      const r = await apiFetch('/api/topologi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.success === false) { toast.error(d.message || 'Gagal'); return; }
      toast.success(d.message || 'ODP disimpan'); form.reset(); onSuccess?.(); refreshPage();
    } catch { toast.error('Gagal'); } } });
  const b = useStore(form.store, (s) => s.isSubmitting);
  return (<form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void form.handleSubmit(); }} className="grid gap-3 sm:grid-cols-2" noValidate>
    <TextField form={form} name="nama_odp" id="odp-nama" label="Nama ODP" placeholder="ODP-A1" validators={{ onChange: wajib('Nama ODP'), onSubmit: wajib('Nama ODP') }} />
    <TextField form={form} name="koordinat" id="odp-koor" label="Koordinat (lat, lng)" placeholder="-7.123, 110.456" validators={{ onChange: koordinatOpsional, onSubmit: koordinatOpsional }} />
    <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={b}>{b ? <Loader2 className="animate-spin" /> : null}Tambah ODP</Button>{onCancel ? <Button type="button" variant="outline" disabled={b} onClick={onCancel}>Batal</Button> : null}</div>
  </form>);
}
