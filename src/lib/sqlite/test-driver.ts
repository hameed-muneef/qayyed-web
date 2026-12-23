/**
 * A real SQLite for the unit tests, over Node's own driver.
 *
 * The phone runs the same statements through the Capacitor plugin (capacitor-driver.ts). Both sides satisfy
 * SqlDriver, which is the whole point of that seam: what these tests exercise is the SQL this app writes, not a
 * mock of it.
 */
import { DatabaseSync } from 'node:sqlite';
import type { SqlDriver, SqlValue } from './driver';

export function createNodeDriver(path = ':memory:'): SqlDriver {
  const database = new DatabaseSync(path);

  return {
    async exec(sql: string): Promise<void> {
      database.exec(sql);
    },
    async all<T extends Record<string, unknown>>(
      sql: string,
      params: readonly SqlValue[] = [],
    ): Promise<T[]> {
      return database.prepare(sql).all(...params) as T[];
    },
    async run(sql: string, params: readonly SqlValue[] = []): Promise<number> {
      return Number(database.prepare(sql).run(...params).changes ?? 0);
    },
    async begin(): Promise<void> {
      database.exec('BEGIN');
    },
    async commit(): Promise<void> {
      database.exec('COMMIT');
    },
    async rollback(): Promise<void> {
      database.exec('ROLLBACK');
    },
    async close(): Promise<void> {
      database.close();
    },
  };
}

/** A driver whose writes always fail, for the case where the device refuses to keep a write. */
export function createFailingDriver(inner: SqlDriver): SqlDriver {
  return {
    ...inner,
    async run(sql: string, params: readonly SqlValue[] = []): Promise<number> {
      if (sql.startsWith('INSERT') || sql.startsWith('DELETE')) throw new Error('the disk is full');
      return inner.run(sql, params);
    },
  };
}

/** localStorage, as a plain object the carry-over can be handed. */
export function createMemorySource(seed: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(seed));
  return {
    map,
    keys: () => Array.from(map.keys()),
    getItem: (key: string) => map.get(key) ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}
