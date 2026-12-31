import { createFileRoute } from '@tanstack/react-router'
import { queryOne } from '@/lib/server/db';
import { json, fail, requireCap } from '@/lib/server/auth';
import { enqueueWa, kickWaQueue, normalizeWaPhone } from '@/lib/server/wa';
async function POST(req: Request) {
  const u = await requireCap(req,'wa.resend'); if (u instanceof Response) return u;
  const b = await req.json().catch(()=>({} as any));
  const row = await queryOne('SELECT * FROM wa_logs WHERE id=?',[Number(b.id || 0)]);
  if (!row) return fail('Log WA tidak ditemukan.',404);
  if (String(row.status) !== 'gagal') return fail('Hanya pesan gagal yang dapat dikirim ulang.',400);
  // Satu jalur antrean: kirim ulang ikut dedup/jam kirim/jeda dan
  // validasi ulang sebelum kirim (tagihan yang sudah lunas dibatalkan
  // proses antrean), tidak lagi kirim langsung.
  const target = normalizeWaPhone(String(row.target || ''));
  if (!target) return fail('Nomor WA tujuan tidak valid.',400);
  const queued = await enqueueWa({
    customerId: Number(row.customer_id || 0), tipe: String(row.tipe || 'manual'),
    target, pesan: String(row.pesan || ''),
    dedupKey: `resend:${row.id}:${Date.now()}`,
  });
  if (!queued) return fail('Pesan kosong, tidak diantrekan.',400);
  kickWaQueue();
  return json({success:true,message:'Pesan diantrekan untuk dikirim ulang (dalam jam kirim).'});
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/wa/logs/resend')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
