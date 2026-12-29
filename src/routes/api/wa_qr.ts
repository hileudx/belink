import { createFileRoute } from '@tanstack/react-router'
import { fail, json, requireCap, sanitizeOperatorMessage } from '@/lib/server/auth';
import { waLogout, waQrStart, waStatus } from '@/lib/server/wa';

async function GET(req: Request) {
  const u = await requireCap(req, 'wa.connect'); if (u instanceof Response) return u;
  const url = new URL(req.url);
  const action = url.searchParams.get('action') || 'status';
  if (action === 'status') { const status = await waStatus(); return json({ success:true, status }); }
  if (action === 'logout') { const r = await waLogout(); return json({ success:true, message:r.message }); }
  const result:any = await waQrStart();
  if (!result.ok) return fail(sanitizeOperatorMessage(result.message || 'Gagal membuat QR.'),502);
  if (result.already_logged_in) return json({success:true,already_logged_in:true,message:result.message || 'Sudah terhubung. QR tidak diperlukan.'});
  return json({success:true,qr_image_url:result.qr_image_url || '',message:result.message || 'Pindai QR dengan WhatsApp > Perangkat Tertaut.'});
}

export const Route = createFileRoute('/api/wa_qr')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
