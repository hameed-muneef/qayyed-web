import { Suspense, useEffect, useRef, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { BookSwitcher } from '../components/BookSwitcher';
import { OfflineIndicator } from '../components/PWAInstallButton';
import { ReminderBanner } from '../components/ReminderBanner';
import { Icon, NAV_ICON } from '../components/icon';
import { autoLockStore, shouldAutoLock } from '../features/settings/autoLock';
import { LockGate } from '../features/settings/lock';
import { isUnlocked, lockNow } from '../features/settings/session';
import { prefsStore } from '../features/settings/store';
import { t } from '../i18n';
import { NAV_ROUTES, routeFor } from './routes';
import { Link, useRouter } from './router';
import './shell.css';

/**
 * The bar's glyphs come from `components/icon.tsx`, not from here: the five destinations are the place a
 * merchant learns the set, so their metaphors are decided once for the whole app. See NAV_ICON for why each
 * one is the shape it is.
 */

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
  return (
    <div className="qy-stack" aria-busy="true" data-testid="screen-loading">
      <div className="qy-card qy-stack">
        <div className="qy-skeleton qy-skeleton--title" />
        <div className="qy-skeleton qy-skeleton--line" />
        <div className="qy-skeleton qy-skeleton--line qy-skeleton--line-short" />
      </div>
      <div className="qy-skeleton qy-skeleton--card" />
      <div className="qy-skeleton qy-skeleton--card" />
      <span className="qy-visually-hidden">{t('common.loading')}</span>
    </div>
  );
}

export function AppShell() {
  const { path, navigate } = useRouter();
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
      if (window.innerWidth >= 960) {
        setCompact(false);
        return;
      }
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

  // Global Smart Auto-Lock watcher (inactivity + visibilitychange background/return)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;
    let lastActiveAt = Date.now();
    let hiddenSince: number | null = null;

    const touch = (): void => {
      lastActiveAt = Date.now();
    };

    const checkLock = (): void => {
      const hasPin = prefsStore.get().pin !== null;
      if (!hasPin || !isUnlocked()) return;
      const cfg = autoLockStore.get();
      if (
        shouldAutoLock({
          hasPin,
          timeoutSec: cfg.timeoutSec,
          lastActiveAt,
          hiddenSince,
          now: Date.now(),
        })
      ) {
        lockNow();
      }
    };

    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        hiddenSince = Date.now();
        if (prefsStore.get().pin !== null && autoLockStore.get().timeoutSec === 0) {
          lockNow();
        }
      } else {
        checkLock();
        hiddenSince = null;
        lastActiveAt = Date.now();
      }
    };

    const timer = window.setInterval(checkLock, 5_000);
    window.addEventListener('pointerdown', touch, { passive: true });
    window.addEventListener('keydown', touch, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('pointerdown', touch);
      window.removeEventListener('keydown', touch);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return (
    <div className="qy-shell">
      <a className="qy-skip" href="#main">
        {t('common.skipToContent')}
      </a>

      {path === '/' ||
      path === '/cashbook' ||
      path === '/budgets' ||
      path === '/debts' ||
      path === '/settings' ? null : (
        <header className="qy-topbar">
          <div className="qy-topbar__lead">
            {parent === undefined ? (
              <span className="qy-topbar__mark" aria-hidden="true">
                <img src="/icons/icon-192.png" alt="" className="qy-topbar__mark-img" />
              </span>
            ) : (
              <button
                type="button"
                className="qy-topbar__back"
                aria-label={t('common.back')}
                data-testid="topbar-back"
                onClick={() => navigate(parent)}
              >
                <Icon glyph={ChevronRight} size="xl" />
              </button>
            )}
            <h1 className="qy-topbar__title">{t(route.titleKey)}</h1>
          </div>
          <span className="qy-topbar__brand">{t('app.name')}</span>
        </header>
      )}

      <main id="main" className="qy-main" tabIndex={-1}>
        <LockGate>
          <Suspense fallback={<ScreenSkeleton />}>
            <Screen />
          </Suspense>
        </LockGate>
      </main>

      {/* The first run has no tabs: none of them can do anything before a book exists, so the bar is not drawn. */}
      <nav
        className="qy-nav"
        aria-label={t('nav.label')}
        data-compact={compact ? 'true' : 'false'}
        data-first-run={path === '/onboarding' ? 'true' : 'false'}
        ref={navRef}
      >
        <div className="qy-rail-head">
          <span className="qy-topbar__mark" aria-hidden="true">
            <img src="/icons/icon-192.png" alt="" className="qy-topbar__mark-img" />
          </span>
          <span className="qy-rail-head__title">{t('app.name')}</span>
        </div>

        {NAV_ROUTES.map((item) => {
          const glyph = NAV_ICON[item.nav?.icon ?? 'home'];
          const activePath = route.parent ?? path;
          const current = item.path === activePath;
          return (
            <Link
              key={item.path}
              to={item.path}
              className="qy-nav__item"
              aria-current={current ? 'page' : undefined}
            >
              <span className="qy-nav__pill">
                <Icon glyph={glyph} size="xl" className="qy-nav__icon" />
              </span>
              <span className="qy-nav__label">{t(item.nav?.labelKey ?? 'nav.home')}</span>
            </Link>
          );
        })}

        <div className="qy-rail-foot">
          <BookSwitcher variant="rail" />
        </div>
      </nav>
      <ReminderBanner />
      <OfflineIndicator />
    </div>
  );
}
