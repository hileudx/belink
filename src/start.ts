import { createCsrfMiddleware, createMiddleware, createStart } from '@tanstack/react-start'

// Padanan header keamanan global next.config.mjs Belink (S7).
const securityHeaders = createMiddleware().server(async ({ next }) => {
  const result = await next()
  const h = result.response.headers
  h.set('X-Frame-Options', 'DENY')
  h.set('X-Content-Type-Options', 'nosniff')
  h.set('Referrer-Policy', 'same-origin')
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()')
  h.set('Content-Security-Policy', "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'")
  return result
})

// Resolusi tenant dari domain (multi-tenant Opsi A tahap fondasi).
// Tanpa BELINK_PANEL_DOMAIN dan tanpa BELINK_TENANTS_FILE middleware
// ini lewat begitu saja (satu tenant seperti sebelumnya). Mengisi
// BELINK_PANEL_DOMAIN saja sudah mengaktifkan mode tenant + panel
// (registry dibuat otomatis kosong, tenant ditambah dari panel).
// Di mode tenant: Host dicocokkan ke
// registry, konteks tenant dipasang untuk seluruh request, dan domain
// tidak dikenal dijawab 404 — tidak ada fallback tenant default.
// Domain panel (BELINK_PANEL_DOMAIN) adalah pintu terpisah di atas
// semua tenant: hanya /panel yang hidup di sana, dan /panel tidak
// hidup di domain tenant mana pun.
// Import dinamis agar modul server (fs/AsyncLocalStorage) tidak ikut
// ke bundle client. Reverse proxy harus meneruskan Host asli.
const tenantMiddleware = createMiddleware().server(async ({ request, next }) => {
  const { tenantModeEnabled, resolveTenantByHost, runWithTenant, isPanelHost } = await import('./lib/server/tenant')
  const pathname = new URL(request.url).pathname
  const isPanelPath = pathname === '/panel' || pathname.startsWith('/api/panel/')
  if (!tenantModeEnabled()) {
    // Mode satu tenant (legacy, panel domain kosong): panel tidak ada.
    if (isPanelPath) return new Response('Tidak ditemukan', { status: 404 })
    return next()
  }
  // Di belakang reverse proxy tepercaya (TRUST_PROXY=1) Host bisa
  // berupa host internal proxy; domain tenant ada di X-Forwarded-Host.
  // Tanpa TRUST_PROXY header itu tidak dipercaya (bisa dipalsukan
  // untuk memilih tenant lain), Host asli yang dipakai.
  const forwarded = process.env.TRUST_PROXY === '1'
    ? (request.headers.get('x-forwarded-host') || '').split(',')[0].trim()
    : ''
  const host = forwarded || request.headers.get('host') || new URL(request.url).hostname
  // Domain panel pengatur keseluruhan (BELINK_PANEL_DOMAIN): hanya
  // halaman/API panel + aset statis yang boleh lewat, tanpa konteks
  // tenant. Halaman tenant tidak bisa dibuka dari domain panel.
  if (isPanelHost(host)) {
    if (pathname === '/') return Response.redirect(new URL('/panel', request.url), 302)
    const allowed = isPanelPath
      || pathname.startsWith('/static-assets/')
      || pathname === '/manifest.webmanifest'
      || pathname === '/sw.js'
      || pathname === '/assets/img/app-logo.svg'
      || pathname === '/assets/img/icon-192.png'
      || pathname === '/assets/img/icon-512.png'
    if (!allowed) return new Response('Tidak ditemukan', { status: 404 })
    return next()
  }
  // Domain tenant (atau domain asing): panel tidak ada di sini.
  if (isPanelPath) return new Response('Tidak ditemukan', { status: 404 })
  const tenant = resolveTenantByHost(host)
  if (!tenant) return new Response('Tenant tidak dikenal', { status: 404 })
  if (!tenant.active) return new Response('Tenant nonaktif', { status: 503 })
  return runWithTenant(tenant, () => next())
})

// Batas ukuran body global (audit 2026-12-31): sebelumnya body di-parse
// penuh sebelum dicek ukurannya — unggahan 80 MB menaikkan RSS
// 131->368 MB dan login publik menerima JSON tanpa batas; PM2
// max_memory 1G bisa restart (sekalian mereset rate-limit in-memory).
// Batas per jalur: impor DB 65 MiB (file maks 64 MiB + overhead
// multipart), unggahan foto pelanggan 8 MiB (foto maks 5 MiB),
// sisanya 4 MiB (JSON terbesar yang sah: impor CSV pelanggan 1 MiB
// teks; 4 MiB memberi ruang escape JSON terburuk).
// Penegakan: Content-Length di atas batas langsung 413 tanpa membaca
// body. Body chunked tanpa Content-Length ditolak 411: ukurannya
// tidak bisa diketahui tanpa membaca stream, dan membaca clone-nya
// deadlock (tee menunggu cabang asli dibaca handler). Klien aplikasi
// ini (fetch JSON/FormData dari browser) selalu mengirim
// Content-Length; upload streaming tidak dipakai.
const bodyLimitMiddleware = createMiddleware().server(async ({ request, next }) => {
  const method = request.method.toUpperCase()
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next()
  const pathname = new URL(request.url).pathname
  const limit = pathname === '/api/database/import'
      || /^\/api\/panel\/tenants\/[^/]+\/database\/import$/.test(pathname)
    ? 65 * 1024 * 1024
    : pathname === '/api/customers' || pathname.startsWith('/api/customers/')
      ? 8 * 1024 * 1024
      : 4 * 1024 * 1024
  const tooBig = () => new Response(
    JSON.stringify({ success: false, message: `Body request terlalu besar (maks ${Math.round(limit / 1024 / 1024)} MB).` }),
    { status: 413, headers: { 'content-type': 'application/json' } },
  )
  const declaredRaw = request.headers.get('content-length')
  if (declaredRaw !== null && declaredRaw !== '') {
    const declared = Number(declaredRaw)
    if (!Number.isFinite(declared) || declared < 0) return tooBig()
    return declared > limit ? tooBig() : next()
  }
  if (request.headers.get('transfer-encoding')) {
    return new Response(
      JSON.stringify({ success: false, message: 'Content-Length wajib untuk unggahan.' }),
      { status: 411, headers: { 'content-type': 'application/json' } },
    )
  }
  return next()
})

export const startInstance = createStart(() => ({
  requestMiddleware: [
    bodyLimitMiddleware,
    tenantMiddleware,
    // Default createCsrfMiddleware() memvalidasi SEMUA request termasuk GET
    // halaman (403) dan menolak request tanpa Origin. Dikonfigurasi agar
    // setara checkSameOrigin Belink: hanya method non-GET, Origin absen lolos
    // (cookie SameSite=Strict pagar utama).
    createCsrfMiddleware({
      filter: ({ request }) => request.method.toUpperCase() !== 'GET',
      allowRequestsWithoutOriginCheck: true,
    }),
    securityHeaders,
  ],
}))
