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
// Manifest kolom yang diasumsikan query aplikasi (audit 2026-12-31):
// sebelumnya hanya kolom users yang dicek, sehingga DB kurang kolom
// (mis. customers.status_koneksi) lolos impor lalu dashboard 500
// permanen tanpa rollback. Kolom yang ditambahkan initDb lewat
// addColumn (permissions, session_version, is_active, foto_rumah,
// metode, tipe, durasi, sync_status, first_login_at, expires_at,
// invoice_id/dedup_key/image_path wa_queue, isolir_manual,
// sync_jobs.version) TIDAK wajib ada — init melengkapinya, jadi DB
// lama yang masih bisa dimigrasi tetap diterima. Tabel pendukung
// (hotspot_vouchers, sync_jobs, cron_leases, hotspot_batches) boleh
// belum ada (init membuatnya), tapi bila ada kolomnya harus lengkap.
const REQUIRED_COLUMNS: Record<string, string[]> = {
  users: ['id', 'username', 'password', 'name', 'role'],
  routers: ['id', 'lokasi_site', 'ip_address', 'api_username', 'api_password', 'api_port', 'status', 'last_check', 'remote_port'],
  packages: ['id', 'nama_paket', 'harga', 'profile_mikrotik'],
  customers: ['id', 'nama_pelanggan', 'alamat', 'whatsapp', 'pppoe_username', 'router_id', 'package_id', 'status', 'status_koneksi', 'ip', 'last_seen', 'created_at'],
  invoices: ['id', 'nomor_tagihan', 'customer_id', 'periode_bulan', 'total_tagihan', 'tanggal_dibuat', 'batas_bayar', 'tanggal_lunas', 'status'],
  payments: ['id', 'invoice_id', 'nominal_bayar', 'tanggal_bayar', 'diproses_oleh', 'keterangan'],
  settings: ['kunci', 'nilai'],
  wa_logs: ['id', 'customer_id', 'tipe', 'target', 'pesan', 'status', 'respon', 'created_at'],
  wa_queue: ['id', 'customer_id', 'tipe', 'target', 'pesan', 'status', 'attempts', 'respon', 'scheduled_at', 'sent_at', 'created_at'],
  odp: ['id', 'nama_odp', 'koordinat', 'latitude', 'longitude', 'created_at'],
  olts: ['id', 'nama_olt', 'lokasi', 'url_remote', 'created_at'],
  hotspot_vouchers: ['id', 'router_id', 'package_id', 'batch_id', 'username', 'password', 'mode', 'profile', 'nama_paket', 'harga', 'durasi', 'status', 'created_by', 'created_at'],
  sync_jobs: ['id', 'kind', 'payload', 'dedup_key', 'customer_id', 'router_id', 'status', 'attempts', 'last_error', 'next_attempt_at', 'created_at', 'updated_at'],
  cron_leases: ['name', 'token', 'expires_at', 'acquired_at'],
  hotspot_batches: ['idempotency_key', 'batch_id', 'created_at'],
};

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
    for (const [table, required] of Object.entries(REQUIRED_COLUMNS)) {
      if (!names.has(table)) continue; // tabel pendukung: init membuatnya
      const cols = await client.execute(`PRAGMA table_info(${table})`);
      const colNames = new Set(cols.rows.map((r) => String((r as Record<string, unknown>).name)));
      const missingCols = required.filter((c) => !colNames.has(c));
      if (missingCols.length) {
        throw new Error(`Skema tabel ${table} tidak cocok: kolom ${missingCols.join(', ')} tidak ada. Impor dibatalkan, database lama tidak diubah.`);
      }
    }
    const fk = await client.execute('PRAGMA foreign_key_check');
    if (fk.rows.length) {
      throw new Error('File database punya referensi menggantung (foreign_key_check gagal). Impor dibatalkan.');
    }
    const triggers = await client.execute("SELECT name FROM sqlite_master WHERE type='trigger'");
    if (triggers.rows.length) {
      throw new Error('File database mengandung trigger yang tidak dikenal Belink. Impor dibatalkan.');
    }
    const badRole = await client.execute(
      "SELECT COUNT(*) AS c FROM users WHERE role NOT IN ('super_admin','admin','teknisi')",
    );
    if (Number((badRole.rows[0] as Record<string, unknown> | undefined)?.c || 0) > 0) {
      throw new Error('File database punya pengguna dengan role tidak dikenal. Impor dibatalkan.');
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
