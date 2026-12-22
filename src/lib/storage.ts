/**
 * The one storage API of the app. Everything a feature keeps between launches goes through defineStore().
 *
 * Shape on disk: one localStorage key per store, holding {"v": <version>, "data": ...}.
 *   - A store declares its own version. When the stored version is lower, migrate() turns the old payload
 *     into the current shape; without a migrate the store falls back to its initial value rather than
 *     handing a feature data it cannot read.
 *   - validate() runs on every read. A payload that fails it is treated as absent (initial value), never
 *     passed through half-valid.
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

export interface Store<T> {
  readonly key: string;
  get(): T;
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
  let cached: T | undefined;
  let cachedRaw: string | null = null;

  const parse = (raw: string | null): T => {
    if (raw === null) return options.initial();
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return options.initial();
    }
    if (!isEnvelope(parsed)) return options.initial();
    let value: unknown = parsed.data;
    if (parsed.v !== options.version) {
      if (!options.migrate || typeof parsed.v !== 'number') return options.initial();
      try {
        value = options.migrate(parsed.data, parsed.v);
      } catch {
        return options.initial();
      }
    }
    if (options.validate && !options.validate(value)) return options.initial();
    return value as T;
  };

  const notify = (value: T): void => {
    for (const listener of listeners) listener(value);
  };

  const store: Store<T> = {
    key,
    get(): T {
      const raw = backend.getItem(key);
      if (cached !== undefined && raw === cachedRaw) return cached;
      const value = parse(raw);
      cached = value;
      cachedRaw = raw;
      return value;
    },
    set(value: T): void {
      if (options.validate && !options.validate(value)) {
        throw new TypeError('refusing to store a value that fails the store validator: ' + key);
      }
      const envelope: Envelope = { v: options.version, data: value };
      const raw = JSON.stringify(envelope);
      backend.setItem(key, raw);
      cached = value;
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
      backend.removeItem(key);
      cached = undefined;
      cachedRaw = null;
      notify(options.initial());
    },
  };

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    globalThis.window.addEventListener('storage', (event) => {
      if (event.key !== key) return;
      cached = undefined;
      cachedRaw = null;
      notify(store.get());
    });
  }

  return store;
}
