import { useApiQuery } from '@/lib/client/query';
import * as React from 'react';
import { Link } from '@/lib/router';
import { UserCheck, UserX, Wifi, WifiOff, ArrowRight } from 'lucide-react';

const TONES = {
  alert: 'bg-red-50 text-red-500 dark:bg-red-500/15 dark:text-red-400',
  ok: 'bg-green-50 text-green-600 dark:bg-green-500/15 dark:text-green-500',
  brand: 'bg-brand-50 text-brand-500 dark:bg-brand-500/15 dark:text-brand-400',
  neutral: 'bg-gray-100 text-gray-600 dark:bg-gray-500/15 dark:text-gray-300',
};

function StatCard({ label, value, icon: Icon, href, tone }: any) {
  return (
    <Link to={href} className="group block h-full" aria-label={`${label}: ${value}`}>
      <div className="h-full rounded-2xl border border-gray-200 bg-white p-4 transition-shadow duration-200 group-hover:shadow-sm sm:p-5 dark:border-gray-800 dark:bg-white/3">
        <div className={'flex h-10 w-10 items-center justify-center rounded-xl [&>svg]:size-5 sm:h-12 sm:w-12 sm:[&>svg]:size-6 ' + TONES[tone as keyof typeof TONES]}>
          <Icon />
        </div>
        <div className="mt-3 sm:mt-4">
          <span className="text-xs text-gray-500 sm:text-sm dark:text-gray-400">{label}</span>
          <h4 className="mt-1 text-lg leading-7 font-bold break-words text-gray-800 sm:text-title-md sm:leading-8 dark:text-white/90">{value}</h4>
          <ArrowRight className="mt-1 h-4 w-4 text-gray-500 transition-transform group-hover:translate-x-0.5 dark:text-gray-400" />
        </div>
      </div>
    </Link>
  );
}

// Dashboard hanya ringkasan pelanggan (arahan pengguna 2026-12-24):
// pelanggan aktif, isolir, online, dan off (urutan akhir).
export default function DashboardPage() {
  const { data: d, error: qErr } = useApiQuery(['dashboard'], '/api/dashboard');
  const err = qErr ? (qErr.message === 'Gagal memuat data.' ? 'Gagal memuat dashboard.' : qErr.message) : '';

  const p = d?.pelanggan;
  const summary = p ? [
    { label: 'Pelanggan Aktif', value: p.aktif, icon: UserCheck, href: '/customers?status=aktif', tone: 'brand' },
    { label: 'Pelanggan Isolir', value: p.isolir, icon: UserX, href: '/customers?status=isolir', tone: 'alert' },
    // "Online" = sesi PPPoE aktif pada sinkronisasi terakhir, bukan cek live.
    { label: 'Pelanggan Online', value: p.online, icon: Wifi, href: '/customers?status=aktif&koneksi=online', tone: 'ok' },
    { label: 'Pelanggan Off', value: p.off, icon: WifiOff, href: '/customers?status=aktif&koneksi=offline', tone: 'neutral' },
  ] : [];
  // Peringatan kebasian data koneksi: sesi online terakhir terlihat >15 menit
  // lalu (cron sinkron bawaan 5 menit) berarti angka online mungkin basi.
  const sinkronMs = p?.sinkronTerakhir ? new Date(String(p.sinkronTerakhir).replace(' ', 'T')).getTime() : NaN;
  const sinkronBasi = p && (p.online > 0 || p.off > 0) && (Number(p.routerOffline || 0) > 0 || !Number.isFinite(sinkronMs) || Date.now() - sinkronMs > 15 * 60 * 1000);

  return (
    <div className="stagger space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Overview</p>
        <h1 className="text-xl font-heading font-semibold sm:text-2xl">Dashboard</h1>
      </div>
      {err ? <p className="text-sm text-destructive">{err}</p> : null}
      {!d && !err ? <p className="text-sm text-muted-foreground">Memuat…</p> : null}

      {summary.length ? (
        <section aria-labelledby="ringkasan-pelanggan">
          <h2 id="ringkasan-pelanggan" className="mb-3 text-base font-semibold sm:text-lg">Ringkasan Pelanggan</h2>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
            {summary.map((c) => <StatCard key={c.label} {...c} />)}
          </div>
          {sinkronBasi ? (
            <p className="mt-3 text-xs font-medium text-amber-600 sm:text-sm dark:text-orange-400">
              Data koneksi mungkin basi — periksa cron Sinkron Koneksi dan router.
            </p>
          ) : null}
        </section>
      ) : null}

      {d && !summary.length ? (
        <p className="text-sm text-muted-foreground">Tidak ada ringkasan yang dapat ditampilkan untuk hak akses Anda.</p>
      ) : null}
    </div>
  );
}
