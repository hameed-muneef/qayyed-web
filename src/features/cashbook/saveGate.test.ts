import { describe, expect, it } from 'vitest';
import { createMemoryBackend, setStorageBackend, settleWrites, writeFailureFor } from '../../lib/storage';

/**
 * The gate both money paths ask before they say "saved": wait for the queue, then ask about the row's own key.
 *
 * The backend here is a benign mock that refuses one key, the way a full or locked device would, and then accepts
 * it. Nothing is filled, exhausted, or reproduced from a real failure.
 */
function backend(options: { readonly refuse: string | null }) {
  const memory = createMemoryBackend();
  const failures = new Map<string, Error>();
  const state = { refuse: options.refuse, settled: 0 };
  return {
    state,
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
}

describe('the durable-save gate', () => {
  it('answers for the row it wrote, not for the book', () => {
    const store = backend({ refuse: 'qy.cashbook.entries' });
    setStorageBackend(store);

    store.setItem('qy.cashbook.entries', 'row');
    expect(writeFailureFor('qy.cashbook.entries')).toBeInstanceOf(Error);
    // A different key is not the row's business.
    expect(writeFailureFor('qy.cashbook.lastCurrency')).toBeNull();
  });

  it('waits for the queue before it answers', async () => {
    const store = backend({ refuse: null });
    setStorageBackend(store);

    await settleWrites();
    expect(store.state.settled).toBe(1);
    expect(writeFailureFor('qy.cashbook.entries')).toBeNull();
  });

  it('goes quiet only when that key is written again and lands', () => {
    const store = backend({ refuse: 'qy.cashbook.entries' });
    setStorageBackend(store);

    store.setItem('qy.cashbook.entries', 'row');
    expect(writeFailureFor('qy.cashbook.entries')).toBeInstanceOf(Error);

    store.state.refuse = null;
    store.setItem('qy.cashbook.entries', 'row again');
    expect(writeFailureFor('qy.cashbook.entries')).toBeNull();
  });
});
