import { describe, expect, it } from 'vitest';
import { runStoragePrepare } from '../../lib/sqlite';
import { createMemorySource, createNodeDriver } from '../../lib/sqlite/test-driver';
import { createMemoryBackend, defineStore, setStorageBackend } from '../../lib/storage';
import { browserBookStorage, readBook, replaceBook } from './book';

const BUSINESS = JSON.stringify({ v: 1, data: { name: 'بقالة النور', country: 'EG', createdAt: 1 } });
const ENTRIES = JSON.stringify({ v: 1, data: [{ id: 'e1' }] });

/**
 * On a phone the book is in SQLite, not in localStorage. These two tests are the ones that would have caught a
 * backup exporting an empty file: they go through the same browserBookStorage() the screens call, after the
 * launch has moved the book to the device's database.
 */
async function deviceWithABook() {
  setStorageBackend(createMemoryBackend());
  const driver = createNodeDriver();
  await runStoragePrepare({
    onDevice: () => true,
    openDriver: async () => driver,
    localSource: () => createMemorySource({ 'qy.settings.business': BUSINESS, 'qy.debts.entries': ENTRIES }),
  });
  return driver;
}

describe('the book after the launch moved it to the device', () => {
  it('backs up the book that is there, not an empty one', async () => {
    const driver = await deviceWithABook();

    const snapshot = readBook(browserBookStorage(), 10);

    expect(snapshot.stores.map((store) => store.key)).toEqual(['qy.debts.entries', 'qy.settings.business']);
    expect(snapshot.rowCount).toBe(2);
    expect(snapshot.unreadable).toEqual([]);
    await driver.close();
  });

  it('restores through the same path, and the app reads what was restored', async () => {
    const driver = await deviceWithABook();
    const store = defineStore<{ id: string }[]>('qy.cashbook.entries', {
      version: 1,
      initial: () => [],
      validate: (value): value is { id: string }[] =>
        Array.isArray(value) && value.every((row) => typeof (row as { id: string }).id === 'string'),
    });

    replaceBook(browserBookStorage(), [{ key: 'qy.cashbook.entries', v: 1, data: [{ id: 'restored' }] }]);

    expect(store.readState()).toBe('ok');
    expect(store.get()).toEqual([{ id: 'restored' }]);
    await driver.close();
  });
});
