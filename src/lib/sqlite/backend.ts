/**
 * The phone's book, behind the storage edge.
 *
 * src/lib/storage.ts is synchronous on purpose: a screen asks a store for its value while it renders, and a
 * store cannot wait for a database in the middle of a render. SQLite is asynchronous. So this backend holds
 * the whole table in memory and does two things with it:
 *  - a read is served from memory, which is why a screen never waits;
 *  - a write lands in memory at once and is queued for the database, in the order it was made, so a write the
 *    merchant just made is visible to the next screen and reaches the disk behind it.
 *
 * The in-memory copy is not a cache with a lifetime: it is the whole book, read once at launch by load() and
 * kept true by every write. The book is a few thousand rows at most (a merchant's year of entries), and the
 * alternative, reading the database inside a render, cannot be done synchronously at all.
 *
 * A failed write keeps its value in memory and is reported through lastError() rather than thrown at a screen:
 * the edge's contract is that nothing throws while a merchant is typing. What a failed write must not do is
 * disappear silently, so the error stays until a write succeeds.
 */
import type { StorageBackend } from '../storage';
import type { SqlDriver, SqlValue } from './driver';

export interface SqliteBackend extends StorageBackend {
  readonly kind: 'sqlite';
  /** Reads the whole table into memory. Called once, before the backend is handed to the stores. */
  load(): Promise<void>;
  /** Every key the book holds. */
  keys(): readonly string[];
  /** Resolves when every write queued so far has reached the database. */
  flush(): Promise<void>;
  /** The last write that did not reach the disk, or null. Cleared by the next write that lands. */
  lastError(): Error | null;
  /** Waits for the queue, then closes the connection. */
  close(): Promise<void>;
}

/** OR REPLACE, not ON CONFLICT: Android 7 ships SQLite 3.9, which has no upsert, and minSdk is 24. */
const UPSERT = 'INSERT OR REPLACE INTO qy_store (key, value, updated_at) VALUES (?, ?, ?)';
const DELETE = 'DELETE FROM qy_store WHERE key = ?';
const SELECT_ALL = 'SELECT key, value FROM qy_store';

export interface SqliteBackendOptions {
  readonly now?: () => number;
}

function asError(value: unknown): Error {
  return value instanceof Error ? value : new Error(String(value));
}

export function createSqliteBackend(driver: SqlDriver, options: SqliteBackendOptions = {}): SqliteBackend {
  const now = options.now ?? Date.now;
  const rows = new Map<string, string>();
  let queue: Promise<void> = Promise.resolve();
  // A failure belongs to the key that failed. A later write of a different key landing does not make the failed one
  // safe, so it must not clear it: that is exactly how a screen ends up showing a saved-looking row that is not there.
  const failures = new Map<string, Error>();
  let lastFailedKey: string | null = null;

  const write = async (key: string, sql: string, params: readonly SqlValue[]): Promise<void> => {
    const landed = (): void => {
      failures.delete(key);
      if (lastFailedKey === key) lastFailedKey = null;
    };
    try {
      await driver.run(sql, params);
      landed();
    } catch {
      // One retry: a locked or busy database is the usual reason, and the second attempt usually lands.
      try {
        await driver.run(sql, params);
        landed();
      } catch (error) {
        failures.set(key, asError(error));
        lastFailedKey = key;
      }
    }
  };

  const enqueue = (key: string, sql: string, params: readonly SqlValue[]): void => {
    queue = queue.then(() => write(key, sql, params));
  };

  return {
    kind: 'sqlite',

    async load(): Promise<void> {
      const found = await driver.all<{ key: string; value: string }>(SELECT_ALL);
      rows.clear();
      for (const row of found) rows.set(String(row['key']), String(row['value']));
    },

    getItem(key: string): string | null {
      return rows.get(key) ?? null;
    },

    setItem(key: string, value: string): void {
      rows.set(key, value);
      enqueue(key, UPSERT, [key, value, now()]);
    },

    removeItem(key: string): void {
      rows.delete(key);
      enqueue(key, DELETE, [key]);
    },

    keys(): readonly string[] {
      return Array.from(rows.keys());
    },

    async flush(): Promise<void> {
      await queue;
    },

    lastError(): Error | null {
      return lastFailedKey === null ? null : (failures.get(lastFailedKey) ?? null);
    },

    lastFailure(): { readonly key: string; readonly error: Error } | null {
      if (lastFailedKey === null) return null;
      const error = failures.get(lastFailedKey);
      return error === undefined ? null : { key: lastFailedKey, error };
    },

    failureFor(key: string): Error | null {
      return failures.get(key) ?? null;
    },

    async close(): Promise<void> {
      await queue;
      await driver.close();
    },
  };
}
