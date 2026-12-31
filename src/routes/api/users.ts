import { createFileRoute } from '@tanstack/react-router'
import bcrypt from 'bcryptjs';
import { queryExec, queryOne } from '@/lib/server/db';
import { fail, ok, requireCap, validRoles, parsePermissions, permissionDefs } from '@/lib/server/auth';
import { verifyOwnPassword } from '@/lib/server/password-guard';

const MIN_PASSWORD = 6;

function canManageRole(actor: any, targetRole: string) {
  if (actor?.role === 'super_admin') return true;
  return targetRole !== 'super_admin';
}
async function superAdminCount() {
  const r = await queryOne("SELECT COUNT(*) as c FROM users WHERE role='super_admin'");
  return Number(r?.c || 0);
}
function normalizePermsInput(body: any, role: string) {
  // Accept permissions as array of keys, or string, or missing -> default
  const v = body?.permissions;
  if (v === undefined || v === null || v === '') return JSON.stringify(Object.keys(parsePermissions(role, '')));
  if (Array.isArray(v)) {
    const allowed = new Set(permissionDefs().map(p => p.key));
    const filtered = v.filter((k: any) => typeof k === 'string' && allowed.has(k));
    return JSON.stringify(filtered);
  }
  if (typeof v === 'string') {
    // Jangan simpan string mentah: parse ulang agar hanya capability dikenal
    // yang tersimpan (string tak dikenal jatuh ke default role di parsePermissions).
    return JSON.stringify(Object.keys(parsePermissions(role, v)));
  }
  return JSON.stringify([]);
}

// Capability efektif dari role + permissions tersimpan/terkirim.
function effectiveCaps(role: string, permsJSON: string): Set<string> {
  return new Set(Object.keys(parsePermissions(role, permsJSON)));
}

// Pemegang users.manage (non-super_admin) tidak boleh memberikan capability
// yang tidak ia miliki sendiri, dan tidak boleh menyentuh akun yang
// capability-nya melebihi miliknya sama sekali (audit 2026-12-31):
// sebelumnya capability lama target dikecualikan dari cek, sehingga reset
// password akun ber-capability database.import lalu login sebagai akun
// itu = ambil alih tenant.
function capsExceedActor(actor: any, granted: Set<string>): string[] {
  if (actor?.role === 'super_admin') return [];
  const own = actor?.permissions || {};
  return [...granted].filter(k => !own[k]);
}

async function verifyActorPassword(actor: any, supplied: any): Promise<Response | null> {
  const v = await verifyOwnPassword(Number(actor.id), String(supplied || ''), 'users-manage');
  if (v.waitSec > 0) return fail(`Terlalu banyak percobaan password salah. Coba lagi dalam ${v.waitSec} detik.`, 429);
  if (v.missing) return fail('Gagal memverifikasi password Anda.', 500);
  if (!v.ok) return fail('Password Anda saat ini tidak sesuai. Perubahan role/permission dan reset password wajib konfirmasi password Anda.', 400);
  return null;
}

async function POST(req: Request) {
  const me = await requireCap(req, 'users.manage');
  if (me instanceof Response) return me;
  const b = await req.json().catch(() => ({} as any));
  const id = Number(b.id || 0);
  const username = String(b.username || '').trim();
  const name = String(b.name || '').trim();
  let role = String(b.role || '').trim();
  const password = String(b.password || '');
  const permsJSON = normalizePermsInput(b, role || 'admin');

  try {
    if (id) {
      if (id === (me as any).id) return fail('Tidak dapat mengubah akun sendiri lewat menu Pengguna. Gunakan halaman Profil untuk mengganti password Anda.', 403);
      const old = await queryOne('SELECT username, role, permissions FROM users WHERE id=?', [id]);
      if (!old) return fail('User tidak ditemukan.', 404);
      const oldRole = String(old.role || '');
      if (!name || !username) return fail('Nama dan username wajib diisi.', 400);
      if (username.length < 3) return fail('Username minimal 3 karakter.', 400);
      if (!role) role = oldRole;
      if (!validRoles().has(role)) return fail('Role tidak valid.', 400);
      if (!canManageRole(me, oldRole) || !canManageRole(me, role)) return fail('Hanya Super Admin yang dapat mengelola akun Super Admin.', 403);
      if (oldRole === 'super_admin' && role !== 'super_admin') {
        if (await superAdminCount() <= 1) return fail('Super Admin terakhir tidak dapat diturunkan.', 400);
      }
      if (password && password.length < MIN_PASSWORD) return fail(`Password minimal ${MIN_PASSWORD} karakter.`, 400);

      const oldCaps = effectiveCaps(oldRole, String(old.permissions || ''));
      const targetExceeding = capsExceedActor(me, oldCaps);
      if (targetExceeding.length) {
        return fail(`Akun ini memiliki capability yang tidak Anda miliki (${targetExceeding.join(', ')}); hanya pemegang capability itu atau Super Admin yang dapat mengubah/mereset passwordnya.`, 403);
      }
      const newCaps = effectiveCaps(role, permsJSON);
      const capsChanged = oldCaps.size !== newCaps.size || [...newCaps].some(k => !oldCaps.has(k));
      const sensitive = !!password || role !== oldRole || capsChanged;
      if (sensitive) {
        const denied = await verifyActorPassword(me, b.current_password);
        if (denied) return denied;
      }
      const exceeding = capsExceedActor(me, newCaps);
      if (exceeding.length) return fail(`Anda tidak dapat memberikan capability yang tidak Anda miliki: ${exceeding.join(', ')}.`, 403);

      const exist = await queryOne('SELECT id FROM users WHERE username=? AND id<>?', [username, id]);
      if (exist) return fail('Username sudah digunakan.', 400);
      if (password) {
        const hash = await bcrypt.hash(password, 10);
        // session_version naik: sesi lama target langsung dicabut.
        await queryExec("UPDATE users SET username=?,name=?,role=?,password=?,permissions=?,session_version=COALESCE(session_version,0)+1 WHERE id=?", [username, name, role, hash, permsJSON, id]);
      } else {
        await queryExec("UPDATE users SET username=?,name=?,role=?,permissions=? WHERE id=?", [username, name, role, permsJSON, id]);
      }
      return ok(`User ${username} berhasil diubah.`);
    }

    if (!name || !username || !password) return fail('Nama, username, dan password wajib diisi.', 400);
    if (username.length < 3) return fail('Username minimal 3 karakter.', 400);
    if (password.length < MIN_PASSWORD) return fail(`Password minimal ${MIN_PASSWORD} karakter.`, 400);
    if (!role || !validRoles().has(role)) return fail('Role tidak valid.', 400);
    if (!canManageRole(me, role)) return fail('Hanya Super Admin yang dapat membuat akun Super Admin.', 403);
    // Membuat akun = memberikan capability baru: wajib konfirmasi password aktor.
    const denied = await verifyActorPassword(me, b.current_password);
    if (denied) return denied;
    const exceeding = capsExceedActor(me, effectiveCaps(role, permsJSON));
    if (exceeding.length) return fail(`Anda tidak dapat memberikan capability yang tidak Anda miliki: ${exceeding.join(', ')}.`, 403);
    const exist = await queryOne('SELECT id FROM users WHERE username=?', [username]);
    if (exist) return fail('Username sudah digunakan.', 400);
    const hash = await bcrypt.hash(password, 10);
    await queryExec('INSERT INTO users (username,password,name,role,permissions) VALUES (?,?,?,?,?)', [username, hash, name, role, permsJSON]);
    return ok(`User ${username} berhasil ditambahkan.`);
  } catch (e) {
    console.error('users POST', e);
    return fail('Gagal menyimpan user.', 500);
  }
}

// Server route TanStack Start: URL, method, status, dan badan respons
// sama persis dengan route Next.js asalnya.
export const Route = createFileRoute('/api/users')({
  server: {
    handlers: {
      POST: ({ request }) => POST(request),
    },
  },
})
