import { describe, expect, it } from 'vitest';
import { defineStore } from '../storage';
import { createSqliteBackend } from './backend';
import type { SqlDriver } from './driver';
import { migrate } from './schema';
import { createFailingDriver, createNodeDriver } from './test-driver';

interface Row {
  readonly id: string;
  readonly amountMinor: number;
}

function isRowList(value: unknown): value is Row[] {
  return (
    Array.isArray(value) &&
    value.every(
      (row) =>
        typeof row === 'object' &&
        row !== null &&
        typeof (row as Row).id === 'string' &&
        Number.isInteger((row as Row).amountMinor),
    )
  );
}

/** A driver that fails the first write and then behaves, for the retry. */
function failOnce(inner: SqlDriver): SqlDriver {
  let failed = false;
  return {
    ...inner,
    async run(sql: string, params: readonly (string | number | null)[] = []): Promise<number> {
      if (!failed) {
        failed = true;
        throw new Error('database is locked');
      }
      return inner.run(sql, params);
    },
  };
}

async function openBackend(driver: SqlDriver) {
  const backend = createSqliteBackend(driver);
  await backend.load();
  return backend;
}

describe('the SQLite backend', () => {
  it('round-trips a value through the database, not just through memory', async () => {
    const driver = createNodeDriver();
    await migrate(driver);
    const backend = await openBackend(driver);

    backend.setItem('qy.cashbook.entries', '{"v":1,"data":[]}');
    await backend.flush();

    const second = await openBackend(driver);
    expect(second.getItem('qy.cashbook.entries')).toBe('{"v":1,"data":[]}');
    await driver.close();
  });

  it('keeps a payload it cannot read exactly as it found it', async () => {
    const driver = createNodeDriver();
    await migrate(driver);
    await driver.run('INSERT INTO qy_store (key, value, updated_at) VALUES (?, ?, ?)', [
      'qy.cashbook.entries',
      'not json at all',
      1,
    ]);

    const backend = await openBackend(driver);
    expect(backend.getItem('qy.cashbook.entries')).toBe('not json at all');
    await driver.close();
  });

  it('tells an empty book from a damaged one through a store', async () => {
    const driver = createNodeDriver();
    await migrate(driver);
    const backend = await openBackend(driver);
    const store = defineStore<Row[]>(
      'qy.cashbook.entries',
      { version: 1, initial: () => [], validate: isRowList },
      backend,
    );

    expect(store.readState()).toBe('absent');
    expect(store.get()).toEqual([]);

    backend.setItem('qy.cashbook.entries', 'not json at all');
    await backend.flush();
    expect(store.readState()).toBe('unreadable');
    expect(store.get()).toEqual([]);

    backend.setItem('qy.cashbook.entries', JSON.stringify({ v: 1, data: [{ id: 'a', amountMinor: 500 }] }));
    await backend.flush();
    expect(store.readState()).toBe('ok');
    expect(store.get()).toEqual([{ id: 'a', amountMinor: 500 }]);
    await driver.close();
  });

  it('removes a key from the database as well as from memory', async () => {
    const driver = createNodeDriver();
    await migrate(driver);
    const backend = await openBackend(driver);
    backend.setItem('qy.debts.entries', '{"v":1,"data":[]}');
    await backend.flush();

    backend.removeItem('qy.debts.entries');
    await backend.flush();

    expect(backend.getItem('qy.debts.entries')).toBeNull();
    const second = await openBackend(driver);
    expect(second.getItem('qy.debts.entries')).toBeNull();
    await driver.close();
  });

  it('writes in the order they were made, so a later state is the one on disk', async () => {
    const driver = createNodeDriver();
    await migrate(driver);
    const backend = await openBackend(driver);

    backend.setItem('qy.cashbook.entries', 'first');
    backend.setItem('qy.cashbook.entries', 'second');
    backend.setItem('qy.budgets.books', '{"v":1,"data":[]}');
    backend.removeItem('qy.budgets.books');
    await backend.flush();

    const second = await openBackend(driver);
    expect(second.getItem('qy.cashbook.entries')).toBe('second');
    expect(second.getItem('qy.budgets.books')).toBeNull();
    expect(second.keys()).toEqual(['qy.cashbook.entries']);
    await driver.close();
  });

  it('keeps a write the database refused in memory and reports it instead of throwing', async () => {
    const inner = createNodeDriver();
    await migrate(inner);
    const driver = createFailingDriver(inner);
    const backend = await openBackend(driver);

    expect(() => backend.setItem('qy.cashbook.entries', '{"v":1,"data":[]}')).not.toThrow();
    await backend.flush();

    expect(backend.getItem('qy.cashbook.entries')).toBe('{"v":1,"data":[]}');
    expect(backend.lastError()).toBeInstanceOf(Error);
    await driver.close();
  });

  it('retries a write once, and forgets the failure when one lands', async () => {
    const inner = createNodeDriver();
    await migrate(inner);
    const driver = failOnce(inner);
    const backend = await openBackend(driver);

    backend.setItem('qy.cashbook.entries', '{"v":1,"data":[]}');
    await backend.flush();

    expect(backend.lastError()).toBeNull();
    const second = await openBackend(driver);
    expect(second.getItem('qy.cashbook.entries')).toBe('{"v":1,"data":[]}');
    await driver.close();
  });
});
