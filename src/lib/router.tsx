// Abstraksi router Belink di atas TanStack Router (migrasi tahap 1).
// API sama seperti versi Next (useRouter/useSearchParams/useLocation/Link/
// Navigate) supaya pemakai di pages/components tidak disentuh. Href string
// bebas ("/customers?status=aktif") dipecah jadi to + search object.
import {
  Link as TanStackLink,
  useLocation as useTanStackLocation,
  useNavigate,
  useRouter as useTanStackRouter,
} from '@tanstack/react-router';
import * as React from 'react';

function splitHref(href: string): { to: string; search: Record<string, string> } {
  const [path, qs = ''] = href.split('?');
  const search: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(qs)) search[k] = v;
  return { to: path || '/', search };
}

export function useRouter() {
  const navigate = useNavigate();
  const router = useTanStackRouter();
  return React.useMemo(
    () => ({
      push: (p: string) => { void navigate({ ...splitHref(p), } as never); },
      replace: (p: string) => { void navigate({ ...splitHref(p), replace: true } as never); },
      back: () => router.history.back(),
      // Padanan router.refresh() Next: muat ulang data route saat ini.
      refresh: () => { void router.invalidate(); },
      prefetch: (p: string) => { void router.preloadRoute(splitHref(p) as never); },
    }),
    [navigate, router],
  );
}

export function useSearchParams() {
  const location = useTanStackLocation();
  const navigate = useNavigate();
  const params = React.useMemo(
    () => new URLSearchParams(location.searchStr || ''),
    [location.searchStr],
  );
  const pathname = location.pathname;
  const setSearchParams = React.useCallback(
    (next: unknown) => {
      const current =
        typeof next === 'function'
          ? (next as (p: URLSearchParams) => unknown)(new URLSearchParams(params.toString()))
          : next;
      const qs =
        current instanceof URLSearchParams
          ? current.toString()
          : new URLSearchParams((current as Record<string, string>) || {}).toString();
      void navigate({ ...splitHref(pathname + (qs ? `?${qs}` : '')), replace: true } as never);
    },
    [params, pathname, navigate],
  );
  return [params, setSearchParams] as unknown as [
    URLSearchParams,
    (next: unknown) => void,
  ];
}

export function useLocation() {
  const location = useTanStackLocation();
  return { pathname: location.pathname, search: location.searchStr || '' };
}

type LinkProps = Omit<React.ComponentProps<'a'>, 'href'> & {
  to?: string;
  href?: string;
  children?: React.ReactNode;
};

export function Link({ to, href, ...props }: LinkProps) {
  const target = to ?? href ?? '#';
  if (/^(https?:)?\/\//.test(target) || target.startsWith('#')) {
    return <a href={target} {...props} />;
  }
  const { to: path, search } = splitHref(target);
  return <TanStackLink to={path as never} search={search as never} {...props} />;
}

export function Navigate({ to, replace }: { to: string; replace?: boolean }) {
  const navigate = useNavigate();
  React.useEffect(() => {
    void navigate({ ...splitHref(to), replace: !!replace } as never);
  }, [navigate, to, replace]);
  return null;
}
