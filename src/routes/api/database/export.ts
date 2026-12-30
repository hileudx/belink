import { createFileRoute } from '@tanstack/react-router'
import { fail, requireCap, serverError } from '@/lib/server/auth';
import { dbStamp } from '@/lib/server/database';
import { DbTransferError, exportDatabaseFile } from '@/lib/server/database-transfer';

// Ekspor DB: unduh salinan SQLite konsisten (VACUUM INTO) sebagai satu
// file .sqlite. Hanya capability database.export. Isi file adalah seluruh
// database (termasuk hash password & password router terenkripsi), jadi
// perlakukan seperti backup rahasia. Secret .env tidak ikut. Inti
// ekspor/impor sama dengan panel (database-transfer.ts); di mode tenant
// file yang diekspor adalah database tenant domain ini saja.
async function GET(req: Request) {
  const u = await requireCap(req, 'database.export');
  if (u instanceof Response) return u;
  try {
    const { body, filename } = await exportDatabaseFile(u.username, `belink-${dbStamp()}.sqlite`);
    return new Response(body, {
      headers: {
        'Content-Type': 'application/vnd.sqlite3',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Content-Length': String(body.length),
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    if (e instanceof DbTransferError) return fail(e.message, e.status);
    return serverError('[database/export]', e, 'Ekspor database gagal.');
  }
}

export const Route = createFileRoute('/api/database/export')({
  server: {
    handlers: {
      GET: ({ request }) => GET(request),
    },
  },
})
