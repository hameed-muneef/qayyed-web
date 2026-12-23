/**
 * The automatic backup's own rules (AutoBackup.kt:7-31, :62-96 on main).
 *
 * The name carries the day and the book, so a folder of these files sorts itself and never mixes the two books.
 * Only the app's own files are rotated: anything else in the folder belongs to someone else and is left alone.
 * A run the system killed leaves a `.part` name, which is not a backup and is never counted as one.
 */

export const AUTO_KEEP = 7;

/** `qayyid-auto-YYYY-MM-DD.qyb`, and `qayyid-auto-YYYY-MM-DD-personal.qyb` for the personal book. */
export function autoName(day: string, personal: boolean): string {
  return 'qayyid-auto-' + day + (personal ? '-personal' : '') + '.qyb';
}

const OWN = /^qayyid-auto-(\d{4}-\d{2}-\d{2})(-personal)?\.qyb$/;

/** The app's own finished files, newest first. A `.part` file, or anything else, is not one of them. */
export function ownFiles(names: readonly string[]): readonly string[] {
  return names
    .filter((name) => OWN.test(name))
    .sort()
    .reverse();
}

/** What a run keeps: the newest seven of the app's own files for that book, and every foreign file untouched. */
export function rotationPlan(names: readonly string[], personal: boolean): readonly string[] {
  const mine = ownFiles(names).filter((name) => name.includes('-personal') === personal);
  return mine.slice(AUTO_KEEP);
}

/** Whole days between the last good run and today; null when no run has ever succeeded. */
export function daysSince(lastSuccess: string | null, today: string): number | null {
  if (lastSuccess === null) return null;
  const from = Date.parse(lastSuccess + 'T00:00:00Z');
  const to = Date.parse(today + 'T00:00:00Z');
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.max(0, Math.round((to - from) / 86_400_000));
}

/** The chain counts as stopped only after two missed nights: one missed run is not news yet. */
export function chainStopped(lastSuccess: string | null, today: string): boolean {
  const days = daysSince(lastSuccess, today);
  return days === null ? false : days >= 3;
}
