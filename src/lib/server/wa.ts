import { getSetting, queryAll, queryExec, queryOne, txExecResult, withDbJob } from './db';
import { renderReceipt } from './receipt';
import { acquireLease, releaseLease, renewLease } from './sync';
import { jakartaPlusMinutes, nowJakarta, timeJakartaHHMM, todayJakarta } from './time';
import { baileysConnected, baileysStatus, sendBaileysImage, sendBaileysText, startBaileys, stopBaileys } from './baileys';
import { currentScope, scopeKey } from './tenant.ts';

// WhatsApp hanya lewat Baileys langsung di Belink. Pastikan socket jalan
// (mis. setelah restart). Tunggu sebentar hanya bila sesi lama mungkin
// tersambung lagi; bila masih perlu scan QR, antrean menunggu.
async function ensureBaileys(): Promise<boolean> {
  if (baileysConnected()) return true;
  await startBaileys().catch(() => {});
  for (let i = 0; i < 10 && !baileysConnected(); i++) {
    const status = await baileysStatus();
    if (status.state === 'qr' || status.state === 'logged_out') break;
    await new Promise((r) => setTimeout(r, 500));
  }
  return baileysConnected();
}
export async function waStatus() {
  return baileysStatus();
}

export function normalizeWaPhone(raw: string) {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  return d.length >= 9 && d.length <= 16 ? d : '';
}
export function waDefaultTemplate(key: string) {
  if (key === 'wa_tpl_tagihan') return 'Halo {nama}, tagihan internet Belink periode {periode} sebesar {nominal} telah terbit (No: {nomor}). Mohon dibayar sebelum {jatuh_tempo}. Terima kasih.';
  if (key === 'wa_tpl_aktivasi') return 'Pelanggan yang terhormat,\nLayanan anda telah di Aktivasi\nNama : *{nama}*\nID : {ppp}\nSelamat menikmati layanan internet kami\nTerimakasih.\n_Pesan Otomatis Sistem_';
  return 'Terima kasih {nama}, pembayaran {nominal} untuk periode {periode} (No: {nomor}) telah kami terima pada {tanggal_lunas}. Petugas: {admin}.';
}
// Satu renderer template untuk semua jalur WA (massal, aktivasi, manual,
// kwitansi, tagihan). Mendukung {{nama}} dan {nama} dengan hasil sama,
// supaya template tersimpan tidak mengirim placeholder mentah di jalur mana
// pun (temuan T7).
export function renderTemplate(template: string, values: Record<string, any>): string {
  return String(template || '').replace(
    /\{\{\s*([a-z_]+)\s*\}\}|\{([a-z_]+)\}/gi,
    (_, doubleKey, singleKey) => String(values[String(doubleKey || singleKey).toLowerCase()] ?? ''),
  );
}

// Template tersimpan kosong -> pakai default, jangan antre/kirim pesan kosong.
export async function waTemplate(key: string): Promise<string> {
  const stored = await getSetting(key, '');
  return stored.trim() ? stored : waDefaultTemplate(key);
}

export async function renderWa(template: string, data: Record<string, any>) {
  const salamRaw = await getSetting('wa_salam_list', 'Halo\nHai\nAssalamualaikum');
  const salams = salamRaw.split(/[\n,]/).map(v => v.trim()).filter(Boolean);
  const values = { salam: salams[Math.floor(Math.random() * Math.max(1, salams.length))] || 'Halo', ...data };
  return renderTemplate(template, values);
}

// Antrekan WA dengan dedup_key unik (index uq_wa_queue_dedup) +
// ON CONFLICT DO NOTHING: konkuren/klik ganda tidak membuat antrean dobel
// untuk kunci yang sama. Mengembalikan true bila baris baru benar-benar masuk.
export async function enqueueWa(opts: {
  customerId: number; invoiceId?: number | null; tipe: string;
  target: string; pesan: string; dedupKey?: string | null; imagePath?: string | null;
}): Promise<boolean> {
  if (!opts.pesan.trim()) return false;
  // scheduled_at/created_at eksplisit Asia/Jakarta: default kolom
  // datetime('now','localtime') bergantung timezone server/DB.
  const now = nowJakarta();
  const res = await queryExec(
    "INSERT INTO wa_queue (customer_id, invoice_id, tipe, target, pesan, dedup_key, image_path, status, scheduled_at, created_at) VALUES (?,?,?,?,?,?,?,'pending',?,?) ON CONFLICT DO NOTHING",
    [opts.customerId || null, opts.invoiceId ?? null, opts.tipe, opts.target, opts.pesan, opts.dedupKey ?? null, opts.imagePath ?? null, now, now],
  );
  return res.changes > 0;
}

// Varian transaksional: antrean WA ditulis dalam transaksi yang sama
// dengan perubahan DB pemicunya (generate tagihan massal), jadi crash
// di antara insert tagihan dan enqueue tidak menghilangkan WA
// permanen (rerun tersaring NOT EXISTS — audit 2026-12-31).
export async function enqueueWaTx(
  tx: { exec: (sql: string, params?: any[]) => Promise<{ changes: number }> },
  opts: {
    customerId: number; invoiceId?: number | null; tipe: string;
    target: string; pesan: string; dedupKey?: string | null; imagePath?: string | null;
  },
): Promise<boolean> {
  if (!opts.pesan.trim()) return false;
  const now = nowJakarta();
  const res = await tx.exec(
    "INSERT INTO wa_queue (customer_id, invoice_id, tipe, target, pesan, dedup_key, image_path, status, scheduled_at, created_at) VALUES (?,?,?,?,?,?,?,'pending',?,?) ON CONFLICT DO NOTHING",
    [opts.customerId || null, opts.invoiceId ?? null, opts.tipe, opts.target, opts.pesan, opts.dedupKey ?? null, opts.imagePath ?? null, now, now],
  );
  return res.changes > 0;
}

// Picu proses antrean sekarang (tanpa menunggu cron), tetap menghormati
// jam kirim/jeda/dedup. Fire-and-forget: kegagalan proses tidak
// menggagalkan pemanggil; pesan tetap pending untuk cron berikutnya.
export function kickWaQueue() {
  void processWaQueue(false).catch((e) => console.error('[wa] proses antrean gagal', e));
}

// Batalkan antrean tagihan pending untuk tagihan yang baru lunas, termasuk
// baris lama tanpa invoice_id (dicocokkan lewat nomor tagihan di pesan).
export async function cancelInvoiceWaQueue(invoiceId: number) {
  const inv = await queryOne('SELECT customer_id, nomor_tagihan FROM invoices WHERE id=?', [invoiceId]).catch(() => null);
  await queryExec(
    "UPDATE wa_queue SET status='cancelled', respon='Dibatalkan: tagihan sudah lunas.' WHERE status='pending' AND tipe='tagihan' AND invoice_id=?",
    [invoiceId],
  ).catch(() => {});
  if (inv) {
    await queryExec(
      "UPDATE wa_queue SET status='cancelled', respon='Dibatalkan: tagihan sudah lunas.' WHERE status='pending' AND tipe='tagihan' AND invoice_id IS NULL AND customer_id=? AND pesan LIKE ?",
      [inv.customer_id, `%${inv.nomor_tagihan}%`],
    ).catch(() => {});
  }
}

async function logWa(customerId: number, type: string, target: string, message: string, status: string, response: string) {
  try { await queryExec('INSERT INTO wa_logs (customer_id,tipe,target,pesan,status,respon,created_at) VALUES (?,?,?,?,?,?,?)', [customerId || null,type,target,message,status,response,nowJakarta()]); } catch (e) { console.error('[wa] log failure',e); }
}
export async function sendWaImage(customerId:number,type:string,phone:string,caption:string,imagePath:string) {
  const target=normalizeWaPhone(phone);
  if(!target){await logWa(customerId,type,phone,caption,'gagal','nomor tidak valid');return {ok:false,message:'Nomor WA tidak valid.'};}
  try {
    if (!(await ensureBaileys())) {
      const message='WhatsApp belum terhubung. Scan QR di tab Sambungkan.';
      await logWa(customerId,type,target,caption,'gagal',message);
      return {ok:false,message};
    }
    const result = await sendBaileysImage(target, caption, imagePath);
    await logWa(customerId,type,target,caption,result.ok?'terkirim':'gagal',result.message);
    return result;
  } catch(e:any) {
    await logWa(customerId,type,target,caption,'gagal',e?.message || String(e));
    return {ok:false,message:e?.message || 'Gagal mengirim gambar WhatsApp.'};
  }
}
export async function sendWa(customerId: number, type: string, phone: string, message: string) {
  const target = normalizeWaPhone(phone);
  if (!target) { await logWa(customerId,type,phone,message,'gagal','nomor tidak valid'); return { ok:false, message:'Nomor WA tidak valid.' }; }
  try {
    if (!(await ensureBaileys())) {
      const msg = 'WhatsApp belum terhubung. Scan QR di tab Sambungkan.';
      await logWa(customerId,type,target,message,'gagal',msg);
      return { ok:false, message:msg };
    }
    const result = await sendBaileysText(target, message);
    await logWa(customerId,type,target,message,result.ok?'terkirim':'gagal',result.message);
    return result;
  } catch (e: any) {
    await logWa(customerId,type,target,message,'gagal',e?.message || String(e));
    return { ok:false, message:e?.message || 'Gagal mengirim WhatsApp.' };
  }
}
export async function waQrStart() {
  await startBaileys();
  // Beri socket kesempatan menerima QR pertama sebelum menjawab.
  for (let i = 0; i < 20; i++) {
    const status = await baileysStatus();
    if (status.connected || status.qr_image_url) break;
    await new Promise((r) => setTimeout(r, 500));
  }
  const status = await baileysStatus();
  return { ok:true, already_logged_in:status.connected, qr_image_url:status.qr_image_url, message:status.message };
}
export async function waLogout() {
  await stopBaileys(true);
  return { message:'Sesi WhatsApp dikeluarkan. Hubungkan lagi untuk scan QR baru.' };
}

// Satu jalur WA (audit 2026-12-31): kwitansi/tagihan per tagihan
// TIDAK lagi dikirim langsung melewati dedup/jam kirim/jeda, melainkan
// diantrekan seperti jalur massal lalu proses antrean dipicu sekarang
// (tetap di dalam jam kirim). Kwitansi gambar ikut antrean lewat
// image_path; dedup kwitansi sekali per tagihan, tagihan sekali per
// hari. Mengembalikan ok=true bila terantre (atau sudah terantre).
export async function sendInvoiceWhatsApp(invoice:any,admin:string,forcePaid=false) {
  const phone=normalizeWaPhone(String(invoice.whatsapp || ''));
  if(!phone)return {ok:false,message:'Nomor WA pelanggan kosong/tidak valid.'};
  const paid=forcePaid || ['paid','lunas'].includes(String(invoice.status));
  const kind=paid?'kwitansi':'tagihan';
  const templateKey=paid?'wa_tpl_kwitansi':'wa_tpl_tagihan';
  const amount='Rp '+new Intl.NumberFormat('id-ID').format(Number(invoice.total_tagihan || 0));
  const paidDate=String(invoice.tanggal_lunas || todayJakarta());
  const vars={nama:invoice.nama_pelanggan,periode:invoice.periode_bulan,nominal:amount,nomor:invoice.nomor_tagihan,jatuh_tempo:invoice.batas_bayar,tanggal_lunas:paidDate,admin};
  const template=await waTemplate(templateKey);
  const message=await renderWa(template,vars);
  if(!message.trim())return {ok:false,message:'Template WA kosong.'};
  let imagePath: string | null = null;
  if(paid && (await getSetting('wa_kwitansi_image','1'))==='1') {
    try {
      const receipt=await renderReceipt({number:String(invoice.nomor_tagihan || 'x'),paidDate,customer:String(invoice.nama_pelanggan || ''),period:String(invoice.periode_bulan || ''),amount:Number(invoice.total_tagihan || 0),admin});
      imagePath=receipt.fullPath;
    } catch(e) {console.error('[wa receipt]',e);}
  }
  const dedupKey=invoice.id
    ? (paid ? `kwitansi:${invoice.id}` : `tagihan:${invoice.id}:${todayJakarta()}`)
    : null;
  const queued=await enqueueWa({
    customerId:Number(invoice.customer_id || 0),
    invoiceId:invoice.id?Number(invoice.id):null,
    tipe:kind,target:phone,pesan:message,dedupKey,imagePath,
  });
  kickWaQueue();
  return queued
    ? {ok:true,message:`WA ${kind} diantrekan ke ${phone} (terkirim dalam jam kirim).`}
    : {ok:true,message:`WA ${kind} sudah diantrekan sebelumnya.`};
}

/**
 * Antrekan WA tagihan (belum lunas) ke wa_queue — jalur yang sama dengan
 * tagihan massal. WhatsApp nonaktif/belum terhubung tidak membatalkan antrean;
 * pesan terkirim oleh proses antrean setelah WA diaktifkan.
 * Mengembalikan status agar pemanggil bisa melaporkan antre/lewat/gagal.
 */
export async function queueInvoiceWhatsApp(invoice:any): Promise<{status:'antre'|'lewat'|'gagal', alasan?:string, phone?:string}> {
  const phone=normalizeWaPhone(String(invoice.whatsapp || ''));
  if(!phone) return {status:'lewat',alasan:'nomor WA kosong/tidak valid'};
  const template=await waTemplate('wa_tpl_tagihan');
  const amount='Rp '+new Intl.NumberFormat('id-ID').format(Number(invoice.total_tagihan || 0));
  const message=await renderWa(template,{nama:invoice.nama_pelanggan,periode:invoice.periode_bulan,nominal:amount,nomor:invoice.nomor_tagihan,jatuh_tempo:invoice.batas_bayar});
  if(!message.trim()) return {status:'lewat',alasan:'template WA kosong',phone};
  // Dedupe per tagihan per hari (Asia/Jakarta): klik ganda/bulk ulang hari
  // yang sama tidak mengantrekan dobel; kirim ulang hari berikutnya tetap bisa.
  const dedupKey=invoice.id ? `tagihan:${invoice.id}:${todayJakarta()}` : null;
  try{
    const inserted=await enqueueWa({customerId:Number(invoice.customer_id||0),invoiceId:invoice.id?Number(invoice.id):null,tipe:'tagihan',target:phone,pesan:message,dedupKey});
    if(!inserted) return {status:'lewat',alasan:'sudah diantrekan hari ini',phone};
    kickWaQueue();
    return {status:'antre',phone};
  }catch(e:any){ return {status:'gagal',alasan:e?.message||'gagal menulis antrean',phone}; }
}

// globalThis: modul ini ter-bundle dalam beberapa salinan (plugin + SSR).
// Flag sibuk per scope tenant: antrean tenant A yang sedang diproses
// tidak menghalangi antrean tenant B (lease DB tetap per database
// tenant masing-masing sebagai pagar antar-proses).
const waBusy = (globalThis as typeof globalThis & { __belinkWaBusy?: Set<string> }).__belinkWaBusy ||= new Set<string>();
export async function processWaQueue(force = false) {
  // Gerbang impor level-job: file DB tidak diganti di tengah batch WA.
  return withDbJob(() => processWaQueueInner(force));
}

async function processWaQueueInner(force = false) {
  const busyKey = scopeKey(currentScope());
  if (waBusy.has(busyKey)) return { success:false,message:'Proses antrean WA sedang berjalan.',skipped:true,sent:0,failed:0,processed:0,cancelled:0 };
  waBusy.add(busyKey);
  // Lease DB menggantikan ketergantungan pada flag sibuk in-memory saja:
  // instance lain tidak memproses antrean yang sama bersamaan (T8). Klaim
  // per baris (pending -> sending kondisional) tetap jadi pagar kedua.
  const leaseToken = await acquireLease('wa_queue', 30 * 60 * 1000).catch(() => null);
  if (!leaseToken) {
    waBusy.delete(busyKey);
    return { success:false,message:'Proses antrean WA sedang berjalan di instance lain.',skipped:true,sent:0,failed:0,processed:0,cancelled:0 };
  }
  try {
    if ((await getSetting('wa_enabled','0')) !== '1') return { success:false,message:'WhatsApp nonaktif.',skipped:true,sent:0,failed:0,processed:0,cancelled:0 };
    const jamKeMenit = (v: string, fallback: number) => {
      const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v || '').trim());
      return m ? Number(m[1]) * 60 + Number(m[2]) : fallback;
    };
    const startRaw = await getSetting('wa_jam_mulai','07:00'), endRaw = await getSetting('wa_jam_selesai','21:00');
    const start = jamKeMenit(startRaw, 7 * 60), end = jamKeMenit(endRaw, 21 * 60);
    // Jendela boleh lewat tengah malam (mis. 21:00-05:00). Mulai == selesai
    // berarti jendela kosong (perilaku lama), bukan 24 jam.
    const dalamJendela = () => {
      const now = jamKeMenit(timeJakartaHHMM(), 0);
      return start < end ? (now >= start && now < end)
        : start > end ? (now >= start || now < end) : false;
    };
    if (!force && !dalamJendela()) return { success:false,message:`Di luar jam kirim (${startRaw}-${endRaw}).`,skipped:true,sent:0,failed:0,processed:0,cancelled:0 };
    // Belum terhubung: jangan klaim baris apa pun. Antrean tetap pending
    // (attempts tidak naik) dan terkirim setelah QR di-scan.
    if (!(await ensureBaileys())) return { success:false,message:'WhatsApp belum terhubung — antrean menunggu.',skipped:true,sent:0,failed:0,processed:0,cancelled:0 };
    let max = Number(await getSetting('wa_max_per_run','20'));
    max = Number.isFinite(max) && max >= 1 ? Math.min(500, Math.trunc(max)) : 20;
    // Batas jadwal dihitung di aplikasi (Asia/Jakarta) dan dikirim sebagai
    // parameter; scheduled_at tersimpan dalam format string yang sama.
    const rows = await queryAll("SELECT * FROM wa_queue WHERE ((status='pending' AND (scheduled_at IS NULL OR scheduled_at<=?)) OR (status='sending' AND scheduled_at IS NOT NULL AND scheduled_at<=?)) ORDER BY id ASC LIMIT ?",[nowJakarta(),nowJakarta(),max]);
    let sent=0, failed=0, processed=0, cancelled=0;
    const batchStart = Date.now();
    for (const row of rows) {
      // Jam kirim dicek ulang TIAP pesan (audit 2026-12-31): batch
      // besar dengan jeda bisa berjalan berjam-jam melewati jam
      // selesai bila hanya dicek sekali di awal. Sisa antrean tetap
      // pending untuk jendela berikutnya. Batch juga dibatasi
      // 25 menit agar lease/gerbang impor tidak tertahan terlalu lama.
      if (!force && !dalamJendela()) break;
      if (Date.now() - batchStart > 25 * 60 * 1000) break;
      if (!(await renewLease('wa_queue', leaseToken, 30 * 60 * 1000))) break;
      const claimNow = nowJakarta();
      const claimed = await txExecResult([["UPDATE wa_queue SET status='sending',scheduled_at=? WHERE id=? AND ((status='pending' AND (scheduled_at IS NULL OR scheduled_at<=?)) OR (status='sending' AND scheduled_at<=?))",jakartaPlusMinutes(10),row.id,claimNow,claimNow]]);
      if (!claimed[0]) continue;
      processed++;
      // Validasi ulang sebelum kirim (T7): pesan antrean adalah snapshot.
      // Tagihan yang sudah lunas/dihapus tidak boleh menerima pesan tagihan;
      // nomor tujuan memakai nomor pelanggan terkini; tipe antrean lama yang
      // fiturnya sudah dihapus dibatalkan, tidak dikirim.
      let target = String(row.target || '');
      let cancelReason = '';
      const tipe = String(row.tipe || '');
      if (!['tagihan','aktivasi','kwitansi','manual','tes'].includes(tipe)) {
        cancelReason = 'Dibatalkan: jenis pesan ini sudah tidak didukung.';
      } else if (!String(row.pesan || '').trim()) {
        cancelReason = 'Dibatalkan: pesan kosong.';
      } else if (row.invoice_id) {
        const inv = await queryOne(
          'SELECT i.status, c.whatsapp FROM invoices i LEFT JOIN customers c ON c.id=i.customer_id WHERE i.id=?',
          [row.invoice_id],
        );
        if (!inv) cancelReason = 'Dibatalkan: tagihan sudah dihapus.';
        else if (tipe === 'tagihan' && ['paid','lunas'].includes(String(inv.status))) {
          cancelReason = 'Dibatalkan: tagihan sudah lunas.';
        } else {
          const latest = normalizeWaPhone(String(inv.whatsapp || ''));
          if (latest) target = latest;
          else cancelReason = 'Dibatalkan: nomor WA pelanggan kosong/tidak valid.';
        }
      } else if (row.customer_id) {
        const customer = await queryOne('SELECT whatsapp FROM customers WHERE id=?', [row.customer_id]);
        if (!customer) cancelReason = 'Dibatalkan: pelanggan sudah dihapus.';
        else {
          const latest = normalizeWaPhone(String(customer.whatsapp || ''));
          if (latest) target = latest;
        }
      }
      if (cancelReason) {
        cancelled++;
        await queryExec("UPDATE wa_queue SET status='cancelled',respon=? WHERE id=? AND status='sending'",[cancelReason,row.id]);
        continue;
      }
      const result = row.image_path
        ? await sendWaImage(Number(row.customer_id || 0),tipe,target,String(row.pesan || ''),String(row.image_path))
            .then(async (r) => r.ok ? r : sendWa(Number(row.customer_id || 0),tipe,target,String(row.pesan || '')))
        : await sendWa(Number(row.customer_id || 0),tipe,target,String(row.pesan || ''));
      const tries = Number(row.attempts || 0) + 1;
      if (result.ok) {
        sent++;
        await queryExec("UPDATE wa_queue SET status='sent',attempts=?,respon=?,sent_at=? WHERE id=? AND status='sending'",[tries,result.message,nowJakarta(),row.id]);
      } else if (tries < 3) {
        await queryExec("UPDATE wa_queue SET status='pending',attempts=?,respon=?,scheduled_at=? WHERE id=? AND status='sending'",[tries,result.message,jakartaPlusMinutes(15),row.id]);
      } else {
        failed++;
        await queryExec("UPDATE wa_queue SET status='failed',attempts=?,respon=? WHERE id=? AND status='sending'",[tries,result.message,row.id]);
      }
      const clampDetik = (v: number, fallback: number) => Number.isFinite(v) ? Math.max(0, Math.min(3600, v)) : fallback;
      const delay = clampDetik(Number(await getSetting('wa_delay_detik','15')), 15)
        + Math.floor(Math.random() * clampDetik(Number(await getSetting('wa_jitter_detik','10')), 10));
      if (delay > 0 && rows.indexOf(row) < rows.length-1) await new Promise(resolve => setTimeout(resolve,Math.min(delay,60)*1000));
    }
    return { success:true,message:`WA: ${sent} terkirim, ${failed} gagal permanen, ${cancelled} dibatalkan.`,sent,failed,processed,cancelled };
  } finally {
    await releaseLease('wa_queue', leaseToken);
    waBusy.delete(busyKey);
  }
}
