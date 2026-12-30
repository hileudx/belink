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

export const startInstance = createStart(() => ({
  requestMiddleware: [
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
