import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { Link, useSearchParams } from '@/lib/router';
import { toast } from 'sonner';
import { ArrowLeft, Hourglass, MonitorSmartphone, Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';

// Halaman khusus saat remote pelanggan sedang dipakai user lain:
// siapa yang sedang remote (nama user saja), sisa waktu sesi hitung
// mundur live, tombol kembali, dan jalan lanjut remote begitu bebas.
// Status dipolling tiap 2 detik: pemilik bisa memperpanjang sesi
// (maks 30 menit total) atau selesai lebih awal, hitungan mengikuti.
// Jam dihitung dari server_now agar jam HP yang meleset tidak
// menggeser hitungan.
const SESSION_MS = 5 * 60 * 1000;

function mmss(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}
function jam(iso?: string) {
  if (!iso) return '-';
  return new Date(iso).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}
// Tombol kembali hanya ke path internal yang dikenal.
function safeBack(raw: string | null) {
  const back = raw || '';
  if (/^\/customers\/detail\?id=\d+$/.test(back)) return back;
  if (back === '/unmanaged' || back === '/customers') return back;
  return '/customers';
}

function Inner() {
  const sp = useSearchParams()[0];
  const routerId = Number(sp?.get('router_id') || 0);
  const customerId = Number(sp?.get('customer_id') || 0);
  const username = sp?.get('username') || '';
  const back = safeBack(sp?.get('back'));
  const [status, setStatus] = React.useState<any>(null);
  const [offset, setOffset] = React.useState(0); // server - lokal
  const [now, setNow] = React.useState(() => Date.now());
  const [starting, setStarting] = React.useState(false);
  const [active, setActive] = React.useState(false);
  const [loadError, setLoadError] = React.useState('');

  const poll = React.useCallback(async () => {
    if (!routerId) return;
    try {
      const res = await apiFetch(`/api/remote_status?router_id=${routerId}`);
      const d = await res.json().catch(() => ({}));
      if (!res.ok || d.success === false) { setLoadError(d.message || 'Gagal membaca status remote.'); return; }
      setLoadError('');
      if (d.server_now) setOffset(new Date(d.server_now).getTime() - Date.now());
      setStatus(d);
    } catch { setLoadError('Gagal menghubungi server.'); }
  }, [routerId]);

  React.useEffect(() => {
    void poll();
    const t = setInterval(() => { void poll(); }, 2000);
    return () => clearInterval(t);
  }, [poll]);
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);

  async function start() {
    setStarting(true);
    try {
      const body = customerId ? { customer_id: customerId } : { username, router_id: routerId };
      const res = await apiFetch('/api/remote_customer', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const d = await res.json().catch(() => ({}));
      if (d.locked) { toast.warning(d.message || 'Remote baru saja dipakai user lain.'); void poll(); return; }
      if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal remote'); return; }
      toast.success(d.message);
      setActive(true);
      if (d.url) window.open(d.url, '_blank', 'noopener,noreferrer');
    } catch { toast.error('Gagal menghubungi server'); } finally { setStarting(false); }
  }
  async function release() {
    try {
      const res = await apiFetch('/api/remote_release', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ router_id: routerId }) });
      const d = await res.json().catch(() => ({}));
      if (d.locked) { setActive(false); toast.warning(d.message || 'Sesi remote sudah diambil alih user lain.'); void poll(); return; }
      if (!res.ok || d.success === false) { toast.error(d.message || 'Gagal melepas remote'); return; }
      toast.success(d.message);
      setActive(false);
      void poll();
    } catch { toast.error('Gagal menghubungi server'); }
  }

  const lock = status?.lock;
  const locked = !!status?.locked;
  const free = !!status && !locked;
  const remaining = lock?.expires_at ? new Date(lock.expires_at).getTime() - (now + offset) : 0;
  const hardRemaining = lock?.hard_deadline ? new Date(lock.hard_deadline).getTime() - (now + offset) : 0;
  const pct = Math.min(100, Math.max(0, (remaining / SESSION_MS) * 100));

  return (
    <div className="stagger mx-auto w-full max-w-xl space-y-4 sm:space-y-6">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground sm:text-xs sm:tracking-wide">Remote Pelanggan</p>
        <h1 className="mt-0.5 text-xl leading-tight font-semibold tracking-tight sm:text-2xl sm:tracking-normal">
          {active ? 'Remote Aktif' : locked ? 'Remote Sedang Dipakai' : 'Remote Bebas'}
        </h1>
      </div>
      <Card className="max-sm:rounded-[1.75rem]">
        <CardContent className="space-y-5 pt-6 text-center">
          {!status && !loadError ? (
            <p className="text-sm text-muted-foreground">Memuat status remote…</p>
          ) : loadError && !status ? (
            <p className="text-sm text-destructive">{loadError}</p>
          ) : active ? (
            <>
              <MonitorSmartphone className="mx-auto h-10 w-10 text-sky-600" />
              <p className="text-sm text-muted-foreground">Modem pelanggan dibuka di tab baru. Sesi 5 menit, klik Mulai Remote lagi untuk memperpanjang (maks 30 menit).</p>
              <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
                <Button type="button" onClick={start} disabled={starting}><MonitorSmartphone className="mr-1.5 h-4 w-4" />{starting ? 'Menghubungkan…' : 'Buka Remote Lagi'}</Button>
                <Button type="button" variant="outline" onClick={release}><Square className="mr-1.5 h-4 w-4" />Selesai Remote</Button>
              </div>
            </>
          ) : locked ? (
            <>
              <Hourglass className="hourglass-spin mx-auto h-10 w-10 text-sky-600" />
              <p className="text-sm text-muted-foreground">
                Router ini sedang diremote oleh <span className="font-semibold text-foreground">{lock?.user || '-'}</span> sejak {jam(lock?.since)}.
                Satu router hanya bisa diremote satu user dalam satu waktu.
              </p>
              <div>
                <p className="text-5xl font-semibold tabular-nums tracking-tight sm:text-6xl" aria-live="off">{mmss(remaining)}</p>
                <p className="mt-1 text-xs text-muted-foreground">sisa waktu sesi berjalan</p>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
                <div className="h-full rounded-full bg-sky-500 transition-[width] duration-300" style={{ width: `${pct}%` }} />
              </div>
              <p className="text-xs text-muted-foreground">
                {lock?.user || 'User tersebut'} bisa memperpanjang sesinya, paling lama sampai {jam(lock?.hard_deadline)} (maks 30 menit total, sisa {mmss(hardRemaining)}).
                Halaman ini menunggu otomatis — begitu bebas, tombol Mulai Remote muncul di sini.
              </p>
            </>
          ) : free ? (
            <>
              <MonitorSmartphone className="mx-auto h-10 w-10 text-emerald-600" />
              <p className="text-sm text-muted-foreground">
                {status?.mine ? 'Sesi remote ini milik Anda dan masih aktif.' : 'Sesi remote sudah bebas. Anda bisa mulai remote sekarang.'}
              </p>
              <Button type="button" onClick={start} disabled={starting} className="w-full sm:w-auto">
                <MonitorSmartphone className="mr-1.5 h-4 w-4" />{starting ? 'Menghubungkan…' : 'Mulai Remote Sekarang'}
              </Button>
            </>
          ) : null}
          {loadError && status ? <p className="text-xs text-destructive">{loadError} Mencoba lagi…</p> : null}
        </CardContent>
      </Card>
      <Button type="button" variant="outline" asChild className="w-full sm:w-auto">
        <Link to={back}><ArrowLeft className="mr-1.5 h-4 w-4" />Kembali</Link>
      </Button>
    </div>
  );
}
export default function Page() {
  return <React.Suspense fallback={<p className="text-sm text-muted-foreground">Memuat…</p>}><Inner /></React.Suspense>;
}
