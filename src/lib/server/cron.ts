import { getSetting, queryAll, queryExec, saveSetting, txRun, withDbJob } from './db';
import { currentScope, runWithScope, scopeKey, tenantScopes, type TenantScope } from './tenant.ts';
import { processWaQueue } from './wa';
import { nowJakarta, timeJakartaHHMM, todayJakarta } from './time';
import { routerOS, rosTrap } from './routeros';
import { processVoucherExpiry } from './hotspot';
import {
  acquireLease, releaseLease, leaseActive,
  applyPppoeEnsure, completeSyncJob, enqueueSyncJobTx, processSyncJobs, getSyncJobsSummary,
} from './sync';

const defs = [
  { key:'wa_queue', name:'Proses Antrean WA', enabled:false, interval:5 },
  { key:'sync_jobs', name:'Sinkronisasi MikroTik', enabled:true, interval:5 },
  { key:'sync_koneksi', name:'Sinkron Koneksi', enabled:true, interval:5 },
  { key:'auto_isolir', name:'Auto Isolir', enabled:false, interval:1440 },
  { key:'voucher_expire', name:'Voucher Hotspot Kedaluwarsa', enabled:true, interval:5 },
];
// State scheduler di globalThis: bundle produksi memuat modul ini dalam
// beberapa salinan (plugin Nitro + chunk SSR route), variabel modul
// membuat guard start/running tidak saling terlihat antar salinan.
// Set job berjalan dikunci per scope tenant ("tenant:<slug>:<job>"),
// jadi job tenant A tidak menghalangi job yang sama di tenant B;
// setting/lease/last_run tetap di database tenant masing-masing.
type CronRuntime = {
  running: Set<string>;
  startedAt: string;
  scheduler: ReturnType<typeof setInterval> | undefined;
};
const rt: CronRuntime = (globalThis as typeof globalThis & { __belinkCronRuntime?: CronRuntime }).__belinkCronRuntime ||= {
  running: new Set<string>(), startedAt: nowJakarta(), scheduler: undefined,
};
const running = rt.running;
const startedAt = rt.startedAt;
function runningKey(scope: TenantScope, key: string) {
  return `${scopeKey(scope)}:${key}`;
}

// Interval dibatasi 1-10080 menit (maks 7 hari); auto_isolir minimal
// 60 menit agar tidak mengisolir berulang terlalu agresif.
function clampInterval(key: string, raw: any, fallback: number) {
  const min = key === 'auto_isolir' ? 60 : 1;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return Math.max(min, Math.min(10080, fallback));
  return Math.max(min, Math.min(10080, Math.trunc(n)));
}

async function config(def: typeof defs[number]) {
  const enabledValue = await getSetting(`cron_${def.key}_enabled`,'');
  const intervalValue = await getSetting(`cron_${def.key}_interval_min`,'');
  return {
    enabled: enabledValue ? enabledValue === '1' : def.enabled,
    intervalMin: clampInterval(def.key, intervalValue, def.interval),
    lastRun: await getSetting(`cron_${def.key}_last_run`,''),
    lastResult: (await getSetting(`cron_${def.key}_last_result`,'')).slice(0,500),
    lastStatus: await getSetting(`cron_${def.key}_last_status`,''),
    jam: def.key === 'auto_isolir' ? await getSetting('cron_auto_isolir_jam','01:00') : undefined,
  };
}
async function setLast(key: string,status: string,result: string) {
  const now = nowJakarta();
  await saveSetting(`cron_${key}_last_run`,now);
  await saveSetting(`cron_${key}_last_status`,status);
  await saveSetting(`cron_${key}_last_result`,result.slice(0,500));
}

// Sinkron koneksi hanya menulis yang berubah (audit optimasi
// 2026-12-30): sebelumnya tiap sesi online di-UPDATE satu-satu tiap
// 5 menit (±259 transaksi/run/tenant, hampir semua nilai sama).
// Sekarang keadaan DB dibandingkan di memori: transisi online/offline
// dan perubahan IP saja yang ditulis per pelanggan. last_seen tetap
// dijaga segar untuk peringatan data basi dashboard (ambang 15 menit)
// dan "Terakhir Terlihat" di detail: satu UPDATE massal menyegarkan
// sesi online yang last_seen-nya lebih tua dari 10 menit.
async function syncConnections() {
  const routers = await queryAll('SELECT * FROM routers ORDER BY lokasi_site ASC');
  let updated=0, activeSessions=0;
  for (const router of routers) {
    let client;
    try { client = routerOS(router,5000); }
    catch (e) { console.error('[cron sync] router', router.id, e); continue; }
    if (!await client.connect()) {
      if (router.status !== 'offline' || !router.last_check || String(router.last_check) < nowJakarta(-10*60_000)) {
        await queryExec("UPDATE routers SET status='offline',last_check=? WHERE id=?",[nowJakarta(),router.id]);
      }
      continue;
    }
    try {
      const active = await client.comm('/ppp/active/print');
      const trap = rosTrap(active);
      if (trap) continue;
      const now = nowJakarta();
      const sessions = new Map<string,string>();
      for (const session of active) {
        const username = String(session.name || '');
        if (username) sessions.set(username, String(session.address || ''));
      }
      activeSessions += sessions.size;
      const customers = await queryAll(
        'SELECT id,pppoe_username,status_koneksi,ip FROM customers WHERE router_id=?',[router.id]);
      const byUsername = new Map<string,any>();
      for (const c of customers) {
        const username = String(c.pppoe_username || '');
        if (username) byUsername.set(username, c);
      }
      for (const [username,address] of sessions) {
        const c = byUsername.get(username);
        if (!c) continue;
        if (c.status_koneksi !== 'online' || String(c.ip || '') !== address) {
          await queryExec("UPDATE customers SET status_koneksi='online',ip=?,last_seen=? WHERE id=?",[address,now,c.id]);
          updated++;
        }
      }
      for (const c of customers) {
        const username = String(c.pppoe_username || '');
        if (c.status_koneksi === 'online' && (!username || !sessions.has(username))) {
          await queryExec("UPDATE customers SET status_koneksi='offline' WHERE id=?",[c.id]);
          updated++;
        }
      }
      if (sessions.size) {
        const names = [...sessions.keys()];
        const ph = names.map(() => '?').join(',');
        await queryExec(
          `UPDATE customers SET last_seen=? WHERE router_id=? AND status_koneksi='online'
           AND pppoe_username IN (${ph}) AND (last_seen IS NULL OR last_seen<?)`,
          [now, router.id, ...names, nowJakarta(-10*60_000)]);
      }
      if (router.status !== 'online' || !router.last_check || String(router.last_check) < nowJakarta(-10*60_000)) {
        await queryExec("UPDATE routers SET status='online',last_check=? WHERE id=?",[now,router.id]);
      }
    } catch (e) { console.error('[cron sync]',e); }
    finally { client.disconnect(); }
  }
  return { message:`Sinkronisasi selesai: ${activeSessions} sesi aktif, ${updated} pelanggan diperbarui.`, updated };
}

async function autoIsolir() {
  // Jatuh tempo dinilai terhadap hari ini Asia/Jakarta yang dihitung di
  // aplikasi (parameter), bukan date('now','localtime') server/DB.
  const today = todayJakarta();
  const customers = await queryAll("SELECT c.id,c.pppoe_username,c.router_id,c.nama_pelanggan FROM customers c WHERE c.status='aktif' AND EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=c.id AND i.status NOT IN ('paid','lunas') AND date(i.batas_bayar)<?)", [today]);
  let count=0, failed=0, queued=0;
  for (const customer of customers) {
    if (!customer.router_id || !customer.pppoe_username) { failed++; continue; }
    // Klaim kondisional + recheck tunggakan dalam satu UPDATE (T5): bila
    // pelanggan baru saja lunas setelah snapshot di atas, EXISTS gagal dan
    // pelanggan TIDAK diisolir. Status DB menjadi 'isolir' lebih dulu
    // sebagai keadaan yang diinginkan; kegagalan MikroTik masuk outbox.
    // Klaim + job outbox satu transaksi: status isolir tidak pernah
    // tercatat tanpa job penerapan ke MikroTik.
    const claimed = await txRun(async (tx) => {
      const claim = await tx.exec(
        `UPDATE customers SET status='isolir', isolir_manual=0 WHERE id=? AND status='aktif'
         AND EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id=customers.id
                     AND i.status NOT IN ('paid','lunas') AND date(i.batas_bayar)<?)`,
        [customer.id, today],
      );
      if (!claim.changes) return null;
      return enqueueSyncJobTx(tx, 'pppoe_ensure', { customer_id: Number(customer.id) }, {
        customerId: Number(customer.id), routerId: Number(customer.router_id),
        dedupKey: `pppoe_ensure:${customer.id}`,
      });
    });
    if (!claimed) continue;
    const result = await applyPppoeEnsure(Number(customer.id));
    if (result.ok) { count++; await completeSyncJob(claimed); }
    else queued++;
  }
  const tanpaRows = await queryAll(`SELECT COUNT(DISTINCT c.id) c FROM customers c
    JOIN invoices i ON i.customer_id=c.id
    WHERE c.status='aktif' AND i.status NOT IN ('paid','lunas')
      AND (i.batas_bayar IS NULL OR i.batas_bayar='')`);
  const tanpa = Number((tanpaRows[0] as any)?.c || 0);
  return { message:`Auto-isolir: ${count} pelanggan diisolir.${queued ? ` ${queued} menunggu sinkronisasi MikroTik (outbox).` : ''}${failed ? ` ${failed} pelanggan gagal/lewati (router/username kosong).` : ''}${tanpa ? ` ${tanpa} pelanggan aktif punya tagihan belum lunas tanpa batas bayar (tidak diisolir, periksa datanya).` : ''}`,count,failed,queued,tanpa_batas_bayar:tanpa };
}

export async function runCronJob(key: string) {
  // Gerbang impor level-job (audit 2026-12-31): impor DB menunggu job
  // berjalan selesai (maks 30 detik, lalu impor dibatalkan) dan tidak
  // pernah menukar file di tengah job.
  return withDbJob(() => runCronJobInner(key));
}

async function runCronJobInner(key: string) {
  if (!defs.some(d => d.key === key)) throw new Error('Job tidak ditemukan.');
  const runKey = runningKey(currentScope(), key);
  if (running.has(runKey)) throw new Error('Job sedang berjalan.');
  // Lease DB (T8): dua instance tidak menjalankan job yang sama bersamaan.
  // TTL cukup longgar untuk job terlama (antrean WA dengan delay antar pesan).
  const ttlMs = key === 'wa_queue' ? 35 * 60 * 1000 : 15 * 60 * 1000;
  const token = await acquireLease(`cron:${key}`, ttlMs);
  if (!token) throw new Error('Job sedang berjalan.');
  running.add(runKey);
  try {
    // last_run ditulis saat mulai (bukan setelah selesai) agar scheduler
    // instance lain tidak memicu job yang sama selama job ini berjalan.
    await setLast(key, 'running', 'Job dimulai.');
    let out: any;
    if (key === 'wa_queue') out = await processWaQueue(false);
    else if (key === 'sync_jobs') out = await processSyncJobs();
    else if (key === 'sync_koneksi') out = await syncConnections();
    else if (key === 'auto_isolir') out = await autoIsolir();
    else if (key === 'voucher_expire') out = await processVoucherExpiry();
    const message = String(out?.message || 'Job selesai.');
    await setLast(key,out?.success === false ? 'error':'ok',message);
    return out || {message};
  } catch (e: any) {
    await setLast(key,'error',e?.message || String(e));
    throw e;
  } finally {
    running.delete(runKey);
    await releaseLease(`cron:${key}`, token);
  }
}

export async function getCronData() {
  const configs: Record<string,any> = {};
  const jobs = [];
  for (const def of defs) {
    const cfg = await config(def);
    configs[def.key] = cfg;
    const isRunning = running.has(runningKey(currentScope(), def.key)) || await leaseActive(`cron:${def.key}`);
    jobs.push({ key:def.key,name:def.name,enabled:cfg.enabled,interval:cfg.intervalMin,jam:cfg.jam,lastStatus:cfg.lastStatus,lastResult:cfg.lastResult,lastRun:cfg.lastRun,running:isRunning,nextRun:cfg.enabled?(def.key==='auto_isolir'?`harian ${cfg.jam} WIB`:`tiap ${cfg.intervalMin} mnt`):'' });
  }
  const syncJobs = await getSyncJobsSummary();
  return { success:true,jobs,config:configs,syncJobs,state:{startedAt,running:Object.fromEntries(jobs.map(j=>[j.key,j.running]))} };
}

export async function saveCronSettings(body: Record<string,any>) {
  for (const def of defs) {
    const ek=`cron_${def.key}_enabled`, ik=`cron_${def.key}_interval_min`;
    if (Object.hasOwn(body,ek)) await saveSetting(ek,body[ek] === true || body[ek] === 1 || body[ek] === '1' ? '1':'0');
    if (Object.hasOwn(body,ik)) await saveSetting(ik,String(clampInterval(def.key, body[ik], def.interval)));
  }
  if (Object.hasOwn(body,'cron_auto_isolir_jam')) {
    const jam = String(body.cron_auto_isolir_jam || '').trim();
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(jam)) {
      throw new Error('Jam auto-isolir harus format HH:MM (00:00-23:59).');
    }
    await saveSetting('cron_auto_isolir_jam', jam);
  }
}

async function schedulerTick(onlyScope?: TenantScope) {
  // Satu penjadwal untuk semua tenant: tiap tenant dicek di dalam
  // konteksnya sendiri (setting/last_run dari DB tenant itu), dan
  // kegagalan membaca config satu tenant tidak menghalangi tenant lain.
  const scopes = onlyScope !== undefined ? [onlyScope] : tenantScopes();
  for (const scope of scopes) {
    await runWithScope(scope, async () => {
      for (const def of defs) {
        try {
          const cfg = await config(def);
          if (!cfg.enabled || running.has(runningKey(scope, def.key))) continue;
          const last = Date.parse(cfg.lastRun.replace(' ','T') + '+07:00');
          if (def.key === 'auto_isolir') {
            // Jadwal tetap harian (audit 2026-12-31): sekali sehari
            // pada/sesudah jam WIB yang diatur, bukan interval dari
            // terakhir jalan (restart bisa menggeser isolir ke jam
            // sibuk). Gagal hari ini dicoba lagi sesudah 60 menit.
            const jam = /^([01]\d|2[0-3]):[0-5]\d$/.test(cfg.jam || '') ? cfg.jam! : '01:00';
            const today = todayJakarta();
            const lastDay = await getSetting('cron_auto_isolir_tanggal','');
            const due = timeJakartaHHMM() >= jam && lastDay !== today;
            const retryError = lastDay === today && cfg.lastStatus === 'error'
              && Number.isFinite(last) && Date.now()-last >= 60*60000;
            if (due || retryError) {
              await saveSetting('cron_auto_isolir_tanggal', today);
              void runCronJob(def.key).catch(e => console.error('[cron]', scope?.slug || 'legacy', def.key, e));
            }
            continue;
          }
          if (!cfg.lastRun || !Number.isFinite(last) || Date.now()-last >= cfg.intervalMin*60000) {
            void runCronJob(def.key).catch(e => console.error('[cron]', scope?.slug || 'legacy', def.key, e));
          }
        } catch (e) { console.error('[cron scheduler]', scope?.slug || 'legacy', e); }
      }
    });
  }
}

export function startCronScheduler() {
  if (rt.scheduler) return;
  rt.scheduler = setInterval(() => { void schedulerTick().catch(e => console.error('[cron scheduler]', e)); },30000);
  rt.scheduler.unref?.();
}

export function stopCronScheduler() {
  if (rt.scheduler) clearInterval(rt.scheduler);
  rt.scheduler = undefined;
}

// Setelah impor DB: hidupkan ulang penjadwal dan langsung cek job yang
// jatuh tempo terhadap setting DB baru, tanpa menunggu tick 30 detik
// berikutnya apalagi restart instance. Hanya scope tenant yang baru
// diimpor yang dicek sekarang; tenant lain tetap jadwal tick biasa.
export function refreshCronScheduler() {
  const scope = currentScope();
  stopCronScheduler();
  startCronScheduler();
  // Tenant nonaktif tidak ikut background: impor DB tenant nonaktif
  // dari panel tidak boleh membangunkan cron-nya. Job tenant itu baru
  // jalan lagi setelah tenant diaktifkan (tick biasa).
  if (scope && !scope.active) return;
  void schedulerTick(scope).catch(e => console.error('[cron scheduler]', scope?.slug || 'legacy', e));
}
