import { createFileRoute } from '@tanstack/react-router'
import { json } from '@/lib/server/auth';

const staticAppName = 'Gobill';
const staticAppLogo = '/assets/img/app-logo.webp?v=2';

async function GET() {
  return json({ success: true, app_name: staticAppName, app_logo: staticAppLogo });
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/public-settings')({
  server: {
    handlers: {
      GET: () => GET(),
    },
  },
})
