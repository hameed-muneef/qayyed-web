/**
 * Whether this run of the app has been unlocked.
 *
 * Not stored: closing the app locks it again, which is the whole point of a screen lock. A module-level flag
 * is enough because it lives exactly as long as the page does.
 */

let unlocked = false;

export function isUnlocked(): boolean {
  return unlocked;
}

export function markUnlocked(): void {
  unlocked = true;
}

export function lockNow(): void {
  unlocked = false;
}
