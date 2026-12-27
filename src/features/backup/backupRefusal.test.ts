import { describe, expect, it } from 'vitest';
import { backupRefusalFor, readBook, memoryBookStorage } from './book';

/**
 * A backup that leaves a table out is worse than no backup.
 *
 * It looks like a complete copy of the book, it restores as one, and the merchant only finds out the day he needs the
 * rows that are not in it. So the export refuses, and the refusal is a decision this module owns rather than a screen.
 */
describe('whether a backup may be written', () => {
  it('refuses when a store on the device could not be read', () => {
    const storage = memoryBookStorage({
      'qy.cashbook.entries': JSON.stringify({ v: 2, data: [{ id: 'row-1' }] }),
      'qy.debts.entries': 'not json at all',
    });
    const book = readBook(storage);
    expect(book.unreadable).toEqual(['qy.debts.entries']);
    expect(backupRefusalFor(book)).toBe('unreadable');
  });

  it('refuses an empty book, which would overwrite a real one with nothing', () => {
    expect(backupRefusalFor(readBook(memoryBookStorage({})))).toBe('empty');
  });

  it('allows a book it can read whole', () => {
    const storage = memoryBookStorage({
      'qy.cashbook.entries': JSON.stringify({ v: 2, data: [{ id: 'row-1' }] }),
    });
    expect(backupRefusalFor(readBook(storage))).toBeNull();
  });
});
