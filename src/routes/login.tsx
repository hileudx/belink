// Layout auth GoBill: latar dasar netral, lingkaran besar gradasi biru
// langit memenuhi kira-kira setengah layar dari atas. Logo di dalam
// lingkaran, kartu login melintasi tepi lingkaran supaya tetap menyatu,
// tidak full halaman. Biru langit terang, bukan biru tua.
import { createFileRoute } from '@tanstack/react-router';
import * as React from 'react';
import LoginPageInner from '@/pages/auth/login/page';
import LoginDecoration from '@/components/layout/login-decoration';
import ThemeToggleButton from '@/components/layout/theme-toggler';

export const Route = createFileRoute('/login')({ component: LoginPage });

function LoginPage() {
  const [appName, setAppName] = React.useState('Gobill');
  const [appLogo, setAppLogo] = React.useState('/assets/img/app-logo.webp?v=3');
  React.useEffect(() => {
    fetch('/api/public-settings', { credentials: 'same-origin' })
      .then((r) => r.json().catch(() => ({})))
      .then((p) => {
        if (p && p.success) {
          if (p.app_name) setAppName(p.app_name);
          if (p.app_logo) setAppLogo(p.app_logo);
        }
      })
      .catch(() => {});
  }, []);

  return (
    <div className="relative min-h-screen overflow-hidden bg-sky-50 dark:bg-slate-950">
      {/* Lingkaran biru langit setengah layar dari atas, tepi bawahnya
          melengkung melintasi kartu login. Di mobile lingkarannya
          menyesuaikan lebar layar supaya tetap ±setengah layar. */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-1/2 top-0 aspect-square w-[198vw] max-w-none -translate-x-1/2 -translate-y-[54%] overflow-hidden rounded-full bg-[linear-gradient(150deg,#38bdf8_0%,#7dd3fc_55%,#bae6fd_100%)] shadow-[0_24px_60px_-24px_rgb(2_132_199/0.45)] sm:w-[128vmin] sm:-translate-y-[50%] dark:bg-[linear-gradient(150deg,#075985_0%,#0284c7_55%,#38bdf8_100%)] dark:shadow-[0_24px_60px_-24px_rgb(2_132_199/0.35)]"
      >
        {/* Dekorasi grid halus di dalam lingkaran, murni CSS */}
        <LoginDecoration />
        {/* Cincin halus mengikuti tepi lingkaran untuk kedalaman */}
        <div className="absolute inset-[7%] rounded-full border border-white/25 dark:border-white/15" />
        <div className="absolute inset-[16%] rounded-full border border-white/15 dark:border-white/10" />
      </div>

      <main className="relative z-10 mx-auto flex min-h-screen w-full max-w-md flex-col items-center justify-center px-4 py-10 sm:px-6">
        {/* Brand di dalam lingkaran, menyatu dengan background */}
        <div className="mb-6 flex flex-col items-center text-center">
          {appLogo ? (
            <span className="mb-3 flex size-20 items-center justify-center rounded-[1.75rem] bg-white/25 p-2.5 shadow-lg shadow-sky-900/15 ring-1 ring-white/50 backdrop-blur-md dark:bg-white/15 dark:ring-white/30">
              <img src={appLogo} alt={appName} className="max-h-full w-auto object-contain drop-shadow-sm" />
            </span>
          ) : null}
          <p className="text-sm font-medium text-sky-950/85 dark:text-white/90">Sistem billing &amp; manajemen pelanggan</p>
        </div>

        {/* Kartu login melayang melintasi tepi lingkaran */}
        <div className="w-full rounded-3xl border border-white/60 bg-card/95 p-6 shadow-2xl shadow-sky-900/20 backdrop-blur sm:p-8 dark:border-white/15 dark:bg-card/90">
          <LoginPageInner />
        </div>
      </main>

      <div className="fixed inset-e-6 bottom-6 z-50 hidden sm:block [&_button]:border-sky-200 [&_button]:bg-white/70 [&_button]:text-sky-900 [&_button]:backdrop-blur [&_button:hover]:bg-white dark:[&_button]:border-white/20 dark:[&_button]:bg-white/10 dark:[&_button]:text-white dark:[&_button:hover]:bg-white/20">
        <ThemeToggleButton />
      </div>
    </div>
  );
}
