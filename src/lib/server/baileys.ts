// WhatsApp langsung di Belink via Baileys (jalur WhatsApp Web tidak resmi).
//
// Sesi (kredensial perangkat tertaut) tersimpan di
// <folder data>/wa-baileys-auth — folder itu setara login WhatsApp,
// jangan dibagikan/diupload. Satu proses Belink = satu sesi per tenant
// (mode satu tenant: satu sesi seperti sebelumnya); jalankan Belink
// satu instance (PM2 fork 1) agar tidak ada dua socket berebut sesi
// yang sama. Runtime/socket/folder auth dipisah per slug tenant:
// logout atau QR tenant A tidak menyentuh sesi tenant B.
//
// BELINK_WA_BAILEYS_MOCK=1 hanya untuk uji lokal: QR contoh dan kirim
// pura-pura tanpa menyentuh jaringan WhatsApp. Nilai 'offline' meniru
// keadaan belum terhubung (QR tampil, kirim gagal, antrean menunggu),
// 'connected' meniru sudah terhubung untuk screenshot uji lokal.
// Jangan set di produksi.
import fs from 'node:fs';
import path from 'node:path';
import { currentDataDir, currentScope, runWithScope, scopeKey, tenantScopes, type TenantScope } from './tenant.ts';

export type BaileysState = 'disconnected' | 'connecting' | 'qr' | 'open' | 'logged_out';

type BaileysRuntime = {
  sock: any | null;
  state: BaileysState;
  qr: string;
  qrImage: string;
  phone: string;
  message: string;
  wantConnected: boolean;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  reconnectDelayMs: number;
  starting: Promise<void> | null;
  // Generasi socket: naik tiap start/stop. Event dari socket generasi
  // lama diabaikan — sebelumnya event close socket lama (mis.
  // connectionReplaced) bisa mematikan state socket baru yang sehat
  // (audit 2026-12-31).
  generation: number;
  watchdogTimer: ReturnType<typeof setTimeout> | null;
};

// Map runtime per scope di globalThis (bundle produksi memuat modul
// ini dalam beberapa salinan; semua salinan harus melihat socket yang
// sama per tenant, bukan socket masing-masing).
const globalKey = '__belinkBaileysRuntimes';
const g = globalThis as any;
if (!g[globalKey]) g[globalKey] = new Map<string, BaileysRuntime>();
const runtimes: Map<string, BaileysRuntime> = g[globalKey];

function rtFor(scope: TenantScope): BaileysRuntime {
  const key = scopeKey(scope);
  let runtime = runtimes.get(key);
  if (!runtime) {
    runtime = {
      sock: null, state: 'disconnected', qr: '', qrImage: '', phone: '',
      message: 'Belum terhubung', wantConnected: false,
      reconnectTimer: null, reconnectDelayMs: 3000, starting: null,
      generation: 0, watchdogTimer: null,
    };
    runtimes.set(key, runtime);
  }
  return runtime;
}

export function baileysMock(): boolean {
  return ['1','offline','connected'].includes(process.env.BELINK_WA_BAILEYS_MOCK || '');
}

export function baileysAuthDir(): string {
  return path.join(currentDataDir(), 'wa-baileys-auth');
}

async function qrToImage(runtime: BaileysRuntime, qr: string): Promise<string> {
  if (!qr) return '';
  if (runtime.qrImage && runtime.qr === qr) return runtime.qrImage;
  const QRCode = (await import('qrcode')).default;
  runtime.qrImage = await QRCode.toDataURL(qr, { width: 512, margin: 2 });
  return runtime.qrImage;
}

export async function baileysStatus() {
  const runtime = rtFor(currentScope());
  const connected = runtime.state === 'open';
  return {
    ok: connected,
    connected,
    state: runtime.state,
    phone: runtime.phone,
    message: baileysMock() && runtime.state !== 'disconnected'
      ? `${runtime.message} (mock uji lokal)`
      : runtime.message,
    qr_image_url: !connected && runtime.qr ? await qrToImage(runtime, runtime.qr).catch(() => '') : '',
  };
}

export function baileysConnected(): boolean {
  const runtime = rtFor(currentScope());
  if (baileysMock()) return !!runtime.sock;
  return runtime.state === 'open' && !!runtime.sock;
}

function scheduleReconnect(scope: TenantScope, runtime: BaileysRuntime) {
  if (!runtime.wantConnected || runtime.reconnectTimer) return;
  const delay = runtime.reconnectDelayMs;
  runtime.reconnectDelayMs = Math.min(60000, runtime.reconnectDelayMs * 2);
  runtime.reconnectTimer = setTimeout(() => {
    runtime.reconnectTimer = null;
    // Timer berjalan di luar request: pasang lagi konteks tenant asal
    // agar reconnect menyentuh socket/folder auth tenant itu saja.
    void runWithScope(scope, () => startBaileys())
      .catch((e) => console.error('[baileys] reconnect gagal', e?.message || e));
  }, delay);
  runtime.reconnectTimer.unref?.();
}

export async function startBaileys(): Promise<void> {
  const scope = currentScope();
  const rt = rtFor(scope);
  rt.wantConnected = true;
  if (rt.sock || rt.starting) return rt.starting ?? undefined;
  if (baileysMock()) {
    if (process.env.BELINK_WA_BAILEYS_MOCK === 'connected') {
      rt.state = 'open'; rt.qr = ''; rt.qrImage = '';
      rt.phone = '628123456789';
      rt.message = `Terhubung sebagai ${rt.phone}`;
      rt.sock = { mock: true };
      console.warn('[baileys] MODE MOCK aktif — tidak menyentuh WhatsApp sungguhan.');
      return;
    }
    rt.state = 'qr';
    rt.qr = 'belink-mock-qr-uji-lokal-bukan-qr-whatsapp';
    rt.qrImage = '';
    rt.message = 'Pindai QR dengan WhatsApp > Perangkat Tertaut';
    rt.sock = process.env.BELINK_WA_BAILEYS_MOCK === 'offline' ? null : { mock: true };
    console.warn('[baileys] MODE MOCK aktif — tidak menyentuh WhatsApp sungguhan.');
    return;
  }
  const authDir = baileysAuthDir();
  const generation = ++rt.generation;
  rt.starting = (async () => {
    rt.state = 'connecting';
    rt.message = 'Menghubungkan ke WhatsApp…';
    const baileys = await import('@whiskeysockets/baileys');
    const makeWASocket = baileys.default;
    const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } = baileys as any;
    fs.mkdirSync(authDir, { recursive: true, mode: 0o700 });
    const { state, saveCreds } = await useMultiFileAuthState(authDir);
    let version: any;
    try { ({ version } = await fetchLatestBaileysVersion()); } catch { version = undefined; }
    const sock = makeWASocket({
      auth: state,
      version,
      browser: Browsers.ubuntu('Belink'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
    });
    // Stop/logout yang datang selagi socket dibuat menang: socket
    // yang baru lahir langsung dimatikan, tidak menghidupkan sesi
    // yang baru saja diminta berhenti.
    if (generation !== rt.generation || !rt.wantConnected) {
      try { sock.end(undefined); } catch { /* sudah mati */ }
      return;
    }
    rt.sock = sock;
    const isCurrent = () => rt.sock === sock && generation === rt.generation;
    // Watchdog connecting: socket macet di 'connecting' tanpa QR/open
    // lebih dari 90 detik dimatikan dan disambungkan ulang, tidak
    // menggantung selamanya.
    if (rt.watchdogTimer) clearTimeout(rt.watchdogTimer);
    rt.watchdogTimer = setTimeout(() => {
      rt.watchdogTimer = null;
      if (!isCurrent() || rt.state !== 'connecting') return;
      console.warn('[baileys] socket macet connecting, menyambungkan ulang');
      try { sock.end(undefined); } catch { /* sudah mati */ }
      rt.sock = null;
      if (rt.wantConnected) scheduleReconnect(scope, rt);
    }, 90 * 1000);
    rt.watchdogTimer.unref?.();
    sock.ev.on('creds.update', () => { if (isCurrent()) void saveCreds(); });
    sock.ev.on('connection.update', (update: any) => {
      if (!isCurrent()) return; // event socket lama: abaikan
      if (rt.watchdogTimer && (update?.qr || update?.connection)) {
        clearTimeout(rt.watchdogTimer);
        rt.watchdogTimer = null;
      }
      const { connection, lastDisconnect, qr } = update || {};
      if (qr) {
        rt.qr = String(qr);
        rt.qrImage = '';
        rt.state = 'qr';
        rt.message = 'Pindai QR dengan WhatsApp > Perangkat Tertaut';
      }
      if (connection === 'open') {
        rt.state = 'open';
        rt.qr = '';
        rt.qrImage = '';
        rt.reconnectDelayMs = 3000;
        rt.phone = String(sock.user?.id || '').split(':')[0].split('@')[0];
        rt.message = rt.phone ? `Terhubung sebagai ${rt.phone}` : 'Terhubung';
        console.log(`[baileys] terhubung${scope ? ` (tenant ${scope.slug})` : ''}`);
      }
      if (connection === 'close') {
        const code = Number(lastDisconnect?.error?.output?.statusCode || 0);
        rt.sock = null;
        rt.qr = '';
        rt.qrImage = '';
        if (code === DisconnectReason.loggedOut) {
          // Kredensial sudah tidak berlaku: hapus sesi agar QR baru bisa dibuat.
          rt.wantConnected = false;
          rt.state = 'logged_out';
          rt.phone = '';
          rt.message = 'Sesi dikeluarkan dari WhatsApp. Buat QR baru untuk menyambungkan lagi.';
          fs.rmSync(authDir, { recursive: true, force: true });
          console.warn('[baileys] logged out, sesi dihapus');
        } else if (code === DisconnectReason.connectionReplaced) {
          rt.wantConnected = false;
          rt.state = 'disconnected';
          rt.message = 'Sesi diambil alih koneksi lain. Klik Buat QR / Hubungkan untuk mengambil kembali.';
          console.warn('[baileys] koneksi digantikan sesi lain, tidak reconnect otomatis');
        } else if (rt.wantConnected) {
          rt.state = 'connecting';
          rt.message = 'Koneksi terputus, menyambungkan ulang…';
          scheduleReconnect(scope, rt);
        } else {
          rt.state = 'disconnected';
          rt.message = 'Belum terhubung';
        }
      }
    });
  })();
  try { await rt.starting; } finally { rt.starting = null; }
}

export async function stopBaileys(logout = false): Promise<void> {
  const rt = rtFor(currentScope());
  const authDir = baileysAuthDir();
  rt.wantConnected = false;
  rt.generation++;
  if (rt.watchdogTimer) { clearTimeout(rt.watchdogTimer); rt.watchdogTimer = null; }
  if (rt.reconnectTimer) { clearTimeout(rt.reconnectTimer); rt.reconnectTimer = null; }
  const sock = rt.sock;
  rt.sock = null;
  rt.qr = '';
  rt.qrImage = '';
  rt.state = 'disconnected';
  rt.message = 'Belum terhubung';
  if (!sock || sock.mock) {
    rt.phone = '';
    // Logout tetap menghapus folder sesi tenant ini (juga di mock,
    // agar isolasi folder auth per tenant bisa diuji).
    if (logout) fs.rmSync(authDir, { recursive: true, force: true });
    return;
  }
  try {
    if (logout) await sock.logout();
    else sock.end(undefined);
  } catch { /* socket sudah mati */ }
  if (logout) {
    rt.phone = '';
    fs.rmSync(authDir, { recursive: true, force: true });
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${label} timeout ${Math.round(ms / 1000)} detik`)), ms)),
  ]);
}

export async function sendBaileysText(phone: string, message: string): Promise<{ ok: boolean; message: string }> {
  const rt = rtFor(currentScope());
  if (baileysMock()) {
    if (!rt.sock) return { ok: false, message: 'WhatsApp belum terhubung.' };
    return { ok: true, message: 'Terkirim via Baileys (mock uji lokal).' };
  }
  if (!baileysConnected()) return { ok: false, message: 'Baileys belum terhubung.' };
  const sent:any = await withTimeout(
    rt.sock.sendMessage(`${phone}@s.whatsapp.net`, { text: message }),
    30000, 'Kirim WA Baileys',
  );
  return { ok: true, message: `Terkirim via Baileys${sent?.key?.id ? ` (${sent.key.id})` : ''}.` };
}

export async function sendBaileysImage(phone: string, caption: string, imagePath: string): Promise<{ ok: boolean; message: string }> {
  const rt = rtFor(currentScope());
  if (baileysMock()) {
    if (!rt.sock) return { ok: false, message: 'WhatsApp belum terhubung.' };
    return { ok: true, message: 'Kwitansi gambar terkirim via Baileys (mock uji lokal).' };
  }
  if (!baileysConnected()) return { ok: false, message: 'Baileys belum terhubung.' };
  const image = await fs.promises.readFile(imagePath);
  const sent:any = await withTimeout(
    rt.sock.sendMessage(`${phone}@s.whatsapp.net`, { image, caption }),
    60000, 'Kirim gambar WA Baileys',
  );
  return { ok: true, message: `Kwitansi gambar terkirim via Baileys${sent?.key?.id ? ` (${sent.key.id})` : ''}.` };
}

// Shutdown bersih: hentikan socket semua tenant (tanpa logout, sesi
// tersimpan tetap berlaku saat start lagi). Kegagalan satu tenant
// tidak menghalangi tenant lain berhenti.
export async function stopAllBaileys(): Promise<void> {
  await Promise.allSettled(tenantScopes().map((scope) => runWithScope(scope, () => stopBaileys(false))));
}
