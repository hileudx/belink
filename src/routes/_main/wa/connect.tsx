import { createFileRoute, redirect } from '@tanstack/react-router';

// URL lama WhatsApp -> halaman bertab /wa?tab=sambungkan (query lain dipertahankan).
export const Route = createFileRoute('/_main/wa/connect')({
  beforeLoad: ({ location }) => {
    const search = { ...(location.search as Record<string, unknown>), tab: 'sambungkan' };
    throw redirect({ to: '/wa', search: search as never });
  },
});
