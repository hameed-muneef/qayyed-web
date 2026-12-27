/**
 * Whether the last write actually reached the device.
 *
 * The storage edge never throws at a screen: a merchant typing an amount must not meet an exception. The cost of
 * that promise is that a write can fail quietly, and a quiet failure is the worst kind here, because the screen
 * then shows a saved-looking row that is only in memory. This module is the one place that answers "did the last
 * write land", so a screen can say so instead of pretending.
 *
 * A store reports every write through noteWrite(). On the browser the answer is immediate. On the phone the write
 * is queued for SQLite, so the answer arrives when the queue drains. Either way the failure stays reported until a
 * later write succeeds, which is what makes it safe to show: it never clears on its own.
 */
import type { StorageBackend } from './storage';

export interface SaveHealth {
  /** True while the last write that was attempted did not reach the disk. */
  readonly failed: boolean;
  /** The backend's own words for what went wrong, for a report, never for the merchant's eyes. */
  readonly message: string | null;
  /** When the failure was last seen, in epoch milliseconds. */
  readonly at: number | null;
}

const IDLE: SaveHealth = { failed: false, message: null, at: null };

let current: SaveHealth = IDLE;
const listeners = new Set<(health: SaveHealth) => void>();

export function saveHealth(): SaveHealth {
  return current;
}

export function subscribeSaveHealth(listener: (health: SaveHealth) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Only for a test that needs a clean launch. */
export function resetSaveHealth(): void {
  current = IDLE;
  listeners.clear();
}

function publish(next: SaveHealth): void {
  if (next.failed === current.failed && next.message === current.message) return;
  current = next;
  for (const listener of listeners) listener(current);
}

/**
 * Clears the reported failure because another notice now owns it, such as a receipt photo that did not save after
 * the movement it belongs to did. The book-wide notice must not call a movement lost when only its photo failed.
 */
export function clearSaveHealth(): void {
  publish(IDLE);
}

/** Reports a failure that is not tied to a single write, such as a book that could not be opened at launch. */
export function reportSaveFailure(message: string, now: () => number = Date.now): void {
  publish({ failed: true, message, at: now() });
}

/**
 * A write that was refused before it was attempted, because the store's stored bytes could not be read.
 *
 * This is not the same as a write that failed: nothing was handed to the device, so nothing on the device changed.
 * It is reported the same way because the merchant's question is the same one - is the row I just entered saved - and
 * the answer is no.
 */
export function reportWriteRefused(key: string, now: () => number = Date.now): void {
  publish({ failed: true, message: 'refused: ' + key, at: now() });
}

/**
 * Called by a store right after it handed a write to its backend. Reads the backend's answer now, and again when
 * a queued backend says its queue has drained, so a phone's asynchronous failure is not missed.
 */
export function noteWrite(backend: StorageBackend, now: () => number = Date.now): void {
  const read = (): void => {
    const error = backend.lastError?.() ?? null;
    publish(error === null ? IDLE : { failed: true, message: error.message, at: now() });
  };
  read();
  const flush = backend.flush;
  if (typeof flush === 'function') {
    void flush.call(backend).then(read, read);
  }
}
