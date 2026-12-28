import { createFileRoute } from '@tanstack/react-router'
import { saveSetting } from '@/lib/server/db';
import { fail, json, ok, requireCap, serverError } from '@/lib/server/auth';
import { normalizeWaPhone, sendWa } from '@/lib/server/wa';

// Cooldown tes WA: maks 1x/menit per user (in-memory, satu instance).
const testCooldown = new Map<number, number>();

function validHttpUrl(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  // Userinfo (user:pass@host) dan fragment ditolak; IP privat/loopback
  // BOLEH (GOWA umumnya jalan di jaringan lokal, mis. 127.0.0.1:3000).
  if (u.username || u.password || u.hash) return null;
  return raw.replace(/\/+$/, '');
}
function clampInt(raw: any, min: number, max: number): number | null {
  if (raw === '' || raw === null || raw === undefined) return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return Math.max(min, Math.min(max, Math.trunc(n)));
}
const JAM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

async function POST(req: Request) {
  const u = await requireCap(req, 'wa.settings'); if (u instanceof Response) return u;
  const b = await req.json().catch(()=>({} as any));
  if (b.action === 'test' || b.aksi === 'test') {
    const phone = normalizeWaPhone(String(b.test_target || ''));
    if (!phone) return fail('Nomor tes tidak valid.',400);
    const now = Date.now();
    for (const [id, at] of testCooldown) if (now - at >= 60000) testCooldown.delete(id);
    const last = testCooldown.get(u.id) || 0;
    if (now - last < 60000) {
      const wait = Math.ceil((60000 - (now - last)) / 1000);
      const res = fail(`Tes WA dibatasi 1x per menit. Coba lagi dalam ${wait} detik.`,429);
      res.headers.set('Retry-After', String(wait));
      return res;
    }
    testCooldown.set(u.id, now);
    const result = await sendWa(0,'tes',phone,'Tes gateway WA Belink: pesan ini menandakan konfigurasi benar.');
    return json({ success:result.ok, message:result.message });
  }
  // Update parsial: hanya kunci yang dikirim yang diubah, kunci lain
  // (termasuk token) tidak tersentuh. Semua divalidasi dulu sebelum
  // ada yang disimpan.
  const updates: Record<string,string> = {};
  const has = (k: string) => Object.hasOwn(b, k);
  if (has('wa_enabled')) updates.wa_enabled = (b.wa_enabled === true || b.wa_enabled === 1 || b.wa_enabled === '1') ? '1' : '0';
  if (has('wa_api_url')) {
    const url = validHttpUrl(String(b.wa_api_url || '').trim());
    if (!url) return fail('Base URL GOWA tidak valid (harus http/https, tanpa user:pass@ dan tanpa #fragment).',400);
    updates.wa_api_url = url;
  }
  if (has('wa_device_id')) updates.wa_device_id = String(b.wa_device_id || '').trim();
  if (has('wa_delay_detik')) {
    const v = clampInt(b.wa_delay_detik, 0, 3600);
    if (v === null) return fail('Jeda antar pesan harus angka 0-3600 detik.',400);
    updates.wa_delay_detik = String(v);
  }
  if (has('wa_jitter_detik')) {
    const v = clampInt(b.wa_jitter_detik, 0, 3600);
    if (v === null) return fail('Jitter harus angka 0-3600 detik.',400);
    updates.wa_jitter_detik = String(v);
  }
  if (has('wa_max_per_run')) {
    const v = clampInt(b.wa_max_per_run, 1, 500);
    if (v === null) return fail('Maks. per run harus angka 1-500.',400);
    updates.wa_max_per_run = String(v);
  }
  for (const key of ['wa_jam_mulai','wa_jam_selesai'] as const) {
    if (has(key)) {
      const v = String(b[key] || '').trim();
      if (!JAM_RE.test(v)) return fail('Jam kirim harus format HH:MM (00:00-23:59).',400);
      updates[key] = v;
    }
  }
  if (has('wa_public_base')) {
    const raw = String(b.wa_public_base || '').trim();
    if (raw) {
      const url = validHttpUrl(raw);
      if (!url) return fail('Public Base URL tidak valid (harus http/https, tanpa user:pass@ dan tanpa #fragment).',400);
      updates.wa_public_base = url;
    } else updates.wa_public_base = '';
  }
  if (has('wa_kwitansi_image')) updates.wa_kwitansi_image = (b.wa_kwitansi_image === true || b.wa_kwitansi_image === 1 || b.wa_kwitansi_image === '1') ? '1' : '0';
  if (has('wa_mode') || has('wa_gateway_mode')) {
    const mode = String(b.wa_mode ?? b.wa_gateway_mode ?? 'gowa');
    if (mode !== 'gowa' && mode !== 'baileys') return fail('Mode gateway WA tidak dikenal (gowa/baileys).',400);
    updates.wa_mode = mode;
  }
  try {
    for (const [key,value] of Object.entries(updates)) await saveSetting(key,value);
    // GET /api/wa/settings/data tidak mengirim token utuh, jadi form
    // mengirim kosong bila token tidak diubah: kosong/absen = pertahankan
    // yang tersimpan, terisi = ganti. (Token tidak bisa dikosongkan dari UI.)
    if (has('wa_api_token')) {
      const token = String(b.wa_api_token || '').trim();
      if (token) await saveSetting('wa_api_token',token);
    }
    return ok('Pengaturan WA disimpan.');
  } catch(e:any) { return serverError('[wa_settings save]', e, 'Gagal menyimpan pengaturan WA.'); }
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/wa_settings')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
