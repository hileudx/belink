import { createFileRoute } from '@tanstack/react-router'
import { getSetting, queryAll, txRun } from '@/lib/server/db';
import { enqueueWaTx, kickWaQueue, renderWa, waTemplate } from '@/lib/server/wa';
import { fail, ok, requireCap } from '@/lib/server/auth';
import { nowJakarta, todayJakarta } from '@/lib/server/time';
import { isRupiahInteger, isValidDateString, isValidPeriode } from '@/lib/server/validate';

function phoneNormalize(value: string) {
  let digits = value.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = '62' + digits.slice(1);
  return digits;
}
function rupiah(value: any) { return new Intl.NumberFormat('id-ID').format(Number(value || 0)); }

async function POST(req: Request) {
  const u = await requireCap(req, 'invoices.mass');
  if (u instanceof Response) return u;
  const b = await req.json().catch(() => ({} as any));
  const periode = String(b.periode || '').trim();
  const batas = String(b.batas_bayar || '').trim();
  let scope = String(b.scope || 'aktif');
  if (!['aktif','isolir','semua'].includes(scope)) scope = 'aktif';
  // Periode YYYY-MM dengan bulan 01-12 (2026-99 ditolak) dan jatuh tempo
  // tanggal kalender nyata (2026-02-31 ditolak lewat round-trip, bukan
  // sekadar Date.parse yang menggesernya ke Maret).
  if (!isValidPeriode(periode)) {
    return fail('Periode tidak valid (format YYYY-MM, bulan 01-12).', 400);
  }
  if (!isValidDateString(batas)) {
    return fail('Jatuh tempo tidak valid (tanggal kalender nyata, format YYYY-MM-DD).', 400);
  }
  const wantWA = b.wa === true || b.wa === 1 || b.wa === '1';
  const statuses = scope === 'semua' ? ['aktif','isolir'] : [scope];
  const customerId = Number(b.customer_id || 0);
  const qs = statuses.map(() => '?').join(',');
  const filters = [`c.status IN (${qs})`, 'NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.periode_bulan=?)'];
  const args: any[] = [...statuses];
  if (customerId > 0) { filters.splice(1, 0, 'c.id=?'); args.push(customerId); }
  args.push(periode);
  // LEFT JOIN: pelanggan tanpa paket (atau paketnya sudah terhapus) tidak
  // hilang diam-diam — dilaporkan sebagai dilewati di respons.
  const customers = await queryAll(`SELECT c.id,c.nama_pelanggan,c.whatsapp,c.package_id,p.harga FROM customers c LEFT JOIN packages p ON p.id=c.package_id WHERE ${filters.join(' AND ')} ORDER BY c.nama_pelanggan`, args);
  let created = 0, waQueued = 0, waSkip = 0;
  const waFailed = 0;
  const skippedNoPackage: string[] = [];
  const skippedBadPrice: string[] = [];
  const waEnabled = (await getSetting('wa_enabled','0')) === '1';
  for (const c of customers) {
    if (!c.package_id || c.harga === null || c.harga === undefined) {
      skippedNoPackage.push(String(c.nama_pelanggan || `#${c.id}`));
      continue;
    }
    // Nominal rupiah integer >= 0 di jalur tulis (kolom REAL lama tidak
    // dimigrasi; harga paket pecahan/negatif tidak diterbitkan jadi tagihan).
    if (!isRupiahInteger(c.harga)) {
      skippedBadPrice.push(String(c.nama_pelanggan || `#${c.id}`));
      continue;
    }
    const base = `INV-${periode.replace('-','')}-${c.id}`;
    // Pesan WA dirender sebelum transaksi (membaca setting), lalu
    // insert tagihan + enqueue WA dalam SATU transaksi: crash di
    // antaranya tidak menghilangkan WA permanen (audit 2026-12-31).
    const phone = wantWA ? phoneNormalize(String(c.whatsapp || '')) : '';
    let message = '';
    if (wantWA && phone) {
      const tpl = await waTemplate('wa_tpl_tagihan');
      message = await renderWa(tpl, { nama:String(c.nama_pelanggan || ''), periode, nominal:'Rp ' + rupiah(c.harga), nomor:base, jatuh_tempo:batas });
    }
    let outcome: { inserted: boolean; queued: boolean };
    for (let attempt = 1; ; attempt++) {
      try {
        outcome = await txRun(async (tx) => {
          let invoiceNo = '', invoiceId = 0;
          for (let suffix = 1; suffix <= 99; suffix++) {
            invoiceNo = suffix === 1 ? base : `${base}-${suffix}`;
            const res = await tx.exec("INSERT INTO invoices (nomor_tagihan,customer_id,periode_bulan,total_tagihan,tanggal_dibuat,batas_bayar,status) VALUES (?,?,?,?,?,?,'unpaid') ON CONFLICT DO NOTHING", [invoiceNo,c.id,periode,Number(c.harga || 0),nowJakarta(),`${batas} 23:59:59`]);
            if (res.changes > 0) {
              const row = await tx.queryOne('SELECT id FROM invoices WHERE customer_id=? AND periode_bulan=?', [c.id,periode]);
              invoiceId = Number(row?.id || 0);
              break;
            }
            const dup = await tx.queryOne('SELECT id FROM invoices WHERE customer_id=? AND periode_bulan=?', [c.id,periode]);
            if (dup) return { inserted: false, queued: false };
          }
          if (!invoiceId) return { inserted: false, queued: false };
          let queued = false;
          if (wantWA && phone && message) {
            // Nomor tagihan final bisa bersuffix; pesan memakai nomor
            // dasar bila suffix terpakai — samakan sebelum enqueue.
            const finalMessage = invoiceNo === base ? message : message.split(base).join(invoiceNo);
            queued = await enqueueWaTx(tx, {
              customerId: c.id, invoiceId, tipe: 'tagihan',
              target: phone, pesan: finalMessage,
              dedupKey: `tagihan:${invoiceId}:${todayJakarta()}`,
            });
          }
          return { inserted: true, queued };
        });
        break;
      } catch (e: any) {
        if (/busy|locked/i.test(String(e?.message || e)) && attempt < 5) {
          await new Promise(r => setTimeout(r, 50 * attempt));
          continue;
        }
        throw e;
      }
    }
    if (!outcome.inserted) continue;
    created++;
    if (wantWA) {
      if (!phone) waSkip++;
      else if (outcome.queued) waQueued++;
      else waSkip++;
    }
  }
  if (wantWA && waQueued > 0) kickWaQueue();
  const waInfo = wantWA
    ? `, WA diantrekan: ${waQueued} (lewati ${waSkip})${waFailed ? `, gagal diantrekan: ${waFailed}` : ''}` + (waEnabled ? '' : ' — WhatsApp nonaktif, pesan terkirim setelah WA diaktifkan')
    : ', WA tidak diantrekan';
  const skipped = skippedNoPackage.length + skippedBadPrice.length;
  let skipInfo = '';
  if (skippedNoPackage.length) {
    const names = skippedNoPackage.slice(0, 10).join(', ');
    skipInfo += ` Dilewati ${skippedNoPackage.length} pelanggan tanpa paket: ${names}${skippedNoPackage.length > 10 ? ', …' : ''}.`;
  }
  if (skippedBadPrice.length) {
    const names = skippedBadPrice.slice(0, 10).join(', ');
    skipInfo += ` Dilewati ${skippedBadPrice.length} pelanggan dengan harga paket tidak valid (harus rupiah integer >= 0): ${names}${skippedBadPrice.length > 10 ? ', …' : ''}.`;
  }
  const label = (customerId > 0 ? `Tagihan pelanggan periode ${periode}: ${created} tagihan dibuat${waInfo}.` : `Tagihan massal periode ${periode}: ${created} tagihan dibuat${waInfo}.`) + skipInfo;
  return ok(label, {
    created, wa_queued:waQueued, wa_skip:waSkip, wa_failed:waFailed,
    skipped, skipped_no_package:skippedNoPackage.length,
    skipped_no_package_names:skippedNoPackage.slice(0, 50),
    skipped_bad_price:skippedBadPrice.length,
    skipped_bad_price_names:skippedBadPrice.slice(0, 50),
  });
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/inv_mass_generate')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
