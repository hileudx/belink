// Layout auth Belink — pola 2 pilihan tuan: lingkaran besar pojok.
// Latar putih minimalis, lingkaran biru agak tua besar di pojok kanan
// atas (ring + titik aksen di dalamnya), lingkaran biru muda kecil di
// pojok kiri bawah. HP: logo chip putih menimpa tepi bawah lingkaran,
// kartu login putih membulat di bawahnya. Desktop: form rata tanpa
// kartu. Tanpa nama aplikasi di bawah logo.
import { createFileRoute } from '@tanstack/react-router';
import * as React from 'react';
import LoginPageInner from '@/pages/auth/login/page';
import ThemeToggleButton from '@/components/layout/theme-toggler';

export const Route = createFileRoute('/login')({ component: LoginPage });

function CirclePattern() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Lingkaran besar biru agak tua, pojok kanan atas */}
      <div className="absolute -top-[175px] -right-[85px] size-[430px] rounded-full bg-[linear-gradient(160deg,#0ea5e9,#0284c7_55%,#075985)] shadow-2xl shadow-sky-600/20 lg:-top-[280px] lg:-right-[180px] lg:size-[720px] dark:bg-[linear-gradient(160deg,#0369a1,#075985_55%,#0c4a6e)]">
        <div className="absolute inset-[13%] rounded-full border-[16px] border-white/15 lg:border-[26px]" />
        <span className="absolute top-[58%] left-[68%] size-3.5 rounded-full bg-white/40 lg:size-5" />
        <span className="absolute top-[72%] left-[55%] size-2 rounded-full bg-white/35 lg:size-2.5" />
      </div>
      {/* Lingkaran kecil biru muda, pojok kiri bawah */}
      <div className="absolute -bottom-[150px] -left-[90px] size-[280px] rounded-full bg-sky-200/70 lg:-bottom-[230px] lg:-left-[130px] lg:size-[420px] dark:bg-sky-900/40">
        <span className="absolute top-[16%] left-[52%] size-2.5 rounded-full bg-sky-400/70" />
      </div>
    </div>
  );
}

function LoginPage() {
  const [appName, setAppName] = React.useState('Belink');
  const [appLogo, setAppLogo] = React.useState('/assets/img/app-logo.svg?v=4');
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
    <div className="relative flex min-h-svh flex-col overflow-hidden bg-[#f8fcfe] dark:bg-background">
      <CirclePattern />

      <main className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-4 py-10 sm:px-6 lg:max-w-[400px] lg:px-0">
        {/* Logo chip putih, tanpa nama aplikasi di bawahnya */}
        {appLogo ? (
          <span className="mb-8 flex size-20 items-center justify-center rounded-[1.75rem] bg-white/95 p-2.5 shadow-lg shadow-sky-950/15 ring-1 ring-sky-100">
            <img src={appLogo} alt={appName} className="max-h-full w-auto object-contain" />
          </span>
        ) : null}

        {/* HP: kartu putih membulat. Desktop: form rata tanpa kartu. */}
        <div className="w-full rounded-[28px] border border-white/60 bg-card p-6 shadow-2xl shadow-sky-950/10 sm:p-8 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none dark:border-white/15">
          <LoginPageInner />
        </div>
      </main>

      <div className="fixed inset-e-6 bottom-6 z-50 hidden sm:block [&_button]:border-sky-200 [&_button]:bg-white/70 [&_button]:text-sky-900 [&_button]:backdrop-blur [&_button:hover]:bg-white dark:[&_button]:border-white/20 dark:[&_button]:bg-white/10 dark:[&_button]:text-white dark:[&_button:hover]:bg-white/20">
        <ThemeToggleButton />
      </div>
    </div>
  );
}
