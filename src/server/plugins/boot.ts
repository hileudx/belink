import { definePlugin } from 'nitro'
import { startCronScheduler, stopCronScheduler } from '../../lib/server/cron'
import { closeAllRemoteLocks, sweepRemoteNatOnStartup } from '../../lib/server/remote'

// Padanan instrumentation.ts Belink Next: jalan sekali saat server
// start (plugin Nitro), bukan per request. Cron memakai lease DB
// sehingga job tidak dobel antar instance/restart; sweep NAT
// mematikan rule BILLING-REMOTE orphan dari proses sebelumnya.
export default definePlugin((nitroApp) => {
  startCronScheduler()
  // Fire-and-forget agar router yang tidak terjangkau tidak menahan startup.
  void sweepRemoteNatOnStartup().catch(() => {})
  console.log('[belink] cron scheduler + sweep NAT remote dimulai')

  nitroApp.hooks.hook('shutdown', (ctx) => {
    stopCronScheduler()
    // NAT remote dimatikan saat shutdown bersih (SIGTERM/SIGINT via
    // PM2), bukan menunggu kedaluwarsa/startup berikutnya.
    ctx.waitUntil(closeAllRemoteLocks())
  })
  nitroApp.hooks.hook('close', () => {
    stopCronScheduler()
    console.log('[belink] server berhenti, cron dimatikan')
  })
})
