/**
 * The part that decides when the automatic backup runs: on the phone only, at launch, when the app comes back to the
 * foreground, and every few minutes while it is open.
 *
 * It is deliberately not a service: Android will not run JavaScript in the background without a plugin and a
 * notification, so this is "when the app is used", and the screen says so rather than promising a nightly file. What it
 * guarantees is that a merchant who opens the app gets a backup of the book as it is, and that a burst of entries is
 * covered without him thinking about it.
 */
import { Capacitor } from '@capacitor/core';
import {
  autoBackupDue,
  autoBackupStore,
  recordAutoBackup,
  recordAutoError,
  runAutoBackup,
} from './autoBackup';
import { documentsAutoFs } from './autoFs';
import { browserBookStorage, readBook } from './book';

export function autoBackupSupported(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

const CHECK_INTERVAL_MS = 5 * 60 * 1000;

/**
 * Start watching. Returns the stop function, so a test or a screen can stop it; nothing else calls that in the app.
 *
 * Only one run at a time: a backup is a file write and a screen change, and two of them racing would double the work
 * and confuse the "last backup" line.
 */
export function startAutoBackup(options: { readonly intervalMs?: number } = {}): () => void {
  if (!autoBackupSupported()) return () => {};
  const fs = documentsAutoFs();
  let running = false;

  const tick = async (): Promise<void> => {
    if (running) return;
    const state = autoBackupStore.get();
    const book = readBook(browserBookStorage());
    const now = Date.now();
    const reason = autoBackupDue(state, { now, rowCount: book.rowCount });
    if (reason === 'off' || reason === 'no-key' || reason === 'not-yet') return;
    running = true;
    try {
      const outcome = await runAutoBackup({ fs, state, now, rowCount: book.rowCount });
      if (outcome.ok) {
        autoBackupStore.set(
          recordAutoBackup(
            state,
            {
              fileName: outcome.fileName,
              bytes: outcome.bytes,
              rowCount: outcome.rowCount,
              rowCountNow: book.rowCount,
            },
            now,
          ),
        );
      } else if (outcome.reason === 'write-failed') {
        // A refused backup is not a failed one: an unreadable or empty book is a decision, and the screen already says
        // what it means. Only a write that could not land is recorded as an error worth showing.
        autoBackupStore.set(recordAutoError(state, outcome.message ?? 'write-failed', now));
      }
    } finally {
      running = false;
    }
  };

  const onVisible = (): void => {
    if (document.visibilityState === 'visible') void tick();
  };
  document.addEventListener('visibilitychange', onVisible);
  const timer = setInterval(() => void tick(), options.intervalMs ?? CHECK_INTERVAL_MS);
  void tick();

  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
