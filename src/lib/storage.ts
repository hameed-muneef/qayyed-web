/**
 * The one storage API of the app. Everything a feature keeps between launches goes through defineStore().
 *
 * Shape on disk: one localStorage key per store, holding {"v": <version>, "data": ...}.
 *   - A store declares its own version. When the stored version is lower, migrate() turns the old payload
 *     into the current shape; without a migrate the store falls back to its initial value rather than
 *     handing a feature data it cannot read.
 *   - validate() runs on every read. A payload that fails it is never passed through half-valid: get()
 *     returns initial() so a screen cannot crash, and readState() reports 'unreadable' so a screen that
 *     shows a money figure can tell "no book yet" from "the book is damaged" instead of showing a silent zero.
 *   - A feature owns its keys. Nobody else reads or writes them: cross-feature data goes through the
 *     selectors in src/domain, not through another feature's store.
 *
 * Keys are namespaced qy.<area>.<name>. The area is the feature folder name.
 *
 * The browser may refuse localStorage (private mode, quota). Reads and writes then go to memory for the
 * rest of the session so the app keeps working; nothing here throws at a screen.
 *
 * Where the bytes actually sit is a backend, and it is decided once per launch by src/lib/sqlite: on the phone
 * the same keys and the same envelopes are rows in a SQLite database, in a browser they are localStorage keys.
 * Nothing in this file, and nothing above it, is different between the two.
 */

import { noteWrite, reportWriteRefused } from './saveHealth';

export interface StoreOptions<T> {
  /** Bump when the stored shape changes, and add a migrate() for the step. */
  readonly version: number;
  /** The value a book starts with, or what a store falls back to when nothing readable is stored. */
  readonly initial: () => T;
  /** Turns a payload written at `fromVersion` into the current shape. Throw to refuse it. */
  readonly migrate?: (raw: unknown, fromVersion: number) => T;
  /** Structural check of a stored payload. */
  readonly validate?: (value: unknown) => value is T;
}

/** What a read found on disk. 'absent' is an empty key, 'ok' is a payload that passed validate, and
 * 'unreadable' is a key that is there but cannot be used: not JSON, not an envelope, a version this build
 * cannot migrate, or a payload that fails validate. */
export type StoreReadState = 'absent' | 'ok' | 'unreadable';

export interface Store<T> {
  readonly key: string;
  /** The stored value, or initial() when there is none or it cannot be read. Never throws. */
  get(): T;
  /** What the last read found. A screen that shows a money figure asks this before showing a zero. */
  readState(): StoreReadState;
  /**
   * Writes the value. Refused, with nothing written, when the stored bytes could not be read: a book this build
   * cannot read must not be replaced by the first save that lands on top of it.
   */
  set(value: T): void;
  update(updater: (current: T) => T): T;
  /** False when the stored bytes could not be read, so every write to this store is refused until they are replaced. */
  isWritable(): boolean;
  /**
   * Writes over bytes that could not be read. The only two callers this is meant for: a restore, and a merchant who
   * has been told the book is damaged and chose to start it over. Nothing else may destroy a damaged book.
   */
  replaceUnreadable(value: T): void;
  /** Notified after every write through this store, and on a write from another tab. */
  subscribe(listener: (value: T) => void): () => void;
  /** Forget the stored value; the next get() returns initial(). */
  clear(): void;
}

interface Envelope {
  v: number;
  data: unknown;
}

/** Where a store keeps its bytes. The browser uses localStorage; tests and a refused browser use memory; on the
 * phone it is SQLite (src/lib/sqlite). */
export interface StorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** Every key this backend holds. Optional: a backend that cannot enumerate says so by not having it. */
  keys?(): readonly string[];
  /** The last write that did not reach the disk, or null. Optional: a backend with nothing queued says so by
   * not having it. A store reports it through src/lib/saveHealth so a screen can tell the merchant. */
  lastError?(): Error | null;
  /** Which key that failure belongs to. A screen that saved one row asks about that row, not the whole book. */
  lastFailure?(): { readonly key: string; readonly error: Error } | null;
  /** The failure for one key, if that key's last write did not reach the disk. */
  failureFor?(key: string): Error | null;
  /** Resolves when every write queued so far has reached the disk. Optional, like lastError. */
  flush?(): Promise<void>;
}

export function createMemoryBackend(): StorageBackend {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    keys: () => Array.from(map.keys()),
  };
}

function browserBackend(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

const fallbackBackend = createMemoryBackend();

/** The keys localStorage holds right now, for a caller that needs to walk the whole book. */
function localKeys(): string[] {
  const local = browserBackend();
  if (!local) return [];
  try {
    const out: string[] = [];
    for (let index = 0; index < local.length; index += 1) {
      const key = local.key(index);
      if (key !== null) out.push(key);
    }
    return out;
  } catch {
    return [];
  }
}

/** localStorage when the browser allows it, memory otherwise, so a refused write never throws at a screen. */
// One entry per key that is currently unwritten. A save can fail on the row and on its photo, and a screen that
// wrote both needs to hear about either one, so the record is a map rather than a single last failure.
const localWriteErrors = new Map<string, Error>();
let lastFailedKey: string | null = null;

const defaultBackend: StorageBackend = {
  lastError: () => (lastFailedKey === null ? null : (localWriteErrors.get(lastFailedKey) ?? null)),
  lastFailure: () => {
    if (lastFailedKey === null) return null;
    const error = localWriteErrors.get(lastFailedKey);
    return error === undefined ? null : { key: lastFailedKey, error };
  },
  failureFor: (key) => localWriteErrors.get(key) ?? null,
  getItem: (key) => {
    const local = browserBackend();
    if (local) {
      try {
        const value = local.getItem(key);
        if (value !== null) return value;
      } catch {
        /* storage read refused: fall back to memory */
      }
    }
    return fallbackBackend.getItem(key);
  },
  setItem: (key, value) => {
    const local = browserBackend();
    if (local) {
      try {
        local.setItem(key, value);
        fallbackBackend.removeItem(key);
        // Only a later write of the same key makes that key safe again.
        localWriteErrors.delete(key);
        if (lastFailedKey === key) lastFailedKey = null;
        return;
      } catch (error) {
        // Quota or a refused write: the value stays in memory for this session, and the failure is recorded so a
        // screen can say the row is not on the device instead of showing it as saved.
        localWriteErrors.set(key, error instanceof Error ? error : new Error(String(error)));
        lastFailedKey = key;
      }
    }
    fallbackBackend.setItem(key, value);
  },
  removeItem: (key) => {
    const local = browserBackend();
    if (local) {
      try {
        local.removeItem(key);
      } catch {
        /* ignore refusal */
      }
    }
    fallbackBackend.removeItem(key);
  },
  keys: () => Array.from(new Set([...localKeys(), ...(fallbackBackend.keys?.() ?? [])])),
};

export const DEFAULT_BOOK_ID = 'default';
const BOOK_ID_PATTERN = /^[a-z0-9]{1,24}$/;
const DEVICE_KEY_PREFIXES = ['qy.prefs.', 'qy.backup.', 'qy.books.', 'qy.voice.'] as const;
const ACTIVE_BOOK_KEY = 'qy.books.active';

/** True for keys that belong to a single book rather than to the whole device. */
export function isBookScopedKey(key: string): boolean {
  if (!key.startsWith('qy.')) return false;
  if (key.startsWith('qy.b.')) return false;
  return !DEVICE_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}

/** Maps a canonical store key to the physical key for a given book. The default book keeps exact legacy keys. */
export function storageKeyForBook(bookId: string, canonicalKey: string): string {
  if (bookId === DEFAULT_BOOK_ID || !isBookScopedKey(canonicalKey)) return canonicalKey;
  return 'qy.b.' + bookId + '.' + canonicalKey.slice(3);
}

/** Maps a physical key back to its canonical store key if it belongs to `bookId`, else null. */
export function canonicalKeyForBook(bookId: string, physicalKey: string): string | null {
  if (bookId === DEFAULT_BOOK_ID) {
    if (physicalKey.startsWith('qy.b.')) return null;
    return physicalKey;
  }
  if (!physicalKey.startsWith('qy.b.')) {
    return isBookScopedKey(physicalKey) ? null : physicalKey;
  }
  const prefix = 'qy.b.' + bookId + '.';
  if (!physicalKey.startsWith(prefix)) return null;
  return 'qy.' + physicalKey.slice(prefix.length);
}

function readStoredBookId(backend: StorageBackend): string {
  const raw = backend.getItem(ACTIVE_BOOK_KEY);
  if (raw !== null && BOOK_ID_PATTERN.test(raw)) return raw;
  return DEFAULT_BOOK_ID;
}

/**
 * Where the stores actually keep their bytes. Every store is created when its feature module is first imported,
 * which is before the phone's database has been opened (opening it is asynchronous), so a store must not
 * capture a backend: it asks this one at each read and write, and the launch swaps what it points at once.
 */
let activeBackend: StorageBackend = defaultBackend;
let currentBookId: string = readStoredBookId(defaultBackend);
const storeRefreshers = new Set<() => void>();

/** Returns the ID of the currently open book ('default' for the primary book). */
export function activeBookId(): string {
  return currentBookId;
}

/** Switches the active book and refreshes every book-scoped store in place without reloading the page. */
export function setActiveBookId(nextBookId: string): void {
  if (!BOOK_ID_PATTERN.test(nextBookId)) {
    throw new TypeError('invalid book id: ' + nextBookId);
  }
  const changed = nextBookId !== currentBookId;
  currentBookId = nextBookId;
  activeBackend.setItem(ACTIVE_BOOK_KEY, nextBookId);
  if (changed) {
    for (const refresh of storeRefreshers) refresh();
  }
}

/** Refreshes all stores from the active backend (useful after a full book restore). */
export function refreshAllStores(): void {
  for (const refresh of storeRefreshers) refresh();
}

/** Called once by src/lib/sqlite when the launch has decided where the book lives. */
export function setStorageBackend(backend: StorageBackend): void {
  activeBackend = backend;
  currentBookId = readStoredBookId(backend);
  for (const refresh of storeRefreshers) refresh();
}

export function activeStorageBackend(): StorageBackend {
  return activeBackend;
}

const lateBackend: StorageBackend = {
  // The book's own backend answers for itself: this wrapper only maps the key, and a screen asking "did the last
  // write land" has to reach the backend that actually took it.
  lastError: () => activeBackend.lastError?.() ?? null,
  lastFailure: () => activeBackend.lastFailure?.() ?? null,
  failureFor: (key) => activeBackend.failureFor?.(key) ?? null,
  flush: async () => {
    const flush = activeBackend.flush;
    if (typeof flush === 'function') await flush.call(activeBackend);
  },
  getItem: (key) => activeBackend.getItem(storageKeyForBook(currentBookId, key)),
  setItem: (key, value) => {
    activeBackend.setItem(storageKeyForBook(currentBookId, key), value);
  },
  removeItem: (key) => {
    activeBackend.removeItem(storageKeyForBook(currentBookId, key));
  },
  keys: () => {
    const rawKeys = activeBackend.keys?.() ?? [];
    const out: string[] = [];
    for (const physical of rawKeys) {
      const canonical = canonicalKeyForBook(currentBookId, physical);
      if (canonical !== null) out.push(canonical);
    }
    return out;
  },
};

/**
 * The whole active book as one thing: every key the active book holds, read and written as canonical keys
 * so backup and restore work cleanly on whichever book is open without touching sibling books.
 */
export interface BookStorageView {
  keys(): readonly string[];
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  /** Resolves when a write has reached the device's disk. Immediate on the browser backend. */
  flush(): Promise<void>;
}

export function bookStorage(): BookStorageView {
  return {
    keys: () => lateBackend.keys?.() ?? [],
    getItem: (key) => lateBackend.getItem(key),
    setItem: (key, value) => {
      lateBackend.setItem(key, value);
    },
    removeItem: (key) => {
      lateBackend.removeItem(key);
    },
    flush: async () => {
      const flush = (activeBackend as { flush?: () => Promise<void> }).flush;
      if (typeof flush === 'function') await flush.call(activeBackend);
    },
  };
}

/**
 * Resolves when every write handed to the backend so far has reached the device. A screen that is about to tell a
 * merchant "saved" waits for this first, and then asks writeFailureFor() about the row it wrote.
 *
 * The durable-save invariant, for every path that records money (the entry sheet, the voice batch, and anything
 * added later):
 *   1. the row is written with an id the caller minted once, so a retry replaces it instead of adding a second one;
 *   2. nothing is shown or spoken as saved until settleWrites() has resolved;
 *   3. the confirmation is conditional on writeFailureFor(that row's key) being null;
 *   4. on a failure the input stays where it is, the id is kept, and the retry is the same write again.
 * A test for one of those four is not a test of the others: the E2E covers 1-4 for the sheet, and the unit tests
 * cover the primitives each path shares.
 */
export async function settleWrites(): Promise<void> {
  const flush = activeBackend.flush;
  if (typeof flush === 'function') await flush.call(activeBackend);
}

/** The error for this key, if its last write did not reach the device. Null when it did, or when nothing is known. */
export function writeFailureFor(key: string): Error | null {
  const physical = storageKeyForBook(currentBookId, key);
  return activeBackend.failureFor?.(physical) ?? activeBackend.failureFor?.(key) ?? null;
}

function isEnvelope(value: unknown): value is Envelope {
  return typeof value === 'object' && value !== null && 'v' in value && 'data' in value;
}

export function defineStore<T>(
  key: string,
  options: StoreOptions<T>,
  backend: StorageBackend = lateBackend,
): Store<T> {
  const listeners = new Set<(value: T) => void>();
  let cached: ReadResult | undefined;
  let cachedRaw: string | null = null;

  interface ReadResult {
    readonly state: StoreReadState;
    readonly value: T;
  }

  const unreadable = (): ReadResult => ({ state: 'unreadable', value: options.initial() });

  /**
   * Reads one payload and says what it found. get() and readState() both go through here, so they can never
   * disagree about the same bytes.
   */
  const read = (raw: string | null): ReadResult => {
    if (raw === null) return { state: 'absent', value: options.initial() };
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return unreadable();
    }
    if (!isEnvelope(parsed)) return unreadable();
    let value: unknown = parsed.data;
    if (parsed.v !== options.version) {
      if (!options.migrate || typeof parsed.v !== 'number') return unreadable();
      try {
        value = options.migrate(parsed.data, parsed.v);
      } catch {
        return unreadable();
      }
    }
    if (options.validate && !options.validate(value)) return unreadable();
    return { state: 'ok', value: value as T };
  };

  const current = (): ReadResult => {
    const raw = backend.getItem(key);
    if (cached !== undefined && raw === cachedRaw) return cached;
    const result = read(raw);
    cached = result;
    cachedRaw = raw;
    return result;
  };

  const notify = (value: T): void => {
    for (const listener of listeners) listener(value);
  };

  const write = (value: T): void => {
    if (options.validate && !options.validate(value)) {
      throw new TypeError('refusing to store a value that fails the store validator: ' + key);
    }
    const envelope: Envelope = { v: options.version, data: value };
    const raw = JSON.stringify(envelope);
    backend.setItem(key, raw);
    noteWrite(backend);
    cached = { state: 'ok', value };
    cachedRaw = raw;
    notify(value);
  };

  const store: Store<T> = {
    key,
    get(): T {
      return current().value;
    },
    readState(): StoreReadState {
      return current().state;
    },
    set(value: T): void {
      // A payload this build could not read is left exactly as it is. Writing over it would turn "the book could not
      // be read" into "the book is empty", and the merchant would never learn which one happened.
      if (current().state === 'unreadable') {
        reportWriteRefused(key);
        return;
      }
      write(value);
    },
    isWritable(): boolean {
      return current().state !== 'unreadable';
    },
    replaceUnreadable(value: T): void {
      write(value);
    },
    update(updater: (current: T) => T): T {
      const next = updater(store.get());
      store.set(next);
      return next;
    },
    subscribe(listener: (value: T) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    clear(): void {
      backend.removeItem(key);
      noteWrite(backend);
      cached = undefined;
      cachedRaw = null;
      notify(options.initial());
    },
  };

  if (backend === lateBackend) {
    storeRefreshers.add(() => {
      cached = undefined;
      cachedRaw = null;
      notify(store.get());
    });
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    globalThis.window.addEventListener('storage', (event) => {
      const expected = storageKeyForBook(currentBookId, key);
      if (event.key !== key && event.key !== expected) return;
      cached = undefined;
      cachedRaw = null;
      notify(store.get());
    });
  }

  return store;
}
