import bcrypt from 'bcryptjs';
import { queryOne } from './db.ts';
import { currentTenant, tenantModeEnabled } from './tenant.ts';
import { reserveAttempts } from './rate-limit.ts';

// Verifikasi password aktor sendiri untuk operasi berbahaya (kelola
// pengguna, impor DB, ganti password) dengan rate-limit reservasi
// sinkron: maks 5 percobaan gagal/dalam proses per 15 menit per
// (tenant, pengguna, tujuan). Sebelumnya verifikasi ini tanpa batas,
// jadi cookie sesi yang bocor bisa menebak password aktor tanpa
// henti, termasuk paralel (audit 2026-12-31).
export async function verifyOwnPassword(
  actorId: number, supplied: string, purpose: string,
): Promise<{ ok: boolean; waitSec: number; missing: boolean }> {
  const scope = tenantModeEnabled() ? (currentTenant()?.slug || 'tanpa-tenant') : 'legacy';
  const reservation = reserveAttempts([{
    key: `aktor|${scope}|${actorId}|${purpose}`,
    rule: { windowMs: 15 * 60 * 1000, maxFailures: 5 },
  }]);
  if (reservation.waitSec > 0) return { ok: false, waitSec: reservation.waitSec, missing: false };
  const row = await queryOne('SELECT password FROM users WHERE id=?', [actorId]);
  if (!row) { reservation.commit(false); return { ok: false, waitSec: 0, missing: true }; }
  const match = await bcrypt.compare(String(supplied || ''), String(row.password || ''));
  reservation.commit(match, true);
  return { ok: match, waitSec: 0, missing: false };
}

