import { createFileRoute, redirect } from '@tanstack/react-router';

// URL lama WhatsApp -> halaman bertab /wa?tab=log (query lain dipertahankan).
export const Route = createFileRoute('/_main/wa/logs')({
  beforeLoad: ({ location }) => {
    const search = { ...(location.search as Record<string, unknown>), tab: 'log' };
    throw redirect({ to: '/wa', search: search as never });
  },
});
