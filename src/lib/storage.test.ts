import { describe, expect, it, vi } from 'vitest';
import { bookKey, createMemoryBackend, defineStore, setBook, type StorageBackend } from './storage';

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
    // A book store lives under the book that is open, so its bytes are namespaced.
    expect(JSON.parse(backend.getItem(bookKey('qy.test.envelope')) ?? 'null')).toEqual({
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

describe('readState', () => {
  it('reports an empty key as absent and still returns the initial value', () => {
    const store = noteStore('state-absent');
    expect(store.readState()).toBe('absent');
    expect(store.get()).toEqual({ text: '', pinned: false });
  });

  it('reports a written value as ok', () => {
    const store = noteStore('state-ok');
    store.set({ text: 'x', pinned: true });
    expect(store.readState()).toBe('ok');
  });

  it('reports a payload that fails validation as unreadable, not as an empty book', () => {
    const backend = createMemoryBackend();
    backend.setItem('qy.test.state-invalid', JSON.stringify({ v: 1, data: { text: 5 } }));
    const store = noteStore('state-invalid', backend);
    expect(store.readState()).toBe('unreadable');
    // get() stays safe for screens, but it no longer hides the damage from a caller that asks.
    expect(store.get()).toEqual({ text: '', pinned: false });
    expect(store.readState()).toBe('unreadable');
  });

  it('reports unparseable bytes as unreadable', () => {
    const backend = createMemoryBackend();
    backend.setItem('qy.test.state-garbage', 'not json at all');
    expect(noteStore('state-garbage', backend).readState()).toBe('unreadable');
  });

  it('reports a payload from a newer version as unreadable', () => {
    const backend = createMemoryBackend();
    backend.setItem('qy.test.state-newer', JSON.stringify({ v: 99, data: { text: 'future', pinned: true } }));
    expect(noteStore('state-newer', backend).readState()).toBe('unreadable');
  });

  it('reports an older version with no migration as unreadable', () => {
    const backend = createMemoryBackend();
    backend.setItem('qy.test.state-old', JSON.stringify({ v: 0, data: { text: 'old' } }));
    expect(noteStore('state-old', backend).readState()).toBe('unreadable');
  });

  it('reports a migrated payload as ok', () => {
    const backend = createMemoryBackend();
    backend.setItem('qy.test.state-migrated', JSON.stringify({ v: 1, data: { text: 'old' } }));
    const store = defineStore<Note>(
      'qy.test.state-migrated',
      {
        version: 2,
        initial: () => ({ text: '', pinned: false }),
        migrate: (raw) => ({ text: (raw as { text: string }).text, pinned: true }),
      },
      backend,
    );
    expect(store.readState()).toBe('ok');
    expect(store.get()).toEqual({ text: 'old', pinned: true });
  });

  it('goes back to ok once a write replaces an unreadable payload', () => {
    const backend = createMemoryBackend();
    backend.setItem('qy.test.state-recover', 'not json at all');
    const store = noteStore('state-recover', backend);
    expect(store.readState()).toBe('unreadable');
    store.set({ text: 'fresh', pinned: false });
    expect(store.readState()).toBe('ok');
    expect(store.get()).toEqual({ text: 'fresh', pinned: false });
  });

  it('reports absent again after clear', () => {
    const store = noteStore('state-clear');
    store.set({ text: 'x', pinned: false });
    expect(store.readState()).toBe('ok');
    store.clear();
    expect(store.readState()).toBe('absent');
  });
});

describe('the two books', () => {
  it('keeps each book rows under its own prefix', () => {
    const backend = createMemoryBackend();
    const store = noteStore('book', backend);

    setBook('business');
    store.set({ text: 'shop', pinned: false });
    setBook('personal');
    expect(store.get()).toEqual({ text: '', pinned: false });
    store.set({ text: 'home', pinned: false });

    setBook('business');
    expect(store.get()).toEqual({ text: 'shop', pinned: false });
    setBook('personal');
    expect(store.get()).toEqual({ text: 'home', pinned: false });
    expect(backend.getItem('qy.business.test.book')).not.toBeNull();
    expect(backend.getItem('qy.personal.test.book')).not.toBeNull();
  });

  it('treats rows written before the split as the business book, and copies them across once', () => {
    const backend = createMemoryBackend();
    const store = noteStore('legacy', backend);
    backend.setItem('qy.test.legacy', JSON.stringify({ v: 1, data: { text: 'old', pinned: true } }));

    setBook('business');
    expect(store.get()).toEqual({ text: 'old', pinned: true });
    expect(backend.getItem('qy.business.test.legacy')).not.toBeNull();

    setBook('personal');
    expect(store.get()).toEqual({ text: '', pinned: false });
  });

  it('keeps the install-level preferences in one place', () => {
    expect(bookKey('qy.settings.prefs')).toBe('qy.settings.prefs');
    setBook('personal');
    expect(bookKey('qy.settings.prefs')).toBe('qy.settings.prefs');
    expect(bookKey('qy.debts.parties')).toBe('qy.personal.debts.parties');
    setBook('business');
  });
});
