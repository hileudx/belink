import { apiFetch } from '@/lib/client/api';
import * as React from 'react';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from '@/components/ui/alert-dialog';
import { refreshPage } from '@/lib/refresh';

export default function CustomerDeleteButton({ row }: any) {
  const [open, setOpen] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  async function del() {
    setBusy(true);
    try {
      const res = await apiFetch(`/api/customers/${row.id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) { toast.error(data.message || 'Gagal menghapus'); return; }
      toast.success(data.message || 'Pelanggan dihapus.');
      refreshPage();
    } catch {
      toast.error('Gagal menghubungi server');
    } finally {
      setBusy(false);
      setOpen(false);
    }
  }
  return (
    <div className="flex items-center">
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogTrigger asChild><Button type="button" variant="outline" size="sm" className="shrink-0 border-destructive/40 px-0 text-destructive hover:bg-destructive/10 hover:text-destructive max-md:w-11 md:px-4" aria-label="Hapus pelanggan" title="Hapus pelanggan" disabled={busy}><Trash2 className="h-4 w-4 shrink-0" /><span className="hidden md:inline">Hapus</span></Button></AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Hapus pelanggan?</AlertDialogTitle><AlertDialogDescription>Pelanggan {row.nama_pelanggan} akan dihapus permanen beserta tagihannya.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Batal</AlertDialogCancel><AlertDialogAction variant="destructive" onClick={del} disabled={busy}>Hapus</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
