// Informasi resource server untuk panel pengatur keseluruhan:
// CPU, RAM, dan penyimpanan mesin tempat Belink berjalan. Hanya
// dibaca endpoint panel (requirePanel), tidak pernah dikirim ke
// tenant. Sumbernya file /proc + statfs folder data — tanpa
// dependensi dan tanpa menjalankan perintah shell.
//
// Persen CPU dihitung dari selisih dua bacaan /proc/stat. Bacaan
// sebelumnya disimpan di globalThis (bundle produksi memuat beberapa
// salinan modul server; pola sama seperti state tenant/DB), hasil
// di-cache 2 detik supaya polling panel dari beberapa tab tidak
// membebani server. Tiap bagian yang tidak terbaca (mis. bukan
// Linux, /proc tidak ada) dikembalikan null, bukan error: panel
// menampilkan "tidak terbaca" untuk bagian itu saja.
import fs from 'node:fs';
import path from 'node:path';
import { registryDir } from './tenant.ts';

export type CpuSample = { idle: number; total: number; cores: number };
export type ServerResource = {
  cpu: { percent: number | null; cores: number | null; load1: number | null; load5: number | null; load15: number | null } | null;
  ram: { totalBytes: number; usedBytes: number; availableBytes: number; percent: number } | null;
  disk: { totalBytes: number; usedBytes: number; freeBytes: number; percent: number; path: string } | null;
  uptimeSeconds: number | null;
  sampledAt: string;
};

// Baris "cpu  user nice system idle iowait irq softirq steal ...".
// Idle = idle + iowait; total = semua kolom. Jumlah core dari baris
// cpu0, cpu1, ... di file yang sama.
export function parseProcStat(text: string): CpuSample | null {
  let cpu: CpuSample | null = null;
  let cores = 0;
  for (const line of text.split('\n')) {
    if (/^cpu\d+\s/.test(line)) { cores++; continue; }
    if (!line.startsWith('cpu ')) continue;
    const nums = line.slice(4).trim().split(/\s+/).map(Number);
    if (nums.length < 4 || nums.some((n) => !Number.isFinite(n))) return null;
    const total = nums.reduce((a, b) => a + b, 0);
    const idle = nums[3] + (nums[4] || 0);
    cpu = { idle, total, cores: 0 };
  }
  if (!cpu) return null;
  cpu.cores = cores;
  return cpu;
}

export function cpuPercent(prev: CpuSample, next: CpuSample): number | null {
  const totalDelta = next.total - prev.total;
  const idleDelta = next.idle - prev.idle;
  if (totalDelta <= 0) return null;
  const pct = (1 - idleDelta / totalDelta) * 100;
  return Math.round(Math.min(100, Math.max(0, pct)) * 10) / 10;
}

// /proc/meminfo dalam kB. Terpakai = MemTotal - MemAvailable
// (perkiraan kernel soal memori yang bisa dipakai aplikasi baru
// tanpa swap; lebih jujur daripada MemFree). Kernel lama tanpa
// MemAvailable: total - (MemFree + Buffers + Cached).
export function parseMeminfo(text: string): ServerResource['ram'] {
  const kb = (key: string) => {
    const m = new RegExp(`^${key}:\\s+(\\d+)\\s*kB`, 'm').exec(text);
    return m ? Number(m[1]) * 1024 : null;
  };
  const total = kb('MemTotal');
  if (!total) return null;
  const available = kb('MemAvailable')
    ?? Math.min(total, (kb('MemFree') || 0) + (kb('Buffers') || 0) + (kb('Cached') || 0));
  const used = Math.max(0, total - available);
  return {
    totalBytes: total,
    usedBytes: used,
    availableBytes: available,
    percent: Math.round((used / total) * 1000) / 10,
  };
}

export function parseLoadavg(text: string): [number, number, number] | null {
  const nums = text.trim().split(/\s+/).slice(0, 3).map(Number);
  return nums.length === 3 && nums.every(Number.isFinite)
    ? [nums[0], nums[1], nums[2]]
    : null;
}

function readText(file: string): string | null {
  try { return fs.readFileSync(file, 'utf8'); } catch { return null; }
}

function diskResource(): ServerResource['disk'] {
  // Filesystem folder data Belink (registry/tenant di sana); jatuh
  // ke folder kerja lalu root bila folder itu belum ada/tidak terbaca.
  const candidates = [
    registryDir(),
    process.env.BELINK_DATA_DIR ? path.resolve(process.env.BELINK_DATA_DIR) : null,
    process.cwd(),
    '/',
  ].filter((p): p is string => !!p);
  for (const p of candidates) {
    try {
      const st = fs.statfsSync(p);
      const total = st.bsize * st.blocks;
      if (!total) continue;
      const free = st.bsize * st.bavail;
      const used = Math.max(0, total - free);
      return {
        totalBytes: total,
        usedBytes: used,
        freeBytes: free,
        percent: Math.round((used / total) * 1000) / 10,
        path: p,
      };
    } catch { /* coba kandidat berikutnya */ }
  }
  return null;
}

type ResourceStore = {
  prevCpu: CpuSample | null;
  prevAt: number;
  cached: ServerResource | null;
  cachedAt: number;
  inflight: Promise<ServerResource> | null;
};
const store: ResourceStore = (globalThis as typeof globalThis & {
  __belinkServerResource?: ResourceStore;
}).__belinkServerResource ||= {
  prevCpu: null, prevAt: 0, cached: null, cachedAt: 0, inflight: null,
};

const CACHE_MS = 2000;
// Bacaan CPU yang lebih tua dari ini tidak dipakai sebagai pembanding:
// persennya jadi rata-rata sejak panel terakhir dibuka, bukan keadaan
// sekarang. Ambil pasangan bacaan baru berjarak singkat.
const CPU_STALE_MS = 30_000;

async function sample(): Promise<ServerResource> {
  const statText = readText('/proc/stat');
  let cpuSample = statText ? parseProcStat(statText) : null;
  let percent: number | null = null;
  if (cpuSample) {
    const now = Date.now();
    if (!store.prevCpu || now - store.prevAt > CPU_STALE_MS) {
      const first = cpuSample;
      await new Promise((r) => setTimeout(r, 300));
      const secondText = readText('/proc/stat');
      const second = secondText ? parseProcStat(secondText) : null;
      if (second) {
        percent = cpuPercent(first, second);
        cpuSample = second;
      }
    } else {
      percent = cpuPercent(store.prevCpu, cpuSample);
    }
    store.prevCpu = cpuSample;
    store.prevAt = Date.now();
  }
  const loadText = readText('/proc/loadavg');
  const load = loadText ? parseLoadavg(loadText) : null;
  const memText = readText('/proc/meminfo');
  const uptimeText = readText('/proc/uptime');
  const uptime = uptimeText ? Number(uptimeText.trim().split(/\s+/)[0]) : NaN;
  return {
    cpu: cpuSample || load
      ? {
          percent,
          cores: cpuSample?.cores || null,
          load1: load?.[0] ?? null,
          load5: load?.[1] ?? null,
          load15: load?.[2] ?? null,
        }
      : null,
    ram: memText ? parseMeminfo(memText) : null,
    disk: diskResource(),
    uptimeSeconds: Number.isFinite(uptime) ? Math.floor(uptime) : null,
    sampledAt: new Date().toISOString(),
  };
}

export async function serverResource(): Promise<ServerResource> {
  const now = Date.now();
  if (store.cached && now - store.cachedAt < CACHE_MS) return store.cached;
  if (!store.inflight) {
    store.inflight = sample()
      .then((r) => {
        store.cached = r;
        store.cachedAt = Date.now();
        return r;
      })
      .finally(() => { store.inflight = null; });
  }
  return store.inflight;
}
