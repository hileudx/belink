import { createFileRoute } from '@tanstack/react-router'
import { queryAll } from '@/lib/server/db';
import { json, requireCap } from '@/lib/server/auth';
import { routerOS, rosTrap } from '@/lib/server/routeros';

async function GET(req: Request) {
  const u = await requireCap(req, 'unmanaged.view');
  if (u instanceof Response) return u;
  const routers = await queryAll('SELECT * FROM routers ORDER BY lokasi_site ASC, id DESC');
  // Terdaftar dinilai per router + case-insensitive (audit
  // 2026-12-31): username yang terdaftar di router A tetap belum
  // terdaftar di router B, dan beda huruf besar/kecil bukan
  // pelanggan berbeda.
  const registered = new Set(
    (await queryAll("SELECT router_id, pppoe_username FROM customers WHERE pppoe_username IS NOT NULL AND pppoe_username <> ''"))
      .map(r => `${Number(r.router_id || 0)}:${String(r.pppoe_username).toLowerCase()}`)
  );
  const registeredAnywhere = new Set(
    [...registered].map(k => k.slice(k.indexOf(':') + 1)),
  );

  const down: string[] = [];
  const all: any[] = [];
  await Promise.all(routers.map(async (router) => {
    const label = String(router.lokasi_site || router.ip_address || router.id);
    const client = routerOS(router, 5000);
    if (!await client.connect()) { down.push(label); return; }
    try {
      const sessions = await client.comm('/ppp/active/print');
      if (rosTrap(sessions)) { down.push(label); return; }
      // Secret yang tidak sedang online juga ditampilkan (sebelumnya
      // hanya sesi aktif, secret nonaktif/offline tak terlihat).
      const secrets = await client.comm('/ppp/secret/print').catch(() => []);
      const secretByName = new Map<string, any>();
      if (!rosTrap(secrets)) {
        for (const sec of secrets) {
          const name = String(sec.name || '');
          if (name) secretByName.set(name.toLowerCase(), sec);
        }
      }
      const seen = new Set<string>();
      for (const s of sessions) {
        const username = String(s.name || '');
        if (!username || registered.has(`${Number(router.id)}:${username.toLowerCase()}`)) continue;
        seen.add(username.toLowerCase());
        const sec = secretByName.get(username.toLowerCase());
        all.push({
          username,
          router_id: Number(router.id),
          router_name: label,
          ip: String(s.address || ''),
          service: String(s.service || ''),
          uptime: String(s.uptime || ''),
          status_koneksi: 'online',
          disabled: String(sec?.disabled || '') === 'yes',
          terdaftar_router_lain: registeredAnywhere.has(username.toLowerCase()),
        });
      }
      for (const [lower, sec] of secretByName) {
        if (seen.has(lower)) continue;
        if (registered.has(`${Number(router.id)}:${lower}`)) continue;
        if (String(sec.service || 'pppoe') !== 'pppoe' && String(sec.service || '') !== 'any') continue;
        all.push({
          username: String(sec.name || ''),
          router_id: Number(router.id),
          router_name: label,
          ip: String(sec['remote-address'] || ''),
          service: String(sec.service || ''),
          uptime: '',
          status_koneksi: 'offline',
          disabled: String(sec.disabled || '') === 'yes',
          terdaftar_router_lain: registeredAnywhere.has(lower),
        });
      }
    } catch {
      down.push(label);
    } finally {
      client.disconnect();
    }
  }));
  all.sort((a, b) => a.router_name.localeCompare(b.router_name) || a.username.localeCompare(b.username));
  down.sort();

  const perPage = 25;
  const total = all.length;
  let page = Math.max(1, Math.trunc(Number(new URL(req.url).searchParams.get('page') || 1)) || 1);
  page = Math.min(page, Math.max(1, Math.ceil(total / perPage)));
  return json({
    success: true,
    rows: all.slice((page - 1) * perPage, page * perPage),
    down,
    total,
    page,
    perPage,
    routerCount: routers.length,
  });
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/unmanaged/data')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
