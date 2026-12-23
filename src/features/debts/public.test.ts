import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { debtsReadState, readEntries } from './public';
import { allocationsStore, auditStore, countersStore, entriesStore, partiesStore } from './store';

let disk: Map<string, string>;

beforeEach(() => {
  disk = new Map();
  const storage = {
    getItem: (key: string): string | null => disk.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      disk.set(key, value);
    },
    removeItem: (key: string): void => {
      disk.delete(key);
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
});

afterEach(() => {
  partiesStore.clear();
  entriesStore.clear();
  allocationsStore.clear();
  auditStore.clear();
  countersStore.clear();
  Reflect.deleteProperty(globalThis, 'localStorage');
});

describe('debts read state', () => {
  it('reports an empty, unread ledger as absent', () => {
    expect(readEntries()).toEqual([]);
    expect(debtsReadState()).toBe('absent');
  });

  it('reports an explicitly stored empty ledger as readable', () => {
    entriesStore.set([]);

    expect(readEntries()).toEqual([]);
    expect(debtsReadState()).toBe('ok');
  });

  it('reports an unreadable ledger instead of hiding it as an empty one', () => {
    disk.set(entriesStore.key, 'not json');

    expect(readEntries()).toEqual([]);
    expect(debtsReadState()).toBe('unreadable');
  });
});
