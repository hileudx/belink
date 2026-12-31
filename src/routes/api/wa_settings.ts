import { createFileRoute } from '@tanstack/react-router'
import { saveSetting } from '@/lib/server/db';
import { fail, json, ok, requireCap, serverError } from '@/lib/server/auth';
import { enqueueWa, kickWaQueue, normalizeWaPhone } from '@/lib/server/wa';
import { currentScope, scopeKey } from '@/lib/server/tenant';

// Cooldown tes WA: maks 1x/menit per (tenant, user) — user id sama di
// tenant lain tidak ikut ter-cooldown (in-memory, satu instance).
const testCooldown = new Map<string, number>();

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
    const cooldownKey = `${scopeKey(currentScope())}:${u.id}`;
    for (const [id, at] of testCooldown) if (now - at >= 60000) testCooldown.delete(id);
    const last = testCooldown.get(cooldownKey) || 0;
    if (now - last < 60000) {
      const wait = Math.ceil((60000 - (now - last)) / 1000);
      const res = fail(`Tes WA dibatasi 1x per menit. Coba lagi dalam ${wait} detik.`,429);
      res.headers.set('Retry-After', String(wait));
      return res;
    }
    testCooldown.set(cooldownKey, now);
    // Tes pun lewat antrean (satu jalur WA); proses dipicu sekarang
    // dan tetap menghormati jam kirim.
    const queued = await enqueueWa({
      customerId: 0, tipe: 'tes', target: phone,
      pesan: 'Tes WhatsApp Belink: pesan ini menandakan koneksi benar.',
      dedupKey: `tes:${cooldownKey}:${now}`,
    });
    kickWaQueue();
    return json({ success:queued, message:queued ? 'Pesan tes diantrekan (terkirim dalam jam kirim).' : 'Pesan tes gagal diantrekan.' });
  }
  // Update parsial: hanya kunci yang dikirim yang diubah, kunci lain
  // tidak tersentuh. Semua divalidasi dulu sebelum ada yang disimpan.
  const updates: Record<string,string> = {};
  const has = (k: string) => Object.hasOwn(b, k);
  if (has('wa_enabled')) updates.wa_enabled = (b.wa_enabled === true || b.wa_enabled === 1 || b.wa_enabled === '1') ? '1' : '0';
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
  if (has('wa_kwitansi_image')) updates.wa_kwitansi_image = (b.wa_kwitansi_image === true || b.wa_kwitansi_image === 1 || b.wa_kwitansi_image === '1') ? '1' : '0';
  try {
    for (const [key,value] of Object.entries(updates)) await saveSetting(key,value);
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
