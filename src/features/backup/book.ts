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
import { bookStorage } from '../../lib/storage';
import { BackupRefusal, type StoredPayload } from './container';

export interface BookStorage {
  keys(): readonly string[];
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Keys the app may hold: qy.<area>.<name>, lower case, and nothing else. */
export const KEY_PATTERN = /^qy\.[a-z0-9]+(\.[a-z0-9]+)+$/;

/**
 * Keys that belong to this device and not to the book, so a backup neither carries them nor overwrites them:
 * the backup feature's own state, and the theme (a plain string index.html reads before the first paint, and
 * a screen preference rather than a book's data).
 */
export const DEVICE_PREFIXES: readonly string[] = ['qy.backup.', 'qy.prefs.', 'qy.books.', 'qy.voice.'];

export function isDeviceKey(key: string): boolean {
  return DEVICE_PREFIXES.some((prefix) => key.startsWith(prefix));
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
  // The book is wherever the storage edge put it: SQLite on the phone, localStorage in a browser. Reading
  // localStorage directly here would export an empty book on a device, which is worse than no backup at all.
  return bookStorage();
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
    (store) => rowsIn(store.data) > 0 && !store.key.startsWith('qy.settings.'),
  );
}

export function bookBytes(storage: BookStorage): number {
  let total = 0;
  for (const key of bookKeys(storage)) total += (storage.getItem(key) ?? '').length + key.length;
  return total;
}

/**
 * The prefix a restore stages its keys under. It deliberately does not match KEY_PATTERN, so a staged key is never
 * mistaken for part of the book: not by a backup, not by an export, not by the next restore.
 */
export const STAGE_PREFIX = 'qy.stage~';
/** One key saying a swap is in progress, and what it is swapping. */
export const STAGE_MARKER = 'qy.stage~marker';

/**
 * Why a backup may not be written from this snapshot, or null when it may.
 *
 * A backup that silently leaves out a table is worse than no backup: it looks like a complete copy of the book and
 * restores as one. An empty book is refused for the same reason - it would overwrite a real book with nothing.
 */
export function backupRefusalFor(snapshot: BookSnapshot): 'unreadable' | 'empty' | null {
  if (snapshot.unreadable.length > 0) return 'unreadable';
  if (snapshot.stores.length === 0) return 'empty';
  return null;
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

  // A swap that was interrupted last time is finished first, so this restore starts from one book and not from two.
  recoverInterruptedSwap(storage);

  const incoming = stores.filter((store) => !isDeviceKey(store.key));
  const previous = readBook(storage, now);
  const previousKeys = bookKeys(storage).filter((key) => !isDeviceKey(key));

  // 1. Stage the new book beside the old one. Nothing the merchant can see has changed yet.
  for (const store of incoming) {
    storage.setItem(STAGE_PREFIX + store.key, JSON.stringify({ v: store.v, data: store.data }));
  }
  // 2. Read it back before anything is destroyed. A restore that cannot be read back is refused here, with the old
  //    book still whole.
  for (const store of incoming) {
    if (storage.getItem(STAGE_PREFIX + store.key) === null) {
      throw new BackupRefusal('bad-payload', 'staged key did not read back: ' + store.key);
    }
  }
  // 3. Say what is about to happen. From here a kill is recoverable: the marker names the new keys and the old ones.
  storage.setItem(
    STAGE_MARKER,
    JSON.stringify({ keys: incoming.map((store) => store.key), previous: previousKeys, at: now }),
  );
  // 4. Swap one key at a time, in an order recovery can finish: drop an old key only when the new book does not have
  //    it, and copy a staged key before deleting the staged copy.
  for (const key of previousKeys) {
    if (!incoming.some((store) => store.key === key)) storage.removeItem(key);
  }
  let written = 0;
  for (const store of incoming) {
    const staged = storage.getItem(STAGE_PREFIX + store.key);
    if (staged === null) continue;
    storage.setItem(store.key, staged);
    storage.removeItem(STAGE_PREFIX + store.key);
    written += 1;
  }
  // 5. The marker goes last: while it is there, the next launch knows to finish the job.
  storage.removeItem(STAGE_MARKER);
  return { previous, written, removed: previousKeys.length };
}

export interface SwapRecovery {
  /** True when a marker was found and the swap was finished. */
  readonly recovered: boolean;
  readonly keys: number;
}

/**
 * Finish a swap that was interrupted, or clear the staging a restore left behind before it ever started.
 *
 * Called at launch and at the start of a restore. Finishing is safe to repeat: a key whose staged copy is gone was
 * already swapped, and a key whose staged copy is still there is written again with the same bytes.
 */
export function recoverInterruptedSwap(storage: BookStorage): SwapRecovery {
  let recovered = false;
  let keys = 0;
  const marker = storage.getItem(STAGE_MARKER);
  if (marker !== null) {
    let plan: { keys?: unknown; previous?: unknown } = {};
    try {
      plan = JSON.parse(marker) as { keys?: unknown; previous?: unknown };
    } catch {
      plan = {};
    }
    const isSafeBookKey = (key: unknown): key is string =>
      typeof key === 'string' && KEY_PATTERN.test(key) && !isDeviceKey(key);
    const incoming = Array.isArray(plan.keys) ? plan.keys.filter(isSafeBookKey) : [];
    const previous = Array.isArray(plan.previous) ? plan.previous.filter(isSafeBookKey) : [];
    // Old keys the new book does not have go only after the new book is on the device.
    for (const key of previous) {
      if (!incoming.includes(key) && storage.getItem(STAGE_PREFIX + key) === null) storage.removeItem(key);
    }
    for (const key of incoming) {
      const staged = storage.getItem(STAGE_PREFIX + key);
      if (staged === null) continue;
      storage.setItem(key, staged);
      storage.removeItem(STAGE_PREFIX + key);
      keys += 1;
    }
    storage.removeItem(STAGE_MARKER);
    recovered = true;
  }
  // Staging left by a restore that died before its marker: the old book is still whole, so the staging is just litter.
  for (const key of [...storage.keys()]) {
    if (key.startsWith(STAGE_PREFIX)) storage.removeItem(key);
  }
  return { recovered, keys };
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
  const business = stores.find((store) => store.key === 'qy.settings.business');
  if (business === undefined) return null;
  const data = business.data;
  if (typeof data !== 'object' || data === null) return null;
  const fields = data as { name?: unknown; defaultCurrency?: unknown; country?: unknown };
  const prefs = stores.find((store) => store.key === 'qy.settings.prefs');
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
