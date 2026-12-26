import { createFileRoute, redirect } from '@tanstack/react-router';

// Fitur pengingat WA dihapus (2026-12-24): URL lama diarahkan ke halaman WA umum.
export const Route = createFileRoute('/_main/reminder')({
  beforeLoad: () => { throw redirect({ to: '/wa' }); },
});
