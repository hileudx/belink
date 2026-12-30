// Search params type-safe TanStack Router untuk halaman berfilter.
// validateSearch menormalkan nilai URL lama (semua string) tanpa membuang
// parameter tak dikenal, sehingga link lama tetap kompatibel.
type SearchInput = Record<string, unknown>;

const teks = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
const pilihan = <T extends string>(v: unknown, allowed: readonly T[]) =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
const halaman = (v: unknown) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 1 ? n : undefined;
};
const arah = (v: unknown) => (v === 'desc' ? 'desc' as const : v === 'asc' ? 'asc' as const : undefined);

export type CustomersSearch = SearchInput & {
  status?: string; koneksi?: string; q?: string; sort?: string;
  dir?: 'asc' | 'desc'; page?: number;
};
export function validateCustomersSearch(search: SearchInput): CustomersSearch {
  return { ...search, status: teks(search.status), koneksi: teks(search.koneksi), q: teks(search.q),
    sort: teks(search.sort), dir: arah(search.dir), page: halaman(search.page) };
}

export type InvoicesSearch = SearchInput & {
  filter?: string; q?: string; periode?: string; sort?: string;
  dir?: 'asc' | 'desc'; page?: number;
};
export function validateInvoicesSearch(search: SearchInput): InvoicesSearch {
  const periode = typeof search.periode === 'string' && /^\d{4}-\d{2}$/.test(search.periode) ? search.periode : undefined;
  return { ...search, filter: teks(search.filter), q: teks(search.q), periode,
    sort: teks(search.sort), dir: arah(search.dir), page: halaman(search.page) };
}

export type WaSearch = SearchInput & {
  tab?: 'pengaturan' | 'sambungkan' | 'template' | 'log';
  q?: string; status?: string; tipe?: string; page?: number;
};
export function validateWaSearch(search: SearchInput): WaSearch {
  return { ...search, tab: pilihan(search.tab, ['pengaturan', 'sambungkan', 'template', 'log'] as const),
    q: teks(search.q), status: teks(search.status), tipe: teks(search.tipe), page: halaman(search.page) };
}

export type UnmanagedSearch = SearchInput & { page?: number };
export function validateUnmanagedSearch(search: SearchInput): UnmanagedSearch {
  return { ...search, page: halaman(search.page) };
}

export type HotspotSearch = SearchInput & {
  tab?: 'voucher' | 'buat' | 'batch';
  q?: string; status?: 'aktif' | 'nonaktif'; router_id?: string; page?: number;
};
export function validateHotspotSearch(search: SearchInput): HotspotSearch {
  return { ...search, tab: pilihan(search.tab, ['voucher', 'buat', 'batch'] as const),
    q: teks(search.q), status: pilihan(search.status, ['aktif', 'nonaktif'] as const),
    router_id: teks(search.router_id), page: halaman(search.page) };
}
