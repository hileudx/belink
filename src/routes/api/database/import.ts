import { createFileRoute } from '@tanstack/react-router'
import { fail, ok, requireCap, serverError } from '@/lib/server/auth';
import { verifyOwnPassword } from '@/lib/server/password-guard';
import { localSqlitePaths } from '@/lib/server/db';
import { DbTransferError, importDatabaseFile } from '@/lib/server/database-transfer';

// Impor DB: ganti database SQLite lokal dengan file .sqlite unggahan.
// Pagar berlapis: capability database.import, ketik IMPOR, password akun
// sendiri, lalu inti bersama database-transfer.ts (batas ukuran,
// validasi format/skema/integritas, backup otomatis DB lama di
// <dataDir>/backups/ sebelum ganti, rollback otomatis bila DB baru
// gagal dibuka, refresh cron, peringatan dekripsi router). Setelah
// impor, sesi login mengikuti isi DB baru (pengguna mungkin harus
// login ulang). Di mode tenant hanya database tenant domain ini yang
// diganti.
async function POST(req: Request) {
  const u = await requireCap(req, 'database.import');
  if (u instanceof Response) return u;
  if (!localSqlitePaths()) return fail('Impor file hanya untuk database SQLite lokal. Mode Turso/Postgres: pulihkan lewat penyedia database.', 400);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail('Unggahan tidak valid.', 400);
  }
  if (String(form.get('confirm') || '') !== 'IMPOR') {
    return fail('Ketik IMPOR untuk mengonfirmasi penggantian database.', 400);
  }
  const v = await verifyOwnPassword(Number(u.id), String(form.get('password') || ''), 'database-import');
  if (v.waitSec > 0) return fail(`Terlalu banyak percobaan password salah. Coba lagi dalam ${v.waitSec} detik.`, 429);
  if (!v.ok) return fail('Password akun Anda salah.', 403);

  const file = form.get('file');
  if (!(file instanceof File)) return fail('Pilih file .sqlite dulu.', 400);
  try {
    const info = await importDatabaseFile(u.username, file);
    return ok(`Database berhasil diimpor (${info.customers} pelanggan, ${info.users} pengguna). Database lama dibackup sebagai backups/${info.backupName}. Silakan login ulang bila sesi terputus.${info.routerWarning}`, { backup: info.backupName });
  } catch (e) {
    if (e instanceof DbTransferError) return fail(e.message, e.status);
    return serverError('[database/import]', e, 'Impor database gagal.');
  }
}

export const Route = createFileRoute('/api/database/import')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
