import { createFileRoute } from '@tanstack/react-router'
import fs from 'node:fs/promises';
import path from 'node:path';
import { freshUser } from '@/lib/server/auth';

const types: Record<string, string> = { png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp', svg:'image/svg+xml' };

// Satu-satunya aset yang boleh diakses tanpa login (dipakai halaman login).
// Semua file lain di route ini berasal dari data/uploads (kwitansi, foto rumah
// pelanggan) dan wajib sesi login yang valid. Kwitansi WA dikirim sebagai
// file gambar ke gateway, bukan sebagai link, jadi pelanggan tidak butuh
// akses publik ke route ini.
const PUBLIC_ASSETS = new Set(['app-logo.svg', 'app-logo.webp']);

async function GET(req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  if (!name || path.basename(name) !== name || name.includes('..')) return new Response('Not found', { status:404 });
  const ext = path.extname(name).slice(1).toLowerCase();
  if (!types[ext]) return new Response('Not found', { status:404 });

  if (PUBLIC_ASSETS.has(name)) {
    try {
      const file = await fs.readFile(path.join(path.resolve(process.cwd(), 'public', 'assets', 'img'), name));
      return new Response(file, { headers: { 'Content-Type': types[ext], 'Cache-Control':'public, max-age=3600', 'X-Content-Type-Options':'nosniff' } });
    } catch {
      return new Response('Not found', { status:404 });
    }
  }

  // SVG hanya untuk logo publik di atas; file upload tidak pernah SVG
  // (menghindari script yang bisa disisipkan di SVG unggahan).
  if (ext === 'svg') return new Response('Not found', { status:404 });

  const session = await freshUser(req);
  if (session.status === 'unavailable') return new Response('Server sibuk, silakan coba lagi.', { status:503 });
  if (session.status !== 'ok' || !session.user) return new Response('Silakan login terlebih dahulu.', { status:401 });

  const uploads = path.resolve(process.env.BELINK_DATA_DIR || path.join(process.cwd(), 'data'), 'uploads');
  try {
    const file = await fs.readFile(path.join(uploads, name));
    return new Response(file, { headers: { 'Content-Type': types[ext], 'Cache-Control':'private, max-age=3600', 'Vary':'Cookie', 'X-Content-Type-Options':'nosniff' } });
  } catch {
    return new Response('Not found', { status:404 });
  }
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/assets/img/$name')({
  server: {
    handlers: {
      GET: ({ request, params }) => GET(request, { params: Promise.resolve(params) }),
    },
  },
})
