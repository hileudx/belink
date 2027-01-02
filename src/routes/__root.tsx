import {
  HeadContent,
  Outlet,
  Scripts,
  createRootRoute,
  type ErrorComponentProps,
} from '@tanstack/react-router';
import type { ReactNode } from 'react';
import Providers from '@/providers';
import '../styles.css';

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'Belink' },
      { name: 'description', content: 'Belink' },
      { name: 'theme-color', content: '#0284c7' },
      { name: 'mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-capable', content: 'yes' },
      { name: 'apple-mobile-web-app-title', content: 'Belink' },
      { name: 'apple-mobile-web-app-status-bar-style', content: 'default' },
    ],
    links: [
      { rel: 'manifest', href: '/manifest.webmanifest' },
      { rel: 'icon', href: '/assets/img/app-logo.svg?v=4', type: 'image/svg+xml' },
      { rel: 'apple-touch-icon', href: '/assets/img/icon-192.png' },
    ],
  }),
  shellComponent: RootDocument,
  component: RootComponent,
  // Padanan app/error.tsx, app/loading.tsx, app/not-found.tsx Belink.
  errorComponent: ErrorPage,
  pendingComponent: LoadingPage,
  notFoundComponent: NotFoundPage,
});

// Opsi Terang/Gelap/Sistem hanya untuk panel keseluruhan (/panel):
// pasang mode panel sebelum cat pertama supaya tidak kedip. Halaman
// tenant tidak disentuh script ini (perilaku tema tenant tetap lama).
const panelThemeInitScript = `(function(){try{if(location.pathname!=='/panel')return;var t=localStorage.getItem('belink-theme');var d=t==='dark'||(t!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);var el=document.documentElement;el.classList.toggle('dark',d);el.style.colorScheme=d?'dark':'light';}catch(e){}})();`;

function RootDocument({ children }: { children: ReactNode }) {
  return (
    <html lang="id" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: panelThemeInitScript }} />
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  return (
    <Providers>
      <Outlet />
    </Providers>
  );
}

// Batas error global: pesan Bahasa Indonesia yang aman (detail error tidak
// dibocorkan ke pengguna) + tombol coba lagi.
function ErrorPage({ reset }: ErrorComponentProps) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">Terjadi kesalahan</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        Halaman gagal dimuat. Coba lagi; bila tetap gagal, periksa koneksi
        lalu hubungi admin. Data yang sudah tersimpan tidak hilang.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => reset()}
          className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          Coba lagi
        </button>
        <a href="/dashboard" className="rounded-md border px-4 py-2 text-sm font-medium">
          Ke dashboard
        </a>
      </div>
    </main>
  );
}

// Indikator muat global sederhana (Bahasa Indonesia).
function LoadingPage() {
  return (
    <main
      className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center"
      role="status"
      aria-live="polite"
    >
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-muted border-t-primary" />
      <p className="text-sm text-muted-foreground">Memuat…</p>
    </main>
  );
}

// Halaman 404 sederhana (Bahasa Indonesia).
function NotFoundPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-2xl font-semibold">Halaman tidak ditemukan</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        Alamat yang dibuka tidak ada atau sudah dipindahkan. Periksa kembali
        tautannya, atau kembali ke dashboard.
      </p>
      <a
        href="/dashboard"
        className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
      >
        Ke dashboard
      </a>
    </main>
  );
}
