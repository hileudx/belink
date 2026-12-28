// Service worker Belink: sengaja minimal, TANPA cache.
// Tujuannya hanya membuat Belink bisa di-install (PWA). Semua request
// diteruskan ke jaringan supaya data pelanggan tidak pernah basi dan
// tidak ada data yang tersimpan di perangkat.
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', () => {
  // Network-only: tidak memanggil respondWith, browser mengambil
  // langsung dari server seperti tanpa service worker.
});
