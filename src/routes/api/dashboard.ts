import { createFileRoute } from '@tanstack/react-router'
import { queryOne } from '@/lib/server/db';
import { hasCapability, json, requireCap } from '@/lib/server/auth';

// Dashboard hanya menampilkan ringkasan pelanggan (arahan pengguna
// 2026-12-24). Endpoint ini sengaja hanya menghitung & mengirim data itu,
// dan hanya bila pengguna punya capability customers.view.

async function pelangganSection() {
  // Definisi "online": pelanggan berstatus aktif yang pada sinkronisasi
  // terakhir (cron sync_koneksi, membaca /ppp/active di MikroTik) tercatat
  // punya sesi PPPoE aktif (status_koneksi='online'). "Off" adalah
  // pelanggan aktif yang tidak tercatat online pada sinkronisasi itu
  // (termasuk status_koneksi kosong pada data lama). Ini BUKAN cek live:
  // bila cron/router mati, angkanya bisa basi — karena itu waktu sinkron
  // terakhir (MAX last_seen sesi online) ikut dikirim untuk ditampilkan.
  const row = await queryOne(
    `SELECT
       SUM(CASE WHEN status='aktif' AND COALESCE(status_koneksi,'')<>'online' THEN 1 ELSE 0 END) AS off,
       SUM(CASE WHEN status='aktif' THEN 1 ELSE 0 END) AS aktif,
       SUM(CASE WHEN status='isolir' THEN 1 ELSE 0 END) AS isolir,
       SUM(CASE WHEN status='aktif' AND status_koneksi='online' THEN 1 ELSE 0 END) AS online,
       SUM(CASE WHEN status='isolir' AND status_koneksi='online' THEN 1 ELSE 0 END) AS online_isolir,
       MAX(CASE WHEN status_koneksi='online' THEN last_seen END) AS sinkron_terakhir
     FROM customers`
  );
  // Kebasian dinilai per router (audit 2026-12-31): MAX last_seen
  // semua router menutupi satu router mati di belakang router sehat.
  // sinkronTerakhir = last_check TERLAMA di antara router yang punya
  // pelanggan aktif; routerOffline = router ber-pelanggan-aktif yang
  // statusnya offline pada cek terakhir.
  const routerRow = await queryOne(
    `SELECT MIN(r.last_check) AS cek_terlama,
            SUM(CASE WHEN COALESCE(r.status,'')='offline' THEN 1 ELSE 0 END) AS router_offline
     FROM routers r
     WHERE EXISTS (SELECT 1 FROM customers c WHERE c.router_id=r.id AND c.status='aktif')`,
  ).catch(() => null);
  return {
    off: Number(row?.off || 0),
    aktif: Number(row?.aktif || 0),
    isolir: Number(row?.isolir || 0),
    online: Number(row?.online || 0),
    onlineIsolir: Number(row?.online_isolir || 0),
    sinkronTerakhir: routerRow?.cek_terlama
      ? String(routerRow.cek_terlama)
      : (row?.sinkron_terakhir ? String(row.sinkron_terakhir) : null),
    routerOffline: Number(routerRow?.router_offline || 0),
  };
}

async function GET(req: Request) {
  const u = await requireCap(req, 'dashboard');
  if (u instanceof Response) return u;
  const pelanggan = hasCapability(u, 'customers.view') ? await pelangganSection() : null;
  return json({ success: true, pelanggan });
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/dashboard')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
