// Panel pengatur keseluruhan Belink (di atas semua tenant).
//
// Pintunya benar-benar terpisah dari tenant:
// - Panel hidup cukup dengan mengisi domain khusus
//   BELINK_PANEL_DOMAIN (.env server): itu mengaktifkan mode
//   multi-tenant, registry tenant dibuat otomatis kosong, dan tenant
//   pertama ditambah dari panel — operator tidak membuat file
//   tenants manual. BELINK_TENANTS_FILE tetap bisa diisi untuk
//   menunjuk lokasi registry lain (cutover instance lama). Domain
//   tenant tidak bisa
//   membuka panel; domain panel tidak bisa membuka halaman tenant
//   (middleware di src/start.ts + cek ulang di requirePanel).
// - Akun superadmin panel TIDAK ada di .env sama sekali. Pertama kali
//   panel dibuka, pemilik membuat akunnya di halaman panel itu
//   sendiri (setup sekali); sesudah itu setup terkunci permanen.
//   Karena itu domain panel jangan diumumkan sebelum setup selesai —
//   siapa yang pertama membuka panel yang belum di-setup bisa
//   mengklaim akunnya. Arahkan domain, langsung setup, selesai.
// - Akun panel tersimpan di panel.json di folder registry (izin 600,
//   di samping tenants.json): username, hash bcrypt password, secret
//   penanda tangan cookie panel (acak, dibuat saat setup), dan
//   session_version. Lupa password panel = hapus panel.json di server
//   lalu setup ulang dari panel (sesi panel lama ikut mati karena
//   secret-nya berganti). tenants.json/.env tidak disentuh.
// - Cookie panel (belink_panel_session) beda nama dan beda secret dari
//   cookie tenant, jadi cookie tenant tidak berlaku di panel dan
//   sebaliknya.
//
// Dari panel: daftar tenant + ringkasan datanya, tambah tenant (folder
// data + secret dibuatkan, database diinisialisasi, super_admin tenant
// pertama dibuat dari isian panel), edit nama/domain, aktif/nonaktif,
// kelola pengguna tiap tenant (daftar/tambah/edit/nonaktifkan/
// reset password, peran + permission sama seperti menu Pengguna
// tenant), dan impor/ekspor database tiap tenant dengan pengaman yang
// sama seperti menu Impor/Ekspor DB tenant (ketik IMPOR + password
// panel, backup otomatis, integritas, rollback, peringatan dekripsi).
// Slug dan folder data tenant tidak diubah dari panel (memindah data
// tenant adalah operasi server, bukan klik panel). Secret tenant
// tidak pernah dikirim ke browser.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { checkSameOrigin, fail, parsePermissions, permissionDefs, validRoles } from './auth.ts';
import { ensureDb, getSetting, queryAll, queryExec, queryOne } from './db.ts';
import {
  isPanelHost, listTenants, normalizeHost, panelDomain, readRegistryRaw,
  registryDir, runWithTenant, writeRegistryRaw,
  type Tenant,
} from './tenant.ts';
import { baileysConnected, startBaileys, stopBaileys } from './baileys.ts';
import { reserveAttempts } from './rate-limit.ts';
import { closeRemoteLocksForTenant } from './remote.ts';
import { DB_IMPORT_MAX_BYTES, dbStamp } from './database.ts';
import {
  DbTransferError, exportDatabaseFile, importDatabaseFile,
  type ImportDatabaseResult,
} from './database-transfer.ts';

const COOKIE = 'belink_panel_session';
const dummyHash = bcrypt.hashSync('belink-panel-dummy-bukan-asli', 10);

type PanelAdmin = {
  username: string;
  passwordHash: string;
  sessionSecret: string;
  sessionVersion: number;
  createdAt: string;
};

function panelFile(): string | null {
  const dir = registryDir();
  return dir ? path.join(dir, 'panel.json') : null;
}

export function panelEnabled(): boolean {
  // Domain panel terisi = mode multi-tenant + panel dari awal.
  return !!panelDomain();
}

// Akun superadmin panel yang sudah dibuat, atau null bila panel belum
// di-setup (halaman panel menampilkan form buat akun). File rusak =
// error keras, bukan diam-diam membuka setup lagi.
export function panelAdmin(): PanelAdmin | null {
  const file = panelFile();
  if (!file || !fs.existsSync(file)) return null;
  let parsed: any;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e: any) {
    throw new Error(`panel.json rusak (${e?.message || e}). Perbaiki atau hapus file itu di server untuk setup ulang panel.`, { cause: e });
  }
  if (!parsed?.username || !parsed?.passwordHash || !parsed?.sessionSecret) {
    throw new Error('panel.json tidak lengkap. Perbaiki atau hapus file itu di server untuk setup ulang panel.');
  }
  return {
    username: String(parsed.username),
    passwordHash: String(parsed.passwordHash),
    sessionSecret: String(parsed.sessionSecret),
    sessionVersion: Number(parsed.sessionVersion || 1),
    createdAt: String(parsed.createdAt || ''),
  };
}

export function panelSetupDone(): boolean {
  return panelAdmin() !== null;
}

// Setup sekali: buat akun superadmin panel. Penulisan memakai flag
// 'wx' (gagal bila file sudah ada) supaya dua setup bersamaan tidak
// bisa saling menimpa — yang pertama menang, sisanya terkunci.
export async function setupPanelAdmin(usernameRaw: string, password: string): Promise<{ username: string }> {
  if (!panelEnabled()) throw new PanelError('Panel tidak aktif di server ini.', 404);
  const username = String(usernameRaw || '').trim();
  if (username.length < 3) throw new PanelError('Username minimal 3 karakter.');
  if (!password || password.length < 6) throw new PanelError('Password minimal 6 karakter.');
  if (panelSetupDone()) throw new PanelError('Panel sudah di-setup. Setup terkunci; login dengan akun superadmin panel.', 409);
  const file = panelFile()!;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const admin: PanelAdmin = {
    username,
    passwordHash: await bcrypt.hash(password, 10),
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    sessionVersion: 1,
    createdAt: new Date().toISOString(),
  };
  try {
    fs.writeFileSync(file, JSON.stringify(admin, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  } catch (e: any) {
    if (e?.code === 'EEXIST') throw new PanelError('Panel sudah di-setup. Setup terkunci; login dengan akun superadmin panel.', 409);
    throw e;
  }
  console.log(`[panel] Akun superadmin panel dibuat: ${username}. Setup panel sekarang terkunci.`);
  return { username };
}

export class PanelError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

// --- sesi panel ---

function b64url(buf: Buffer | string) {
  return (Buffer.isBuffer(buf) ? buf : Buffer.from(buf)).toString('base64url');
}

function signPanel(admin: PanelAdmin, payload: string) {
  return crypto.createHmac('sha256', admin.sessionSecret).update(payload).digest('hex');
}

export function createPanelToken(admin: PanelAdmin): string {
  const payload = b64url(JSON.stringify({
    panel: true, sub: admin.username, sv: admin.sessionVersion,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
  }));
  return payload + '.' + signPanel(admin, payload);
}

export function panelSessionUser(req: Request): { username: string } | null {
  const admin = panelAdmin();
  if (!admin) return null;
  const cookie = req.headers.get('cookie') || '';
  const m = cookie.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]*)`));
  const tok = m ? decodeURIComponent(m[1]) : '';
  const parts = tok.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expected = signPanel(admin, parts[0]);
  const a = Buffer.from(parts[1]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    if (!data?.panel || data.sub !== admin.username) return null;
    if (Number(data.sv || 0) !== admin.sessionVersion) return null;
    if (!data.exp || data.exp < Date.now()) return null;
    return { username: admin.username };
  } catch {
    return null;
  }
}

export function setPanelCookie(res: Response, req: Request, admin: PanelAdmin) {
  let secure = process.env.COOKIE_SECURE === 'true' || process.env.COOKIE_SECURE === '1';
  try { if (new URL(req.url).protocol === 'https:') secure = true; } catch { /* abaikan */ }
  if (!secure && process.env.TRUST_PROXY === '1') {
    const proto = (req.headers.get('x-forwarded-proto') || '').split(',')[0].trim();
    if (proto === 'https') secure = true;
  }
  res.headers.append('set-cookie', `${COOKIE}=${createPanelToken(admin)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${7 * 24 * 60 * 60}${secure ? '; Secure' : ''}`);
}

export function clearPanelCookie(res: Response) {
  res.headers.append('set-cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);
}

// Logout panel mencabut token yang beredar (audit 2026-12-31):
// sessionVersion di panel.json dinaikkan, jadi cookie lama (berlaku
// 7 hari) langsung tidak diterima lagi walau disalin orang lain.
// Konsekuensi: semua sesi panel ikut keluar — panel hanya punya satu
// akun superadmin, jadi itu memang yang diinginkan saat logout.
// Penulisan atomik (tmp + rename, izin 600 dipertahankan).
export function revokePanelSessions(): void {
  const admin = panelAdmin();
  const file = panelFile();
  if (!admin || !file) return;
  const next: PanelAdmin = { ...admin, sessionVersion: admin.sessionVersion + 1 };
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}

// Host request untuk cek domain panel, aturan sama dengan middleware:
// X-Forwarded-Host hanya dipercaya bila TRUST_PROXY=1.
export function requestHost(req: Request): string {
  const forwarded = process.env.TRUST_PROXY === '1'
    ? (req.headers.get('x-forwarded-host') || '').split(',')[0].trim()
    : '';
  return forwarded || req.headers.get('host') || new URL(req.url).hostname;
}

// Gerbang semua API panel. Urutan: panel mati / bukan domain panel =
// 404 (panel seolah tidak ada), origin lintas situs = 403, belum
// setup = 409, belum login = 401.
export function requirePanel(req: Request): { username: string } | Response {
  if (!panelEnabled() || !isPanelHost(requestHost(req))) {
    return fail('Tidak ditemukan.', 404);
  }
  const originError = checkSameOrigin(req);
  if (originError) return originError;
  if (!panelSetupDone()) return fail('Panel belum di-setup.', 409);
  const user = panelSessionUser(req);
  if (!user) return fail('Session panel habis. Silakan login ulang.', 401);
  return user;
}

// --- login panel (rate-limit per IP+username, reservasi sinkron) ---
//
// Percobaan direservasi sebelum bcrypt.compare (rate-limit.ts) agar
// request paralel tidak melewati batas 5 kegagalan/15 menit sebelum
// ada yang tercatat (audit 2026-12-31).

const WINDOW_MS = 15 * 60 * 1000;

function clientIp(req: Request) {
  if (process.env.TRUST_PROXY === '1') {
    const xff = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
    if (xff) return xff.slice(0, 64);
    const xr = (req.headers.get('x-real-ip') || '').trim();
    if (xr) return xr.slice(0, 64);
  }
  return 'unknown';
}

export async function loginPanel(req: Request, usernameRaw: string, password: string): Promise<PanelAdmin> {
  const admin = panelAdmin();
  if (!admin) throw new PanelError('Panel belum di-setup.', 409);
  const username = String(usernameRaw || '').trim();
  const key = `panel-login|${clientIp(req)}|${username.toLowerCase().slice(0, 64)}`;
  const reservation = reserveAttempts([{ key, rule: { windowMs: WINDOW_MS, maxFailures: 5 } }]);
  if (reservation.waitSec > 0) {
    throw new PanelError(`Terlalu banyak percobaan login gagal. Coba lagi dalam ${reservation.waitSec} detik.`, 429);
  }
  const match = username === admin.username
    ? await bcrypt.compare(password || '', admin.passwordHash)
    : await bcrypt.compare(password || '', dummyHash).then(() => false);
  reservation.commit(match, true);
  if (!match) throw new PanelError('Username / password salah.', 401);
  return admin;
}

// Verifikasi ulang password superadmin panel untuk operasi paling
// berbahaya dari panel (impor DB tenant mengganti seluruh data tenant
// itu). Cookie panel yang bocor saja tidak cukup. Salah berulang
// dikunci sementara seperti login panel (ember terpisah, jadi tidak
// mengunci login panel itu sendiri), dengan reservasi sinkron yang sama.
export async function verifyPanelPassword(req: Request, username: string, password: string) {
  const admin = panelAdmin();
  if (!admin) throw new PanelError('Panel belum di-setup.', 409);
  const key = `panel-db-import|${clientIp(req)}|${username.toLowerCase().slice(0, 64)}`;
  const reservation = reserveAttempts([{ key, rule: { windowMs: WINDOW_MS, maxFailures: 5 } }]);
  if (reservation.waitSec > 0) {
    throw new PanelError(`Terlalu banyak percobaan password salah. Coba lagi dalam ${reservation.waitSec} detik.`, 429);
  }
  const match = username === admin.username
    && await bcrypt.compare(password || '', admin.passwordHash);
  reservation.commit(match, true);
  if (!match) throw new PanelError('Password akun panel salah.', 403);
}

// --- kelola tenant ---

function publicTenant(t: Tenant) {
  return {
    slug: t.slug,
    name: t.name || t.slug,
    domains: t.domains,
    dataDir: t.dataDir,
    active: t.active,
  };
}

async function tenantSummary(t: Tenant) {
  const dbPath = path.join(t.dataDir, 'belink.sqlite');
  const base = { ...publicTenant(t), dbAda: fs.existsSync(dbPath), dbBytes: 0, waTerhubung: false, ringkasan: null as any, error: '' };
  if (!base.dbAda) return base;
  try { base.dbBytes = fs.statSync(dbPath).size; } catch { /* abaikan */ }
  try {
    base.ringkasan = await runWithTenant(t, async () => {
      const row = await queryOne(`
        SELECT
          (SELECT COUNT(*) FROM users) AS users,
          (SELECT COUNT(*) FROM customers) AS pelanggan,
          (SELECT COUNT(*) FROM customers WHERE status='aktif') AS pelanggan_aktif,
          (SELECT COUNT(*) FROM customers WHERE status='isolir') AS pelanggan_isolir,
          (SELECT COUNT(*) FROM customers WHERE status='aktif' AND status_koneksi='online') AS pelanggan_online,
          (SELECT COUNT(*) FROM routers) AS router,
          (SELECT COUNT(*) FROM invoices WHERE status NOT IN ('paid','lunas')) AS tagihan_belum_lunas,
          (SELECT COALESCE(SUM(total_tagihan),0) FROM invoices WHERE status NOT IN ('paid','lunas')) AS total_belum_lunas,
          (SELECT COUNT(*) FROM hotspot_vouchers WHERE status='aktif') AS voucher_aktif
      `);
      return {
        users: Number(row?.users || 0),
        pelanggan: Number(row?.pelanggan || 0),
        pelangganAktif: Number(row?.pelanggan_aktif || 0),
        pelangganIsolir: Number(row?.pelanggan_isolir || 0),
        pelangganOnline: Number(row?.pelanggan_online || 0),
        router: Number(row?.router || 0),
        tagihanBelumLunas: Number(row?.tagihan_belum_lunas || 0),
        totalBelumLunas: Number(row?.total_belum_lunas || 0),
        voucherAktif: Number(row?.voucher_aktif || 0),
      };
    });
    base.waTerhubung = runWithTenant(t, () => baileysConnected());
  } catch (e: any) {
    // Satu tenant rusak tidak boleh membuat panel keseluruhan gagal.
    base.error = String(e?.message || e).slice(0, 300);
  }
  return base;
}

export async function panelTenantsData() {
  const tenants = listTenants() || [];
  const daftar = [];
  for (const t of tenants) daftar.push(await tenantSummary(t));
  const total = {
    tenant: daftar.length,
    tenantAktif: daftar.filter((t) => t.active).length,
    pelanggan: daftar.reduce((n, t) => n + (t.ringkasan?.pelanggan || 0), 0),
    pelangganOnline: daftar.reduce((n, t) => n + (t.ringkasan?.pelangganOnline || 0), 0),
    tagihanBelumLunas: daftar.reduce((n, t) => n + (t.ringkasan?.tagihanBelumLunas || 0), 0),
    totalBelumLunas: daftar.reduce((n, t) => n + (t.ringkasan?.totalBelumLunas || 0), 0),
  };
  return { panelDomain: panelDomain(), dbImportMaxBytes: DB_IMPORT_MAX_BYTES, total, tenants: daftar };
}

// Error validasi registry adalah kesalahan isian panel (400), bukan
// kesalahan server: pesannya aman ditampilkan apa adanya.
function writeRegistry(entries: Record<string, any>[]) {
  try {
    return writeRegistryRaw(entries);
  } catch (e: any) {
    throw new PanelError(String(e?.message || e).slice(0, 300), 400);
  }
}

function parseDomains(raw: unknown): string[] {
  const list = Array.isArray(raw)
    ? raw.map((d) => normalizeHost(String(d)))
    : String(raw || '').split(/[\s,]+/).map((d) => normalizeHost(d));
  const domains = [...new Set(list.filter(Boolean))];
  if (domains.length === 0) throw new PanelError('Domain tenant wajib diisi.');
  for (const d of domains) {
    if (!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/.test(d) && d !== 'localhost') {
      throw new PanelError(`Domain "${d}" tidak valid.`);
    }
  }
  return domains;
}

// Tambah tenant dari panel: entri registry + folder data + secret
// acak sendiri + database terinisialisasi + super_admin tenant
// pertama dari isian panel. Gagal di tengah = entri registry
// dicabut lagi, folder data yang baru dibuat dibiarkan untuk
// diperiksa (tidak dihapus diam-diam).
export async function createTenantFromPanel(input: any) {
  const slug = String(input?.slug || '').trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
    throw new PanelError('Slug tidak valid. Pakai huruf kecil, angka, dan tanda hubung (mis. rj, irf, cabang-2).');
  }
  const name = String(input?.name || '').trim().slice(0, 80) || slug;
  const domains = parseDomains(input?.domains);
  const adminUsername = String(input?.adminUsername || '').trim();
  const adminPassword = String(input?.adminPassword || '');
  if (adminUsername.length < 3) throw new PanelError('Username admin tenant minimal 3 karakter.');
  if (adminPassword.length < 6) throw new PanelError('Password admin tenant minimal 6 karakter.');

  const entries = readRegistryRaw();
  if (entries.some((e) => String(e?.slug || '') === slug)) {
    throw new PanelError(`Slug "${slug}" sudah dipakai tenant lain.`, 409);
  }
  const dataDir = path.join(registryDir()!, slug);
  if (fs.existsSync(path.join(dataDir, 'belink.sqlite'))) {
    throw new PanelError(`Folder data ${dataDir} sudah berisi database. Tenant tidak dibuat agar data lama tidak tertimpa; periksa folder itu di server.`, 409);
  }
  const entry: Record<string, any> = {
    slug,
    name,
    domains,
    dataDir,
    sessionSecret: crypto.randomBytes(32).toString('hex'),
    encryptionKey: crypto.randomBytes(32).toString('hex'),
    active: true,
  };
  // writeRegistry memvalidasi penuh (domain dobel, domain panel,
  // secret unik) sebelum menulis apa pun.
  const tenants = writeRegistry([...entries, entry]);
  const tenant = tenants.find((t) => t.slug === slug)!;
  try {
    fs.mkdirSync(path.join(dataDir, 'uploads'), { recursive: true });
    await runWithTenant(tenant, async () => {
      await ensureDb();
      const existing = await queryOne('SELECT COUNT(*) AS c FROM users');
      if (Number(existing?.c || 0) === 0) {
        await queryExec(
          'INSERT INTO users (username,password,name,role) VALUES (?,?,?,?)',
          [adminUsername, await bcrypt.hash(adminPassword, 10), 'Super Admin', 'super_admin'],
        );
      }
    });
  } catch (e) {
    writeRegistry(entries);
    throw e;
  }
  console.log(`[panel] Tenant baru dibuat: ${slug} (${domains.join(', ')}).`);
  return publicTenant(tenant);
}

// Edit tenant dari panel: nama, domain, aktif/nonaktif. Slug, folder
// data, dan secret tidak diubah dari panel. Nonaktif langsung
// berlaku: domain tenant dijawab 503, cron tenant berhenti di tick
// berikutnya, socket Baileys dan sesi remote tenant ditutup sekarang
// (tanpa logout WA — sesi tersimpan tetap, aktif lagi tinggal
// menyambung). Aktif lagi: Baileys disambungkan bila WA tenant aktif.
export async function updateTenantFromPanel(slug: string, input: any) {
  const entries = readRegistryRaw();
  const idx = entries.findIndex((e) => String(e?.slug || '') === slug);
  if (idx < 0) throw new PanelError('Tenant tidak ditemukan.', 404);
  const before = (listTenants() || []).find((t) => t.slug === slug);
  const entry = { ...entries[idx] };
  if (input?.name !== undefined) {
    const name = String(input.name || '').trim().slice(0, 80);
    if (name) entry.name = name; else delete entry.name;
  }
  if (input?.domains !== undefined) entry.domains = parseDomains(input.domains);
  if (input?.active !== undefined) entry.active = input.active === true;
  const next = [...entries];
  next[idx] = entry;
  const tenants = writeRegistry(next);
  const tenant = tenants.find((t) => t.slug === slug)!;

  if (before?.active && !tenant.active) {
    await runWithTenant(tenant, () => stopBaileys(false)).catch((e) => console.error('[panel] stop Baileys tenant nonaktif gagal', e));
    await closeRemoteLocksForTenant(slug).catch((e) => console.error('[panel] tutup remote tenant nonaktif gagal', e));
    console.log(`[panel] Tenant dinonaktifkan: ${slug}.`);
  } else if (before && !before.active && tenant.active) {
    void runWithTenant(tenant, async () => {
      if ((await getSetting('wa_enabled', '0')) === '1') await startBaileys();
    }).catch((e) => console.error('[panel] start Baileys tenant aktif lagi gagal', e?.message || e));
    console.log(`[panel] Tenant diaktifkan lagi: ${slug}.`);
  }
  return publicTenant(tenant);
}

// --- kelola pengguna per tenant ---
//
// Semua operasi berjalan di konteks tenant tujuannya saja (database
// tenant itu); pengguna tenant lain tidak tersentuh walau id/username
// sama. Hash password tidak pernah dikirim ke panel. Nonaktifkan =
// is_active 0 + session_version naik: login ditolak dan sesi yang
// sedang berjalan langsung mati. Super_admin aktif terakhir tidak
// boleh dinonaktifkan/diturunkan perannya dari panel, supaya tenant
// tidak terkunci tanpa admin (panel tetap bisa menambah super_admin
// baru, tapi pagar ini mencegah kecelakaan).

function tenantBySlug(slug: string): Tenant {
  const tenant = (listTenants() || []).find((t) => t.slug === slug);
  if (!tenant) throw new PanelError('Tenant tidak ditemukan.', 404);
  return tenant;
}

function publicUser(row: any) {
  const role = String(row.role || '');
  return {
    id: Number(row.id),
    username: String(row.username || ''),
    name: String(row.name || ''),
    role,
    active: Number(row.is_active ?? 1) !== 0,
    // Permission efektif (default role bila belum diatur khusus),
    // sama seperti yang dipakai form edit menu Pengguna tenant.
    permissions: Object.keys(parsePermissions(role, String(row.permissions || ''))),
    permissionsDefault: !String(row.permissions || '').trim() || String(row.permissions).trim() === 'null',
  };
}

function normalizePanelPerms(input: any, role: string): string {
  const v = input?.permissions;
  if (v === undefined || v === null || v === '') {
    return JSON.stringify(Object.keys(parsePermissions(role, '')));
  }
  if (Array.isArray(v)) {
    const allowed = new Set(permissionDefs().map((d) => d.key));
    return JSON.stringify(v.filter((k: any) => typeof k === 'string' && allowed.has(k)));
  }
  throw new PanelError('Permission tidak valid.');
}

async function activeSuperAdminCount(): Promise<number> {
  const r = await queryOne("SELECT COUNT(*) AS c FROM users WHERE role='super_admin' AND COALESCE(is_active,1)<>0");
  return Number(r?.c || 0);
}

export async function panelTenantUsers(slug: string) {
  const tenant = tenantBySlug(slug);
  const users = await runWithTenant(tenant, async () => {
    await ensureDb();
    const rows = await queryAll(
      'SELECT id, username, name, role, permissions, is_active FROM users ORDER BY name ASC, id ASC',
    );
    return rows.map(publicUser);
  });
  return {
    tenant: publicTenant(tenant),
    users,
    permissionDefs: permissionDefs(),
    roles: [...validRoles()],
  };
}

export async function createTenantUserFromPanel(slug: string, input: any) {
  const tenant = tenantBySlug(slug);
  const username = String(input?.username || '').trim();
  const name = String(input?.name || '').trim().slice(0, 80);
  const role = String(input?.role || '').trim();
  const password = String(input?.password || '');
  if (!name || !username) throw new PanelError('Nama dan username wajib diisi.');
  if (username.length < 3) throw new PanelError('Username minimal 3 karakter.');
  if (password.length < 6) throw new PanelError('Password minimal 6 karakter.');
  if (!validRoles().has(role)) throw new PanelError('Role tidak valid.');
  const permsJSON = normalizePanelPerms(input, role);
  const active = input?.active === false ? 0 : 1;
  const user = await runWithTenant(tenant, async () => {
    await ensureDb();
    const exist = await queryOne('SELECT id FROM users WHERE username=?', [username]);
    if (exist) throw new PanelError('Username sudah digunakan di tenant ini.', 409);
    const hash = await bcrypt.hash(password, 10);
    const r = await queryExec(
      'INSERT INTO users (username,password,name,role,permissions,is_active) VALUES (?,?,?,?,?,?)',
      [username, hash, name, role, permsJSON, active],
    );
    const row = await queryOne(
      'SELECT id, username, name, role, permissions, is_active FROM users WHERE id=?',
      [r.lastInsertId],
    );
    return publicUser(row);
  });
  console.log(`[panel] Pengguna ${username} (${role}) dibuat di tenant ${slug}.`);
  return user;
}

// Edit pengguna tenant dari panel. Field yang tidak dikirim tidak
// diubah. password terisi = reset password (sesi lama pengguna itu
// dicabut). active=false = nonaktifkan (login ditolak, sesi mati).
export async function updateTenantUserFromPanel(slug: string, idRaw: string, input: any) {
  const tenant = tenantBySlug(slug);
  const id = Number(idRaw);
  if (!Number.isInteger(id) || id <= 0) throw new PanelError('ID pengguna tidak valid.');
  const user = await runWithTenant(tenant, async () => {
    await ensureDb();
    const old = await queryOne(
      'SELECT id, username, name, role, permissions, is_active FROM users WHERE id=?', [id],
    );
    if (!old) throw new PanelError('Pengguna tidak ditemukan di tenant ini.', 404);
    const username = input?.username !== undefined
      ? String(input.username || '').trim() : String(old.username);
    const name = input?.name !== undefined
      ? String(input.name || '').trim().slice(0, 80) : String(old.name);
    const role = input?.role !== undefined ? String(input.role || '').trim() : String(old.role);
    const active = input?.active !== undefined
      ? (input.active === true ? 1 : 0) : Number(old.is_active ?? 1);
    const password = String(input?.password || '');
    if (!name || !username) throw new PanelError('Nama dan username wajib diisi.');
    if (username.length < 3) throw new PanelError('Username minimal 3 karakter.');
    if (!validRoles().has(role)) throw new PanelError('Role tidak valid.');
    if (password && password.length < 6) throw new PanelError('Password minimal 6 karakter.');
    const permsJSON = input?.permissions !== undefined
      ? normalizePanelPerms(input, role) : String(old.permissions || '');
    // Pagar super_admin aktif terakhir tenant.
    const wasActiveSuper = String(old.role) === 'super_admin' && Number(old.is_active ?? 1) !== 0;
    const staysActiveSuper = role === 'super_admin' && active === 1;
    if (wasActiveSuper && !staysActiveSuper && (await activeSuperAdminCount()) <= 1) {
      throw new PanelError('Super Admin aktif terakhir tenant ini tidak dapat dinonaktifkan atau diturunkan perannya. Tambah Super Admin lain dulu.');
    }
    const exist = await queryOne('SELECT id FROM users WHERE username=? AND id<>?', [username, id]);
    if (exist) throw new PanelError('Username sudah digunakan di tenant ini.', 409);
    if (password) {
      const hash = await bcrypt.hash(password, 10);
      await queryExec(
        'UPDATE users SET username=?,name=?,role=?,permissions=?,is_active=?,password=?,session_version=COALESCE(session_version,0)+1 WHERE id=?',
        [username, name, role, permsJSON, active, hash, id],
      );
    } else if (active === 0 && Number(old.is_active ?? 1) !== 0) {
      // Baru dinonaktifkan: cabut sesi yang sedang berjalan juga.
      await queryExec(
        'UPDATE users SET username=?,name=?,role=?,permissions=?,is_active=?,session_version=COALESCE(session_version,0)+1 WHERE id=?',
        [username, name, role, permsJSON, active, id],
      );
    } else {
      await queryExec(
        'UPDATE users SET username=?,name=?,role=?,permissions=?,is_active=? WHERE id=?',
        [username, name, role, permsJSON, active, id],
      );
    }
    const row = await queryOne(
      'SELECT id, username, name, role, permissions, is_active FROM users WHERE id=?', [id],
    );
    return publicUser(row);
  });
  console.log(`[panel] Pengguna ${user.username} di tenant ${slug} diperbarui (role ${user.role}, ${user.active ? 'aktif' : 'nonaktif'}).`);
  return user;
}

// --- impor / ekspor database per tenant ---
//
// Inti dan pengamannya sama persis dengan menu Impor/Ekspor DB tenant
// (database-transfer.ts): ekspor VACUUM INTO satu file .sqlite, impor
// divalidasi format/skema/integritas, DB lama tenant tujuan dibackup
// otomatis di backups/ folder tenant itu, ganti atomik dengan
// rollback, cron tenant tujuan disegarkan tanpa restart, dan password
// router yang tidak terdekripsi kunci tenant tujuan dilaporkan.
// Bedanya hanya pintunya: login panel + ketik IMPOR + password
// superadmin panel (di route), dan operasi berjalan eksplisit di
// konteks tenant tujuan — database tenant lain tidak tersentuh.
// Tenant nonaktif boleh diekspor/diimpor dari panel (memulihkan atau
// memindahkan tenant justru enak selagi nonaktif); cron-nya tetap
// berhenti sampai tenant diaktifkan lagi. Sesi panel tidak terpengaruh
// impor; pengguna tenant tujuan mengikuti isi DB baru dan mungkin
// harus login ulang. Audit tercatat di db-audit.log tenant tujuan
// sebagai panel:<username>.

export async function exportTenantDatabaseFromPanel(slug: string, actorUsername: string) {
  const tenant = tenantBySlug(slug);
  const dbPath = path.join(tenant.dataDir, 'belink.sqlite');
  if (!fs.existsSync(dbPath)) {
    throw new PanelError(`Database tenant ${slug} belum ada di folder datanya.`, 404);
  }
  try {
    return await runWithTenant(tenant, () => exportDatabaseFile(
      `panel:${actorUsername}`, `belink-${slug}-${dbStamp()}.sqlite`,
    ));
  } catch (e) {
    if (e instanceof DbTransferError) throw new PanelError(e.message, e.status);
    throw e;
  }
}

export async function importTenantDatabaseFromPanel(
  slug: string, actorUsername: string, file: File,
): Promise<ImportDatabaseResult & { tenant: ReturnType<typeof publicTenant> }> {
  const tenant = tenantBySlug(slug);
  try {
    const info = await runWithTenant(tenant, () => importDatabaseFile(`panel:${actorUsername}`, file));
    console.log(`[panel] Database tenant ${slug} diimpor dari panel oleh ${actorUsername} (${info.customers} pelanggan, backup lama ${info.backupName}).`);
    return { ...info, tenant: publicTenant(tenant) };
  } catch (e) {
    if (e instanceof DbTransferError) throw new PanelError(e.message, e.status);
    throw e;
  }
}
