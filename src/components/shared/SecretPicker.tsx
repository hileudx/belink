import * as React from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';

// Daftar secret PPPoE dari MikroTik bisa ratusan baris (satu router = ratusan
// pelanggan). Daftar ini dirender virtual: hanya baris yang terlihat yang
// dibuat di DOM, jadi dropdown tetap ringan walau secret-nya ribuan.
// Tabel utama GoBill tidak memakai Virtual karena sudah berpaginasi 25/halaman.
export default function SecretPicker({ secrets, filter, onPick }: { secrets: any[]; filter: string; onPick: (name: string) => void }) {
  const parentRef = React.useRef<HTMLDivElement | null>(null);
  const q = filter.trim().toLowerCase();
  const rows = React.useMemo(
    () => (q ? secrets.filter((s: any) => String(s.name || '').toLowerCase().includes(q)) : secrets),
    [secrets, q],
  );
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => 36,
    overscan: 8,
  });
  if (rows.length === 0) {
    return <p className="px-3 py-2 text-xs text-muted-foreground">Tidak ada secret yang cocok.</p>;
  }
  return (
    <div ref={parentRef} className="max-h-56 overflow-y-auto" role="listbox" aria-label="Secret PPPoE dari MikroTik">
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((item) => {
          const s = rows[item.index];
          return (
            <button
              key={s.name}
              type="button"
              role="option"
              aria-selected={false}
              onMouseDown={(e) => { e.preventDefault(); onPick(s.name); }}
              className="absolute left-0 top-0 flex w-full items-center justify-between gap-2 px-3 text-left text-sm hover:bg-muted"
              style={{ height: item.size, transform: `translateY(${item.start}px)` }}
            >
              <span className="truncate font-mono text-xs">{s.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{s.profile}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
