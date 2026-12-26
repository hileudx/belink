// Form login: username/password ke API GoBill, tanpa forgot-password/sign-up.
import { apiFetch } from '@/lib/client/api';
import { useState } from 'react';
import { useForm, useStore } from '@tanstack/react-form';
import { FieldError, wajib } from '@/lib/client/form';
import { useRouter } from '@/lib/router';
import { toast } from 'sonner';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export default function LoginForm({ appName, appLogo }: { appName: string; appLogo: string }) {
  const router = useRouter();
  const [showPassword, setShowPassword] = useState(false);
  const form = useForm({
    defaultValues: { username: '', password: '' },
    onSubmit: async ({ value }) => {
      try {
        const res = await apiFetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value) });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.success === false) { toast.error(data.message || 'Login gagal'); return; }
        toast.success('Berhasil masuk');
        router.push('/dashboard');
      } catch { toast.error('Tidak dapat menghubungi server'); }
    },
  });
  const loading = useStore(form.store, (st) => st.isSubmitting);
  return (
    <div className="w-full">
      {appLogo ? <img src={appLogo} alt={appName} className="mb-4 h-10 w-auto object-contain lg:hidden" /> : null}
      <div className="mb-5 sm:mb-8">
        <h1 className="mb-2 text-title-sm font-semibold text-gray-800 sm:text-title-md dark:text-white/90">{appName}</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400">Masuk untuk mengelola billing &amp; pelanggan</p>
      </div>
      <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); void form.handleSubmit(); }} className="space-y-5" noValidate>
        <div>
          <Label htmlFor="username" className="mb-1.5 block">
            Username <span className="text-red-500">*</span>
          </Label>
          <form.Field name="username" validators={{ onChange: wajib('Username'), onSubmit: wajib('Username') }}>{(field) => (<><Input id="username" name="username" autoComplete="username" placeholder="Masukkan username" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} aria-invalid={field.state.meta.errors.length > 0} /><FieldError field={field} /></>)}</form.Field>
        </div>
        <div>
          <Label htmlFor="password" className="mb-1.5 block">
            Password <span className="text-red-500">*</span>
          </Label>
          <form.Field name="password" validators={{ onChange: wajib('Password'), onSubmit: wajib('Password') }}>{(field) => (<>
          <div className="relative">
            <Input id="password" name="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password" placeholder="Masukkan password" value={field.state.value} onBlur={field.handleBlur} onChange={(e) => field.handleChange(e.target.value)} aria-invalid={field.state.meta.errors.length > 0} className="pe-11" />
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Sembunyikan password' : 'Lihat password'}
              className="absolute top-1/2 right-2 -translate-y-1/2 text-gray-500 dark:text-gray-400"
            >
              {showPassword ? <Eye className="size-5 text-current" /> : <EyeOff className="size-5 text-current" />}
            </Button>
          </div>
          <FieldError field={field} />
          </>)}</form.Field>
        </div>
        <div>
          <Button type="submit" size="lg" className="w-full" disabled={loading}>
            {loading ? <Loader2 className="animate-spin" /> : null}
            {loading ? 'Memproses…' : 'Masuk'}
          </Button>
        </div>
      </form>
    </div>
  );
}
