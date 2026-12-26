import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';

// Header kolom TanStack Table yang bisa diklik untuk sorting server-side:
// tautan mengubah ?sort=&dir= di URL (halaman direset), panah menunjukkan
// arah aktif. Label Bahasa Indonesia dari pemanggil.
export default function SortableHeader({ label, href, dir }: { label: string; href: string; dir?: 'asc' | 'desc' | null }) {
  const Icon = dir === 'asc' ? ArrowUp : dir === 'desc' ? ArrowDown : ArrowUpDown;
  return (
    <a
      href={href}
      className="inline-flex items-center gap-1 font-medium hover:text-foreground"
      aria-label={`Urutkan menurut ${label}${dir === 'asc' ? ' (menaik, klik untuk menurun)' : dir === 'desc' ? ' (menurun, klik untuk menaik)' : ''}`}
      title={`Urutkan menurut ${label}`}
    >
      {label}
      <Icon className={'h-3.5 w-3.5 ' + (dir ? 'text-foreground' : 'text-muted-foreground/60')} />
    </a>
  );
}
