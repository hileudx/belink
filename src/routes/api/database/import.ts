import { createFileRoute } from '@tanstack/react-router'
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { decryptRouter, fail, ok, requireCap, serverError } from '@/lib/server/auth';
import { refreshCronScheduler } from '@/lib/server/cron';
import { importLocalSqlite, localSqlitePaths, queryAll, queryOne } from '@/lib/server/db';
import { DB_IMPORT_MAX_BYTES, auditDb, dbStamp, pruneBackups, validateSqliteBelink } from '@/lib/server/database';

// Impor DB: ganti database SQLite lokal dengan file .sqlite unggahan.
// Pagar berlapis: capability database.import, ketik IMPOR, password akun
// sendiri, batas ukuran, validasi format/skema/integritas, backup
// otomatis DB lama di <dataDir>/backups/ sebelum ganti, rollback otomatis
// bila DB baru gagal dibuka. Setelah impor, sesi login mengikuti isi DB
// baru (pengguna mungkin harus login ulang).
async function POST(req: Request) {
  const u = await requireCap(req, 'database.import');
  if (u instanceof Response) return u;
  const paths = localSqlitePaths();
  if (!paths) return fail('Impor file hanya untuk database SQLite lokal. Mode Turso/Postgres: pulihkan lewat penyedia database.', 400);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail('Unggahan tidak valid.', 400);
  }
  if (String(form.get('confirm') || '') !== 'IMPOR') {
    return fail('Ketik IMPOR untuk mengonfirmasi penggantian database.', 400);
  }
  const actorRow = await queryOne('SELECT password FROM users WHERE id = ?', [u.id]);
  const okPw = actorRow && await bcrypt.compare(String(form.get('password') || ''), String(actorRow.password || ''));
  if (!okPw) return fail('Password akun Anda salah.', 403);

  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) return fail('Pilih file .sqlite dulu.', 400);
  if (file.size > DB_IMPORT_MAX_BYTES) {
    return fail(`File terlalu besar (maksimal ${Math.round(DB_IMPORT_MAX_BYTES / 1024 / 1024)} MB).`, 413);
  }

  fs.mkdirSync(paths.dataDir, { recursive: true });
  const tmp = path.join(paths.dataDir, `.import-${process.pid}-${Date.now()}.sqlite`);
  try {
    fs.writeFileSync(tmp, Buffer.from(await file.arrayBuffer()));
    const info = await validateSqliteBelink(tmp);
    const backupDir = path.join(paths.dataDir, 'backups');
    const backupName = `belink-backup-${dbStamp()}.sqlite`;
    await importLocalSqlite(tmp, path.join(backupDir, backupName));
    pruneBackups(backupDir);
    // Segarkan penjadwal cron terhadap setting DB baru (lease/last_run
    // basi sudah dibersihkan di importLocalSqlite) — tanpa restart.
    refreshCronScheduler();
    // Password router hanya terbaca bila ENCRYPTION_KEY/SESSION_SECRET
    // server ini sama dengan server asal DB. Periksa sekarang dan
    // laporkan, jangan biarkan cron gagal dekripsi diam-diam.
    let routerWarning = '';
    try {
      const routers = await queryAll('SELECT id, api_password FROM routers');
      let undecryptable = 0;
      for (const r of routers) {
        try { decryptRouter(r); } catch { undecryptable++; }
      }
      if (undecryptable > 0) {
        routerWarning = ` Peringatan: ${undecryptable} password router tidak dapat didekripsi dengan kunci server ini (ENCRYPTION_KEY/SESSION_SECRET berbeda dari server asal). Masukkan ulang password router tersebut lewat menu Router, atau samakan kuncinya lalu restart.`;
        console.warn(`[database/import] ${undecryptable} password router tidak dapat didekripsi setelah impor.`);
      }
    } catch (e) {
      console.warn('[database/import] Pemeriksaan dekripsi router setelah impor gagal.', e);
    }
    auditDb('import', u.username, `file ${file.size} byte, ${info.users} pengguna, ${info.customers} pelanggan, backup lama ${backupName}`);
    return ok(`Database berhasil diimpor (${info.customers} pelanggan, ${info.users} pengguna). Database lama dibackup sebagai backups/${backupName}. Silakan login ulang bila sesi terputus.${routerWarning}`, { backup: backupName });
  } catch (e) {
    const msg = String((e as Error)?.message || '');
    if (/bukan|rusak|tidak ada|tidak cocok|tidak punya|dipulihkan|sedang/.test(msg)) return fail(msg, 400);
    return serverError('[database/import]', e, 'Impor database gagal.');
  } finally {
    // Validasi membuka file tmp dan libsql meninggalkan -wal/-shm di
    // sampingnya; bersihkan semua agar tidak menumpuk di folder data.
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      try { fs.rmSync(tmp + suffix, { force: true }); } catch { /* abaikan */ }
    }
  }
}

export const Route = createFileRoute('/api/database/import')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
