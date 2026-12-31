// Rate-limit percobaan password (login tenant/panel, verifikasi password
// aktor) yang aman terhadap request paralel.
//
// Pola lama "cek bucket -> bcrypt.compare -> catat kegagalan" bisa
// dilewati banjir request paralel: semuanya lolos cek sebelum satu pun
// kegagalan tercatat, lalu bcrypt dijalankan ratusan kali bersamaan
// (audit 2026-12-31). Di sini percobaan DIRESERVASI sinkron sebelum
// verifikasi password dimulai — reservasi ikut terhitung sebagai
// kegagalan selama verifikasi berjalan — dan hanya dicabut bila
// verifikasi berhasil. Karena JavaScript satu thread, cek+reservasi
// tanpa await di antaranya tidak bisa disela request lain.
//
// In-memory, satu instance (PM2 fork 1 seperti asumsi aplikasi ini).
// Map dibatasi ukurannya (eviction entri tertua + sapu kedaluwarsa).

type Entry = { t: number; id: number };
type Bucket = { entries: Entry[] };

const buckets: Map<string, Bucket> =
  (globalThis as any).__belinkRateLimitBuckets ||= new Map();
const MAX_BUCKETS = 10000;
let seq = 0;

export type RateLimitRule = {
  windowMs: number;
  // Mode keras: maks N percobaan gagal/dalam proses per jendela.
  maxFailures?: number;
  // Mode backoff progresif: freeFailures pertama bebas jeda, sesudahnya
  // jeda membesar dari kegagalan terakhir (dibatasi capSec).
  freeFailures?: number;
  capSec?: number;
};

function prune(b: Bucket, now: number, windowMs: number) {
  const cut = now - windowMs;
  b.entries = b.entries.filter((e) => e.t > cut);
}

function getBucket(key: string, create: boolean): Bucket | null {
  let b = buckets.get(key);
  if (b) {
    buckets.delete(key);
    buckets.set(key, b); // segarkan urutan LRU
    return b;
  }
  if (!create) return null;
  if (buckets.size >= MAX_BUCKETS) {
    const now = Date.now();
    for (const [k, v] of buckets) {
      prune(v, now, 15 * 60 * 1000);
      if (!v.entries.length) buckets.delete(k);
    }
    while (buckets.size >= MAX_BUCKETS) {
      const oldest = buckets.keys().next().value;
      if (oldest === undefined) break;
      buckets.delete(oldest);
    }
  }
  b = { entries: [] };
  buckets.set(key, b);
  return b;
}

function waitSecFor(key: string, rule: RateLimitRule, now: number): number {
  const b = getBucket(key, false);
  if (!b) return 0;
  prune(b, now, rule.windowMs);
  if (!b.entries.length) { buckets.delete(key); return 0; }
  if (rule.maxFailures !== undefined) {
    if (b.entries.length < rule.maxFailures) return 0;
    return Math.max(1, Math.ceil((b.entries[0].t + rule.windowMs - now) / 1000));
  }
  const free = rule.freeFailures ?? 0;
  const cap = rule.capSec ?? 120;
  if (b.entries.length <= free) return 0;
  const delaySec = Math.min(cap, 2 ** (b.entries.length - free - 1) * 5);
  const last = b.entries[b.entries.length - 1].t;
  const remaining = Math.ceil((last + delaySec * 1000 - now) / 1000);
  return remaining > 0 ? remaining : 0;
}

export type Reservation = {
  waitSec: number;
  // Panggil sekali setelah verifikasi: success=true mencabut reservasi
  // (percobaan berhasil tidak dihitung), false membiarkannya tercatat
  // sebagai kegagalan. clearKey=true juga membersihkan seluruh bucket
  // kunci pertama (login sukses membersihkan bucket IP+username).
  commit: (success: boolean, clearFirstKey?: boolean) => void;
};

// Cek semua kunci lalu reservasi semuanya sekaligus (sinkron, tanpa
// await): request paralel berikutnya langsung melihat reservasi ini.
export function reserveAttempts(
  specs: Array<{ key: string; rule: RateLimitRule }>,
): Reservation {
  const now = Date.now();
  let wait = 0;
  for (const s of specs) wait = Math.max(wait, waitSecFor(s.key, s.rule, now));
  if (wait > 0) return { waitSec: wait, commit: () => {} };
  const mine: Array<{ key: string; id: number }> = [];
  for (const s of specs) {
    const b = getBucket(s.key, true)!;
    prune(b, now, s.rule.windowMs);
    const id = ++seq;
    b.entries.push({ t: now, id });
    mine.push({ key: s.key, id });
  }
  let done = false;
  return {
    waitSec: 0,
    commit(success: boolean, clearFirstKey = false) {
      if (done) return;
      done = true;
      if (!success) return; // reservasi tetap tercatat sebagai kegagalan
      mine.forEach((m, i) => {
        if (i === 0 && clearFirstKey) { buckets.delete(m.key); return; }
        const b = buckets.get(m.key);
        if (!b) return;
        b.entries = b.entries.filter((e) => e.id !== m.id);
        if (!b.entries.length) buckets.delete(m.key);
      });
    },
  };
}
