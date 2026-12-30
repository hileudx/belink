import { createRouter } from '@tanstack/react-router'
import { routeTree } from './routeTree.gen'
import { parseSearchParams, stringifySearchParams } from './lib/client/search'

export function getRouter() {
  return createRouter({
    routeTree,
    scrollRestoration: true,
    // Search param Belink semuanya string; jangan pakai tebakan tipe JSON
    // bawaan TanStack yang menulis pencarian angka sebagai q=%22202%22.
    parseSearch: parseSearchParams,
    stringifySearch: stringifySearchParams,
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>
  }
}
