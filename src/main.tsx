import { loadDirectionModel } from './lib/directionModel';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/tajawal/400.css';
import '@fontsource/tajawal/500.css';
import '@fontsource/tajawal/700.css';
import '@fontsource/tajawal/800.css';
import './styles/base.css';
import App from './App';
import { prepareStorage } from './lib/sqlite';
import { StorageBlocked } from './components/StorageBlocked';
import { browserBookStorage, recoverInterruptedSwap } from './features/backup/book';
import { autoBackupSupported, startAutoBackup } from './features/backup/autoRunner';
import { Capacitor } from '@capacitor/core';
import { startReminderScheduler } from './lib/reminderScheduler';
import { reportSaveFailure } from './lib/saveHealth';
import { isNativeVoicePlatform, logRecognitionLocaleDiagnostic } from './lib/voiceEntry';
import { businessStore } from './features/settings/store';

/** The book's country, which is what the recognizer language follows. */
function activeBookCountry(): string | null {
  try {
    const country = businessStore.get().country;
    return typeof country === 'string' && country.trim() !== '' ? country.trim().toUpperCase() : null;
  } catch {
    return null;
  }
}

const container = document.getElementById('root');
if (container === null) throw new Error('#root is missing from index.html');

/**
 * The bottom bar is fixed, so the screen behind it has to know how tall it is.
 *
 * The bar grows with the root font size (its icon and its two-line labels are in rem), so a constant in the
 * stylesheet is always a guess: at a doubled root font size the bar is nearly twice its minimum and the last
 * control on a screen ends up under it, where no amount of scrolling frees it. The bar itself is the source of
 * truth, so it is measured here and published as --qy-nav-h; src/styles/base.css reserves exactly that height
 * at the end of the scroll area, and a ResizeObserver keeps the two in step when the font size or the width
 * changes the bar.
 */
function publishNavHeight(): void {
  const root = document.documentElement;
  let observer: ResizeObserver | null = null;

  const measure = (nav: Element): void => {
    const height = nav.getBoundingClientRect().height;
    if (height > 0) root.style.setProperty('--qy-nav-h', height + 'px');
  };

  const attach = (): boolean => {
    const nav = document.querySelector('.qy-nav');
    if (nav === null) return false;
    measure(nav);
    observer = new ResizeObserver(() => measure(nav));
    observer.observe(nav);
    return true;
  };

  if (attach()) return;

  // The shell renders the bar; on the very first frame it may not be in the document yet.
  const watcher = new MutationObserver(() => {
    if (attach()) watcher.disconnect();
  });
  watcher.observe(document.body, { childList: true, subtree: true });
}

/**
 * The book has to be readable before the first screen renders: on the phone it lives in SQLite, and opening that
 * database is the one thing here that cannot be done synchronously. In a browser prepareStorage answers at once
 * and localStorage stays the backend, so the dev server, the browser tests and the web build are unchanged.
 */
/**
 * A phone that installed an older build may still have that build's service worker holding the old CSS and JS. The
 * packaged app no longer ships one (scripts/build-android.mjs builds without the PWA), so anything left over is stale by
 * definition: it is unregistered and its caches dropped before the first screen renders. In the browser nothing is
 * touched - the PWA is how the web version works offline.
 */
async function dropStaleServiceWorker(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((registration) => registration.unregister()));
    }
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map((key) => caches.delete(key)));
    }
  } catch {
    // A WebView that refuses is not a reason to stop the app opening.
  }
}

async function boot(): Promise<void> {
  let blocked: string | null = null;
  await dropStaleServiceWorker();
  try {
    const report = await prepareStorage();
    // The device's database did not open: the book lives in memory for this session, and every row the merchant
    // writes is gone after a restart. Say so on the first frame rather than after their first write.
    // A restore that was killed halfway is finished here, before any screen reads the book: the device ends up with
    // either the book the merchant had or the one he restored, never half of each.
    recoverInterruptedSwap(browserBookStorage());
    if (report.kind === 'memory') {
      reportSaveFailure(report.error ?? 'the book could not be opened on this device');
      // A session in memory looks exactly like a working one and loses every row at the next launch. The app does not
      // open: one screen says what happened and that nothing on the device was deleted.
      blocked = report.error ?? 'the device database did not open';
    }
  } catch (error) {
    // The book could not be opened where it lives. The app still has to appear, and the stores fall back to the
    // browser backend; a blank screen would tell a merchant nothing and cost them the session.
    console.error('storage did not start', error);
  }
  createRoot(container as HTMLElement).render(
    <StrictMode>{blocked === null ? <App /> : <StorageBlocked detail={blocked} />}</StrictMode>,
  );
  publishNavHeight();
  // On the phone only: one line saying which Arabic locales this device offers and which one the book resolved to. It
  // is what the smoke run reads, and it is silent in the browser.
  if (isNativeVoicePlatform()) {
    void logRecognitionLocaleDiagnostic(activeBookCountry());
  }
  // On the phone, the book gets a dated encrypted file in the app's own folder at launch and as entries accumulate.
  // Nothing runs in the browser, and nothing runs at all while the merchant has it switched off.
  if (blocked === null && autoBackupSupported()) startAutoBackup();
  // On the phone, the book's reminders become the OS's own alarms: they fire with the app closed, and this call is what
  // puts them back after a reboot or an app update. In the browser it does nothing.
  if (blocked === null) startReminderScheduler();
}

void boot();

loadDirectionModel().catch(() => {});
