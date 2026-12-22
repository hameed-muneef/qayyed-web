import { describe, expect, it, vi } from 'vitest';
import { createMemoryBackend, defineStore, type StorageBackend } from './storage';

interface Note {
  readonly text: string;
  readonly pinned: boolean;
}

function noteStore(name: string, backend: StorageBackend = createMemoryBackend()) {
  return defineStore<Note>(
    'qy.test.' + name,
    {
      version: 1,
      initial: () => ({ text: '', pinned: false }),
      validate: (value): value is Note =>
        typeof value === 'object' &&
        value !== null &&
        typeof (value as Note).text === 'string' &&
        typeof (value as Note).pinned === 'boolean',
    },
    backend,
  );
}

describe('defineStore', () => {
  it('starts at the initial value and round-trips a write', () => {
    const store = noteStore('roundtrip');
    expect(store.get()).toEqual({ text: '', pinned: false });
    store.set({ text: 'hello', pinned: true });
    expect(store.get()).toEqual({ text: 'hello', pinned: true });
  });

  it('writes the version envelope the next read expects', () => {
    const backend = createMemoryBackend();
    const store = noteStore('envelope', backend);
    store.set({ text: 'x', pinned: false });
    expect(JSON.parse(backend.getItem('qy.test.envelope') ?? 'null')).toEqual({
      v: 1,
      data: { text: 'x', pinned: false },
    });
  });

  it('updates from the current value and returns it', () => {
    const store = noteStore('update');
    store.set({ text: 'a', pinned: false });
    const next = store.update((current) => ({ ...current, pinned: true }));
    expect(next.pinned).toBe(true);
    expect(store.get().pinned).toBe(true);
  });

  it('notifies subscribers and stops after unsubscribe', () => {
    const store = noteStore('subscribe');
    const listener = vi.fn();
    const off = store.subscribe(listener);
    store.set({ text: 'x', pinned: false });
    expect(listener).toHaveBeenCalledTimes(1);
    off();
    store.set({ text: 'y', pinned: false });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('falls back to the initial value when the payload is not JSON or fails validation', () => {
    const backend = createMemoryBackend();
    backend.setItem('qy.test.bad', 'not json at all');
    expect(noteStore('bad', backend).get()).toEqual({ text: '', pinned: false });

    backend.setItem('qy.test.wrongShape', JSON.stringify({ v: 1, data: { text: 5 } }));
    expect(noteStore('wrongShape', backend).get()).toEqual({ text: '', pinned: false });
  });

  it('migrates a payload written at an older version', () => {
    const backend = createMemoryBackend();
    backend.setItem('qy.test.migrate', JSON.stringify({ v: 1, data: { text: 'old' } }));
    const store = defineStore<Note>(
      'qy.test.migrate',
      {
        version: 2,
        initial: () => ({ text: '', pinned: false }),
        migrate: (raw, from) => {
          if (from !== 1) throw new Error('no path from ' + String(from));
          return { text: (raw as { text: string }).text, pinned: true };
        },
      },
      backend,
    );
    expect(store.get()).toEqual({ text: 'old', pinned: true });
  });

  it('treats a payload from a newer version as absent instead of guessing', () => {
    const backend = createMemoryBackend();
    backend.setItem('qy.test.newer', JSON.stringify({ v: 99, data: { text: 'future', pinned: true } }));
    expect(noteStore('newer', backend).get()).toEqual({ text: '', pinned: false });
  });

  it('refuses to store a value that fails its own validator', () => {
    const store = noteStore('refuse');
    expect(() => store.set({ text: 5 } as unknown as Note)).toThrow(TypeError);
  });

  it('clears back to the initial value', () => {
    const store = noteStore('clear');
    store.set({ text: 'x', pinned: true });
    store.clear();
    expect(store.get()).toEqual({ text: '', pinned: false });
  });
});
