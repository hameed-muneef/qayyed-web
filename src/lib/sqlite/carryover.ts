/**
 * Moving a device's old book out of localStorage and into SQLite, once.
 *
 * A phone that ran an earlier build of this app has its book in the WebView's localStorage: one `qy.*` key per
 * store, each holding the `{"v": ..., "data": ...}` envelope. Those keys are copied into `qy_store` verbatim,
 * as strings, so every store's own version and migration still apply exactly as they did.
 *
 * Two rules make it safe to run on every launch:
 *  - a flag in `qy_meta` says it has run, so a second launch reads one row and stops;
 *  - the copy is INSERT OR IGNORE, so even a launch that lost the flag (a crash between the copy and the flag)
 *    cannot overwrite a value the database already has. The database is the newer copy by definition.
 *
 * The source keys are removed only after their value is in the database and reads back identical, so the same
 * bytes are never kept in two places where one could later be mistaken for the newer copy. A key whose copy did
 * not land stays in localStorage and is tried again next launch.
 */
import { inTransaction, type SqlDriver } from './driver';

/** qy.<area>.<name>: the store key shape docs/SHARED-CONTRACT.md gives every feature. */
export const STORE_KEY = /^qy\.[a-z0-9]+(\.[a-z0-9]+)+$/;

/**
 * Keys that are about this device rather than about the book, and are read outside the storage edge before the
 * first paint (index.html reads the theme), so they stay where they are.
 */
export const DEVICE_PREFIXES: readonly string[] = ['qy.prefs.'];

export const CARRY_OVER_FLAG = 'carryover.localstorage.v1';

/** The little of localStorage the carry-over needs, so a test can hand it a plain object. */
export interface KeyValueSource {
  keys(): readonly string[];
  getItem(key: string): string | null;
  removeItem(key: string): void;
}

export interface CarryOverResult {
  /** False when there was nothing to do: no source, or a book that was carried over on an earlier launch. */
  readonly ran: boolean;
  /** Keys copied into the database by this run. */
  readonly carried: readonly string[];
  /** Keys the database already held a different value for. The database's value stays. */
  readonly kept: readonly string[];
  /** Keys removed from the old source because their value is now in the database. */
  readonly cleared: number;
}

export interface CarryOverOptions {
  readonly now?: () => number;
  readonly flag?: string;
}

const EMPTY: CarryOverResult = { ran: false, carried: [], kept: [], cleared: 0 };

function isBookKey(key: string): boolean {
  if (!STORE_KEY.test(key)) return false;
  return !DEVICE_PREFIXES.some((prefix) => key.startsWith(prefix));
}

export async function carryOverFromLocalStorage(
  driver: SqlDriver,
  source: KeyValueSource | null,
  options: CarryOverOptions = {},
): Promise<CarryOverResult> {
  const now = options.now ?? Date.now;
  const flag = options.flag ?? CARRY_OVER_FLAG;
  if (source === null) return EMPTY;

  const done = await driver.all<{ value: string }>('SELECT value FROM qy_meta WHERE key = ?', [flag]);
  if (done.length > 0) return EMPTY;

  const candidates = source.keys().filter(isBookKey);
  const carried: string[] = [];

  await inTransaction(driver, async () => {
    for (const key of candidates) {
      const value = source.getItem(key);
      if (value === null) continue;
      const changed = await driver.run(
        'INSERT OR IGNORE INTO qy_store (key, value, updated_at) VALUES (?, ?, ?)',
        [key, value, now()],
      );
      if (changed > 0) carried.push(key);
    }
    await driver.run('INSERT OR REPLACE INTO qy_meta (key, value) VALUES (?, ?)', [
      flag,
      JSON.stringify({ at: new Date(now()).toISOString(), seen: candidates.length, carried: carried.length }),
    ]);
  });

  const kept = candidates.filter((key) => !carried.includes(key));

  let cleared = 0;
  for (const key of candidates) {
    const local = source.getItem(key);
    if (local === null) continue;
    const row = await driver.all<{ value: string }>('SELECT value FROM qy_store WHERE key = ?', [key]);
    if (row[0]?.['value'] === local) {
      source.removeItem(key);
      cleared += 1;
    }
  }

  return { ran: true, carried, kept, cleared };
}
