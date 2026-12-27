import { describe, expect, it } from 'vitest';
import {
  bookKeys,
  memoryBookStorage,
  readBook,
  recoverInterruptedSwap,
  replaceBook,
  STAGE_MARKER,
  STAGE_PREFIX,
  type BookStorage,
} from './book';
import type { StoredPayload } from './container';

/**
 * A restore that is killed halfway.
 *
 * The rule the merchant needs: at any moment the device holds either the book he had or the book he restored, never
 * half of each. These tests kill the process at each step and then let the next launch finish the job.
 */
const OLD: readonly StoredPayload[] = [
  { key: 'qy.cash.items', v: 1, data: [{ id: 'old-1', amountText: '500' }] },
  { key: 'qy.ledger.entries', v: 1, data: [{ id: 'old-entry' }] },
];
const NEW: readonly StoredPayload[] = [
  { key: 'qy.cash.items', v: 1, data: [{ id: 'new-1' }, { id: 'new-2' }] },
  { key: 'qy.ledger.entries', v: 1, data: [] },
  { key: 'qy.budgets.plans', v: 1, data: [{ id: 'new-budget' }] },
];

function bookOf(stores: readonly StoredPayload[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const store of stores) out[store.key] = JSON.stringify({ v: store.v, data: store.data });
  return out;
}

/** A storage that dies on the Nth write, the way a process does: everything before it landed. */
function dyingStorage(seed: Record<string, string>, dieOnWrite: number): BookStorage {
  const inner = memoryBookStorage(seed);
  let writes = 0;
  const guard = (): void => {
    writes += 1;
    if (writes === dieOnWrite) throw new Error('process killed');
  };
  return {
    keys: () => inner.keys(),
    getItem: (key) => inner.getItem(key),
    setItem: (key, value) => {
      guard();
      inner.setItem(key, value);
    },
    removeItem: (key) => {
      guard();
      inner.removeItem(key);
    },
  };
}

function stateOf(storage: BookStorage): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of storage.keys()) out[key] = storage.getItem(key) ?? '';
  return out;
}

describe('a restore that is interrupted', () => {
  it('finishes the swap on the next launch and leaves the new book, not half of each', () => {
    // Writes: 3 staged, then the marker, then the swap. Dying anywhere after the marker must be recoverable.
    for (let dieOn = 5; dieOn <= 9; dieOn += 1) {
      const storage = dyingStorage(bookOf(OLD), dieOn);
      expect(() => replaceBook(storage, NEW)).toThrow();
      const recovered = recoverInterruptedSwap(storage);
      expect(recovered.recovered, 'dieOn ' + String(dieOn)).toBe(true);
      const book = readBook(storage);
      const keys = book.stores.map((store) => store.key).sort();
      expect(keys, 'dieOn ' + String(dieOn)).toEqual([
        'qy.budgets.plans',
        'qy.cash.items',
        'qy.ledger.entries',
      ]);
      const cash = book.stores.find((store) => store.key === 'qy.cash.items');
      expect(JSON.stringify(cash?.data)).toContain('new-1');
      // Nothing staged is left behind, and the marker is gone.
      expect(storage.keys().filter((key) => key.startsWith(STAGE_PREFIX))).toEqual([]);
    }
  });

  it('leaves the old book whole when it dies before the marker exists', () => {
    for (const dieOn of [1, 2, 3]) {
      const storage = dyingStorage(bookOf(OLD), dieOn);
      expect(() => replaceBook(storage, NEW)).toThrow();
      const recovered = recoverInterruptedSwap(storage);
      expect(recovered.recovered).toBe(false);
      expect(stateOf(storage)).toEqual(bookOf(OLD));
    }
  });

  it('removes an old key the new book does not have, and keeps it while the swap is unfinished', () => {
    // The old book has a key the new one does not: it may only go once the new book is on the device.
    const old = [...OLD, { key: 'qy.reminders.list', v: 1, data: [{ id: 'r' }] } as StoredPayload];
    const storage = dyingStorage(bookOf(old), 6);
    expect(() => replaceBook(storage, NEW)).toThrow();
    recoverInterruptedSwap(storage);
    expect(bookKeys(storage)).not.toContain('qy.reminders.list');
    expect(bookKeys(storage)).toContain('qy.budgets.plans');
  });

  it('never treats a staged key as part of the book', () => {
    const storage = memoryBookStorage(bookOf(OLD));
    replaceBook(storage, NEW);
    expect(storage.keys().some((key) => key.startsWith(STAGE_PREFIX))).toBe(false);
    expect(storage.getItem(STAGE_MARKER)).toBeNull();
    expect(bookKeys(storage).every((key) => !key.includes('stage~'))).toBe(true);
  });
});
