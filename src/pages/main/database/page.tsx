import * as React from 'react';
import { toast } from 'sonner';
import { Download, Loader2, TriangleAlert, Upload } from 'lucide-react';
import { useApiQuery } from '@/lib/client/query';
import { apiFetch } from '@/lib/client/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';

function fmtSize(bytes: number | null | undefined) {
  if (bytes == null) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export default function Page() {
  const { data: d, error: qErr } = useApiQuery(['database'], '/api/database/data');
  const err = qErr && qErr.status !== 403 ? qErr.message : '';
  React.useEffect(() => { if (qErr?.status === 403) window.location.replace('/dashboard'); }, [qErr]);

  const [exporting, setExporting] = React.useState(false);
  const [file, setFile] = React.useState<File | null>(null);
  const [confirm, setConfirm] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [importing, setImporting] = React.useState(false);

  async function doExport() {
    setExporting(true);
    try {
      const r = await apiFetch('/api/database/export');
      if (!r.ok) {
        const j = await r.json().catch(() => ({}));
        toast.error(j.message || 'Ekspor database gagal.');
        return;
      }
      const blob = await r.blob();
      const name = /filename="([^"]+)"/.exec(r.headers.get('content-disposition') || '')?.[1] || 'belink.sqlite';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
      toast.success('Database berhasil diekspor. Simpan file ini di tempat aman.');
    } catch {
      toast.error('Ekspor database gagal.');
    } finally {
      setExporting(false);
    }
  }

  async function doImport() {
    if (!file) return;
    setImporting(true);
    try {
      const form = new FormData();
      form.set('file', file);
      form.set('confirm', confirm.trim());
      form.set('password', password);
      const r = await apiFetch('/api/database/import', { method: 'POST', body: form });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.success === false) {
        toast.error(j.message || 'Impor database gagal.');
        return;
      }
      toast.success(j.message || 'Database berhasil diimpor.');
      setDialogOpen(false);
      setFile(null);
      setConfirm('');
      setPassword('');
      window.setTimeout(() => window.location.replace('/login'), 1500);
    } catch {
      toast.error('Impor database gagal.');
    } finally {
      setImporting(false);
    }
  }

  const sqlite = d?.mode === 'sqlite';
  const canSubmitImport = !!file && confirm.trim() === 'IMPOR' && password.length > 0 && !importing;

  return (
    <div className="stagger space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pengaturan</p>
        <h1 className="text-[28px] leading-tight font-bold tracking-tight sm:text-2xl sm:font-semibold sm:tracking-normal">Impor / Ekspor DB</h1>
        <p className="text-sm text-muted-foreground">
          Backup dan pulihkan database Belink{d ? ` — mode ${sqlite ? `SQLite lokal (${fmtSize(d.sizeBytes)})` : d.mode}` : ''}.
        </p>
      </div>
      {err ? <p className="text-sm text-destructive">{err}</p> : !d ? <p className="text-sm text-muted-foreground">Memuat…</p> : (
        <div className="grid gap-6 lg:grid-cols-2">
          {d.canExport && (
            <Card>
              <CardHeader>
                <CardTitle>Ekspor DB</CardTitle>
                <CardDescription>Unduh salinan database SQLite yang konsisten sebagai satu file .sqlite, untuk backup atau pindah server.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Alert>
                  <TriangleAlert />
                  <AlertTitle>File backup bersifat rahasia</AlertTitle>
                  <AlertDescription>Isinya seluruh data Belink termasuk hash password pengguna dan password router terenkripsi. Simpan di tempat aman, jangan kirim ke sembarang orang. Secret .env tidak ikut terunduh.</AlertDescription>
                </Alert>
                <Button onClick={doExport} disabled={!sqlite || exporting} className="min-h-11 w-full sm:w-auto">
                  {exporting ? <Loader2 className="animate-spin" /> : <Download />} Ekspor DB (.sqlite)
                </Button>
                {!sqlite && <p className="text-sm text-muted-foreground">Mode {d.mode}: ekspor file tidak tersedia, backup lewat penyedia database.</p>}
              </CardContent>
            </Card>
          )}
          {d.canImport && (
            <Card>
              <CardHeader>
                <CardTitle>Impor DB</CardTitle>
                <CardDescription>Ganti database saat ini dengan file .sqlite hasil ekspor Belink. Database lama dibackup otomatis di folder backups/ sebelum diganti.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <Alert variant="destructive">
                  <TriangleAlert />
                  <AlertTitle>Seluruh data akan diganti</AlertTitle>
                  <AlertDescription>Pelanggan, tagihan, pengguna, dan pengaturan menjadi isi file impor. File divalidasi dulu; bila gagal dibuka, database lama dipulihkan otomatis. Setelah impor Anda mungkin harus login ulang.</AlertDescription>
                </Alert>
                <div className="space-y-2">
                  <Label htmlFor="db-file">File database (.sqlite, maks {Math.round((d.importMaxBytes || 0) / 1024 / 1024)} MB)</Label>
                  <Input id="db-file" type="file" accept=".sqlite,.db" className="min-h-11"
                    onChange={(e) => setFile(e.target.files?.[0] || null)} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="db-confirm">Ketik IMPOR untuk konfirmasi</Label>
                  <Input id="db-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="IMPOR" className="min-h-11" autoComplete="off" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="db-password">Password akun Anda</Label>
                  <Input id="db-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="min-h-11" autoComplete="current-password" />
                </div>
                <Button variant="destructive" disabled={!sqlite || !canSubmitImport} onClick={() => setDialogOpen(true)} className="min-h-11 w-full sm:w-auto">
                  <Upload /> Impor DB
                </Button>
                {!sqlite && <p className="text-sm text-muted-foreground">Mode {d.mode}: impor file tidak tersedia, pulihkan lewat penyedia database.</p>}
              </CardContent>
            </Card>
          )}
        </div>
      )}
      <AlertDialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ganti database sekarang?</AlertDialogTitle>
            <AlertDialogDescription>
              Database saat ini diganti dengan {file?.name || 'file impor'} ({fmtSize(file?.size)}). Database lama dibackup otomatis ke folder backups/ dan dipulihkan bila impor gagal. Semua pengguna mungkin harus login ulang.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={importing}>Batal</AlertDialogCancel>
            <AlertDialogAction disabled={importing} onClick={(e) => { e.preventDefault(); void doImport(); }}>
              {importing ? <Loader2 className="animate-spin" /> : null} Ya, ganti database
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
