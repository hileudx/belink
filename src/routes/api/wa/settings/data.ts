import { createFileRoute } from '@tanstack/react-router'
import { getSetting, queryOne } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';
import { waStatus } from '@/lib/server/wa';

async function GET(req: Request) {
  const u = await requireCap(req, 'wa.settings');
  if (u instanceof Response) return u;
  const status = await waStatus();
  const pendingRow = await queryOne("SELECT COUNT(*) as c FROM wa_queue WHERE status='pending'");
  return json({
    success: true,
    cfg: {
      enabled: (await getSetting('wa_enabled', '0')) === '1',
      delay: Number(await getSetting('wa_delay_detik', '15')) || 0,
      jitter: Number(await getSetting('wa_jitter_detik', '10')) || 0,
      maxrun: Number(await getSetting('wa_max_per_run', '20')) || 20,
      mulai: await getSetting('wa_jam_mulai', '07:00'),
      selesai: await getSetting('wa_jam_selesai', '21:00'),
      img: (await getSetting('wa_kwitansi_image', '1')) === '1',
    },
    waStatus: { ok: status.ok, connected: status.connected, message: status.message },
    pending: Number(pendingRow?.c || 0),
  });
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/wa/settings/data')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
