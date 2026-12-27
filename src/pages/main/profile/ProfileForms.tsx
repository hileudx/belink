import { toast } from 'sonner';
import { apiFetch } from '@/lib/client/api';
import { useForm, useStore } from '@tanstack/react-form';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { TextField, minKarakter, wajib } from '@/lib/client/form';
export default function ProfileForms({ user }: any) {
  const form = useForm({ defaultValues: { old_password: '', new_password: '', confirm_password: '' },
    onSubmit: async ({ value }) => { try {
      const r = await apiFetch('/api/profile/password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.success === false) { toast.error(d.message || 'Gagal mengganti password.'); return; }
      toast.success('Password berhasil diperbarui. Sesi di perangkat lain telah dikeluarkan.'); form.reset();
    } catch { toast.error('Gagal menghubungi server.'); } } });
  const b = useStore(form.store, (s) => s.isSubmitting);
  const cocok = ({ value, fieldApi }: any) => value !== fieldApi.form.getFieldValue('new_password') ? 'Konfirmasi password baru tidak cocok.' : undefined;
  return (<div className="grid gap-6 lg:grid-cols-2"><Card>
    <CardHeader><CardTitle>Ubah Password</CardTitle><CardDescription>{user.name} ({user.username})</CardDescription></CardHeader>
    <CardContent><form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void form.handleSubmit(); }} className="space-y-3" noValidate>
      <TextField form={form} name="old_password" id="pf-old" label="Password Lama" type="password" autoComplete="current-password" validators={{ onChange: wajib('Password Lama'), onSubmit: wajib('Password Lama') }} />
      <TextField form={form} name="new_password" id="pf-new" label="Password Baru (minimal 6 karakter)" type="password" autoComplete="new-password" validators={{ onChange: minKarakter('Password baru', 6), onSubmit: minKarakter('Password baru', 6) }} />
      <TextField form={form} name="confirm_password" id="pf-conf" label="Konfirmasi Password Baru" type="password" autoComplete="new-password" validators={{ onChange: cocok, onSubmit: cocok }} />
      <Button type="submit" disabled={b}>{b ? <Loader2 className="animate-spin" /> : null}Ubah Password</Button>
    </form></CardContent></Card></div>);
}
