import * as React from 'react';
import { createPortal } from 'react-dom';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

// Tombol "+ Tambah ..." di header halaman + dialog berisi form tambah yang
// sama seperti form terbuka lama. Children adalah fungsi ({ close }) agar
// form bisa menutup dialog setelah submit sukses (daftar disegarkan form
// lewat refreshPage seperti sebelumnya). Dialog bisa digeser isinya
// (max-h + overflow) untuk form panjang seperti Pengguna.
export default function AddDialog({ buttonLabel, title, contentClassName, children }: any) {
  const [open, setOpen] = React.useState(false);
  const close = React.useCallback(() => setOpen(false), []);
  return (
    <>
      {/* Desktop: tombol di header. HP: FAB bulat di atas menu bawah,
          di-portal ke body agar tidak terjebak transform animasi halaman. */}
      <Button type="button" onClick={() => setOpen(true)} className="hidden md:inline-flex">
        <Plus className="h-4 w-4" />
        {buttonLabel}
      </Button>
      {typeof document !== 'undefined' ? createPortal(
        <Button type="button" aria-label={buttonLabel} title={buttonLabel} onClick={() => setOpen(true)} className="fixed right-4 bottom-[calc(6rem+env(safe-area-inset-bottom))] z-40 size-14 rounded-full shadow-lg shadow-sky-500/30 md:hidden">
          <Plus className="size-6" />
        </Button>, document.body) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className={'max-h-[90dvh] overflow-y-auto sm:max-w-2xl ' + (contentClassName || '')}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="sr-only">{title}</DialogDescription>
          </DialogHeader>
          {open ? (typeof children === 'function' ? children({ close }) : children) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
