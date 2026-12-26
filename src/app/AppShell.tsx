import { Suspense, useEffect, useRef, useState } from 'react';
import { Bot, ChevronRight, Mic, Settings, Square } from 'lucide-react';
import { BookSwitcher } from '../components/BookSwitcher';
import { useGlobalVoiceDock } from '../components/GlobalVoiceDock';
import { OfflineIndicator } from '../components/PWAInstallButton';
import { ReceiptFailureNotice } from '../components/ReceiptFailureNotice';
import { ReminderBanner } from '../components/ReminderBanner';
import { SaveFailureNotice } from '../components/SaveFailureNotice';
import { Icon, NAV_ICON } from '../components/icon';
import { autoLockStore, shouldAutoLock } from '../features/settings/autoLock';
import { LockGate, useIsPinLocked } from '../features/settings/lock';
import { isUnlocked, lockNow } from '../features/settings/session';
import { prefsStore } from '../features/settings/store';
import { t } from '../i18n';
import { routeFor, type RouteDef, type RoutePath } from './routes';
import { Link, useRouter } from './router';
import './shell.css';

/**
 * The four core destinations flanking the elevated center Voice button on mobile:
 * Right side (RTL start): Home, Cashbook — Center: Voice Mic — Left side (RTL end): Debts, Budgets.
 * Settings lives cleanly in every screen's top header (and remains in the desktop sidebar rail).
 */
const PRIMARY_LEFT_PATHS: readonly RoutePath[] = ['/', '/cashbook'];
const PRIMARY_RIGHT_PATHS: readonly RoutePath[] = ['/debts', '/budgets'];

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
  const globalVoice = useGlobalVoiceDock();
  const { voice } = globalVoice;
  const isPinLocked = useIsPinLocked();

  const { dismiss: dismissVoice } = voice;
  useEffect(() => {
    if (isPinLocked) {
      dismissVoice();
    }
  }, [isPinLocked, dismissVoice]);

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
      const labels = Array.from(
        nav.querySelectorAll<HTMLElement>('.qy-nav__item:not(.qy-nav__item--desktop-only) .qy-nav__label'),
      );
      const item = nav.querySelector<HTMLElement>('.qy-nav__item:not(.qy-nav__item--desktop-only)');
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
  }, [isPinLocked]);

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

  const activePath = route.parent ?? path;
  const renderNavLink = (item: RouteDef, desktopOnly = false) => {
    const glyph = NAV_ICON[item.nav?.icon ?? 'home'];
    const current = item.path === activePath;
    return (
      <Link
        key={item.path}
        to={item.path}
        className={'qy-nav__item' + (desktopOnly ? ' qy-nav__item--desktop-only' : '')}
        aria-current={current ? 'page' : undefined}
      >
        <span className="qy-nav__pill">
          <Icon glyph={glyph} size="xl" className="qy-nav__icon" />
        </span>
        <span className="qy-nav__label">{t(item.nav?.labelKey ?? 'nav.home')}</span>
      </Link>
    );
  };

  const settingsRoute = routeFor('/settings');

  return (
    <div className="qy-shell">
      <a className="qy-skip" href="#main">
        {t('common.skipToContent')}
      </a>

      {isPinLocked ||
      path === '/' ||
      path === '/ask' ||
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

          <div className="qy-topbar__end">
            {path.startsWith('/settings') ? (
              <span className="qy-topbar__brand">{t('app.name')}</span>
            ) : (
              <button
                type="button"
                className="qy-topbar__settings-btn"
                aria-label="الإعدادات"
                data-testid="topbar-settings-btn"
                onClick={() => navigate('/settings')}
              >
                <Settings size={20} aria-hidden="true" />
              </button>
            )}
          </div>
        </header>
      )}

      <main id="main" className="qy-main" tabIndex={-1}>
        <LockGate>
          <Suspense fallback={<ScreenSkeleton />}>
            <Screen />
          </Suspense>
        </LockGate>
      </main>

      {/* The first run and PIN lock screen hide navigation, voice mic, book switcher, and reminders so no private data leaks while locked. */}
      {isPinLocked ? null : (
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

          {PRIMARY_LEFT_PATHS.map((p) => renderNavLink(routeFor(p)))}

          {/* Elevated Center Voice Button — reachable from every screen with one thumb tap */}
          <button
            type="button"
            className={'qy-nav__voice' + (voice.active ? ' is-live' : '')}
            aria-label={voice.active ? 'إيقاف الإدخال الصوتي' : 'إدخال بالصوت'}
            aria-pressed={voice.active}
            data-testid="quick-btn-voice"
            onClick={() => void (voice.active ? voice.stop() : voice.start())}
          >
            <span className="qy-nav__voice-orb" aria-hidden="true">
              {voice.active ? <Square size={20} /> : <Mic size={22} />}
            </span>
            <span className="qy-nav__voice-label">{voice.active ? 'إيقاف' : 'بالصوت'}</span>
          </button>

          {PRIMARY_RIGHT_PATHS.map((p) => renderNavLink(routeFor(p)))}

          {/* Settings stays visible in the desktop sidebar rail while moving to the top header on mobile */}
          {renderNavLink(settingsRoute, true)}

          <div className="qy-rail-foot">
            <BookSwitcher variant="rail" />
          </div>
        </nav>
      )}

      {isPinLocked || path === '/onboarding' || path === '/ask' || voice.active ? null : (
        <button
          type="button"
          className="qy-bot-fab"
          aria-label="بوت قيّد الذكي"
          title="بوت قيّد"
          data-testid="floating-bot-btn"
          onClick={() => navigate('/ask')}
        >
          <Bot size={22} aria-hidden="true" />
          <span className="qy-bot-fab__dot" aria-hidden="true" />
        </button>
      )}

      {isPinLocked || path === '/onboarding' ? null : globalVoice.overlay}
      {isPinLocked ? null : <SaveFailureNotice />}
      {isPinLocked ? null : <ReceiptFailureNotice />}
      {isPinLocked ? null : <ReminderBanner />}
      <OfflineIndicator />
    </div>
  );
}
