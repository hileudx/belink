// Shell aplikasi shadcn: SidebarProvider + AppSidebar + SidebarInset(AppHeader + konten).
import * as React from 'react';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/client/api';
import { SidebarInset, SidebarProvider } from '@/components/ui/sidebar';
import AppHeader from '@/components/layout/app-header';
import AppSidebar from '@/components/layout/app-sidebar';
import MobileBottomNav from '@/components/layout/mobile-bottom-nav';

export default function AppShell({ user, appName, appLogo, children }: any) {
  const [loggingOut, setLoggingOut] = React.useState(false);
  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      const res = await apiFetch('/api/auth/logout', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        toast.error(data.message || 'Gagal logout. Silakan coba lagi.');
        return;
      }
      toast.success('Logout berhasil. Semua sesi akun ini telah dikeluarkan.');
      window.location.replace('/login');
    } catch {
      toast.error('Tidak dapat menghubungi server. Gagal logout.');
    } finally {
      setLoggingOut(false);
    }
  }
  return (
    <SidebarProvider>
      <AppSidebar user={user} appName={appName} appLogo={appLogo} />
      <SidebarInset>
        <AppHeader user={user} appName={appName} appLogo={appLogo} loggingOut={loggingOut} onLogout={logout} />
        {/* HP: konten jadi sheet terang sudut membulat menimpa header biru */}
        <main className="min-w-0 flex-1 p-4 pb-24 mx-auto w-full max-w-(--breakpoint-2xl) max-md:relative max-md:z-10 max-md:-mt-6 max-md:rounded-t-[28px] max-md:bg-[#f8fcfe] max-md:pt-7 dark:max-md:bg-background md:p-6">
          {children}
        </main>
      </SidebarInset>
      <MobileBottomNav user={user} loggingOut={loggingOut} onLogout={logout} />
    </SidebarProvider>
  );
}
