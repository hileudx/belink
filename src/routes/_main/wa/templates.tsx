import { createFileRoute, redirect } from '@tanstack/react-router';

// URL lama WhatsApp -> halaman bertab /wa?tab=template (query lain dipertahankan).
export const Route = createFileRoute('/_main/wa/templates')({
  beforeLoad: ({ location }) => {
    const search = { ...(location.search as Record<string, unknown>), tab: 'template' };
    throw redirect({ to: '/wa', search: search as never });
  },
});
