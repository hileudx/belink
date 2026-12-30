import { createFileRoute } from '@tanstack/react-router'
import { fail, ok } from '@/lib/server/auth';
import {
  PanelError, importTenantDatabaseFromPanel, requirePanel, verifyPanelPassword,
} from '@/lib/server/panel';

// Impor database ke satu tenant dari panel: ganti database tenant itu
// dengan file .sqlite unggahan. Pengaman sama seperti menu Impor DB
// tenant: ketik IMPOR, password akun panel (bukan password tenant),
// validasi format/skema/integritas, backup otomatis DB lama tenant itu
// di backups/, rollback bila gagal, refresh cron tenant itu, dan
// peringatan bila password router tidak terdekripsi kunci tenant itu.
// Database tenant lain tidak tersentuh; sesi panel tetap hidup,
// pengguna tenant itu mungkin harus login ulang.
async function POST(req: Request, slug: string) {
  const user = requirePanel(req);
  if (user instanceof Response) return user;
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail('Unggahan tidak valid.', 400);
  }
  if (String(form.get('confirm') || '') !== 'IMPOR') {
    return fail('Ketik IMPOR untuk mengonfirmasi penggantian database tenant ini.', 400);
  }
  const file = form.get('file');
  if (!(file instanceof File)) return fail('Pilih file .sqlite dulu.', 400);
  try {
    await verifyPanelPassword(req, user.username, String(form.get('password') || ''));
    const info = await importTenantDatabaseFromPanel(slug, user.username, file);
    return ok(
      `Database tenant ${slug} berhasil diimpor (${info.customers} pelanggan, ${info.users} pengguna). Database lama dibackup sebagai backups/${info.backupName} di folder tenant itu. Pengguna tenant itu mungkin harus login ulang.${info.routerWarning}`,
      { backup: info.backupName, tenant: info.tenant },
    );
  } catch (e) {
    if (e instanceof PanelError) return fail(e.message, e.status);
    console.error('[panel] impor database tenant error', e);
    return fail('Impor database tenant gagal.', 500);
  }
}

export const Route = createFileRoute('/api/panel/tenants/$slug/database/import')({
  server: {
    handlers: {
      POST: ({ request, params }) => POST(request, params.slug),
    },
  },
})
