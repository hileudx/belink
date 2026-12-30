import { createFileRoute } from '@tanstack/react-router'
import fs from 'node:fs/promises';
import path from 'node:path';
import { freshUser } from '@/lib/server/auth';
import { currentUploadsDir } from '@/lib/server/tenant';

const types: Record<string, string> = { png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', gif:'image/gif', webp:'image/webp', svg:'image/svg+xml' };

// Satu-satunya aset yang boleh diakses tanpa login (dipakai halaman login).
// Semua file lain di route ini berasal dari data/uploads (kwitansi, foto rumah
// pelanggan) dan wajib sesi login yang valid. Kwitansi WA dikirim sebagai
// file gambar ke WhatsApp, bukan sebagai link, jadi pelanggan tidak butuh
// akses publik ke route ini.
const PUBLIC_ASSETS = new Set(['app-logo.svg', 'app-logo.webp']);

// Ikon PWA dibuat dari logo SVG saat diminta (sharp sudah jadi dependensi),
// jadi repo tidak perlu menyimpan file PNG binary. Hasilnya di-cache di
// memori proses; logo diganti = restart, ikon ikut baru.
const ICON_SIZES: Record<string, { size: number; pad: number }> = {
  'icon-192.png': { size: 192, pad: 0.12 },
  'icon-512.png': { size: 512, pad: 0.12 },
  // Maskable: logo lebih kecil di tengah supaya tidak terpotong bentuk ikon.
  'icon-maskable-512.png': { size: 512, pad: 0.22 },
};
const iconCache = new Map<string, Buffer>();

async function renderIcon(name: string): Promise<Buffer | null> {
  const cached = iconCache.get(name);
  if (cached) return cached;
  const spec = ICON_SIZES[name];
  if (!spec) return null;
  try {
    const sharp = (await import('sharp')).default;
    const svg = await fs.readFile(path.join(path.resolve(process.cwd(), 'public', 'assets', 'img'), 'app-logo.svg'));
    const inner = Math.round(spec.size * (1 - spec.pad * 2));
    const logo = await sharp(svg, { density: 300 })
      .resize(inner, inner, { fit: 'inside' })
      .png()
      .toBuffer();
    const icon = await sharp({
      create: { width: spec.size, height: spec.size, channels: 4, background: '#eaf6fd' },
    })
      .composite([{ input: logo, gravity: 'center' }])
      .png()
      .toBuffer();
    iconCache.set(name, icon);
    return icon;
  } catch {
    return null;
  }
}

async function GET(req: Request, ctx: { params: Promise<{ name: string }> }) {
  const { name } = await ctx.params;
  if (!name || path.basename(name) !== name || name.includes('..')) return new Response('Not found', { status:404 });
  const ext = path.extname(name).slice(1).toLowerCase();
  if (!types[ext]) return new Response('Not found', { status:404 });

  if (ICON_SIZES[name]) {
    const icon = await renderIcon(name);
    if (!icon) return new Response('Not found', { status:404 });
    return new Response(new Uint8Array(icon), { headers: { 'Content-Type':'image/png', 'Cache-Control':'public, max-age=86400', 'X-Content-Type-Options':'nosniff' } });
  }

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

  // File dilayani hanya dari folder uploads tenant sesuai domain +
  // sesi login tenant itu: nama file tenant lain tidak ditemukan di
  // sini walau diketahui. Legacy: BELINK_DATA_DIR/uploads.
  const uploads = currentUploadsDir();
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
