/**
 * The book as one thing: every store the app keeps, read and written through the browser's own storage.
 *
 * Backup and restore are the only features that touch every store, and they must do it without importing
 * another feature: a feature may not read another feature's module. So the book is treated as what it
 * actually is on disk, a set of `qy.<area>.<name>` keys holding `{"v": <version>, "data": ...}` envelopes,
 * and the keys are the contract (docs/REWRITE-PLAN.md §4, docs/SHARED-CONTRACT.md "Storage").
 *
 * Two things this file refuses to do:
 *  - write a key that is not shaped like a store key, so a damaged or hostile file cannot create anything;
 *  - restore the backup feature's own state (`qy.backup.*`), which is about this device, not about the book.
 */

import type { Mode } from '../../domain/types';
import { BackupRefusal, type StoredPayload } from './container';

export interface BookStorage {
  keys(): readonly string[];
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Keys the app may hold: qy.<area>.<name>, lower case, and nothing else. */
import { currentBook } from '../../lib/storage';

export const KEY_PATTERN = /^qy\.[a-z0-9]+(\.[a-z0-9]+)+$/;

/**
 * Keys that belong to this device and not to the book, so a backup neither carries them nor overwrites them:
 * the backup feature's own state, and the theme (a plain string index.html reads before the first paint, and
 * a screen preference rather than a book's data).
 */
export const DEVICE_PREFIXES: readonly string[] = ['qy.backup.', 'qy.prefs.'];

/**
 * A store's name without the book it belongs to: qy.business.debts.entries is the store `debts.entries`,
 * the same store the personal book keeps at qy.personal.debts.entries. The backup names its tables and
 * reads the book's own settings by that name, so the two books have the same shape.
 */
export function storeNameOf(key: string): string {
  return key.startsWith('qy.business.') || key.startsWith('qy.personal.')
    ? 'qy.' + key.split('.').slice(2).join('.')
    : key;
}

/** The book a key belongs to: business, personal, or null for an install-level key. */
export function bookOfKey(key: string): 'business' | 'personal' | null {
  if (key.startsWith('qy.business.')) return 'business';
  if (key.startsWith('qy.personal.')) return 'personal';
  return null;
}

export function isDeviceKey(key: string): boolean {
  const name = storeNameOf(key);
  return DEVICE_PREFIXES.some((prefix) => name.startsWith(prefix));
}

export const MAX_BOOK_BYTES = 8 * 1024 * 1024;

export interface BookSnapshot {
  readonly stores: readonly StoredPayload[];
  readonly takenAt: number;
  readonly rowCount: number;
  /** Keys that looked like a store but could not be read. Reported, never restored. */
  readonly unreadable: readonly string[];
}

export function browserBookStorage(): BookStorage {
  const local = globalThis.localStorage;
  return {
    keys: () => {
      const out: string[] = [];
      for (let index = 0; index < local.length; index += 1) {
        const key = local.key(index);
        if (key !== null) out.push(key);
      }
      return out;
    },
    getItem: (key) => local.getItem(key),
    setItem: (key, value) => local.setItem(key, value),
    removeItem: (key) => local.removeItem(key),
  };
}

export interface MemoryBookStorage extends BookStorage {
  dump(): Record<string, string>;
}

export function memoryBookStorage(seed: Record<string, string> = {}): MemoryBookStorage {
  const map = new Map<string, string>(Object.entries(seed));
  return {
    keys: () => Array.from(map.keys()),
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

function isEnvelope(value: unknown): value is { v: number; data: unknown } {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as { v?: unknown; data?: unknown };
  return typeof candidate.v === 'number' && Number.isInteger(candidate.v) && 'data' in candidate;
}

export function rowsIn(data: unknown): number {
  if (Array.isArray(data)) return data.length;
  if (typeof data === 'object' && data !== null) return 1;
  return 0;
}

/** Everything the book holds, in a stable order, ready to be written into a backup. */
export function readBook(storage: BookStorage, now: number = Date.now()): BookSnapshot {
  const stores: StoredPayload[] = [];
  const unreadable: string[] = [];
  let rowCount = 0;
  const keys = [...storage.keys()].filter((key) => KEY_PATTERN.test(key)).sort();
  for (const key of keys) {
    // One book's backup never carries the other book's rows: they are two isolated books.
    if (bookOfKey(key) !== null && bookOfKey(key) !== currentBook()) continue;
    if (isDeviceKey(key)) continue;
    const raw = storage.getItem(key);
    if (raw === null) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      unreadable.push(key);
      continue;
    }
    if (!isEnvelope(parsed)) {
      unreadable.push(key);
      continue;
    }
    stores.push({ key, v: parsed.v, data: parsed.data });
    rowCount += rowsIn(parsed.data);
  }
  return { stores, takenAt: now, rowCount, unreadable };
}

/** Every key the book has, including the ones a backup leaves out: used to decide "is there anything here". */
export function bookKeys(storage: BookStorage): readonly string[] {
  return [...storage.keys()].filter((key) => KEY_PATTERN.test(key)).sort();
}

/** True when the book holds anything the merchant typed: settings alone do not count. */
export function bookHasRows(storage: BookStorage): boolean {
  return readBook(storage).stores.some(
    (store) => rowsIn(store.data) > 0 && !storeNameOf(store.key).startsWith('qy.settings.'),
  );
}

export function bookBytes(storage: BookStorage): number {
  let total = 0;
  for (const key of bookKeys(storage)) total += (storage.getItem(key) ?? '').length + key.length;
  return total;
}

export interface ReplaceResult {
  readonly previous: BookSnapshot;
  readonly written: number;
  readonly removed: number;
}

/**
 * Replace the whole book with the stores of a verified backup.
 *
 * The previous book is returned so the screen can offer an undo for the rest of the session, which is the
 * difference between a merchant trying a restore and a merchant losing a day. Nothing is written until the
 * payload has already passed the container's checks; the only new refusal here is size.
 */
export function replaceBook(
  storage: BookStorage,
  stores: readonly StoredPayload[],
  now: number = Date.now(),
): ReplaceResult {
  let bytes = 0;
  for (const store of stores) {
    if (!KEY_PATTERN.test(store.key)) throw new BackupRefusal('bad-payload', 'key ' + store.key);
    if (isDeviceKey(store.key)) continue;
    bytes += JSON.stringify(store.data).length;
  }
  if (bytes > MAX_BOOK_BYTES) throw new BackupRefusal('too-large', 'book payload');

  const previous = readBook(storage, now);
  let removed = 0;
  for (const key of bookKeys(storage)) {
    if (isDeviceKey(key)) continue;
    storage.removeItem(key);
    removed += 1;
  }
  let written = 0;
  for (const store of stores) {
    if (isDeviceKey(store.key)) continue;
    storage.setItem(store.key, JSON.stringify({ v: store.v, data: store.data }));
    written += 1;
  }
  return { previous, written, removed };
}

/** Put a book back exactly as it was, which is what the undo button does. */
export function restoreSnapshot(storage: BookStorage, snapshot: BookSnapshot): void {
  replaceBook(storage, snapshot.stores, snapshot.takenAt);
}

/** Remove every key the app owns. The merchant asked for it, and the screen makes him type the word. */
export function eraseBook(storage: BookStorage): number {
  let removed = 0;
  for (const key of bookKeys(storage)) {
    storage.removeItem(key);
    removed += 1;
  }
  return removed;
}

export interface BookDescription {
  readonly name: string;
  readonly mode: Mode;
  readonly currency: string;
}

/**
 * Who the book belongs to, read out of its own stores.
 *
 * The backup needs this for its summary and the export needs it for its header, and neither may import the
 * settings feature: the store key is the contract (qy.settings.business, qy.settings.prefs), and a missing
 * store simply means a book that has not been named yet.
 */
export function describeBook(stores: readonly StoredPayload[]): BookDescription | null {
  const business = stores.find((store) => storeNameOf(store.key) === 'qy.settings.business');
  if (business === undefined) return null;
  const data = business.data;
  if (typeof data !== 'object' || data === null) return null;
  const fields = data as { name?: unknown; defaultCurrency?: unknown; country?: unknown };
  const prefs = stores.find((store) => storeNameOf(store.key) === 'qy.settings.prefs');
  const mode =
    prefs !== undefined && typeof prefs.data === 'object' && prefs.data !== null
      ? (prefs.data as { mode?: unknown }).mode
      : undefined;
  return {
    name: typeof fields.name === 'string' ? fields.name : '',
    mode: mode === 'personal' ? 'personal' : 'business',
    currency: typeof fields.defaultCurrency === 'string' ? fields.defaultCurrency : '',
  };
}

/**
 * Whether a backup may be restored into the book that is open.
 *
 * The two books are isolated, so a personal file restored into the shop's book would put one book's rows under
 * the other's keys. The answer is decided from the file's own header before anything is written: a restore
 * that is refused leaves the open book exactly as it was.
 */
export function restoreBookRefusal(
  backupBook: 'business' | 'personal',
  openBook: 'business' | 'personal',
): 'wrongBook' | null {
  return backupBook === openBook ? null : 'wrongBook';
}
