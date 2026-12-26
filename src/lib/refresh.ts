import { queryClient } from '@/lib/client/query';

// Refresh konten halaman tanpa reload total: invalidasi TanStack Query
// (halaman aktif fetch ulang, data segar setelah mutasi) + event remount
// Outlet/AppShell di MainLayout untuk form yang state awalnya dari data
// server. <Toaster/> di luar layout tidak unmount sehingga toast sukses
// tetap tampil. QueryClient di root, cache tidak ikut terbuang.
export const REFRESH_EVENT = 'belink:refresh';
export function refreshPage() {
  queryClient.invalidateQueries();
  window.dispatchEvent(new Event(REFRESH_EVENT));
}
