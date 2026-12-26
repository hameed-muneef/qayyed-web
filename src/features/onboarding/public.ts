/**
 * The one thing the first run tells the rest of the app: the book just opened.
 *
 * The confirmation screen is gone, so the home screen says it instead - one short line, once, which fades. It travels
 * through `sessionStorage` so a reload does not repeat it, and through a module value so a browser that refuses storage
 * still shows the line in the run that wrote it.
 */

const KEY = 'qy.onboarding.opened';
let pending: string | null = null;

/** Called by the first run when a book opens. */
export function announceBookOpened(name: string): void {
  pending = name;
  try {
    sessionStorage.setItem(KEY, name);
  } catch {
    // A blocked storage costs the line after a reload, never the line itself.
  }
}

/** The line the home screen shows once, and only once: null when there is nothing to say. */
export function takeBookOpenedLine(): string | null {
  const name = pending;
  pending = null;
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
  if (name === null || name.trim() === '') return null;
  return 'دفترك «' + name.trim() + '» جاهز.';
}
