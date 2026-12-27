import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/tajawal/400.css';
import '@fontsource/tajawal/500.css';
import '@fontsource/tajawal/700.css';
import '@fontsource/tajawal/800.css';
import './styles/base.css';
import App from './App';
import { prepareStorage } from './lib/sqlite';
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
async function boot(): Promise<void> {
  try {
    const report = await prepareStorage();
    // The device's database did not open: the book lives in memory for this session, and every row the merchant
    // writes is gone after a restart. Say so on the first frame rather than after their first write.
    if (report.kind === 'memory') {
      reportSaveFailure(report.error ?? 'the book could not be opened on this device');
    }
  } catch (error) {
    // The book could not be opened where it lives. The app still has to appear, and the stores fall back to the
    // browser backend; a blank screen would tell a merchant nothing and cost them the session.
    console.error('storage did not start', error);
  }
  createRoot(container as HTMLElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  publishNavHeight();
  // On the phone only: one line saying which Arabic locales this device offers and which one the book resolved to. It
  // is what the smoke run reads, and it is silent in the browser.
  if (isNativeVoicePlatform()) {
    void logRecognitionLocaleDiagnostic(activeBookCountry());
  }
}

void boot();
