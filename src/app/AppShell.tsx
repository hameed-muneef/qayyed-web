import { Suspense, useEffect, useRef, useState } from 'react';
import { ChevronRight, Home, PieChart, Settings, Users, Wallet } from 'lucide-react';
import { t, type StringKey } from '../i18n';
import { useMode } from '../i18n/mode';
import { NAV_ROUTES, routeFor, type NavIcon } from './routes';
import { Link, useRouter } from './router';
import './shell.css';

const ICONS: Record<NavIcon, typeof Home> = {
  home: Home,
  cashbook: Wallet,
  budgets: PieChart,
  debts: Users,
  settings: Settings,
};

/**
 * The width one label needs on a single line, measured on a copy so the real label keeps its layout.
 * A copy is used because the visible label may already be wrapped or hidden.
 */
function naturalWidth(label: HTMLElement): number {
  const clone = label.cloneNode(true) as HTMLElement;
  clone.style.cssText =
    'position:absolute;visibility:hidden;white-space:nowrap;width:auto;max-width:none;display:inline-block;overflow:visible;-webkit-line-clamp:unset';
  label.parentElement?.appendChild(clone);
  const width = clone.getBoundingClientRect().width;
  clone.remove();
  return width;
}

/** The shape of a screen while its code is still on the way: the same blocks, greyed, so nothing jumps. */
function ScreenSkeleton() {
  const mode = useMode();
  return (
    <div className="qy-stack" aria-busy="true" data-testid="screen-loading">
      <div className="qy-card qy-stack">
        <div className="qy-skeleton qy-skeleton--title" />
        <div className="qy-skeleton qy-skeleton--line" />
        <div className="qy-skeleton qy-skeleton--line qy-skeleton--line-short" />
      </div>
      <div className="qy-skeleton qy-skeleton--card" />
      <div className="qy-skeleton qy-skeleton--card" />
      <span className="qy-visually-hidden">{t('common.loading', mode)}</span>
    </div>
  );
}

export function AppShell() {
  const { path, navigate } = useRouter();
  // The book this shell is drawing. Every label below is resolved with it, so switching the book renames the
  // bar and the title without a screen having to know about it.
  const mode = useMode();
  const tx = (key: StringKey): string => t(key, mode);
  const route = routeFor(path);
  const Screen = route.component;
  const parent = route.parent;

  const navRef = useRef<HTMLElement | null>(null);
  // At a larger root font size five Arabic labels no longer fit in five columns: the bar then shows the
  // icons alone instead of crowding, clipping or overlapping them. The label stays in the DOM, so the link's
  // accessible name never changes.
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    const nav = navRef.current;
    if (nav === null) return;

    const measure = (): void => {
      const labels = Array.from(nav.querySelectorAll<HTMLElement>('.qy-nav__label'));
      const item = nav.querySelector<HTMLElement>('.qy-nav__item');
      const itemWidth = item?.clientWidth ?? 0;
      if (labels.length === 0 || itemWidth === 0) return;
      const needed = Math.max(...labels.map((label) => naturalWidth(label)));
      setCompact(needed > itemWidth - 8);
    };

    measure();
    window.addEventListener('resize', measure);
    const observer = new ResizeObserver(measure);
    observer.observe(nav);
    // Tajawal can arrive after the first paint and change every width.
    if (typeof document.fonts?.ready?.then === 'function') void document.fonts.ready.then(measure);

    return () => {
      window.removeEventListener('resize', measure);
      observer.disconnect();
    };
  }, []);

  return (
    <div className="qy-shell">
      <a className="qy-skip" href="#main">
        {t('common.skipToContent')}
      </a>

      {/* The home screen carries its own bar (the book's name, the mode, privacy and search), so the shell's
          header steps aside there instead of stacking a second bar above it. */}
      {path === '/' ? null : (
      <header className="qy-topbar">
        <div className="qy-topbar__lead">
          {parent === undefined ? null : (
            <button
              type="button"
              className="qy-topbar__back"
              aria-label={t('common.back')}
              data-testid="topbar-back"
              onClick={() => navigate(parent)}
            >
              <ChevronRight size={22} aria-hidden="true" />
            </button>
          )}
          {/* TopBar() in Components.kt: the app's name in the bar's accent, a hairline, then where
              you are. The icon is the launcher icon, not a header ornament, so it is not here. */}
          <span className="qy-topbar__brand">{t('app.name')}</span>
          <span className="qy-topbar__rule" aria-hidden="true" />
          <h1 className="qy-topbar__title">{tx(route.titleKey)}</h1>
        </div>
      </header>
      )}

      <main id="main" className="qy-main" tabIndex={-1}>
        <Suspense fallback={<ScreenSkeleton />}>
          <Screen />
        </Suspense>
      </main>

      <nav
        className="qy-nav"
        aria-label={tx('nav.label')}
        data-compact={compact ? 'true' : 'false'}
        ref={navRef}
      >
        {NAV_ROUTES.map((item) => {
          const Icon = ICONS[item.nav?.icon ?? 'home'];
          const current = item.path === path;
          return (
            <Link
              key={item.path}
              to={item.path}
              className="qy-nav__item"
              aria-current={current ? 'page' : undefined}
            >
              <span className="qy-nav__pill">
                <Icon className="qy-nav__icon" aria-hidden="true" />
              </span>
              <span className="qy-nav__label">{tx(item.nav?.labelKey ?? 'nav.home')}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
