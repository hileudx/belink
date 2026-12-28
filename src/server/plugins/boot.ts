import { definePlugin } from 'nitro'
import { startCronScheduler, stopCronScheduler } from '../../lib/server/cron'
import { closeAllRemoteLocks, sweepRemoteNatOnStartup } from '../../lib/server/remote'
import { getSetting } from '../../lib/server/db'
import { startBaileys, stopBaileys } from '../../lib/server/baileys'

// Padanan instrumentation.ts Belink Next: jalan sekali saat server
// start (plugin Nitro), bukan per request. Cron memakai lease DB
// sehingga job tidak dobel antar instance/restart; sweep NAT
// mematikan rule BELINK-REMOTE orphan dari proses sebelumnya.
export default definePlugin((nitroApp) => {
  startCronScheduler()
  // Fire-and-forget agar router yang tidak terjangkau tidak menahan startup.
  void sweepRemoteNatOnStartup().catch(() => {})
  // Baileys langsung: sambungkan lagi sesi tersimpan saat server start,
  // hanya bila mode Baileys dipilih dan gateway WA aktif.
  void (async () => {
    if ((await getSetting('wa_mode', 'gowa')) === 'baileys' && (await getSetting('wa_enabled', '0')) === '1') {
      await startBaileys()
      console.log('[belink] Baileys dimulai (mode WA langsung)')
    }
  })().catch((e) => console.error('[belink] Baileys gagal dimulai', e?.message || e))
  console.log('[belink] cron scheduler + sweep NAT remote dimulai')

  nitroApp.hooks.hook('shutdown', (ctx) => {
    stopCronScheduler()
    // NAT remote dimatikan saat shutdown bersih (SIGTERM/SIGINT via
    // PM2), bukan menunggu kedaluwarsa/startup berikutnya.
    ctx.waitUntil(Promise.all([closeAllRemoteLocks(), stopBaileys(false)]))
  })
  nitroApp.hooks.hook('close', () => {
    stopCronScheduler()
    console.log('[belink] server berhenti, cron dimatikan')
  })
})
