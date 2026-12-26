/**
 * Where the book lives, decided once per launch.
 *
 * On the phone, the book is a SQLite database in the app's own storage, and this module opens it, brings its
 * schema up to date, moves a device's old localStorage book into it the first time, and then hands the stores
 * the backend they will use.
 *
 * In a browser it does nothing at all: localStorage stays the backend, exactly as before. That path is for the
 * dev server, the browser tests and the web build, and it is a convenience, not the product. The product's
 * persistence is the phone's SQLite.
 *
 * The one thing that can go wrong here and must not throw at a merchant: the database will not open (a plugin
 * that did not link, a file the device refuses). The app then runs on memory for that session and the report
 * says so, so nothing is written to the wrong place and no screen crashes. What that costs is that the session's
 * writes do not survive a restart, and the report carries that as an error rather than hiding it.
 */
import { createMemoryBackend, setStorageBackend, type StorageBackend } from '../storage';
import { createSqliteBackend, type SqliteBackend } from './backend';
import { openDeviceDriver } from './capacitor-driver';
import { carryOverFromLocalStorage, type CarryOverResult, type KeyValueSource } from './carryover';
import type { SqlDriver } from './driver';
import { migrate } from './schema';

export type StorageKind = 'sqlite' | 'local' | 'memory';

/**
 * A backend that keeps the book for this session only, and says so on every write. A book that cannot reach the
 * device must not look like a working one: the session's rows are real to the merchant, and every one of them is
 * gone after a restart.
 */
function memoryOnlyBackend(message: string): StorageBackend {
  const memory = createMemoryBackend();
  const failure = new Error(message);
  return { ...memory, lastError: () => failure };
}

export interface StorageReport {
  /** 'sqlite' on a phone, 'local' in a browser, 'memory' when the device's database could not be opened. */
  readonly kind: StorageKind;
  /** The schema version the database is at, on the device. */
  readonly schemaVersion?: number;
  /** What the one-time move out of localStorage did, on the device. */
  readonly carriedOver?: CarryOverResult;
  /** Why the device's database was not used, when it was not. */
  readonly error?: string;
}

export interface PrepareOptions {
  /** True on the phone. Defaults to Capacitor's own answer. */
  readonly onDevice?: () => boolean | Promise<boolean>;
  /** Opens the database. Defaults to the Capacitor SQLite plugin. */
  readonly openDriver?: () => Promise<SqlDriver>;
  /** The old book to move. Defaults to this browser's localStorage. */
  readonly localSource?: () => KeyValueSource | null;
  readonly now?: () => number;
}

let prepared: Promise<StorageReport> | null = null;

/** The app's entry point: the first launch decides once, and every later caller gets the same answer. */
export function prepareStorage(options: PrepareOptions = {}): Promise<StorageReport> {
  if (prepared === null) prepared = runStoragePrepare(options);
  return prepared;
}

/** The work behind prepareStorage, exported so a test can drive one launch at a time. */
export async function runStoragePrepare(options: PrepareOptions = {}): Promise<StorageReport> {
  const onDevice = options.onDevice ?? isDevice;
  if (!(await onDevice())) return { kind: 'local' };

  try {
    const driver = await (options.openDriver ?? openDeviceDriver)();
    const schema = await migrate(driver);
    const carriedOver = await carryOverFromLocalStorage(
      driver,
      (options.localSource ?? browserLocalStorage)(),
      { now: options.now },
    );
    const backend: SqliteBackend = createSqliteBackend(driver, { now: options.now });
    await backend.load();
    setStorageBackend(backend);
    return { kind: 'sqlite', schemaVersion: schema.version, carriedOver };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    setStorageBackend(memoryOnlyBackend(message));
    return { kind: 'memory', error: message };
  }
}

async function isDevice(): Promise<boolean> {
  try {
    const { Capacitor } = await import('@capacitor/core');
    return Capacitor.isNativePlatform();
  } catch {
    // A browser that could not load the bridge is still a browser, and its book is still in localStorage.
    return false;
  }
}

function browserLocalStorage(): KeyValueSource | null {
  if (typeof localStorage === 'undefined') return null;
  const local = localStorage;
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
    removeItem: (key) => local.removeItem(key),
  };
}
