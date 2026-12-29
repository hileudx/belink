// WhatsApp langsung di Belink via Baileys (jalur WhatsApp Web tidak resmi).
//
// Sesi (kredensial perangkat tertaut) tersimpan di
// <BELINK_DATA_DIR>/wa-baileys-auth — folder itu setara login WhatsApp,
// jangan dibagikan/diupload. Satu proses Belink = satu sesi; jalankan
// Belink satu instance (PM2 fork 1) agar tidak ada dua socket berebut sesi.
//
// BELINK_WA_BAILEYS_MOCK=1 hanya untuk uji lokal: QR contoh dan kirim
// pura-pura tanpa menyentuh jaringan WhatsApp. Nilai 'offline' meniru
// keadaan belum terhubung (QR tampil, kirim gagal, antrean menunggu),
// 'connected' meniru sudah terhubung untuk screenshot uji lokal.
// Jangan set di produksi.
import fs from 'node:fs';
import path from 'node:path';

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
};

const globalKey = '__belinkBaileysRuntime';
const g = globalThis as any;
if (!g[globalKey]) {
  g[globalKey] = {
    sock: null, state: 'disconnected', qr: '', qrImage: '', phone: '',
    message: 'Belum terhubung', wantConnected: false,
    reconnectTimer: null, reconnectDelayMs: 3000, starting: null,
  } satisfies BaileysRuntime;
}
const rt: BaileysRuntime = g[globalKey];

export function baileysMock(): boolean {
  return ['1','offline','connected'].includes(process.env.BELINK_WA_BAILEYS_MOCK || '');
}

export function baileysAuthDir(): string {
  const dataDir = path.resolve(process.env.BELINK_DATA_DIR || path.join(process.cwd(), 'data'));
  return path.join(dataDir, 'wa-baileys-auth');
}

async function qrToImage(qr: string): Promise<string> {
  if (!qr) return '';
  if (rt.qrImage && rt.qr === qr) return rt.qrImage;
  const QRCode = (await import('qrcode')).default;
  rt.qrImage = await QRCode.toDataURL(qr, { width: 512, margin: 2 });
  return rt.qrImage;
}

export async function baileysStatus() {
  const connected = rt.state === 'open';
  return {
    ok: connected,
    connected,
    state: rt.state,
    phone: rt.phone,
    message: baileysMock() && rt.state !== 'disconnected'
      ? `${rt.message} (mock uji lokal)`
      : rt.message,
    qr_image_url: !connected && rt.qr ? await qrToImage(rt.qr).catch(() => '') : '',
  };
}

export function baileysConnected(): boolean {
  if (baileysMock()) return !!rt.sock;
  return rt.state === 'open' && !!rt.sock;
}

function scheduleReconnect() {
  if (!rt.wantConnected || rt.reconnectTimer) return;
  const delay = rt.reconnectDelayMs;
  rt.reconnectDelayMs = Math.min(60000, rt.reconnectDelayMs * 2);
  rt.reconnectTimer = setTimeout(() => {
    rt.reconnectTimer = null;
    void startBaileys().catch((e) => console.error('[baileys] reconnect gagal', e?.message || e));
  }, delay);
  rt.reconnectTimer.unref?.();
}

export async function startBaileys(): Promise<void> {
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
  rt.starting = (async () => {
    rt.state = 'connecting';
    rt.message = 'Menghubungkan ke WhatsApp…';
    const baileys = await import('@whiskeysockets/baileys');
    const makeWASocket = baileys.default;
    const { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, Browsers } = baileys as any;
    const authDir = baileysAuthDir();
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
    rt.sock = sock;
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', (update: any) => {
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
        console.log('[baileys] terhubung');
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
          scheduleReconnect();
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
  rt.wantConnected = false;
  if (rt.reconnectTimer) { clearTimeout(rt.reconnectTimer); rt.reconnectTimer = null; }
  const sock = rt.sock;
  rt.sock = null;
  rt.qr = '';
  rt.qrImage = '';
  rt.state = 'disconnected';
  rt.message = 'Belum terhubung';
  if (!sock || sock.mock) { rt.phone = ''; return; }
  try {
    if (logout) await sock.logout();
    else sock.end(undefined);
  } catch { /* socket sudah mati */ }
  if (logout) {
    rt.phone = '';
    fs.rmSync(baileysAuthDir(), { recursive: true, force: true });
  }
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${label} timeout ${Math.round(ms / 1000)} detik`)), ms)),
  ]);
}

export async function sendBaileysText(phone: string, message: string): Promise<{ ok: boolean; message: string }> {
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
