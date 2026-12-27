import { describe, expect, it } from 'vitest';
import { createMemoryBackend, setStorageBackend } from '../../lib/storage';
import { minor } from '../../domain/money';
import { cashbookStore, type CashRow } from './store';
import { CASH_WRITE_REFUSAL, commitCashWrite } from './writeGate';

/**
 * The gate every cashbook write asks before it confirms anything.
 *
 * The backends here are benign mocks: one accepts, one refuses a single key the way a full or locked device would.
 * Nothing is filled or exhausted, and no real failure is reproduced.
 */
function backend(options: { readonly refuse: string | null }) {
  const memory = createMemoryBackend();
  const failures = new Map<string, Error>();
  const state = { refuse: options.refuse, settled: 0 };
  const store = {
    state,
    memory,
    getItem: (key: string) => memory.getItem(key),
    setItem: (key: string, value: string) => {
      if (state.refuse === key) {
        failures.set(key, new Error('the device refused the write'));
        return;
      }
      memory.setItem(key, value);
      failures.delete(key);
    },
    removeItem: (key: string) => memory.removeItem(key),
    failureFor: (key: string) => failures.get(key) ?? null,
    flush: async () => {
      state.settled += 1;
    },
  };
  return store;
}

const row = (id: string): CashRow => ({
  id,
  kind: 'EXPENSE',
  category: 'بضاعة',
  currency: 'YER',
  amountMinor: minor(500),
  dateIso: '2026-12-27',
  note: '',
  party: null,
  method: 'cash',
  cancelled: false,
  cancelledAt: null,
});

describe('the cashbook write gate', () => {
  it('waits for the device and confirms only what landed', async () => {
    const store = backend({ refuse: null });
    setStorageBackend(store);

    const outcome = await commitCashWrite(() => {
      cashbookStore.update((current) => [...current, row('r1')]);
    });

    expect(outcome.ok).toBe(true);
    expect(outcome.reason).toBe('saved');
    expect(outcome.refusal).toBeNull();
    // The confirmation waited for the queue, which is the whole point of the gate on a phone. The store flushes after
    // its own write as well, so the count is "at least once", not exactly once.
    expect(store.state.settled).toBeGreaterThanOrEqual(1);
    expect(cashbookStore.get().some((item) => item.id === 'r1')).toBe(true);
  });

  it('refuses an unreadable book without writing over it', async () => {
    const store = backend({ refuse: null });
    setStorageBackend(store);
    store.setItem('qy.cashbook.entries', 'not a store envelope');

    let wrote = false;
    const outcome = await commitCashWrite(() => {
      wrote = true;
      cashbookStore.update((current) => [...current, row('r2')]);
    });

    expect(wrote).toBe(false);
    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toBe('unreadable');
    expect(outcome.refusal).toBe(CASH_WRITE_REFUSAL.unreadable);
    // The unreadable bytes are exactly as they were: nothing was written over them.
    expect(store.getItem('qy.cashbook.entries')).toBe('not a store envelope');
  });

  it('answers for the movement and for the photo separately', async () => {
    const store = backend({ refuse: 'qy.cashbook.receipts' });
    setStorageBackend(store);

    const outcome = await commitCashWrite(() => {
      cashbookStore.update((current) => [...current, row('r3')]);
      store.setItem('qy.cashbook.receipts', 'photo');
    }, ['qy.cashbook.receipts']);

    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toBe('failed');
    expect(outcome.failures.map((failure) => failure.key)).toEqual(['qy.cashbook.receipts']);
    // The movement itself reached the device, so the merchant must not be told the movement is lost.
    expect(outcome.failures.some((failure) => failure.key === cashbookStore.key)).toBe(false);
  });

  it('names the write that did not land', async () => {
    const store = backend({ refuse: 'qy.cashbook.entries' });
    setStorageBackend(store);

    const outcome = await commitCashWrite(() => {
      cashbookStore.update((current) => [...current, row('r4')]);
    });

    expect(outcome.ok).toBe(false);
    expect(outcome.reason).toBe('failed');
    expect(outcome.refusal).toBe(CASH_WRITE_REFUSAL.failed);
    expect(outcome.failures[0]?.key).toBe('qy.cashbook.entries');
  });
});
