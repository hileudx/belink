import { QueryClient, useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { apiFetch } from '@/lib/client/api';

// TanStack Query Belink: satu QueryClient untuk seluruh aplikasi (di
// Providers/root, di atas layout, sehingga cache selamat dari remount
// refreshPage dan pindah halaman terasa instan).
// staleTime 30 detik: data dianggap segar sebentar; mutasi menginvalidasi
// lewat refreshPage()/useApiMutation sehingga halaman aktif fetch ulang.
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 5 * 60_000,
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// GET JSON pola Belink: { success, message, ... }. 401 sudah diarahkan ke
// /login oleh apiFetch; 403 diteruskan sebagai error agar pemanggil bisa
// redirect ke /dashboard seperti perilaku lama.
export async function apiGet<T = any>(url: string): Promise<T> {
  let r: Response;
  try {
    r = await apiFetch(url, { credentials: 'same-origin' });
  } catch {
    throw new ApiError('Tidak dapat menghubungi server.', 0);
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.success === false) {
    throw new ApiError(j?.message || 'Gagal memuat data.', r.status);
  }
  return j as T;
}

export async function apiSend<T = any>(url: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await apiFetch(url, init);
  } catch {
    throw new ApiError('Gagal menghubungi server.', 0);
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.success === false) {
    throw new ApiError(j?.message || 'Gagal', r.status);
  }
  return j as T;
}

export function useApiQuery<T = any>(key: QueryKey, url: string, enabled = true, options?: { refetchInterval?: number | false; staleTime?: number }) {
  return useQuery<T, ApiError>({
    queryKey: key,
    queryFn: () => apiGet<T>(url),
    enabled,
    refetchInterval: options?.refetchInterval,
    // Polling status (mis. QR WA) berhenti di background agar tab tersembunyi
    // tidak memanggil gateway terus-menerus.
    refetchIntervalInBackground: false,
    staleTime: options?.staleTime,
  });
}

// Sesi + capability pengguna aktif; dipakai banyak halaman (dulu tiap
// halaman fetch /api/me sendiri-sendiri, sekarang satu cache).
export function useMe() {
  return useApiQuery(['me'], '/api/me');
}

// Mutasi API: sukses -> invalidasi query terkait (default: semua query
// aktif) supaya data halaman segar tanpa reload.
export function useApiMutation<TVars, TData = any>(
  fn: (vars: TVars) => Promise<TData>,
  invalidateKeys?: QueryKey[],
) {
  const qc = useQueryClient();
  return useMutation<TData, ApiError, TVars>({
    mutationFn: fn,
    onSuccess: () => {
      if (invalidateKeys?.length) {
        for (const k of invalidateKeys) qc.invalidateQueries({ queryKey: k });
      } else {
        qc.invalidateQueries();
      }
    },
  });
}
