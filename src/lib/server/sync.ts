import crypto from 'node:crypto';
import { queryAll, queryExec, queryOne, type Tx } from './db';
import { currentScope, scopeKey } from './tenant';
import { routerOS, rosTrap, type RouterOSClient } from './routeros';
import { decryptRouter, encryptPassword } from './auth';

// Outbox sinkronisasi DB <-> MikroTik (temuan T5/T6) + lease berbasis DB
// (temuan T8). Prinsip: DB adalah sumber kebenaran keadaan yang diinginkan;
// operasi MikroTik yang gagal dicatat sebagai sync_jobs pending dan di-retry
// cron `sync_jobs` dengan backoff, bukan hilang sebagai pesan teks sesaat.
// Semua handler idempoten (ensure/remove), jadi retry aman. Secret/user yang
// dihapus hanya yang tercatat untuk pelanggan/voucher itu (username dari DB
// atau snapshot payload saat edit/hapus), tidak pernah menyapu secret asing.

export type SyncResult = {
  ok: boolean; message: string;
  // Diisi applyPppoeEnsure bila secret PPPoE baru dibuat di MikroTik:
  // appliedPassword adalah password yang benar-benar terpasang (diberikan
  // operator, atau default sama dengan username).
  createdSecret?: boolean; appliedPassword?: string;
};

const nowIso = () => new Date().toISOString();
// Audit 2026-12-31 (tinggi): job tidak lagi menyerah permanen. Backoff
// naik sampai maks 60 menit lalu retry lambat terus, supaya router mati
// semalam pulih sendiri tanpa klik retry satu-satu.

// ---------- Kunci serialisasi per pelanggan/voucher ----------
// Operasi MikroTik untuk pelanggan yang sama berjalan bergantian di
// proses ini, dan keadaan DB dibaca ulang DI DALAM kunci. Tanpa ini
// ensure basi (mis. auto-isolir) bisa menimpa enable pasca-bayar yang
// lebih baru dan pelanggan lunas tetap terisolir tanpa job retry.
// State di globalThis: bundle produksi memuat modul ini dalam beberapa
// salinan chunk, kunci harus sama untuk semuanya. Kunci per tenant agar
// tenant lain tidak ikut menunggu.
const lockRt = (globalThis as typeof globalThis & { __belinkSyncLocks?: Map<string, Promise<void>> })
  .__belinkSyncLocks ||= new Map();
async function withSyncLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const fullKey = `${scopeKey(currentScope())}|${key}`;
  const prev = lockRt.get(fullKey) || Promise.resolve();
  let release!: () => void;
  const mine = new Promise<void>((r) => { release = r; });
  const chain = prev.then(() => mine);
  lockRt.set(fullKey, chain);
  await prev.catch(() => {});
  try { return await fn(); }
  finally {
    release();
    if (lockRt.get(fullKey) === chain) lockRt.delete(fullKey);
  }
}

// Penanda kepemilikan secret PPPoE buatan Belink di comment MikroTik.
// Secret lama buatan Belink comment-nya nama pelanggan; secret manual
// comment-nya bebas. Keduanya dibedakan dari secret asing di
// applyPppoeEnsureLocked.
export function pppoeOwnerComment(customerId: number, name: string): string {
  return `belink:${customerId} ${String(name || '').trim()}`.trim();
}
function pppoeCommentOwner(comment: string): number | null {
  const m = String(comment || '').trim().match(/^belink:(\d+)\b/);
  return m ? Number(m[1]) : null;
}

// ---------- Lease berbasis DB (cron & antrean WA) ----------
// Ambil kondisional: hanya berhasil bila lease kosong/kedaluwarsa. Token
// acak memastikan hanya pemilik yang bisa melepas. expires_at ISO-8601 UTC
// sehingga perbandingan string berlaku di SQLite/Turso/Postgres.
export async function acquireLease(name: string, ttlMs: number): Promise<string | null> {
  const token = crypto.randomUUID();
  const now = nowIso();
  const expires = new Date(Date.now() + ttlMs).toISOString();
  await queryExec(
    'INSERT INTO cron_leases (name, token, expires_at, acquired_at) VALUES (?,?,?,?) ON CONFLICT(name) DO NOTHING',
    [name, '', now, now],
  );
  const res = await queryExec(
    'UPDATE cron_leases SET token=?, expires_at=?, acquired_at=? WHERE name=? AND (expires_at IS NULL OR expires_at<=? OR token=?)',
    [token, expires, now, name, now, ''],
  );
  return res.changes > 0 ? token : null;
}

export async function releaseLease(name: string, token: string) {
  if (!token) return;
  await queryExec(
    'UPDATE cron_leases SET token=?, expires_at=? WHERE name=? AND token=?',
    ['', nowIso(), name, token],
  ).catch(() => {});
}

// Perpanjang lease yang masih dimiliki token ini (job panjang seperti
// antrean WA: lease 30 menit bisa kedaluwarsa di tengah batch lalu
// instance lain ikut memproses — audit 2026-12-31). Mengembalikan
// false bila lease sudah diambil alih/kedaluwarsa.
export async function renewLease(name: string, token: string, ttlMs: number): Promise<boolean> {
  if (!token) return false;
  const res = await queryExec(
    'UPDATE cron_leases SET expires_at=? WHERE name=? AND token=?',
    [new Date(Date.now() + ttlMs).toISOString(), name, token],
  ).catch(() => ({ changes: 0 }));
  return res.changes > 0;
}

export async function leaseActive(name: string): Promise<boolean> {
  const row = await queryOne('SELECT token, expires_at FROM cron_leases WHERE name=?', [name]).catch(() => null);
  return !!row?.token && String(row.expires_at || '') > nowIso();
}

// ---------- Outbox ----------
// enqueueSyncJobTx menulis job di transaksi DB yang sama dengan perubahan
// keadaan yang diinginkan (audit tinggi: outbox transaksional). Crash
// sesudah commit = job pending tetap ada dan cron yang menerapkan;
// crash sebelum commit = perubahan DB ikut batal. Tidak ada lagi jendela
// "DB berubah tapi job belum tercatat".
// Koalesi: job pending dedup_key sama diperbarui payload-nya DAN version
// naik. Prosesor hanya menandai done/gagal bila version masih sama
// dengan yang dibaca saat mulai, jadi payload yang berubah di tengah
// jalan tidak hilang (job tetap pending dan jalan lagi).
export type EnqueuedJob = { id: number; version: number };
type EnqueueOpts = { customerId?: number | null; routerId?: number | null; dedupKey?: string; delaySec?: number };

async function enqueueWith(
  exec: (sql: string, params?: any[]) => Promise<{ changes: number }>,
  one: (sql: string, params?: any[]) => Promise<any>,
  kind: string, payload: Record<string, any>, opts: EnqueueOpts,
): Promise<EnqueuedJob> {
  const dedupKey = opts.dedupKey || null;
  const next = new Date(Date.now() + Math.max(0, opts.delaySec || 0) * 1000).toISOString();
  const now = nowIso();
  if (dedupKey) {
    const upd = await exec(
      `UPDATE sync_jobs SET kind=?, payload=?, customer_id=?, router_id=?,
              next_attempt_at=?, updated_at=?, version=COALESCE(version,0)+1
       WHERE dedup_key=? AND status='pending'`,
      [kind, JSON.stringify(payload), opts.customerId ?? null, opts.routerId ?? null, next, now, dedupKey],
    );
    if (upd.changes > 0) {
      const row = await one("SELECT id, version FROM sync_jobs WHERE dedup_key=? AND status='pending' ORDER BY id ASC LIMIT 1", [dedupKey]);
      return { id: Number(row?.id || 0), version: Number(row?.version || 0) };
    }
  }
  try {
    await exec(
      `INSERT INTO sync_jobs (kind, payload, dedup_key, customer_id, router_id, status, attempts, last_error, next_attempt_at, created_at, updated_at, version)
       VALUES (?,?,?,?,?,'pending',0,'',?,?,?,0)`,
      [kind, JSON.stringify(payload), dedupKey, opts.customerId ?? null, opts.routerId ?? null, next, now, now],
    );
  } catch (e: any) {
    // Index unik parsial dedup pending: enqueue konkuren menang duluan,
    // koalesi ke job itu.
    if (!dedupKey || !/unique|duplicate/i.test(String(e?.message || e))) throw e;
    return enqueueWith(exec, one, kind, payload, opts);
  }
  const row = dedupKey
    ? await one("SELECT id, version FROM sync_jobs WHERE dedup_key=? AND status='pending' ORDER BY id DESC LIMIT 1", [dedupKey])
    : await one('SELECT id, version FROM sync_jobs ORDER BY id DESC LIMIT 1');
  return { id: Number(row?.id || 0), version: Number(row?.version || 0) };
}

export async function enqueueSyncJob(
  kind: string, payload: Record<string, any>, opts: EnqueueOpts = {},
): Promise<EnqueuedJob> {
  return enqueueWith(
    async (sql, params) => queryExec(sql, params),
    async (sql, params) => queryOne(sql, params),
    kind, payload, opts,
  );
}

export async function enqueueSyncJobTx(
  tx: Tx, kind: string, payload: Record<string, any>, opts: EnqueueOpts = {},
): Promise<EnqueuedJob> {
  return enqueueWith(
    async (sql, params) => tx.exec(sql, params),
    async (sql, params) => tx.queryOne(sql, params),
    kind, payload, opts,
  );
}

// Penerapan langsung sesudah enqueue transaksional berhasil: tandai job
// done, tapi hanya bila version belum berubah (keadaan yang lebih baru
// yang masuk di tengah penerapan tetap pending untuk diterapkan lagi).
export async function completeSyncJob(job: EnqueuedJob | null | undefined): Promise<void> {
  if (!job?.id) return;
  await queryExec(
    "UPDATE sync_jobs SET status='done', last_error='', updated_at=? WHERE id=? AND status='pending' AND COALESCE(version,0)=?",
    [nowIso(), job.id, job.version],
  ).catch((e) => console.error('[sync] tandai job done gagal; cron akan menerapkan ulang (idempoten)', e));
}

// Password PPPoE tidak disimpan plaintext di payload outbox: dienkripsi
// dengan kunci yang sama seperti password router (auth.encryptPassword).
export function encryptSyncPassword(pw: string): string {
  return pw ? encryptPassword(pw) : '';
}
function decryptSyncPassword(enc: string): string {
  if (!enc) return '';
  const out = decryptRouter({ api_password: enc });
  return String(out?.api_password || '');
}

async function connectRouter(routerId: number): Promise<{ client: RouterOSClient; router: any }> {
  const router = await queryOne('SELECT * FROM routers WHERE id=?', [routerId]);
  if (!router) throw new Error(`Router #${routerId} tidak ditemukan di DB.`);
  const client = routerOS(router, 8000);
  if (!await client.connect()) throw new Error(`Gagal konek ke MikroTik ${router.ip_address}.`);
  return { client, router };
}

async function findByName(client: RouterOSClient, path: string, username: string) {
  const rows = await client.comm(`${path}/print`, { '?name': username }, ['?name']);
  const trap = rosTrap(rows);
  if (trap) throw new Error(trap);
  return rows.find(r => r.name === username) || null;
}

async function killActive(client: RouterOSClient, path: string, username: string) {
  const rows = await client.comm(`${path}/print`, { '?name': username }, ['?name']);
  const trap = rosTrap(rows);
  if (trap) throw new Error(trap);
  for (const s of rows) {
    if (s.name === username && s['.id']) {
      const out = await client.talk([`${path}/remove`, `=.id=${s['.id']}`]);
      const err = rosTrap(out);
      if (err) throw new Error(err);
    }
  }
}

// ---------- PPPoE ----------
// Terapkan keadaan pelanggan di DB ke MikroTik: secret ada (buat bila belum),
// profile sesuai paket, password diterapkan bila diberikan, disabled sesuai
// status (isolir = disabled + sesi aktif diputus).
// Keputusan pemilik (2026-12-24): password PPPoE yang baru dibuat SAMA
// dengan username-nya (username otomatis format YYYYMMDDHHMMSS), kecuali
// operator memberikan password eksplisit. Secret yang sudah ada (mis.
// adopsi sesi belum terdaftar / pelanggan lama) password lamanya TIDAK
// ditimpa bila tidak ada password eksplisit.
export async function applyPppoeEnsure(
  customerId: number,
  passwordPlain = '',
): Promise<SyncResult> {
  return withSyncLock(`customer:${customerId}`, () => applyPppoeEnsureLocked(customerId, passwordPlain));
}

async function applyPppoeEnsureLocked(
  customerId: number,
  passwordPlain = '',
): Promise<SyncResult> {
  const customer = await queryOne('SELECT * FROM customers WHERE id=?', [customerId]);
  if (!customer) return { ok: true, message: 'Pelanggan sudah tidak ada; tidak ada yang disinkronkan.' };
  const username = String(customer.pppoe_username || '').trim();
  const routerId = Number(customer.router_id || 0);
  if (!username || !routerId) {
    return { ok: false, message: 'Pelanggan belum punya username PPPoE/router, secret tidak bisa disinkronkan.' };
  }
  const pkg = customer.package_id
    ? await queryOne('SELECT profile_mikrotik FROM packages WHERE id=?', [customer.package_id])
    : null;
  const profile = String(pkg?.profile_mikrotik || 'default').trim() || 'default';
  const disabled = String(customer.status) === 'isolir';
  try {
    const { client } = await connectRouter(routerId);
    try {
      const secret = await findByName(client, '/ppp/secret', username);
      let createdSecret = false;
      let appliedPassword: string | undefined;
      if (!secret?.['.id']) {
        appliedPassword = passwordPlain || username;
        const params: Record<string, string> = {
          name: username, service: 'pppoe', profile,
          password: appliedPassword,
          comment: pppoeOwnerComment(customerId, String(customer.nama_pelanggan || '')),
          disabled: disabled ? 'yes' : 'no',
        };
        const out = await client.comm('/ppp/secret/add', params,
          ['name', 'service', 'profile', 'password', 'comment', 'disabled']);
        const err = rosTrap(out);
        if (err) return { ok: false, message: `Gagal buat secret PPPoE: ${err}` };
        createdSecret = true;
      } else {
        // Secret asing tidak diadopsi/ditimpa diam-diam (audit tinggi):
        // service harus pppoe, penanda belink:<id> harus milik pelanggan
        // ini, dan comment bebas yang tidak cocok nama pelanggan berarti
        // secret manual milik pihak lain — operator harus mengosongkan
        // comment-nya di MikroTik bila memang mau diadopsi. Secret lama
        // buatan Belink comment-nya nama pelanggan, jadi lolos.
        const service = String(secret.service || 'pppoe').toLowerCase();
        if (service !== 'pppoe') {
          return { ok: false, message: `Username ${username} sudah dipakai secret service ${service} di MikroTik; tidak ditimpa. Ganti username pelanggan atau hapus secret itu manual.` };
        }
        const ownerId = pppoeCommentOwner(String(secret.comment || ''));
        if (ownerId !== null && ownerId !== customerId) {
          return { ok: false, message: `Username ${username} tercatat milik pelanggan lain di MikroTik; tidak ditimpa.` };
        }
        const comment = String(secret.comment || '').trim();
        if (ownerId === null && comment && comment !== String(customer.nama_pelanggan || '').trim()) {
          return { ok: false, message: `Username ${username} sudah ada di MikroTik dengan comment "${comment}" (bukan buatan Belink); tidak diadopsi diam-diam. Kosongkan comment secret itu di MikroTik bila memang milik pelanggan ini.` };
        }
        const args = ['/ppp/secret/set', `=.id=${secret['.id']}`,
          `=profile=${profile}`, `=disabled=${disabled ? 'yes' : 'no'}`,
          `=comment=${pppoeOwnerComment(customerId, String(customer.nama_pelanggan || ''))}`];
        if (passwordPlain) {
          args.push(`=password=${passwordPlain}`);
          appliedPassword = passwordPlain;
        }
        const out = await client.talk(args);
        const err = rosTrap(out);
        if (err) return { ok: false, message: `Gagal update secret PPPoE: ${err}` };
      }
      if (disabled) await killActive(client, '/ppp/active', username);
      return {
        ok: true,
        createdSecret,
        appliedPassword,
        message: disabled
          ? 'Secret PPPoE didisable dan sesi aktif diputus di MikroTik.'
          : 'Secret PPPoE aktif di MikroTik (profile sesuai paket).',
      };
    } finally { client.disconnect(); }
  } catch (e: any) {
    return { ok: false, message: e?.message || String(e) };
  }
}

// Hapus secret tercatat (migrasi edit / hapus pelanggan): disable + putus
// sesi + remove. Secret yang sudah tidak ada dianggap selesai.
export async function applyPppoeRemove(routerId: number, username: string): Promise<SyncResult> {
  return withSyncLock(`pppoe-remove:${routerId}:${username.toLowerCase()}`,
    () => applyPppoeRemoveLocked(routerId, username));
}

async function applyPppoeRemoveLocked(routerId: number, username: string): Promise<SyncResult> {
  if (!routerId || !username) return { ok: true, message: 'Tidak ada secret tercatat untuk dihapus.' };
  // Username sudah dipakai pelanggan (baru) di router yang sama: secret
  // itu sekarang miliknya, job hapus lama tidak boleh menghapusnya.
  const reused = await queryOne(
    'SELECT id FROM customers WHERE router_id=? AND lower(pppoe_username)=lower(?) LIMIT 1',
    [routerId, username],
  ).catch(() => null);
  if (reused) {
    return { ok: true, message: `Username ${username} sudah dipakai pelanggan lain di router ini; secret tidak dihapus.` };
  }
  try {
    const { client } = await connectRouter(routerId);
    try {
      const secret = await findByName(client, '/ppp/secret', username);
      if (!secret?.['.id']) return { ok: true, message: 'Secret PPPoE lama sudah tidak ada di MikroTik.' };
      if (String(secret.service || 'pppoe').toLowerCase() !== 'pppoe') {
        return { ok: true, message: `Secret ${username} bukan service pppoe; tidak dihapus.` };
      }
      await client.talk(['/ppp/secret/set', `=.id=${secret['.id']}`, '=disabled=yes']);
      await killActive(client, '/ppp/active', username);
      const out = await client.talk(['/ppp/secret/remove', `=.id=${secret['.id']}`]);
      const err = rosTrap(out);
      return err
        ? { ok: false, message: `Gagal hapus secret PPPoE lama: ${err}` }
        : { ok: true, message: 'Secret PPPoE lama dihapus dari MikroTik.' };
    } finally { client.disconnect(); }
  } catch (e: any) {
    return { ok: false, message: e?.message || String(e) };
  }
}

// Migrasi edit pelanggan: pastikan secret baru sesuai DB dulu, baru hapus
// secret lama (username/router berubah). Urutan ini juga dipakai handler
// outbox agar retry tidak menghapus lama sebelum baru terverifikasi.
export async function applyPppoeMigrate(
  customerId: number,
  oldRouterId: number,
  oldUsername: string,
  passwordPlain = '',
): Promise<SyncResult> {
  return withSyncLock(`customer:${customerId}`,
    () => applyPppoeMigrateLocked(customerId, oldRouterId, oldUsername, passwordPlain));
}

async function applyPppoeMigrateLocked(
  customerId: number,
  oldRouterId: number,
  oldUsername: string,
  passwordPlain = '',
): Promise<SyncResult> {
  const customer = await queryOne('SELECT router_id, pppoe_username FROM customers WHERE id=?', [customerId]);
  if (customer && (!Number(customer.router_id || 0) || !String(customer.pppoe_username || '').trim())) {
    // Router/username dilepas dari pelanggan: tidak ada secret baru yang
    // perlu dibuat, langsung hapus secret lama yang tercatat.
    return applyPppoeRemove(oldRouterId, oldUsername);
  }
  const ensured = await applyPppoeEnsureLocked(customerId, passwordPlain);
  if (!ensured.ok) return ensured;
  const samePlace = customer
    && Number(customer.router_id || 0) === oldRouterId
    && String(customer.pppoe_username || '') === oldUsername;
  if (samePlace || !oldUsername || !oldRouterId) return ensured;
  const removed = await applyPppoeRemove(oldRouterId, oldUsername);
  return removed.ok
    ? { ok: true, createdSecret: ensured.createdSecret, appliedPassword: ensured.appliedPassword, message: `${ensured.message} ${removed.message}` }
    : { ok: false, message: `${ensured.message} Tetapi: ${removed.message}` };
}

// ---------- Hotspot ----------
export async function applyHotspotCreate(voucherId: number): Promise<SyncResult> {
  return withSyncLock(`voucher:${voucherId}`, () => applyHotspotCreateLocked(voucherId));
}

async function applyHotspotCreateLocked(voucherId: number): Promise<SyncResult> {
  const voucher = await queryOne('SELECT * FROM hotspot_vouchers WHERE id=?', [voucherId]);
  if (!voucher) return { ok: true, message: 'Voucher sudah tidak ada di DB.' };
  if (String(voucher.sync_status || '') === 'pending_delete') {
    return { ok: true, message: 'Voucher menunggu hapus; pembuatan dibatalkan.' };
  }
  const routerId = Number(voucher.router_id || 0);
  if (!routerId) return { ok: false, message: 'Router voucher tidak tercatat.' };
  try {
    const { client } = await connectRouter(routerId);
    try {
      const existing = await findByName(client, '/ip/hotspot/user', String(voucher.username));
      if (existing?.['.id']) {
        // Sudah ada: hanya dianggap milik batch ini bila password sama
        // (mis. respons add sebelumnya hilang). Bila beda, jangan timpa
        // user asing — laporkan gagal.
        if (String(existing.password || '') !== String(voucher.password || '')) {
          await queryExec("UPDATE hotspot_vouchers SET sync_status='gagal' WHERE id=?", [voucherId]);
          return { ok: false, message: `Username ${voucher.username} sudah dipakai user lain di MikroTik.` };
        }
        // Samakan profile/disabled dengan keadaan DB (edit profile
        // paket menyinkronkan voucher lama lewat job ini; voucher
        // nonaktif tidak boleh hidup lagi hanya karena job create
        // jalan — audit 2026-12-31).
        const wantDisabled = String(voucher.status || '') === 'nonaktif';
        await client.talk(['/ip/hotspot/user/set', `=.id=${existing['.id']}`,
          `=profile=${String(voucher.profile || 'default')}`,
          `=disabled=${wantDisabled ? 'yes' : 'no'}`,
          '=limit-uptime=0s']);
      } else {
        const params: Record<string, string> = {
          disabled: String(voucher.status || '') === 'nonaktif' ? 'yes' : 'no',
          name: String(voucher.username),
          password: String(voucher.password || ''),
          profile: String(voucher.profile || 'default'),
          comment: `${voucher.nama_paket || ''} | Rp ${Number(voucher.harga || 0)} | ${voucher.batch_id || ''}`,
        };
        // Masa berlaku kalender ditegakkan cron voucher_expire;
        // limit-uptime MikroTik sengaja tidak dipasang.
        const keys = ['name', 'password', 'profile', 'comment', 'disabled'];
        const out = await client.comm('/ip/hotspot/user/add', params, keys);
        const err = rosTrap(out);
        if (err) return { ok: false, message: err };
      }
      await queryExec(
        "UPDATE hotspot_vouchers SET sync_status='synced' WHERE id=?",
        [voucherId],
      );
      return { ok: true, message: 'Voucher aktif di MikroTik.' };
    } finally { client.disconnect(); }
  } catch (e: any) {
    return { ok: false, message: e?.message || String(e) };
  }
}

export async function applyHotspotRemove(voucherId: number, routerId: number, username: string): Promise<SyncResult> {
  return withSyncLock(`voucher:${voucherId || `${routerId}:${username.toLowerCase()}`}`,
    () => applyHotspotRemoveLocked(voucherId, routerId, username));
}

async function applyHotspotRemoveLocked(voucherId: number, routerId: number, username: string): Promise<SyncResult> {
  if (!routerId || !username) return { ok: false, message: 'Router/username voucher tidak tercatat.' };
  // Username sudah dipakai voucher lain di router yang sama: user itu
  // milik voucher baru, job hapus lama tidak boleh menghapusnya.
  const reused = await queryOne(
    'SELECT id FROM hotspot_vouchers WHERE router_id=? AND username=? AND id<>? LIMIT 1',
    [routerId, username, voucherId || 0],
  ).catch(() => null);
  if (reused) {
    if (voucherId) await queryExec('DELETE FROM hotspot_vouchers WHERE id=?', [voucherId]).catch(() => {});
    return { ok: true, message: `Username ${username} sudah dipakai voucher lain; user MikroTik tidak dihapus.` };
  }
  const own = voucherId
    ? await queryOne('SELECT password, batch_id FROM hotspot_vouchers WHERE id=?', [voucherId]).catch(() => null)
    : null;
  try {
    const { client } = await connectRouter(routerId);
    try {
      const user = await findByName(client, '/ip/hotspot/user', username);
      if (user?.['.id']) {
        // Hanya hapus user yang terbukti voucher ini: password sama
        // dengan baris DB, atau comment memuat batch-nya. User asing
        // senama tidak dihapus diam-diam.
        const pwMatch = own && String(user.password || '') === String(own.password || '');
        const batchMatch = own?.batch_id && String(user.comment || '').includes(String(own.batch_id));
        if (own && !pwMatch && !batchMatch) {
          return { ok: false, message: `User hotspot ${username} di MikroTik tidak cocok dengan voucher ini (password/batch beda); tidak dihapus.` };
        }
        await killActive(client, '/ip/hotspot/active', username);
        const out = await client.talk(['/ip/hotspot/user/remove', `=.id=${user['.id']}`]);
        const err = rosTrap(out);
        if (err) return { ok: false, message: err };
      }
      // Baris DB baru dihapus setelah penghapusan MikroTik terkonfirmasi
      // (atau user memang sudah tidak ada di sana).
      if (voucherId) await queryExec('DELETE FROM hotspot_vouchers WHERE id=?', [voucherId]);
      return { ok: true, message: 'Voucher dihapus dari MikroTik dan aplikasi.' };
    } finally { client.disconnect(); }
  } catch (e: any) {
    return { ok: false, message: e?.message || String(e) };
  }
}

export async function applyHotspotSetDisabled(voucherId: number, disabled: boolean): Promise<SyncResult> {
  return withSyncLock(`voucher:${voucherId}`, () => applyHotspotSetDisabledLocked(voucherId, disabled));
}

async function applyHotspotSetDisabledLocked(voucherId: number, disabled: boolean): Promise<SyncResult> {
  const voucher = await queryOne('SELECT * FROM hotspot_vouchers WHERE id=?', [voucherId]);
  if (!voucher) return { ok: true, message: 'Voucher sudah tidak ada di DB.' };
  const routerId = Number(voucher.router_id || 0);
  if (!routerId) return { ok: false, message: 'Router voucher tidak tercatat.' };
  try {
    const { client } = await connectRouter(routerId);
    try {
      const user = await findByName(client, '/ip/hotspot/user', String(voucher.username));
      if (!user?.['.id']) return { ok: false, message: 'Voucher tidak ditemukan di MikroTik.' };
      if (String(user.password || '') !== String(voucher.password || '')
        && !(voucher.batch_id && String(user.comment || '').includes(String(voucher.batch_id)))) {
        return { ok: false, message: `User hotspot ${voucher.username} di MikroTik tidak cocok dengan voucher ini; status tidak diubah.` };
      }
      const out = await client.talk(['/ip/hotspot/user/set', `=.id=${user['.id']}`, `=disabled=${disabled ? 'yes' : 'no'}`]);
      const err = rosTrap(out);
      if (err) return { ok: false, message: err };
      if (disabled) await killActive(client, '/ip/hotspot/active', String(voucher.username));
      await queryExec(
        'UPDATE hotspot_vouchers SET status=?, sync_status=? WHERE id=?',
        [disabled ? 'nonaktif' : 'aktif', 'synced', voucherId],
      );
      return { ok: true, message: disabled ? 'Voucher dinonaktifkan dan sesi aktif diputus.' : 'Voucher diaktifkan lagi.' };
    } finally { client.disconnect(); }
  } catch (e: any) {
    return { ok: false, message: e?.message || String(e) };
  }
}

// ---------- Proses outbox ----------
async function runSyncJob(job: any): Promise<SyncResult> {
  let payload: any;
  try { payload = JSON.parse(String(job.payload || '{}')); } catch { payload = {}; }
  switch (String(job.kind)) {
    case 'pppoe_ensure':
      return applyPppoeEnsure(Number(payload.customer_id || job.customer_id || 0),
        decryptSyncPassword(String(payload.password_enc || '')));
    case 'pppoe_migrate':
      return applyPppoeMigrate(
        Number(payload.customer_id || job.customer_id || 0),
        Number(payload.old_router_id || 0),
        String(payload.old_username || ''),
        decryptSyncPassword(String(payload.password_enc || '')),
      );
    case 'pppoe_remove':
      return applyPppoeRemove(Number(payload.router_id || job.router_id || 0), String(payload.username || ''));
    case 'hotspot_create':
      return applyHotspotCreate(Number(payload.voucher_id || 0));
    case 'hotspot_remove':
      return applyHotspotRemove(Number(payload.voucher_id || 0),
        Number(payload.router_id || job.router_id || 0), String(payload.username || ''));
    case 'hotspot_set_disabled':
      return applyHotspotSetDisabled(Number(payload.voucher_id || 0), !!payload.disabled);
    default:
      return { ok: false, message: `Jenis sync job tidak dikenal: ${job.kind}` };
  }
}

export async function processSyncJobs(limit = 100, onlyJobId = 0) {
  const token = await acquireLease('sync_jobs', 10 * 60 * 1000);
  if (!token) return { success: false, skipped: true, message: 'Proses sinkronisasi sedang berjalan di instance lain.', done: 0, failed: 0, pending: 0 };
  let done = 0, retried = 0;
  try {
    const rows = onlyJobId
      ? await queryAll("SELECT * FROM sync_jobs WHERE id=? AND status IN ('pending','failed')", [onlyJobId])
      : await queryAll(
          "SELECT * FROM sync_jobs WHERE status IN ('pending','failed') AND (next_attempt_at IS NULL OR next_attempt_at<=?) ORDER BY id ASC LIMIT ?",
          [nowIso(), Math.max(1, Math.min(100, limit))],
        );
    for (const job of rows) {
      const attempts = Number(job.attempts || 0) + 1;
      const version = Number(job.version || 0);
      const result = await runSyncJob(job).catch((e: any) => ({ ok: false, message: e?.message || String(e) }));
      if (result.ok) {
        // Hanya tandai done bila payload belum berubah sejak dibaca.
        // Berubah = keadaan terbaru belum diterapkan: tetap pending,
        // langsung jatuh tempo lagi.
        const upd = await queryExec(
          "UPDATE sync_jobs SET status='done', attempts=?, last_error='', updated_at=? WHERE id=? AND COALESCE(version,0)=?",
          [attempts, nowIso(), job.id, version],
        );
        if (upd.changes > 0) done++;
        else {
          retried++;
          await queryExec(
            "UPDATE sync_jobs SET status='pending', next_attempt_at=?, updated_at=? WHERE id=?",
            [nowIso(), nowIso(), job.id],
          );
        }
      } else {
        retried++;
        // Tidak menyerah permanen (audit tinggi): backoff 1,2,4,...
        // menit maks 60, lalu retry lambat terus. Job 'failed' lama
        // ikut dihidupkan lagi jadi pending.
        const delayMin = Math.min(60, 2 ** Math.min(6, attempts - 1));
        const upd = await queryExec(
          `UPDATE sync_jobs SET status='pending', attempts=?, last_error=?, next_attempt_at=?, updated_at=?
           WHERE id=? AND COALESCE(version,0)=?`,
          [attempts, result.message.slice(0, 500),
            new Date(Date.now() + delayMin * 60000).toISOString(), nowIso(), job.id, version],
        );
        if (!upd.changes) {
          await queryExec(
            "UPDATE sync_jobs SET status='pending', next_attempt_at=?, updated_at=? WHERE id=?",
            [nowIso(), nowIso(), job.id],
          );
        }
      }
    }
    const pendingRow = await queryOne("SELECT COUNT(*) as c FROM sync_jobs WHERE status='pending'");
    const pending = Number(pendingRow?.c || 0);
    return {
      success: true,
      message: `Sinkronisasi MikroTik: ${done} selesai, ${retried} dijadwalkan ulang, ${pending} masih pending.`,
      done, failed: 0, retried, pending,
    };
  } finally {
    await releaseLease('sync_jobs', token);
  }
}

// Retry semua job pending/failed sekarang (mis. setelah router pulih),
// tanpa klik satu-satu.
export async function retryAllSyncJobs() {
  await queryExec(
    "UPDATE sync_jobs SET status='pending', attempts=0, next_attempt_at=?, updated_at=? WHERE status IN ('pending','failed')",
    [nowIso(), nowIso()],
  );
  return processSyncJobs(100);
}

export async function retrySyncJob(jobId: number) {
  const job = await queryOne('SELECT id, status FROM sync_jobs WHERE id=?', [jobId]);
  if (!job) return { success: false, message: 'Sync job tidak ditemukan.' };
  if (String(job.status) === 'done') return { success: true, message: 'Sync job sudah selesai.' };
  await queryExec(
    "UPDATE sync_jobs SET status='pending', attempts=0, next_attempt_at=?, updated_at=? WHERE id=?",
    [nowIso(), nowIso(), jobId],
  );
  return processSyncJobs(1, jobId);
}

// Ringkasan untuk halaman Cron: tanpa payload mentah (bisa berisi
// password_enc), hanya label aman.
export async function getSyncJobsSummary() {
  const counts = await queryAll(
    "SELECT status, COUNT(*) as c FROM sync_jobs WHERE status IN ('pending','failed') GROUP BY status",
  ).catch(() => []);
  const byStatus: Record<string, number> = { pending: 0, failed: 0 };
  for (const r of counts) byStatus[String(r.status)] = Number(r.c || 0);
  const rows = await queryAll(
    `SELECT sj.id, sj.kind, sj.status, sj.attempts, sj.last_error, sj.next_attempt_at,
            sj.created_at, sj.customer_id, sj.router_id, c.nama_pelanggan
     FROM sync_jobs sj LEFT JOIN customers c ON c.id = sj.customer_id
     WHERE sj.status IN ('pending','failed') ORDER BY sj.id DESC LIMIT 20`,
  ).catch(() => []);
  return { pending: byStatus.pending, failed: byStatus.failed, jobs: rows };
}
