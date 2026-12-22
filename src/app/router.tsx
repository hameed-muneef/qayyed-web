/**
 * Hash routing, because the app ships inside a WebView and as a static bundle: a path segment would 404 on
 * a static host, a hash never does.
 *
 * Paths are a closed set (RoutePath). An unknown hash falls back to the home route instead of rendering a
 * blank screen, which is the one thing a hand-edited URL must not do.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type AnchorHTMLAttributes,
  type ReactNode,
} from 'react';
import { ROUTES, type RoutePath } from './routes';

const KNOWN: readonly string[] = ROUTES.map((route) => route.path);

/** The route a raw hash points at. Pure, so the fallback rule is testable without a browser. */
export function normalizePath(raw: string): RoutePath {
  let path = raw.trim();
  if (path.startsWith('#')) path = path.slice(1);
  if (path === '' || path === '/') return '/';
  if (!path.startsWith('/')) path = '/' + path;
  while (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1);
  return (KNOWN.includes(path) ? path : '/') as RoutePath;
}

interface RouterValue {
  readonly path: RoutePath;
  navigate(to: RoutePath, options?: { readonly replace?: boolean }): void;
}

const RouterContext = createContext<RouterValue | null>(null);

export function RouterProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState<RoutePath>(() =>
    normalizePath(typeof location === 'undefined' ? '/' : location.hash),
  );

  useEffect(() => {
    const onHashChange = (): void => setPath(normalizePath(location.hash));
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((to: RoutePath, options?: { readonly replace?: boolean }) => {
    const target = '#' + to;
    if (options?.replace) {
      history.replaceState(null, '', target);
      setPath(normalizePath(target));
      return;
    }
    if (location.hash === target) return;
    location.hash = target;
  }, []);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [path]);

  const value = useMemo<RouterValue>(() => ({ path, navigate }), [path, navigate]);
  return <RouterContext.Provider value={value}>{children}</RouterContext.Provider>;
}

export function useRouter(): RouterValue {
  const value = useContext(RouterContext);
  if (value === null) throw new Error('useRouter must be used inside RouterProvider');
  return value;
}

export function Link({
  to,
  children,
  ...rest
}: { readonly to: RoutePath; readonly children: ReactNode } & Omit<
  AnchorHTMLAttributes<HTMLAnchorElement>,
  'href'
>) {
  return (
    <a href={'#' + to} {...rest}>
      {children}
    </a>
  );
}
