import { describe, expect, it, vi } from 'vitest';
import { noteWrite, resetSaveHealth, saveHealth, subscribeSaveHealth } from './saveHealth';
import { createMemoryBackend, defineStore, type StorageBackend } from './storage';

/**
 * A backend that answers "did the write land" the way the phone's does: the answer is not there at the moment of
 * the write, it arrives when the queue drains. Nothing here exhausts storage or reproduces a device failure; the
 * backend simply says what a refused write would say.
 */
interface MockBackend extends StorageBackend {
  failure: Error | null;
  heal: () => void;
  /** What actually reached the disk, as opposed to what the session is showing. */
  disk: StorageBackend;
}

function queuedBackend(options: { readonly fail: boolean }): MockBackend {
  // Two copies, the way the edge really works: the session copy every read is served from, and the disk behind it
  // that a refused write never reaches.
  const session = createMemoryBackend();
  const disk = createMemoryBackend();
  const backend: MockBackend = {
    getItem: (key) => session.getItem(key) ?? disk.getItem(key),
    setItem: (key, value) => {
      session.setItem(key, value);
      if (backend.failure === null) disk.setItem(key, value);
    },
    removeItem: (key) => {
      session.removeItem(key);
      disk.removeItem(key);
    },
    lastError: () => backend.failure,
    flush: () => Promise.resolve(),
    failure: options.fail ? new Error('disk refused the write') : null,
    heal: () => {
      backend.failure = null;
    },
    disk,
  };
  return backend;
}

describe('save health', () => {
  it('reports a write that did not reach the disk, with the backend’s own words', () => {
    resetSaveHealth();
    noteWrite(queuedBackend({ fail: true }));
    expect(saveHealth()).toMatchObject({ failed: true, message: 'disk refused the write' });
  });

  it('stays quiet when the write lands', () => {
    resetSaveHealth();
    noteWrite(queuedBackend({ fail: false }));
    expect(saveHealth()).toEqual({ failed: false, message: null, at: null });
  });

  it('keeps the failure until a later write succeeds, then clears it', () => {
    resetSaveHealth();
    const backend = queuedBackend({ fail: true });
    noteWrite(backend);
    expect(saveHealth().failed).toBe(true);

    noteWrite(backend);
    expect(saveHealth().failed).toBe(true);

    backend.heal();
    noteWrite(backend);
    expect(saveHealth()).toEqual({ failed: false, message: null, at: null });
  });

  it('answers after the queue drains, so a late failure is not missed', async () => {
    resetSaveHealth();
    const memory = createMemoryBackend();
    let failure: Error | null = null;
    const backend: StorageBackend = {
      getItem: (key) => memory.getItem(key),
      setItem: (key, value) => {
        memory.setItem(key, value);
      },
      removeItem: (key) => {
        memory.removeItem(key);
      },
      lastError: () => failure,
      // The refusal lands when the queue drains, the way a queued database reports it, not at the write.
      flush: () =>
        new Promise((resolve) => {
          setTimeout(() => {
            failure = new Error('queued write refused');
            resolve();
          }, 5);
        }),
    };

    noteWrite(backend);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(saveHealth()).toMatchObject({ failed: true, message: 'queued write refused' });
  });

  it('notifies a subscriber once per change, not once per write', () => {
    resetSaveHealth();
    const seen = vi.fn();
    const stop = subscribeSaveHealth(seen);
    const backend = queuedBackend({ fail: true });

    noteWrite(backend);
    noteWrite(backend);
    expect(seen).toHaveBeenCalledTimes(1);

    backend.heal();
    noteWrite(backend);
    expect(seen).toHaveBeenCalledTimes(2);
    stop();
  });

  it('a store reports its own failed write and keeps the value it was given', () => {
    resetSaveHealth();
    const backend = queuedBackend({ fail: true });
    const store = defineStore<{ text: string }>(
      'qy.test.saveFailure',
      { version: 1, initial: () => ({ text: '' }) },
      backend,
    );

    store.set({ text: 'sale of 9,000' });
    // The value is still readable: the edge keeps it in memory rather than throwing at the screen.
    expect(store.get()).toEqual({ text: 'sale of 9,000' });
    // And the screen can now say it is not on the device.
    expect(saveHealth().failed).toBe(true);
  });

  it('keeps a refusal per key: a write that lands elsewhere does not hide it', () => {
    resetSaveHealth();
    const refused = new Set(['qy.test.refused']);
    const fake = {
      length: 0,
      key: () => null,
      getItem: () => null,
      removeItem: () => undefined,
      clear: () => undefined,
      setItem: (key: string) => {
        if (refused.has(key)) throw new DOMException('refused', 'QuotaExceededError');
      },
    };
    const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', { value: fake, configurable: true });
    try {
      const refusedStore = defineStore<{ n: number }>('qy.test.refused', {
        version: 1,
        initial: () => ({ n: 0 }),
      });
      const otherStore = defineStore<{ n: number }>('qy.test.accepted', {
        version: 1,
        initial: () => ({ n: 0 }),
      });

      refusedStore.set({ n: 1 });
      expect(saveHealth().failed).toBe(true);

      // A write that landed for another key is not a reason to forget this one.
      otherStore.set({ n: 1 });
      expect(saveHealth().failed).toBe(true);

      // The same key landing again is.
      refused.delete('qy.test.refused');
      refusedStore.set({ n: 2 });
      expect(saveHealth().failed).toBe(false);
    } finally {
      if (had === undefined) Reflect.deleteProperty(globalThis, 'localStorage');
      else Object.defineProperty(globalThis, 'localStorage', had);
    }
  });

  it('leaves what was already stored untouched when a later write fails', () => {
    resetSaveHealth();
    const backend = queuedBackend({ fail: false });
    const store = defineStore<{ text: string }>(
      'qy.test.saveFailureExisting',
      { version: 1, initial: () => ({ text: '' }) },
      backend,
    );
    store.set({ text: 'first row' });
    expect(backend.disk.getItem('qy.test.saveFailureExisting')).toContain('first row');

    backend.failure = new Error('disk refused the write');
    store.set({ text: 'second row' });

    expect(saveHealth().failed).toBe(true);
    // The row that was already on the disk is still there, and the failed write did not blank it.
    expect(backend.disk.getItem('qy.test.saveFailureExisting')).toContain('first row');
    // The session still shows what the merchant just typed, which is why the notice matters.
    expect(store.get()).toEqual({ text: 'second row' });
  });
});
