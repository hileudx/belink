import { createFileRoute, redirect } from '@tanstack/react-router';

// URL lama WhatsApp -> halaman bertab /wa?tab=pengaturan (query lain dipertahankan).
export const Route = createFileRoute('/_main/wa/settings')({
  beforeLoad: ({ location }) => {
    const search = { ...(location.search as Record<string, unknown>), tab: 'pengaturan' };
    throw redirect({ to: '/wa', search: search as never });
  },
});
