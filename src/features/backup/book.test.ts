import { describe, expect, it } from 'vitest';
import {
  bookBytes,
  bookHasRows,
  bookKeys,
  eraseBook,
  memoryBookStorage,
  readBook,
  replaceBook,
  restoreSnapshot,
} from './book';

function seeded() {
  return memoryBookStorage({
    'qy.settings.business': JSON.stringify({
      v: 1,
      data: { name: 'بقالة النور', country: 'EG', createdAt: 1 },
    }),
    'qy.debts.entries': JSON.stringify({ v: 1, data: [{ id: 'e1' }, { id: 'e2' }] }),
    'qy.backup.state': JSON.stringify({ v: 1, data: { lastBackupAt: 5 } }),
    'qy.prefs.theme': 'dark',
    'unrelated-key': 'x',
  });
}

describe('the book', () => {
  it('reads every store and leaves the device state out', () => {
    const snapshot = readBook(seeded(), 10);
    expect(snapshot.stores.map((store) => store.key)).toEqual(['qy.debts.entries', 'qy.settings.business']);
    expect(snapshot.rowCount).toBe(3);
    expect(snapshot.unreadable).toEqual([]);
  });

  it('reports a store it cannot read instead of guessing', () => {
    const storage = memoryBookStorage({
      'qy.debts.entries': 'not json',
      'qy.settings.business': JSON.stringify({ v: 1, data: { name: 'x' } }),
    });
    const snapshot = readBook(storage);
    expect(snapshot.unreadable).toEqual(['qy.debts.entries']);
    expect(snapshot.stores).toHaveLength(1);
  });

  it('only counts a book with rows the merchant typed', () => {
    expect(bookHasRows(seeded())).toBe(true);
    expect(
      bookHasRows(
        memoryBookStorage({ 'qy.settings.business': JSON.stringify({ v: 1, data: { name: 'x' } }) }),
      ),
    ).toBe(false);
  });

  it('replaces the book, keeps the device state, and can put the old book back', () => {
    const storage = seeded();
    const before = readBook(storage, 20);
    const result = replaceBook(
      storage,
      [
        { key: 'qy.debts.entries', v: 1, data: [{ id: 'restored' }] },
        { key: 'qy.settings.business', v: 1, data: { name: 'متجر آخر', country: 'SA', createdAt: 9 } },
        { key: 'qy.backup.state', v: 1, data: { lastBackupAt: 1 } },
      ],
      30,
    );
    expect(result.written).toBe(2);
    expect(result.removed).toBe(2);
    expect(readBook(storage).stores).toHaveLength(2);
    expect(storage.dump()['qy.backup.state']).toContain('lastBackupAt');
    expect(storage.dump()['qy.prefs.theme']).toBe('dark');

    restoreSnapshot(storage, before);
    expect(readBook(storage).stores.map((store) => store.key)).toEqual([
      'qy.debts.entries',
      'qy.settings.business',
    ]);
  });

  it('refuses a store key that is not shaped like one', () => {
    const storage = seeded();
    expect(() => replaceBook(storage, [{ key: 'qy/Bad Key', v: 1, data: {} }])).toThrow();
  });

  it('erases every key the app owns and nothing else', () => {
    const storage = seeded();
    const removed = eraseBook(storage);
    expect(removed).toBe(4);
    expect(bookKeys(storage)).toEqual([]);
    expect(storage.dump()['unrelated-key']).toBe('x');
  });

  it('measures the book for the about screen', () => {
    expect(bookBytes(seeded())).toBeGreaterThan(50);
  });
});
