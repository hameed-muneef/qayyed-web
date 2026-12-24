/**
 * Whether this run of the app has been unlocked.
 *
 * Not stored: closing the app locks it again, which is the whole point of a screen lock.
 * Subscribers are notified immediately whenever `markUnlocked()` or `lockNow()` changes state.
 */

let unlocked = false;
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function isUnlocked(): boolean {
  return unlocked;
}

export function markUnlocked(): void {
  if (unlocked) return;
  unlocked = true;
  notify();
}

export function lockNow(): void {
  if (!unlocked) return;
  unlocked = false;
  notify();
}

export function subscribeLock(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
