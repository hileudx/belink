// Search params type-safe TanStack Router untuk halaman berfilter.
// validateSearch menormalkan nilai URL lama (semua string) tanpa membuang
// parameter tak dikenal, sehingga link lama tetap kompatibel.
type SearchInput = Record<string, unknown>;

// Semua search param Belink adalah string (q, status, tab, page, id, …).
// Serialisasi bawaan TanStack Router menebak tipe JSON: string "202"
// ditulis ke URL sebagai q=%22202%22 supaya terbaca kembali sebagai string,
// sedangkan halaman membaca URL mentah lewat URLSearchParams sehingga
// kotak pencarian ikut menampilkan kutip/backslash ("\"202\"6").
// Karena itu parse/stringify di sini polos ala URLSearchParams: nilai
// tidak pernah ditebak jadi angka/boolean/JSON.
const NILAI_LAMA_RUSAK = /^"(-?\d+(?:\.\d+)?|true|false|null)"(\d*)$/;

export function parseSearchParams(searchStr: string): Record<string, string> {
  const hasil: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(searchStr)) {
    // Sembuhkan URL lama yang sudah terlanjur berkutip dari serialisasi
    // JSON (q="202", bahkan q="202"6 bila ketikan dilanjutkan), supaya
    // tab yang sedang terbuka ikut bersih setelah refresh.
    const rusak = NILAI_LAMA_RUSAK.exec(v);
    hasil[k] = rusak ? rusak[1] + rusak[2] : v;
  }
  return hasil;
}

export function stringifySearchParams(search: Record<string, unknown>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(search)) {
    if (v === undefined || v === null) continue;
    if (Array.isArray(v)) {
      for (const item of v) if (item !== undefined && item !== null) qs.append(k, String(item));
    } else if (typeof v === 'object') {
      qs.set(k, JSON.stringify(v));
    } else {
      qs.set(k, String(v));
    }
  }
  const s = qs.toString();
  return s ? `?${s}` : '';
}

const teks = (v: unknown) =>
  typeof v === 'string' && v ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : undefined;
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
