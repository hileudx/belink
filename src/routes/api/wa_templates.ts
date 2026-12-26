import { createFileRoute } from '@tanstack/react-router'
import { saveSetting } from '@/lib/server/db';
import { ok, requireCap, serverError } from '@/lib/server/auth';
async function POST(req: Request) {
  const u = await requireCap(req, 'wa.templates'); if (u instanceof Response) return u;
  const b = await req.json().catch(()=>({} as any));
  try {
    for (const key of ['wa_tpl_tagihan','wa_tpl_kwitansi','wa_tpl_aktivasi','wa_salam_list']) {
      await saveSetting(key,String(b[key] || '').trim());
    }
    return ok('Template pesan disimpan.');
  } catch(e:any) { return serverError('[wa_templates save]', e, 'Gagal menyimpan template.'); }
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/wa_templates')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
