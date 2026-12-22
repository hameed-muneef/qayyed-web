import { Suspense, useEffect, useRef, useState } from 'react';
import { Home, PieChart, Settings, Users, Wallet } from 'lucide-react';
import { t } from '../i18n';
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

export function AppShell() {
  const { path } = useRouter();
  const route = routeFor(path);
  const Screen = route.component;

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

      <header className="qy-topbar">
        <div className="qy-topbar__brand">
          <span>{t('app.name')}</span>
        </div>
        <span className="qy-topbar__title">{t(route.titleKey)}</span>
      </header>

      <main id="main" className="qy-main" tabIndex={-1}>
        <Suspense fallback={<p className="qy-muted">{t('common.loading')}</p>}>
          <Screen />
        </Suspense>
      </main>

      <nav
        className="qy-nav"
        aria-label={t('nav.label')}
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
                <Icon size={20} aria-hidden="true" />
              </span>
              <span className="qy-nav__label">{t(item.nav?.labelKey ?? 'nav.home')}</span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
