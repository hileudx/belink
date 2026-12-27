// Validasi file impor database + audit impor/ekspor.
// File yang diterima hanya SQLite Belink yang utuh: header SQLite,
// PRAGMA integrity_check ok, tabel inti ada, kolom users inti ada, dan
// minimal satu pengguna (supaya tidak terkunci dari aplikasi sendiri).
// Audit ditulis ke <dataDir>/db-audit.log (di luar DB, jadi selamat dari
// penggantian DB) + log server. Tidak ada secret yang dicatat.
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@libsql/client';
import { localSqlitePaths } from './db';
import { nowJakarta } from './time';

export const DB_IMPORT_MAX_BYTES = 64 * 1024 * 1024; // 64 MB

const REQUIRED_TABLES = ['users', 'routers', 'packages', 'customers', 'invoices',
  'payments', 'settings', 'wa_logs', 'wa_queue', 'odp', 'olts'];
const REQUIRED_USER_COLUMNS = ['id', 'username', 'password', 'name', 'role'];

export function dbStamp(): string {
  // 'YYYY-MM-DD HH:MM:SS' Asia/Jakarta -> 'YYYYMMDD-HHMMSS'
  return nowJakarta().replace(/[-:]/g, '').replace(' ', '-');
}

export async function validateSqliteBelink(filePath: string): Promise<{ users: number; customers: number }> {
  const fd = fs.openSync(filePath, 'r');
  try {
    const head = Buffer.alloc(16);
    fs.readSync(fd, head, 0, 16, 0);
    if (head.toString('latin1') !== 'SQLite format 3\0') {
      throw new Error('File bukan database SQLite.');
    }
  } finally {
    fs.closeSync(fd);
  }
  const client = createClient({ url: 'file:' + filePath });
  try {
    const integrity = await client.execute('PRAGMA integrity_check');
    const verdict = String((integrity.rows[0] as Record<string, unknown> | undefined)?.integrity_check || '');
    if (verdict !== 'ok') throw new Error('File database rusak (integrity_check gagal).');
    const tables = await client.execute("SELECT name FROM sqlite_master WHERE type='table'");
    const names = new Set(tables.rows.map((r) => String((r as Record<string, unknown>).name)));
    const missing = REQUIRED_TABLES.filter((t) => !names.has(t));
    if (missing.length) {
      throw new Error(`Bukan database Belink: tabel ${missing.join(', ')} tidak ada.`);
    }
    const cols = await client.execute('PRAGMA table_info(users)');
    const colNames = new Set(cols.rows.map((r) => String((r as Record<string, unknown>).name)));
    const missingCols = REQUIRED_USER_COLUMNS.filter((c) => !colNames.has(c));
    if (missingCols.length) {
      throw new Error(`Skema tabel users tidak cocok: kolom ${missingCols.join(', ')} tidak ada.`);
    }
    const users = await client.execute('SELECT COUNT(*) AS c FROM users');
    const userCount = Number((users.rows[0] as Record<string, unknown> | undefined)?.c || 0);
    if (userCount < 1) throw new Error('Database impor tidak punya pengguna; impor dibatalkan agar tidak terkunci.');
    const customers = await client.execute('SELECT COUNT(*) AS c FROM customers');
    return { users: userCount, customers: Number((customers.rows[0] as Record<string, unknown> | undefined)?.c || 0) };
  } finally {
    try { client.close(); } catch { /* abaikan */ }
  }
}

export function auditDb(action: 'export' | 'import', username: string, detail: string) {
  const line = `${nowJakarta()} WIB ${action} oleh ${username} ${detail}`;
  console.log(`[db-audit] ${line}`);
  const paths = localSqlitePaths();
  if (!paths) return;
  try {
    fs.mkdirSync(paths.dataDir, { recursive: true });
    fs.appendFileSync(path.join(paths.dataDir, 'db-audit.log'), line + '\n');
  } catch (e) {
    console.error('[db-audit] gagal menulis db-audit.log', e);
  }
}

// Simpan maksimal 10 backup otomatis terakhir di folder backups/.
export function pruneBackups(backupDir: string, keep = 10) {
  try {
    const files = fs.readdirSync(backupDir)
      .filter((f) => /^belink-backup-.*\.sqlite$/.test(f))
      .sort();
    for (const f of files.slice(0, Math.max(0, files.length - keep))) {
      fs.rmSync(path.join(backupDir, f), { force: true });
    }
  } catch { /* folder belum ada */ }
}
