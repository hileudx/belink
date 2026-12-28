// Layout auth Belink.
// HP: bagian atas gradasi biru agak tua sama dengan header HP
// (160deg #0284c7 -> #0369a1 -> #075985) menyatu status bar, logo dalam
// chip putih, kartu login putih membulat menimpa tepi bawah area biru.
// Desktop (lg): putih minimalis tanpa kartu — logo polos di tengah atas,
// form rata di latar terang, aksen biru hanya di tombol Masuk.
// Tanpa nama aplikasi di bawah logo.
import { createFileRoute } from '@tanstack/react-router';
import * as React from 'react';
import LoginPageInner from '@/pages/auth/login/page';
import LoginDecoration from '@/components/layout/login-decoration';
import ThemeToggleButton from '@/components/layout/theme-toggler';

export const Route = createFileRoute('/login')({ component: LoginPage });

const gradient =
  'bg-[linear-gradient(160deg,#0284c7,#0369a1_55%,#075985)] dark:bg-[linear-gradient(160deg,#0369a1,#075985_55%,#0c4a6e)]';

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
      {/* HP: area atas biru agak tua, gradasi sama dengan header HP */}
      <div
        aria-hidden
        className={`pointer-events-none absolute inset-x-0 top-0 h-[52svh] min-h-[340px] overflow-hidden lg:hidden ${gradient}`}
      >
        <LoginDecoration />
      </div>

      <main className="relative z-10 mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center px-4 py-10 sm:px-6 lg:max-w-[400px] lg:px-0">
        {/* Logo dalam chip putih di area biru (HP saja), tanpa nama aplikasi */}
        {appLogo ? (
          <span className="mb-8 flex size-20 items-center justify-center rounded-[1.75rem] bg-white/95 p-2.5 shadow-lg shadow-sky-950/25 ring-1 ring-white/60 lg:hidden">
            <img src={appLogo} alt={appName} className="max-h-full w-auto object-contain" />
          </span>
        ) : null}

        {/* Desktop: logo polos di tengah atas, tanpa chip/kartu */}
        {appLogo ? (
          <img src={appLogo} alt={appName} className="mb-10 hidden size-24 object-contain lg:block" />
        ) : null}

        {/* HP: kartu putih membulat menimpa biru. Desktop: form rata tanpa kartu. */}
        <div className="w-full rounded-[28px] border border-white/60 bg-card p-6 shadow-2xl shadow-sky-950/20 sm:p-8 lg:rounded-none lg:border-0 lg:bg-transparent lg:p-0 lg:shadow-none dark:border-white/15">
          <LoginPageInner />
        </div>
      </main>

      <div className="fixed inset-e-6 bottom-6 z-50 hidden sm:block [&_button]:border-sky-200 [&_button]:bg-white/70 [&_button]:text-sky-900 [&_button]:backdrop-blur [&_button:hover]:bg-white dark:[&_button]:border-white/20 dark:[&_button]:bg-white/10 dark:[&_button]:text-white dark:[&_button:hover]:bg-white/20">
        <ThemeToggleButton />
      </div>
    </div>
  );
}
