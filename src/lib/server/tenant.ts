import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';

// Fondasi multi-tenant Opsi A (audit 2026-12-30): satu proses, database
// tetap per tenant. Tenant dikenali dari domain (Host) request, bukan
// pilihan saat login.
//
// Mode tenant aktif bila BELINK_PANEL_DOMAIN diisi (panel pengatur
// keseluruhan dibuka dari awal, registry dibuat otomatis kosong lalu
// tenant pertama ditambah dari panel) ATAU BELINK_TENANTS_FILE menunjuk
// file registry JSON di server (izin 600, TIDAK masuk repo karena
// berisi secret). Registry bawaan tanpa BELINK_TENANTS_FILE ada di
// <BELINK_DATA_DIR atau ./data>/tenants.json, folder data tenant baru
// dari panel dibuat di sampingnya. Contoh isi registry manual
// (cutover dari instance lama):
//
//   { "tenants": [
//     { "slug": "irf", "domains": ["irf.example.com"],
//       "dataDir": "/var/lib/belink/irf",
//       "sessionSecret": "...", "encryptionKey": "..." },
//     { "slug": "rj", "domains": ["rj.example.com"],
//       "dataDir": "/var/lib/belink/rj" }
//   ] }
//
// dataDir relatif dihitung dari folder file registry. Secret per tenant
// diambil apa adanya dari .env lama tiap instance (SESSION_SECRET ->
// sessionSecret, ENCRYPTION_KEY -> encryptionKey, BELINK_LEGACY_ROUTER_KEY
// -> legacyRouterKey) agar password router tidak perlu dienkripsi ulang
// dan sesi lama tenant itu tetap berlaku. sessionSecret WAJIB ada, unik
// antar tenant, minimal 16 karakter; encryptionKey opsional (kosong =
// kunci turunan sessionSecret tenant itu, perilaku lama per instance).
//
// Tanpa BELINK_PANEL_DOMAIN dan tanpa BELINK_TENANTS_FILE perilaku
// persis seperti sebelumnya: satu tenant dari .env (BELINK_DATA_DIR /
// Turso / Postgres), panel tidak ada. Mengisi BELINK_PANEL_DOMAIN di
// instance satu tenant yang sudah jalan berarti beralih ke mode
// multi-tenant: database lama tidak otomatis jadi tenant (tambah
// tenant dari panel, lalu impor file DB lama ke tenant itu bila perlu).
//
// Aturan keras mode tenant:
// - Domain tidak dikenal = tidak ada tenant (middleware menjawab 404),
//   tidak pernah fallback ke tenant pertama/default.
// - Query DB tanpa konteks tenant = error keras, bukan diam-diam
//   memakai database tenant lain.

export type Tenant = {
  slug: string;
  // Nama tampil tenant (diatur dari panel pengatur keseluruhan).
  // Opsional: registry lama tanpa name memakai slug sebagai nama.
  name?: string;
  domains: string[];
  dataDir: string;
  sessionSecret: string;
  encryptionKey?: string;
  legacyRouterKey?: string;
  // Tenant nonaktif (diatur dari panel): domainnya dijawab 503 dan
  // background-nya (cron/Baileys/sweep) tidak dijalankan. Data dan
  // registry-nya tetap utuh, tinggal diaktifkan lagi dari panel.
  // Registry lama tanpa active = aktif.
  active: boolean;
};

// State di globalThis, BUKAN variabel modul: bundle produksi memuat kode
// server dalam beberapa salinan modul (plugin Nitro, chunk SSR route).
// AsyncLocalStorage dan cache registry harus sama di semua salinan, kalau
// tidak konteks yang dipasang middleware tidak terlihat oleh salinan yang
// menjalankan query. Pola sama seperti runtime DB/Baileys/lock remote.
type TenantStore = {
  als: AsyncLocalStorage<Tenant>;
  cacheFile: string;
  cacheMtimeMs: number;
  cacheTenants: Tenant[] | null;
};
const store: TenantStore = (globalThis as typeof globalThis & { __belinkTenantStore?: TenantStore }).__belinkTenantStore ||= {
  als: new AsyncLocalStorage<Tenant>(),
  cacheFile: '',
  cacheMtimeMs: -1,
  cacheTenants: null,
};

// Domain panel dari .env apa adanya (tanpa syarat mode tenant):
// mengisinya adalah saklar mode multi-tenant + panel dari awal.
function panelDomainRaw(): string | null {
  const raw = normalizeHost(process.env.BELINK_PANEL_DOMAIN || '');
  return raw || null;
}

export function tenantsFile(): string | null {
  const raw = process.env.BELINK_TENANTS_FILE?.trim();
  if (raw) return path.resolve(raw);
  if (!panelDomainRaw()) return null;
  // Panel diisi tanpa file registry manual: registry bawaan di folder
  // data server, dibuat otomatis (kosong) saat pertama dibutuhkan.
  const dataDir = path.resolve(process.env.BELINK_DATA_DIR || path.join(process.cwd(), 'data'));
  return path.join(dataDir, 'tenants.json');
}

export function tenantModeEnabled(): boolean {
  return tenantsFile() !== null;
}

export function normalizeHost(host: string | null | undefined): string {
  if (!host) return '';
  let h = host.trim().toLowerCase();
  // Buang port: "example.com:8080" -> "example.com", "[::1]:8080" -> "::1".
  if (h.startsWith('[')) {
    const end = h.indexOf(']');
    if (end > 0) h = h.slice(1, end);
  } else {
    const colon = h.lastIndexOf(':');
    if (colon > 0 && /^\d+$/.test(h.slice(colon + 1))) h = h.slice(0, colon);
  }
  return h.replace(/\.$/, '');
}

function validateTenants(raw: unknown, file: string): Tenant[] {
  const list = Array.isArray(raw) ? raw : (raw as { tenants?: unknown })?.tenants;
  if (!Array.isArray(list)) {
    throw new Error(`Registry tenant ${file} tidak valid: harus berisi daftar "tenants".`);
  }
  // Daftar kosong sah: panel baru dibuka, tenant pertama belum
  // ditambah dari panel. Domain mana pun selain panel dijawab 404.
  const baseDir = path.dirname(file);
  const panel = panelDomainRaw();
  const slugs = new Set<string>();
  const domains = new Set<string>();
  const sessionSecrets = new Set<string>();
  return list.map((entry, i) => {
    const e = entry as Record<string, unknown>;
    const slug = String(e?.slug || '').trim();
    if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) {
      throw new Error(`Registry tenant ${file}: slug tenant ke-${i + 1} tidak valid ("${slug}"). Pakai huruf kecil, angka, dan tanda hubung.`);
    }
    if (slugs.has(slug)) throw new Error(`Registry tenant ${file}: slug "${slug}" dobel.`);
    slugs.add(slug);
    const rawDomains = Array.isArray(e?.domains) ? e.domains : [];
    const tenantDomains = rawDomains.map((d) => normalizeHost(String(d))).filter(Boolean);
    if (tenantDomains.length === 0) {
      throw new Error(`Registry tenant ${file}: tenant "${slug}" tidak punya domain.`);
    }
    for (const d of tenantDomains) {
      if (domains.has(d)) throw new Error(`Registry tenant ${file}: domain "${d}" dipakai lebih dari satu tenant.`);
      // Domain panel pengatur keseluruhan tidak boleh jadi domain
      // tenant: panel dan tenant harus pintu yang benar-benar terpisah.
      if (panel && d === panel) throw new Error(`Registry tenant ${file}: domain "${d}" adalah domain panel (BELINK_PANEL_DOMAIN), tidak boleh dipakai tenant "${slug}".`);
      domains.add(d);
    }
    const rawDataDir = String(e?.dataDir || '').trim();
    if (!rawDataDir) throw new Error(`Registry tenant ${file}: tenant "${slug}" tidak punya dataDir.`);
    // Secret sesi per tenant wajib dan unik: tanpa itu cookie satu tenant
    // bisa berlaku di domain tenant lain yang id usernya sama. Registry
    // tanpa secret = error keras, bukan fallback SESSION_SECRET bersama.
    const sessionSecret = e?.sessionSecret ? String(e.sessionSecret) : '';
    if (sessionSecret.trim().length < 16) {
      throw new Error(`Registry tenant ${file}: tenant "${slug}" sessionSecret wajib diisi minimal 16 karakter (pakai SESSION_SECRET lama instance tenant itu).`);
    }
    if (sessionSecrets.has(sessionSecret)) {
      throw new Error(`Registry tenant ${file}: sessionSecret tenant "${slug}" sama dengan tenant lain. Tiap tenant wajib secret sesi sendiri.`);
    }
    sessionSecrets.add(sessionSecret);
    const encryptionKey = e?.encryptionKey ? String(e.encryptionKey) : undefined;
    if (encryptionKey && encryptionKey.length < 16) {
      throw new Error(`Registry tenant ${file}: tenant "${slug}" encryptionKey terlalu pendek (minimal 16 karakter).`);
    }
    const name = e?.name ? String(e.name).trim().slice(0, 80) : undefined;
    return {
      slug,
      name: name || undefined,
      domains: tenantDomains,
      dataDir: path.resolve(baseDir, rawDataDir),
      sessionSecret,
      encryptionKey,
      legacyRouterKey: e?.legacyRouterKey ? String(e.legacyRouterKey) : undefined,
      active: e?.active !== false,
    };
  });
}

// Buat registry kosong otomatis (izin 600) bila panel domain diisi
// tetapi file registry belum ada: panel harus bisa dibuka dari awal
// tanpa operator membuat file tenants manual. Flag 'wx' agar dua
// proses/salinan modul bersamaan tidak saling menimpa; yang kalah
// balapan membaca file pemenang. Path yang menunjuk folder yang sudah
// ada adalah kesalahan konfigurasi: error keras, bukan diam-diam
// memakai lokasi lain.
function ensureRegistryFile(file: string): void {
  try {
    if (fs.statSync(file).isDirectory()) {
      throw new Error(`Path registry tenant ${file} adalah folder, bukan file. BELINK_TENANTS_FILE harus menunjuk file tenants.json (atau kosongkan: registry dibuat otomatis di folder data).`);
    }
    return;
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') throw e;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    fs.writeFileSync(file, JSON.stringify({ tenants: [] }, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    console.log(`[belink] Registry tenant dibuat otomatis (kosong): ${file}. Tambah tenant pertama dari panel.`);
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code !== 'EEXIST') throw e;
  }
}

// Daftar tenant dari registry, atau null bila mode satu tenant (tanpa
// BELINK_PANEL_DOMAIN dan tanpa BELINK_TENANTS_FILE). Registry rusak =
// error keras (fail closed): lebih baik request gagal daripada salah
// tenant. Registry belum ada + panel domain diisi = dibuat otomatis
// kosong; tanpa panel domain, BELINK_TENANTS_FILE yang menunjuk file
// hilang tetap error keras seperti sebelumnya.
export function listTenants(): Tenant[] | null {
  const file = tenantsFile();
  if (!file) return null;
  if (panelDomainRaw()) ensureRegistryFile(file);
  let mtimeMs: number;
  try {
    mtimeMs = fs.statSync(file).mtimeMs;
  } catch {
    throw new Error(`BELINK_TENANTS_FILE menunjuk ${file} tetapi file tidak ditemukan. Perbaiki path atau kosongkan untuk mode satu tenant.`);
  }
  if (store.cacheTenants && store.cacheFile === file && store.cacheMtimeMs === mtimeMs) {
    return store.cacheTenants;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`Registry tenant ${file} bukan JSON valid: ${(err as Error)?.message || err}`, { cause: err });
  }
  const tenants = validateTenants(parsed, file);
  store.cacheFile = file;
  store.cacheMtimeMs = mtimeMs;
  store.cacheTenants = tenants;
  return tenants;
}

// Domain panel pengatur keseluruhan (BELINK_PANEL_DOMAIN di .env
// server). Mengisinya mengaktifkan mode multi-tenant + panel dari
// awal (registry otomatis, tenant diatur dari panel); panel hanya
// hidup di domain ini, domain tenant tidak bisa membuka panel, dan
// domain panel tidak bisa membuka halaman tenant. Kosong dan tanpa
// BELINK_TENANTS_FILE = satu tenant legacy, panel mati (404 di mana
// pun). Akun superadmin panel TIDAK ada di .env: dibuat sekali dari
// halaman panel itu sendiri saat pertama dibuka (lib/server/panel.ts).
export function panelDomain(): string | null {
  return panelDomainRaw();
}

export function isPanelHost(host: string | null | undefined): boolean {
  const panel = panelDomainRaw();
  return !!panel && normalizeHost(host) === panel;
}

// Folder registry tenant (tempat tenants.json + panel.json + folder
// data tenant baru dari panel). Null hanya di mode satu tenant legacy
// (tanpa panel domain dan tanpa BELINK_TENANTS_FILE).
export function registryDir(): string | null {
  const file = tenantsFile();
  return file ? path.dirname(file) : null;
}

// Isi mentah registry untuk diubah panel. Secret tenant TIDAK pernah
// keluar dari server: panel hanya menulis balik entri apa adanya.
export function readRegistryRaw(): Record<string, any>[] {
  const file = tenantsFile();
  if (!file) throw new Error('Mode multi-tenant tidak aktif.');
  if (panelDomainRaw()) ensureRegistryFile(file);
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  const list = Array.isArray(parsed) ? parsed : parsed?.tenants;
  if (!Array.isArray(list)) throw new Error(`Registry tenant ${file} tidak valid.`);
  return list;
}

// Tulis registry secara atomik (file sementara + rename, izin 600):
// proses yang membaca registry di tengah penulisan tidak pernah
// melihat JSON setengah jadi. Isi baru divalidasi penuh dulu dengan
// aturan yang sama seperti saat dibaca; registry rusak tidak ditulis.
export function writeRegistryRaw(entries: Record<string, any>[]): Tenant[] {
  const file = tenantsFile();
  if (!file) throw new Error('Mode multi-tenant tidak aktif.');
  const tenants = validateTenants({ tenants: entries }, file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify({ tenants: entries }, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
  try { fs.chmodSync(file, 0o600); } catch { /* izin file lama dipertahankan */ }
  store.cacheFile = file;
  store.cacheMtimeMs = fs.statSync(file).mtimeMs;
  store.cacheTenants = tenants;
  return tenants;
}

// Tenant untuk Host ini. Null berarti: mode satu tenant, ATAU domain
// tidak dikenal di mode tenant (pemanggil membedakan lewat
// tenantModeEnabled()). Tidak ada fallback tenant default.
export function resolveTenantByHost(host: string | null | undefined): Tenant | null {
  const tenants = listTenants();
  if (!tenants) return null;
  const normalized = normalizeHost(host);
  if (!normalized) return null;
  return tenants.find((t) => t.domains.includes(normalized)) ?? null;
}

export function runWithTenant<T>(tenant: Tenant, fn: () => T): T {
  return store.als.run(tenant, fn);
}

export function currentTenant(): Tenant | null {
  return store.als.getStore() ?? null;
}

// Scope background: jalur di luar request (cron, antrean WA, Baileys,
// sweep) tidak punya domain, jadi konteks tenant dipasang eksplisit per
// tenant dari registry. Mode satu tenant = satu scope null (legacy),
// perilaku persis seperti sebelumnya. Tidak ada scope "default" di mode
// tenant: tiap pekerjaan background menyebut tenant-nya sendiri.
export type TenantScope = Tenant | null;

export function tenantScopes(): TenantScope[] {
  // Tenant nonaktif tidak ikut background (cron/Baileys/sweep NAT).
  return listTenants()?.filter((t) => t.active) ?? [null];
}

export function runWithScope<T>(scope: TenantScope, fn: () => T): T {
  return scope ? runWithTenant(scope, fn) : fn();
}

// Kunci state in-memory per scope (runtime Baileys, flag antrean WA,
// set job cron berjalan): slug tenant, atau 'legacy' untuk satu tenant.
export function scopeKey(scope: TenantScope): string {
  return scope ? `tenant:${scope.slug}` : 'legacy';
}

// Scope aktif untuk kode yang berjalan di dalam request/background
// tenant. Di mode tenant konteks kosong = error keras, sama seperti
// query DB: state background tidak boleh diam-diam menempel ke tenant
// lain (mis. socket Baileys atau flag antrean tenant sebelah).
export function currentScope(): TenantScope {
  if (!tenantModeEnabled()) return null;
  const tenant = currentTenant();
  if (!tenant) {
    throw new Error('Konteks tenant kosong: pekerjaan background di mode multi-tenant harus berjalan di dalam konteks tenant (runWithTenant).');
  }
  return tenant;
}

// Folder data scope aktif: folder tenant itu, atau BELINK_DATA_DIR
// untuk mode satu tenant. Dipakai sesi Baileys dan kwitansi WA agar
// file tenant tidak tercampur di folder bersama.
export function currentDataDir(): string {
  const scope = currentScope();
  if (scope) return scope.dataDir;
  return path.resolve(process.env.BELINK_DATA_DIR || path.join(process.cwd(), 'data'));
}

// Folder uploads scope aktif (foto rumah + kwitansi): di dalam folder
// data tenant itu, legacy di BELINK_DATA_DIR/uploads seperti sebelumnya.
// Route aset melayani dari folder ini, jadi file tenant A tidak bisa
// diambil dari domain tenant B walau nama filenya diketahui.
export function currentUploadsDir(): string {
  return path.join(currentDataDir(), 'uploads');
}
