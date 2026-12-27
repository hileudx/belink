import { createFileRoute } from '@tanstack/react-router'
import fs from 'node:fs';
import { fail, hasCapability, json, requireUser } from '@/lib/server/auth';
import { dbMode, localSqlitePaths } from '@/lib/server/db';
import { DB_IMPORT_MAX_BYTES } from '@/lib/server/database';

// Info halaman Impor/Ekspor DB: mode database, ukuran file, hak pengguna.
async function GET(req: Request) {
  const u = await requireUser(req);
  if (u instanceof Response) return u;
  const canExport = hasCapability(u, 'database.export');
  const canImport = hasCapability(u, 'database.import');
  if (!canExport && !canImport) return fail('Akses ditolak.', 403);
  const paths = localSqlitePaths();
  let sizeBytes: number | null = null;
  if (paths) {
    try { sizeBytes = fs.statSync(paths.dbPath).size; } catch { sizeBytes = null; }
  }
  return json({ success: true, mode: dbMode(), sizeBytes, canExport, canImport, importMaxBytes: DB_IMPORT_MAX_BYTES });
}

export const Route = createFileRoute('/api/database/data')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
