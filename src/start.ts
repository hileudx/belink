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

export const startInstance = createStart(() => ({
  requestMiddleware: [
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
