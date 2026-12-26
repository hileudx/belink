// Konfigurasi PM2 untuk produksi TanStack Start + Nitro:
// pm2 start ecosystem.config.cjs
// Secret dan PORT TIDAK ditulis di sini — file .env dibaca otomatis
// oleh scripts/start.mjs (PORT dari .env, default 3000 bila kosong),
// jadi port bebas diganti di .env tanpa mengubah file ini. cwd
// mengikuti lokasi file ini, jadi repo boleh diletakkan di folder
// mana pun di server.
module.exports = {
  apps: [
    {
      name: 'belink',
      script: 'scripts/start.mjs',
      cwd: __dirname,
      // WAJIB 1 instance, jangan cluster: rate-limit login dan lock
      // remote modem masih in-memory per proses (lihat README,
      // "Batasan deployment"). Cron/antrean memakai lease DB.
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_memory_restart: '1G',
      // Beri waktu shutdown bersih Nitro (cron berhenti, NAT remote
      // dimatikan) sebelum PM2 mengirim SIGKILL.
      kill_timeout: 10000,
      env: {
        NODE_ENV: 'production',
        // PORT sengaja tidak diset di sini: sepenuhnya dari .env
        // (lihat scripts/start.mjs, default 3000 bila kosong).
      },
    },
  ],
};
