import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Loader2 } from 'lucide-react';
import { refreshPage } from '@/lib/refresh';

export async function apiPost(url: string, body: any) {
  const res = await apiFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

export function FormError({ error }: { error?: string }) {
  if (!error) return null;
  return <p className="text-sm text-destructive">{error}</p>;
}

export function SubmitButton({ pending, busy, children, ...props }: any) {
  const loading = pending || busy;
  return <Button {...props} disabled={loading || props.disabled}>{loading ? <Loader2 className="animate-spin" /> : null}{children}</Button>;
}

export function useAction() {
  const [pending, setPending] = React.useState(false);
  async function run(fn: () => Promise<{ ok: boolean; data: any }>, okMsg?: string) {
    setPending(true);
    try {
      const { ok, data } = await fn();
      if (!ok || data.success === false) { toast.error(data.message || 'Gagal'); return false; }
      if (okMsg || data.message) toast.success(okMsg || data.message);
      refreshPage();
      return true;
    } catch (e: any) { toast.error(e.message || 'Gagal'); return false; }
    finally { setPending(false); }
  }
  return { pending, run };
}

export function PageHead({ eyebrow, title, desc, children }: any) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div>
        {eyebrow ? <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{eyebrow}</p> : null}
        <h1 className="text-[28px] leading-tight font-bold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">{title}</h1>
        {desc ? <p className="text-sm text-muted-foreground">{desc}</p> : null}
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}

export function EmptyState({ children }: any) {
  return <div className="rounded-md border border-dashed p-8 text-center text-sm text-muted-foreground">{children}</div>;
}

// --- Native mobile list (HP): kartu membulat menggantikan tabel sempit ---
export function MobileCards({ children }: { children: React.ReactNode }) {
  return <div className="space-y-3 md:hidden">{children}</div>;
}
export function MobileCard({ title, subtitle, badge, children, actions }: { title: React.ReactNode; subtitle?: React.ReactNode; badge?: React.ReactNode; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="rounded-3xl border border-sky-100 bg-white/80 p-4 shadow-[0_2px_10px_rgba(2,132,199,0.06)] dark:border-sky-900/50 dark:bg-white/5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[17px] leading-snug font-semibold break-words">{title}</div>
          {subtitle ? <div className="mt-0.5 text-sm break-words text-muted-foreground">{subtitle}</div> : null}
        </div>
        {badge ? <div className="flex shrink-0 flex-col items-end gap-1">{badge}</div> : null}
      </div>
      {children}
      {actions ? <div className="mt-3 flex flex-wrap items-center gap-2 [&_button]:min-h-11">{actions}</div> : null}
    </div>
  );
}
export function MobileMeta({ items }: { items: Array<[string, React.ReactNode] | null | undefined | false> }) {
  const list = (items || []).filter((x): x is [string, React.ReactNode] => !!x);
  if (!list.length) return null;
  return (
    <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
      {list.map(([label, value], i) => (
        <div key={i} className="min-w-0">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="font-medium break-words">{value ?? '-'}</dd>
        </div>
      ))}
    </dl>
  );
}
