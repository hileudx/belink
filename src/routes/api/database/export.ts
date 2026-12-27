import { createFileRoute } from '@tanstack/react-router'
import fs from 'node:fs';
import path from 'node:path';
import { fail, requireCap, serverError } from '@/lib/server/auth';
import { exportLocalSqlite, localSqlitePaths } from '@/lib/server/db';
import { auditDb, dbStamp } from '@/lib/server/database';

// Ekspor DB: unduh salinan SQLite konsisten (VACUUM INTO) sebagai satu
// file .sqlite. Hanya capability database.export. Isi file adalah seluruh
// database (termasuk hash password & password router terenkripsi), jadi
// perlakukan seperti backup rahasia. Secret .env tidak ikut.
async function GET(req: Request) {
  const u = await requireCap(req, 'database.export');
  if (u instanceof Response) return u;
  const paths = localSqlitePaths();
  if (!paths) return fail('Ekspor file hanya untuk database SQLite lokal. Mode Turso/Postgres: backup lewat penyedia database.', 400);
  const filename = `belink-${dbStamp()}.sqlite`;
  const tmp = path.join(paths.dataDir, `.export-${process.pid}-${Date.now()}.sqlite`);
  try {
    const size = await exportLocalSqlite(tmp);
    const body = fs.readFileSync(tmp);
    auditDb('export', u.username, `${filename} ${size} byte`);
    return new Response(body, {
      headers: {
        'Content-Type': 'application/vnd.sqlite3',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String(body.length),
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    return serverError('[database/export]', e, 'Ekspor database gagal.');
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch { /* abaikan */ }
  }
}

export const Route = createFileRoute('/api/database/export')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
