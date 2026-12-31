import crypto from 'node:crypto';
import { routerOS, rosTrap, type RouterOSClient } from './routeros';
import { queryAll, queryExec, queryOne, txRun } from './db';
import { enqueueSyncJobTx } from './sync';

// Alfabet voucher tanpa karakter ambigu (0/O, 1/I/L): 32 karakter.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomCode(len: number): string {
  const n = Math.max(1, Math.min(32, Math.trunc(len) || 6));
  const bytes = crypto.randomBytes(n);
  let out = '';
  for (let i = 0; i < n; i++) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

export function sanitizePrefix(raw: any): string {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

// Durasi format MikroTik, contoh: "30m", "12h", "1d", "1w2d", "1d12h30m".
export function isValidDurasi(s: string): boolean {
  const v = String(s || '').trim().toLowerCase();
  if (!v) return true;
  return /^(\d+w)?(\d+d)?(\d+h)?(\d+m)?(\d+s)?$/.test(v) && /\d/.test(v);
}

export function makeBatchId(): string {
  return 'HS' + Date.now().toString(36).toUpperCase() + randomCode(4);
}

export type VoucherUser = {
  username: string;
  password: string;
  profile: string;
  comment: string;
  // Masa berlaku kalender sejak login pertama (bukan limit-uptime
  // MikroTik): disimpan di DB voucher, ditegakkan cron voucher_expire.
  durasi: string;
};

export async function pushHotspotUsers(
  routerRow: any,
  users: VoucherUser[],
): Promise<{ ok: VoucherUser[]; fail: Array<{ username: string; message: string }>; connected: boolean }> {
  const ok: VoucherUser[] = [];
  const fail: Array<{ username: string; message: string }> = [];
  const client = routerOS(routerRow, 8000);
  if (!await client.connect()) {
    return {
      ok,
      fail: users.map(u => ({ username: u.username, message: `Gagal konek ke MikroTik ${routerRow.ip_address}` })),
      connected: false,
    };
  }
  try {
    for (const u of users) {
      try {
        const existing = await client.comm('/ip/hotspot/user/print', { '?name': u.username }, ['?name']);
        if (existing.some(r => r.name === u.username)) {
          fail.push({ username: u.username, message: 'Username sudah ada di MikroTik' });
          continue;
        }
        const params: Record<string, string> = {
          name: u.username,
          password: u.password,
          profile: u.profile || 'default',
          comment: u.comment || '',
        };
        const keys = ['name', 'password', 'profile', 'comment'];
        const result = await client.comm('/ip/hotspot/user/add', params, keys);
        const error = rosTrap(result);
        if (error) fail.push({ username: u.username, message: error });
        else ok.push(u);
      } catch (e: any) {
        fail.push({ username: u.username, message: e?.message || String(e) });
      }
    }
  } finally {
    client.disconnect();
  }
  return { ok, fail, connected: true };
}

async function findHotspotUserId(client: RouterOSClient, username: string): Promise<string> {
  const rows = await client.comm('/ip/hotspot/user/print', { '?name': username }, ['?name']);
  const trap = rosTrap(rows);
  if (trap) throw new Error(trap);
  const found = rows.find(r => r.name === username);
  return found?.['.id'] ? String(found['.id']) : '';
}

export async function removeHotspotUser(routerRow: any, username: string): Promise<{ ok: boolean; message: string }> {
  const client = routerOS(routerRow, 8000);
  if (!await client.connect()) return { ok: false, message: `Gagal konek ke MikroTik ${routerRow.ip_address}` };
  try {
    const id = await findHotspotUserId(client, username);
    if (!id) return { ok: true, message: 'Voucher sudah tidak ada di MikroTik.' };
    const result = await client.talk(['/ip/hotspot/user/remove', `=.id=${id}`]);
    const error = rosTrap(result);
    return error ? { ok: false, message: error } : { ok: true, message: 'Voucher dihapus dari MikroTik.' };
  } catch (e: any) {
    return { ok: false, message: e?.message || String(e) };
  } finally {
    client.disconnect();
  }
}

export async function setHotspotUserDisabled(routerRow: any, username: string, disabled: boolean): Promise<{ ok: boolean; message: string }> {
  const client = routerOS(routerRow, 8000);
  if (!await client.connect()) return { ok: false, message: `Gagal konek ke MikroTik ${routerRow.ip_address}` };
  try {
    const id = await findHotspotUserId(client, username);
    if (!id) return { ok: false, message: 'Voucher tidak ditemukan di MikroTik.' };
    const result = await client.talk(['/ip/hotspot/user/set', `=.id=${id}`, `=disabled=${disabled ? 'yes' : 'no'}`]);
    const error = rosTrap(result);
    return error ? { ok: false, message: error } : { ok: true, message: disabled ? 'Voucher dinonaktifkan di MikroTik.' : 'Voucher diaktifkan lagi di MikroTik.' };
  } catch (e: any) {
    return { ok: false, message: e?.message || String(e) };
  } finally {
    client.disconnect();
  }
}

// ---------- Masa berlaku kalender sejak login pertama ----------
// Durasi paket (cth "12h", "1d", "1w2d") adalah masa berlaku kalender
// sejak login pertama, BUKAN total uptime. limit-uptime MikroTik tidak
// lagi dipasang; cron `voucher_expire` membaca sesi aktif/uptime user,
// mencatat first_login_at + expires_at, dan menghapus voucher yang
// kedaluwarsa dari MikroTik + DB. Ketepatan dibatasi interval cron
// (default 5 menit): login pertama terdeteksi paling lambat satu
// interval setelah terjadi (diperbaiki mundur memakai uptime sesi),
// dan penghapusan bisa lewat sampai satu interval setelah expires_at.
// Bila Belink/server mati, voucher kedaluwarsa tetap bisa login sampai
// cron jalan lagi.

export function parseDurasiMs(s: string): number {
  const v = String(s || '').trim().toLowerCase();
  if (!v || !isValidDurasi(v)) return 0;
  const unit: Record<string, number> = { w: 7 * 86400e3, d: 86400e3, h: 3600e3, m: 60e3, s: 1e3 };
  let total = 0;
  for (const m of v.matchAll(/(\d+)(w|d|h|m|s)/g)) total += Number(m[1]) * unit[m[2]];
  return total;
}

// Uptime RouterOS: "1w2d3h4m5s" atau "03:04:05" (jam bisa > 24).
export function parseRosUptimeMs(s: string): number {
  const v = String(s || '').trim().toLowerCase();
  if (!v) return 0;
  const clock = v.match(/^(\d+):(\d{2}):(\d{2})$/);
  if (clock) return (Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3])) * 1000;
  return parseDurasiMs(v);
}

// first_login_at/expires_at disimpan sebagai jam dinding Asia/Jakarta
// "YYYY-MM-DD HH:mm:ss" seperti kolom waktu DB lain, supaya tampil apa
// adanya di UI tanpa konversi timezone.
export function formatJakartaMs(ms: number): string {
  const d = new Date(ms + 7 * 3600e3);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}
export function parseStoredMs(value: any): number {
  const s = String(value || '').trim();
  if (!s) return NaN;
  return Date.parse(s.endsWith('Z') ? s : s.replace(' ', 'T') + '+07:00');
}

export type VoucherCalendarDecision =
  | { action: 'none' }
  | { action: 'record'; firstLoginAt: string; expiresAt: string }
  | { action: 'delete'; firstLoginAt: string; expiresAt: string };

// Keputusan murni (diuji unit): bukti login pertama = uptime sesi aktif
// bila sedang online, selain itu uptime kumulatif user MikroTik.
// first_login diperkirakan mundur sebesar uptime itu; bila cron melewatkan
// sesi pertama, uptime kumulatif tidak menghitung jeda offline sehingga
// kedaluwarsa bisa sedikit lebih lambat, tidak lebih cepat.
export function decideVoucherCalendar(
  voucher: { durasi?: any; first_login_at?: any; expires_at?: any },
  evidence: { activeUptimeMs: number | null; userUptimeMs: number },
  nowMs: number,
): VoucherCalendarDecision {
  const durasiMs = parseDurasiMs(String(voucher.durasi || ''));
  if (!durasiMs) return { action: 'none' };
  const firstKnown = parseStoredMs(voucher.first_login_at);
  const expiresKnown = parseStoredMs(voucher.expires_at);
  if (Number.isFinite(expiresKnown)) {
    return nowMs >= expiresKnown
      ? { action: 'delete', firstLoginAt: String(voucher.first_login_at || ''), expiresAt: String(voucher.expires_at) }
      : { action: 'none' };
  }
  if (Number.isFinite(firstKnown)) {
    const expiresAt = formatJakartaMs(firstKnown + durasiMs);
    return nowMs >= firstKnown + durasiMs
      ? { action: 'delete', firstLoginAt: String(voucher.first_login_at), expiresAt }
      : { action: 'record', firstLoginAt: String(voucher.first_login_at), expiresAt };
  }
  const uptimeMs = evidence.activeUptimeMs !== null ? evidence.activeUptimeMs : evidence.userUptimeMs;
  if (!(uptimeMs > 0)) return { action: 'none' };
  const firstMs = nowMs - uptimeMs;
  const firstLoginAt = formatJakartaMs(firstMs);
  const expiresAt = formatJakartaMs(firstMs + durasiMs);
  return nowMs >= firstMs + durasiMs
    ? { action: 'delete', firstLoginAt, expiresAt }
    : { action: 'record', firstLoginAt, expiresAt };
}

async function markPendingDelete(voucher: any) {
  // Status + job hapus satu transaksi: pending_delete tidak pernah
  // tercatat tanpa job, dan sweep di bawah mengantrekan ulang baris
  // pending_delete lama yang job-nya hilang (audit 2026-12-31).
  await txRun(async (tx) => {
    await tx.exec("UPDATE hotspot_vouchers SET sync_status='pending_delete' WHERE id=?", [voucher.id]);
    await enqueueSyncJobTx(tx, 'hotspot_remove', {
      voucher_id: Number(voucher.id), router_id: Number(voucher.router_id), username: String(voucher.username),
    }, { routerId: Number(voucher.router_id), dedupKey: `hotspot_remove:${voucher.id}` });
  });
}

export async function processVoucherExpiry(nowMs = Date.now()) {
  const vouchers = await queryAll(
    `SELECT * FROM hotspot_vouchers
     WHERE router_id IS NOT NULL
       AND (sync_status='pending_delete' OR (durasi IS NOT NULL AND durasi<>''))
     ORDER BY router_id ASC, id ASC`);
  let tercatat = 0, terhapus = 0, menungguHapus = 0, routerGagal = 0;
  const byRouter = new Map<number, any[]>();
  for (const v of vouchers) {
    const list = byRouter.get(Number(v.router_id)) || [];
    list.push(v);
    byRouter.set(Number(v.router_id), list);
  }
  for (const [routerId, allList] of byRouter) {
    // pending_delete (termasuk yang job-nya hilang/enqueue lama gagal)
    // selalu diantrekan ulang ke outbox, tidak yatim selamanya.
    const list: any[] = [];
    for (const v of allList) {
      if (String(v.sync_status || '') === 'pending_delete') {
        await markPendingDelete(v).catch(e => console.error('[voucher expire] antre ulang hapus gagal', e));
        menungguHapus++;
      } else list.push(v);
    }
    if (!list.length) continue;
    const router = await queryOne('SELECT * FROM routers WHERE id=?', [routerId]);
    const client = router ? routerOS(router, 8000) : null;
    if (!router || !client || !await client.connect()) {
      routerGagal++;
      // Router tak terjangkau: yang sudah pasti kedaluwarsa ditandai
      // menunggu hapus agar outbox sync_jobs yang mengulanginya.
      for (const v of list) {
        const d = decideVoucherCalendar(v, { activeUptimeMs: null, userUptimeMs: 0 }, nowMs);
        if (d.action === 'delete') { await markPendingDelete(v); menungguHapus++; }
      }
      continue;
    }
    try {
      const activeRows = await client.comm('/ip/hotspot/active/print');
      const userRows = await client.comm('/ip/hotspot/user/print');
      const trap = rosTrap(activeRows) || rosTrap(userRows);
      if (trap) throw new Error(trap);
      const activeByName = new Map<string, any[]>();
      for (const r of activeRows) {
        const rows = activeByName.get(String(r.user || '')) || [];
        rows.push(r);
        activeByName.set(String(r.user || ''), rows);
      }
      const userByName = new Map(userRows.map((r: any) => [String(r.name || ''), r]));
      for (const v of list) {
        const username = String(v.username);
        const sessions = activeByName.get(username) || [];
        const user = userByName.get(username);
        const decision = decideVoucherCalendar(v, {
          activeUptimeMs: sessions.length
            ? Math.max(...sessions.map(r => parseRosUptimeMs(String(r.uptime || ''))))
            : null,
          userUptimeMs: parseRosUptimeMs(String(user?.uptime || '')),
        }, nowMs);
        if (decision.action === 'record') {
          await queryExec(
            'UPDATE hotspot_vouchers SET first_login_at=COALESCE(first_login_at,?), expires_at=? WHERE id=?',
            [decision.firstLoginAt, decision.expiresAt, v.id]);
          tercatat++;
        }
        if (decision.action === 'delete') {
          try {
            for (const r of sessions) {
              if (!r['.id']) continue;
              const out = await client.talk(['/ip/hotspot/active/remove', `=.id=${r['.id']}`]);
              const err = rosTrap(out);
              if (err) throw new Error(err);
            }
            if (user?.['.id']) {
              const pwMatch = String(user.password || '') === String(v.password || '');
              const batchMatch = v.batch_id && String(user.comment || '').includes(String(v.batch_id));
              if (!pwMatch && !batchMatch) {
                throw new Error(`User hotspot ${username} tidak cocok dengan voucher ini; tidak dihapus.`);
              }
              const out = await client.talk(['/ip/hotspot/user/remove', `=.id=${user['.id']}`]);
              const err = rosTrap(out);
              if (err) throw new Error(err);
            }
            // Baris DB hanya dihapus setelah MikroTik terkonfirmasi
            // (atau user memang sudah tidak ada di sana).
            await queryExec('DELETE FROM hotspot_vouchers WHERE id=?', [v.id]);
            terhapus++;
          } catch (e) {
            console.error('[voucher expire] hapus gagal, masuk outbox', username, e);
            await queryExec(
              'UPDATE hotspot_vouchers SET first_login_at=COALESCE(first_login_at,?), expires_at=? WHERE id=?',
              [decision.firstLoginAt || null, decision.expiresAt, v.id]).catch(() => {});
            await markPendingDelete(v);
            menungguHapus++;
          }
          continue;
        }
        // Voucher lama masih membawa limit-uptime kumulatif: bersihkan
        // agar yang berlaku hanya masa kalender dari Belink.
        if (user?.['.id'] && parseRosUptimeMs(String(user['limit-uptime'] || '')) > 0) {
          const out = await client.talk(['/ip/hotspot/user/set', `=.id=${user['.id']}`, '=limit-uptime=0s']);
          const err = rosTrap(out);
          if (err) console.error('[voucher expire] bersihkan limit-uptime gagal', username, err);
        }
      }
    } catch (e) {
      routerGagal++;
      console.error('[voucher expire] router', routerId, e);
    } finally {
      client.disconnect();
    }
  }
  return {
    message: `Voucher hotspot: ${tercatat} login pertama tercatat, ${terhapus} kedaluwarsa dihapus, ${menungguHapus} menunggu hapus${routerGagal ? `, ${routerGagal} router gagal dihubungi` : ''}.`,
    tercatat, terhapus, menungguHapus, routerGagal,
  };
}
