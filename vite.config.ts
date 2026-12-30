import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { nitro } from 'nitro/vite'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

export default defineConfig({
  server: { port: 3101 },
  // Chunk JS jangan di /assets: URL itu milik route aset Belink
  // (/assets/img/:name, login-only) dan handler statis Nitro akan
  // menelan request-nya sebelum sampai server route.
  build: { assetsDir: 'static-assets' },
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  plugins: [
    tailwindcss(),
    tanstackStart(),
    // serverDir: plugin boot (cron + sweep NAT) di src/server/plugins,
    // padanan instrumentation.ts Next. Tidak ada api/routes di sana,
    // jadi pemindaian direktori tidak menambah route apa pun.
    // compressPublicAssets: aset statis (JS/CSS/font) dikompresi
    // gzip+brotli saat build dan disajikan terkompresi — muatan
    // pertama HP turun ±68% (audit optimasi 2026-12-30). HTML/API
    // dinamis tidak ikut; kompresi itu urusan proxy di depan bila ada.
    nitro({ preset: 'node-server', serverDir: './src/server', compressPublicAssets: true }),
    viteReact(),
  ],
})
