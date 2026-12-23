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
 */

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
  set(value: T): void;
  update(updater: (current: T) => T): T;
  /** Notified after every write through this store, and on a write from another tab. */
  subscribe(listener: (value: T) => void): () => void;
  /** Forget the stored value; the next get() returns initial(). */
  clear(): void;
}

interface Envelope {
  v: number;
  data: unknown;
}

/** Where a store keeps its bytes. The browser uses localStorage; tests and a refused browser use memory. */
export interface StorageBackend {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * The book a store belongs to. The two books are isolated in storage, the way the Compose app keeps two
 * databases: every book store lives under qy.business.* or qy.personal.*, and nothing is shared between them
 * but the install-level preferences (the lock, the font size, and which book is open).
 */
export type Book = 'business' | 'personal';

/** Install-level keys: the same in both books. Everything else is per book. */
const SHARED_KEYS: ReadonlySet<string> = new Set(['qy.settings.prefs']);

let book: Book = 'business';

export function setBook(next: Book): void {
  book = next;
}

export function currentBook(): Book {
  return book;
}

/** The key a store's bytes actually live under, for the book that is open. */
export function bookKey(key: string): string {
  if (SHARED_KEYS.has(key)) return key;
  const rest = key.startsWith('qy.') ? key.slice(3) : key;
  return 'qy.' + book + '.' + rest;
}

/** Whether a book has ever been opened on this device: it has at least one key of its own. */
export function bookExists(mode: Book): boolean {
  try {
    const local = globalThis.localStorage;
    if (local === undefined || local === null) return false;
    const prefix = 'qy.' + mode + '.';
    for (let index = 0; index < local.length; index += 1) {
      const key = local.key(index);
      if (key !== null && key.startsWith(prefix)) return true;
    }
    return false;
  } catch {
    return false;
  }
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
  };
}

function browserBackend(): StorageBackend | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const probe = '__qy_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    return null;
  }
}

const fallbackBackend = createMemoryBackend();

/** localStorage when the browser allows it, memory otherwise, so a refused write never throws at a screen. */
const defaultBackend: StorageBackend = {
  getItem: (key) => {
    const local = browserBackend();
    const value = local?.getItem(key) ?? null;
    return value ?? fallbackBackend.getItem(key);
  },
  setItem: (key, value) => {
    const local = browserBackend();
    if (local) {
      try {
        local.setItem(key, value);
        return;
      } catch {
        /* quota or refused: keep it in memory for this session */
      }
    }
    fallbackBackend.setItem(key, value);
  },
  removeItem: (key) => {
    browserBackend()?.removeItem(key);
    fallbackBackend.removeItem(key);
  },
};

function isEnvelope(value: unknown): value is Envelope {
  return typeof value === 'object' && value !== null && 'v' in value && 'data' in value;
}

export function defineStore<T>(
  key: string,
  options: StoreOptions<T>,
  backend: StorageBackend = defaultBackend,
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

  const physicalKey = (): string => bookKey(key);

  /**
   * A book that predates the split kept its rows under the bare key. Those rows are the business book
   * (Mode.kt:8: an existing install is the shop's book, with no migration), so the first read of the
   * namespaced business key copies them across instead of showing an empty book.
   */
  const readRaw = (): string | null => {
    const namespaced = backend.getItem(physicalKey());
    if (namespaced !== null) return namespaced;
    if (SHARED_KEYS.has(key) || currentBook() !== 'business') return null;
    const legacy = backend.getItem(key);
    if (legacy === null) return null;
    backend.setItem(physicalKey(), legacy);
    return legacy;
  };

  const current = (): ReadResult => {
    const raw = readRaw();
    if (cached !== undefined && raw === cachedRaw) return cached;
    const result = read(raw);
    cached = result;
    cachedRaw = raw;
    return result;
  };

  const notify = (value: T): void => {
    for (const listener of listeners) listener(value);
  };

  const store: Store<T> = {
    get key(): string {
      return physicalKey();
    },
    get(): T {
      return current().value;
    },
    readState(): StoreReadState {
      return current().state;
    },
    set(value: T): void {
      if (options.validate && !options.validate(value)) {
        throw new TypeError('refusing to store a value that fails the store validator: ' + key);
      }
      const envelope: Envelope = { v: options.version, data: value };
      const raw = JSON.stringify(envelope);
      backend.setItem(physicalKey(), raw);
      cached = { state: 'ok', value };
      cachedRaw = raw;
      notify(value);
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
      backend.removeItem(physicalKey());
      cached = undefined;
      cachedRaw = null;
      notify(options.initial());
    },
  };

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    globalThis.window.addEventListener('storage', (event) => {
      if (event.key !== physicalKey()) return;
      cached = undefined;
      cachedRaw = null;
      notify(store.get());
    });
  }

  return store;
}
