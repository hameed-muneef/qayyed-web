import { describe, expect, it } from 'vitest';
import {
  activeStorageBackend,
  bookStorage,
  createMemoryBackend,
  defineStore,
  setStorageBackend,
} from '../storage';
import { createSqliteBackend } from './backend';
import { prepareStorage, runStoragePrepare } from './index';
import { createMemorySource, createNodeDriver } from './test-driver';

interface Row {
  readonly id: string;
  readonly amountMinor: number;
}

function isRowList(value: unknown): value is Row[] {
  return Array.isArray(value) && value.every((row) => typeof (row as Row).id === 'string');
}

const BOOK = JSON.stringify({ v: 1, data: [{ id: 'a', amountMinor: 500 }] });

describe('the launch', () => {
  it('leaves a browser on localStorage: the dev server, the browser tests and the web build are unchanged', async () => {
    const report = await runStoragePrepare({ onDevice: () => false });

    expect(report.kind).toBe('local');
    expect(report.schemaVersion).toBeUndefined();
  });

  it('gives a store that was created before the launch the carried-over book afterwards', async () => {
    setStorageBackend(createMemoryBackend());
    const store = defineStore<Row[]>(
      'qy.cashbook.entries',
      { version: 1, initial: () => [], validate: isRowList },
      undefined,
    );
    expect(store.readState()).toBe('absent');

    const driver = createNodeDriver();
    const source = createMemorySource({ 'qy.cashbook.entries': BOOK });
    const report = await runStoragePrepare({
      onDevice: () => true,
      openDriver: async () => driver,
      localSource: () => source,
    });

    expect(report.kind).toBe('sqlite');
    expect(report.schemaVersion).toBe(1);
    expect(report.carriedOver?.carried).toEqual(['qy.cashbook.entries']);
    expect(store.readState()).toBe('ok');
    expect(store.get()).toEqual([{ id: 'a', amountMinor: 500 }]);
    await driver.close();
  });

  it('writes what the app stores into the database, not into memory', async () => {
    const driver = createNodeDriver();
    await runStoragePrepare({
      onDevice: () => true,
      openDriver: async () => driver,
      localSource: () => createMemorySource(),
    });
    const store = defineStore<Row[]>(
      'qy.cashbook.entries',
      { version: 1, initial: () => [], validate: isRowList },
      undefined,
    );

    store.set([{ id: 'b', amountMinor: 1200 }]);
    await bookStorage().flush();

    const second = createSqliteBackend(driver);
    await second.load();
    expect(second.getItem('qy.cashbook.entries')).toBe(
      JSON.stringify({ v: 1, data: [{ id: 'b', amountMinor: 1200 }] }),
    );
    await driver.close();
  });

  it('runs the whole book through one enumerable view, so backup can walk it', async () => {
    const driver = createNodeDriver();
    await runStoragePrepare({
      onDevice: () => true,
      openDriver: async () => driver,
      localSource: () => createMemorySource({ 'qy.cashbook.entries': BOOK }),
    });

    const book = bookStorage();
    expect(book.keys()).toEqual(['qy.cashbook.entries']);
    expect(book.getItem('qy.cashbook.entries')).toBe(BOOK);
    await driver.close();
  });

  it('falls back to memory, and says why, when the database will not open', async () => {
    const report = await runStoragePrepare({
      onDevice: () => true,
      openDriver: async () => {
        throw new Error('the plugin is not linked');
      },
      localSource: () => createMemorySource(),
    });

    expect(report.kind).toBe('memory');
    expect(report.error).toContain('not linked');

    // The app keeps working for this session; what it does not do is write to a second place and pretend.
    const store = defineStore<Row[]>(
      'qy.cashbook.entries',
      { version: 1, initial: () => [], validate: isRowList },
      undefined,
    );
    store.set([{ id: 'c', amountMinor: 1 }]);
    expect(store.get()).toEqual([{ id: 'c', amountMinor: 1 }]);

    // And the session says so: every write into that book reports that it did not reach the device, so a screen
    // can tell the merchant instead of showing a row that is gone after a restart.
    expect(activeStorageBackend().lastError?.()?.message).toContain('not linked');
  });

  it('decides once per launch, whichever screen asks first', async () => {
    const first = prepareStorage({ onDevice: () => false });
    const second = prepareStorage({ onDevice: () => true });

    expect(await first).toEqual({ kind: 'local' });
    expect(await second).toEqual({ kind: 'local' });
  });
});
