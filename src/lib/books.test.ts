import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_BOOK_ID,
  activeBookId,
  canonicalKeyForBook,
  createMemoryBackend,
  defineStore,
  setStorageBackend,
  storageKeyForBook,
} from './storage';
import { createBook, deleteBook, listBooks, switchBook } from './books';

describe('multi-book storage & registry', () => {
  beforeEach(() => {
    setStorageBackend(createMemoryBackend());
  });

  it('keeps legacy canonical keys for default book and namespaces secondary books', () => {
    expect(storageKeyForBook(DEFAULT_BOOK_ID, 'qy.debts.parties')).toBe('qy.debts.parties');
    expect(storageKeyForBook('b123', 'qy.debts.parties')).toBe('qy.b.b123.debts.parties');
    expect(storageKeyForBook('b123', 'qy.prefs.theme')).toBe('qy.prefs.theme');
    expect(storageKeyForBook('b123', 'qy.books.registry')).toBe('qy.books.registry');

    expect(canonicalKeyForBook(DEFAULT_BOOK_ID, 'qy.debts.parties')).toBe('qy.debts.parties');
    expect(canonicalKeyForBook(DEFAULT_BOOK_ID, 'qy.b.b123.debts.parties')).toBeNull();
    expect(canonicalKeyForBook('b123', 'qy.b.b123.debts.parties')).toBe('qy.debts.parties');
    expect(canonicalKeyForBook('b123', 'qy.debts.parties')).toBeNull();
  });

  it('isolates book-scoped store data between business and personal books', () => {
    const notesStore = defineStore<readonly string[]>('qy.test.notes', {
      version: 1,
      initial: () => [],
    });

    notesStore.set(['business-note']);
    expect(notesStore.get()).toEqual(['business-note']);

    const created = createBook(
      { name: 'مصروفي الشخصي', mode: 'personal', country: 'SA', currency: 'SAR' },
      1000,
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(activeBookId()).toBe(created.value.id);
    // Secondary book starts completely empty
    expect(notesStore.get()).toEqual([]);
    notesStore.set(['personal-note']);
    expect(notesStore.get()).toEqual(['personal-note']);

    // Switching back to default restores original data untouched
    const back = switchBook(DEFAULT_BOOK_ID);
    expect(back.ok).toBe(true);
    expect(notesStore.get()).toEqual(['business-note']);

    // Deleting the secondary book removes its data and returns to default
    const removed = deleteBook(created.value.id);
    expect(removed.ok).toBe(true);
    expect(listBooks().some((b) => b.id === created.value.id)).toBe(false);
  });

  it('refuses invalid book creation and prevents deleting the default book', () => {
    expect(createBook({ name: '   ', mode: 'business', country: 'YE', currency: 'YER' }).ok).toBe(false);
    expect(createBook({ name: 'متجر', mode: 'business', country: 'YE', currency: 'ZZZ' }).ok).toBe(false);
    expect(deleteBook(DEFAULT_BOOK_ID)).toEqual({ ok: false, reason: 'cannot-delete-default' });
  });
});
