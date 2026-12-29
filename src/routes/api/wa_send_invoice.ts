import { createFileRoute } from '@tanstack/react-router'
import { getSetting, queryOne } from '@/lib/server/db';
import { json, fail, requireCap } from '@/lib/server/auth';
import { normalizeWaPhone, sendInvoiceWhatsApp } from '@/lib/server/wa';
async function POST(req: Request) {
  const me=await requireCap(req,'wa.send'); if(me instanceof Response)return me;
  const b=await req.json().catch(()=>({} as any));
  const invoice=await queryOne('SELECT i.*,c.id AS customer_id,c.nama_pelanggan,c.whatsapp,c.pppoe_username FROM invoices i JOIN customers c ON c.id=i.customer_id WHERE i.id=?',[Number(b.invoice_id||0)]);
  if(!invoice)return fail('Tagihan tidak ditemukan',404);
  if((await getSetting('wa_enabled','0'))!=='1')return json({success:false,message:'Gagal kirim WA: WhatsApp nonaktif'});
  const phone=normalizeWaPhone(String(invoice.whatsapp||''));
  if(!phone)return json({success:true,message:'Nomor WA pelanggan kosong/tidak valid.'});
  const paid=['paid','lunas'].includes(String(invoice.status));
  const result=await sendInvoiceWhatsApp(invoice,String((me as any).name||''));
  const type=paid?'kwitansi':'tagihan';
  return json({success:result.ok,message:result.ok?`WA ${type} terkirim ke ${phone}.`:`Gagal kirim WA: ${result.message}`});
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/wa_send_invoice')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
