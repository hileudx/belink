import { createFileRoute } from '@tanstack/react-router'
import { json } from '@/lib/server/auth';

const staticAppName = 'Gobill';
const staticAppLogo = '/assets/img/app-logo.webp?v=2';

async function GET() {
  return json({ success: true, app_name: staticAppName, app_logo: staticAppLogo });
}

// Alias kompatibilitas /api/public/settings -> handler yang sama dengan
// /api/public-settings (di Next: re-export GET).
export const Route = createFileRoute('/api/public/settings')({
  server: { handlers: { GET: () => GET() } },
})
