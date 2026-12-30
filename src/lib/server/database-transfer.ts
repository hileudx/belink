// Inti ekspor/impor file database SQLite lokal, dipakai bersama oleh
// menu Impor/Ekspor DB tenant dan panel pengatur keseluruhan (impor/
// ekspor DB per tenant). Pengamannya persis sama di kedua pintu:
// validasi format/skema/integritas, batas ukuran, backup otomatis DB
// lama di <dataDir>/backups/ sebelum ganti, gerbang query/cron +
// drain + ganti atomik + rollback di importLocalSqlite, refresh
// penjadwal cron tanpa restart, dan peringatan eksplisit bila password
// router di DB impor tidak dapat didekripsi kunci scope ini.
//
// Fungsi-fungsi ini bekerja pada scope aktif: request tenant berjalan
// di konteks tenant-nya (middleware), panel membungkus panggilan
// dengan runWithTenant(tenant tujuan). Tanpa konteks di mode tenant,
// localSqlitePaths()/query melempar error keras — tidak pernah jatuh
// ke database tenant lain. Konfirmasi ketik IMPOR dan verifikasi
// password aktor adalah urusan pemanggil (password pengguna tenant di
// menu tenant, password superadmin panel di panel).
import fs from 'node:fs';
import path from 'node:path';
import { decryptRouter } from './auth.ts';
import { refreshCronScheduler } from './cron.ts';
import { exportLocalSqlite, importLocalSqlite, localSqlitePaths, queryAll } from './db.ts';
import {
  DB_IMPORT_MAX_BYTES, auditDb, dbStamp, pruneBackups, validateSqliteBelink,
} from './database.ts';
import { tenantModeEnabled } from './tenant.ts';

export class DbTransferError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

function requireLocalSqlite(kind: 'export' | 'import') {
  const paths = localSqlitePaths();
  if (!paths) {
    throw new DbTransferError(
      kind === 'export'
        ? 'Ekspor file hanya untuk database SQLite lokal. Mode Turso/Postgres: backup lewat penyedia database.'
        : 'Impor file hanya untuk database SQLite lokal. Mode Turso/Postgres: pulihkan lewat penyedia database.',
      400,
    );
  }
  return paths;
}

// Ekspor: salinan SQLite konsisten (VACUUM INTO) sebagai satu file
// .sqlite. Isi file adalah seluruh database scope aktif (termasuk hash
// password & password router terenkripsi), jadi perlakukan seperti
// backup rahasia. Secret .env/registry tidak ikut.
export async function exportDatabaseFile(
  actor: string, filename: string,
): Promise<{ body: Uint8Array<ArrayBuffer>; size: number; filename: string }> {
  const paths = requireLocalSqlite('export');
  const tmp = path.join(paths.dataDir, `.export-${process.pid}-${Date.now()}.sqlite`);
  try {
    const size = await exportLocalSqlite(tmp);
    const raw = fs.readFileSync(tmp);
    const body = new Uint8Array(raw.length);
    body.set(raw);
    auditDb('export', actor, `${filename} ${size} byte`);
    return { body, size, filename };
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch { /* abaikan */ }
  }
}

export type ImportDatabaseResult = {
  users: number;
  customers: number;
  backupName: string;
  routerWarning: string;
};

// Impor: ganti database scope aktif dengan file .sqlite unggahan.
// File divalidasi dulu; DB lama dibackup otomatis dan dipulihkan bila
// DB baru gagal dibuka. Setelah impor, sesi login tenant mengikuti
// isi DB baru (pengguna tenant mungkin harus login ulang); sesi panel
// tidak terpengaruh karena akun panel di luar database tenant.
export async function importDatabaseFile(
  actor: string, file: File,
): Promise<ImportDatabaseResult> {
  const paths = requireLocalSqlite('import');
  if (!(file instanceof File) || file.size === 0) {
    throw new DbTransferError('Pilih file .sqlite dulu.', 400);
  }
  if (file.size > DB_IMPORT_MAX_BYTES) {
    throw new DbTransferError(
      `File terlalu besar (maksimal ${Math.round(DB_IMPORT_MAX_BYTES / 1024 / 1024)} MB).`, 413,
    );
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
    // Tenant nonaktif tidak ikut dicek (refreshCronScheduler menjaga).
    refreshCronScheduler();
    // Password router hanya terbaca bila kunci enkripsi scope ini sama
    // dengan server asal DB. Periksa sekarang dan laporkan, jangan
    // biarkan cron gagal dekripsi diam-diam.
    let routerWarning = '';
    try {
      const routers = await queryAll('SELECT id, api_password FROM routers');
      let undecryptable = 0;
      for (const r of routers) {
        try { decryptRouter(r); } catch { undecryptable++; }
      }
      if (undecryptable > 0) {
        routerWarning = tenantModeEnabled()
          ? ` Peringatan: ${undecryptable} password router tidak dapat didekripsi dengan kunci enkripsi tenant ini (encryptionKey/sessionSecret di registry berbeda dari server asal). Masukkan ulang password router tersebut lewat menu Router tenant itu, atau samakan kuncinya di registry lalu restart.`
          : ` Peringatan: ${undecryptable} password router tidak dapat didekripsi dengan kunci server ini (ENCRYPTION_KEY/SESSION_SECRET berbeda dari server asal). Masukkan ulang password router tersebut lewat menu Router, atau samakan kuncinya lalu restart.`;
        console.warn(`[database/import] ${undecryptable} password router tidak dapat didekripsi setelah impor.`);
      }
    } catch (e) {
      console.warn('[database/import] Pemeriksaan dekripsi router setelah impor gagal.', e);
    }
    auditDb('import', actor, `file ${file.size} byte, ${info.users} pengguna, ${info.customers} pelanggan, backup lama ${backupName}`);
    return { users: info.users, customers: info.customers, backupName, routerWarning };
  } catch (e) {
    if (e instanceof DbTransferError) throw e;
    const msg = String((e as Error)?.message || '');
    if (/bukan|rusak|tidak ada|tidak cocok|tidak punya|dipulihkan|sedang/.test(msg)) {
      throw new DbTransferError(msg, 400);
    }
    throw e;
  } finally {
    // Validasi membuka file tmp dan libsql meninggalkan -wal/-shm di
    // sampingnya; bersihkan semua agar tidak menumpuk di folder data.
    for (const suffix of ['', '-wal', '-shm', '-journal']) {
      try { fs.rmSync(tmp + suffix, { force: true }); } catch { /* abaikan */ }
    }
  }
}
