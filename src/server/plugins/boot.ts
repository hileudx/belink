import { definePlugin } from 'nitro'
import { startCronScheduler, stopCronScheduler } from '../../lib/server/cron'
import { closeAllRemoteLocks, sweepRemoteNatOnStartup } from '../../lib/server/remote'
import { getSetting } from '../../lib/server/db'
import { startBaileys, stopAllBaileys } from '../../lib/server/baileys'
import { runWithScope, tenantModeEnabled, tenantScopes } from '../../lib/server/tenant'

// Padanan instrumentation.ts Belink Next: jalan sekali saat server
// start (plugin Nitro), bukan per request. Cron memakai lease DB
// sehingga job tidak dobel antar instance/restart; sweep NAT
// mematikan rule BELINK-REMOTE orphan dari proses sebelumnya.
//
// Multi-tenant Opsi A: satu penjadwal cron untuk semua tenant (tiap
// job berjalan di konteks tenant-nya, setting dan lease dari DB
// tenant itu), satu socket Baileys per tenant dengan folder sesi
// sendiri, dan sweep NAT startup menyapu router semua tenant di
// konteks masing-masing (lock remote per tenant+router). Mode tenant
// belum untuk produksi sampai tes isolasi menyeluruh + uji bayangan.
export default definePlugin((nitroApp) => {
  const scopes = tenantScopes()
  startCronScheduler()
  if (tenantModeEnabled()) {
    console.warn(`[belink] Mode multi-tenant aktif (${scopes.map((s) => s?.slug).join(', ')}). Cron, Baileys, dan sweep NAT remote per tenant dimulai.`)
  }
  // Fire-and-forget agar router yang tidak terjangkau tidak menahan startup.
  void sweepRemoteNatOnStartup().catch(() => {})
  // Baileys per tenant: sambungkan lagi sesi tersimpan tenant itu saat
  // server start bila WhatsApp-nya aktif. Restart tidak perlu scan QR
  // ulang, dan tenant yang WA-nya nonaktif tidak ikut tersambung.
  for (const scope of scopes) {
    void runWithScope(scope, async () => {
      if ((await getSetting('wa_enabled', '0')) === '1') {
        await startBaileys()
        console.log(`[belink] Baileys dimulai${scope ? ` (tenant ${scope.slug})` : ''}`)
      }
    }).catch((e) => console.error(`[belink] Baileys gagal dimulai${scope ? ` (tenant ${scope.slug})` : ''}`, e?.message || e))
  }
  console.log('[belink] cron scheduler dimulai')

  nitroApp.hooks.hook('shutdown', (ctx) => {
    stopCronScheduler()
    // NAT remote dimatikan saat shutdown bersih (SIGTERM/SIGINT via
    // PM2), bukan menunggu kedaluwarsa/startup berikutnya.
    ctx.waitUntil(Promise.all([closeAllRemoteLocks(), stopAllBaileys()]))
  })
  nitroApp.hooks.hook('close', () => {
    stopCronScheduler()
    console.log('[belink] server berhenti, cron dimatikan')
  })
})
