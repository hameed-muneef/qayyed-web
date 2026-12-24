/**
 * Multi-book registry: lets one person keep separate Business and Personal books on the same device
 * without ever mixing a single amount, party, or budget between them.
 *
 * The primary book always keeps id 'default' and the exact canonical store keys. Additional books
 * receive isolated namespaces (`qy.b.<id>.*`) handled transparently by `src/lib/storage.ts`.
 */

import { isKnown } from '../domain/currencies';
import type { Mode } from '../domain/types';
import {
  DEFAULT_BOOK_ID,
  activeBookId,
  activeStorageBackend,
  defineStore,
  setActiveBookId,
  storageKeyForBook,
} from './storage';

export interface BookMeta {
  readonly id: string;
  readonly name: string;
  readonly mode: Mode;
  readonly country: string;
  readonly currency: string;
  readonly createdAt: number;
}

export type BookRefusal =
  | 'name-empty'
  | 'name-too-long'
  | 'currency-unknown'
  | 'book-not-found'
  | 'cannot-delete-default';

export type BookOutcome<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly reason: BookRefusal };

function isBookMeta(value: unknown): value is BookMeta {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === 'string' &&
    /^[a-z0-9]{1,24}$/.test(row.id) &&
    typeof row.name === 'string' &&
    (row.mode === 'business' || row.mode === 'personal') &&
    typeof row.country === 'string' &&
    typeof row.currency === 'string' &&
    typeof row.createdAt === 'number' &&
    Number.isFinite(row.createdAt)
  );
}

function isBookList(value: unknown): value is readonly BookMeta[] {
  return Array.isArray(value) && value.every(isBookMeta);
}

export const booksRegistryStore = defineStore<readonly BookMeta[]>('qy.books.registry', {
  version: 1,
  initial: () => [],
  validate: isBookList,
});

function nextBookId(existing: readonly BookMeta[], now: number): string {
  const taken = new Set(existing.map((book) => book.id));
  const base = 'b' + now.toString(36).replace(/[^a-z0-9]/g, '');
  if (!taken.has(base)) return base.slice(0, 20);
  for (let i = 1; i < 1000; i += 1) {
    const candidate = (base + String(i)).slice(0, 20);
    if (!taken.has(candidate)) return candidate;
  }
  return 'b' + String(existing.length + 1);
}

/** Reads the full list of books, always including the primary ('default') book first. */
export function listBooks(defaultMeta?: {
  readonly name: string;
  readonly mode: Mode;
  readonly country: string;
  readonly currency: string;
  readonly createdAt: number;
}): readonly BookMeta[] {
  const stored = booksRegistryStore.get();
  const hasDefault = stored.some((book) => book.id === DEFAULT_BOOK_ID);
  if (hasDefault) {
    return stored;
  }
  const primary: BookMeta = {
    id: DEFAULT_BOOK_ID,
    name: defaultMeta?.name ?? '',
    mode: defaultMeta?.mode ?? 'business',
    country: defaultMeta?.country ?? '',
    currency: defaultMeta?.currency ?? '',
    createdAt: defaultMeta?.createdAt ?? 0,
  };
  return [primary, ...stored];
}

/** Keeps the active book's title, mode, and currency mirrored in the book registry. */
export function syncActiveBookMeta(meta: {
  readonly name: string;
  readonly mode: Mode;
  readonly country: string;
  readonly currency: string;
  readonly createdAt: number;
}): void {
  const id = activeBookId();
  const current = booksRegistryStore.get();
  const entry: BookMeta = {
    id,
    name: meta.name,
    mode: meta.mode,
    country: meta.country,
    currency: meta.currency,
    createdAt: meta.createdAt,
  };
  const idx = current.findIndex((book) => book.id === id);
  if (idx === -1) {
    if (id === DEFAULT_BOOK_ID) {
      booksRegistryStore.set([entry, ...current]);
    } else {
      booksRegistryStore.set([...current, entry]);
    }
    return;
  }
  const existing = current[idx];
  if (
    existing !== undefined &&
    existing.name === entry.name &&
    existing.mode === entry.mode &&
    existing.country === entry.country &&
    existing.currency === entry.currency
  ) {
    return;
  }
  const updated = current.slice();
  updated[idx] = entry;
  booksRegistryStore.set(updated);
}

export interface NewBookInput {
  readonly name: string;
  readonly mode: Mode;
  readonly country: string;
  readonly currency: string;
}

/** Creates a brand-new isolated book, initializes its settings, and opens it immediately. */
export function createBook(input: NewBookInput, now: number = Date.now()): BookOutcome<BookMeta> {
  const name = input.name.trim();
  if (name === '') return { ok: false, reason: 'name-empty' };
  if (name.length > 60) return { ok: false, reason: 'name-too-long' };
  const currency = input.currency.trim().toUpperCase();
  if (currency !== '' && !isKnown(currency)) return { ok: false, reason: 'currency-unknown' };

  const current = listBooks();
  const id = nextBookId(current, now);
  const meta: BookMeta = {
    id,
    name,
    mode: input.mode,
    country: input.country.trim().toUpperCase(),
    currency,
    createdAt: now,
  };

  // Seed the new book's isolated settings before switching so every screen sees a valid named book immediately.
  const backend = activeStorageBackend();
  backend.setItem(
    storageKeyForBook(id, 'qy.settings.business'),
    JSON.stringify({
      v: 1,
      data: {
        name: meta.name,
        country: meta.country,
        createdAt: now,
        defaultCurrency: meta.currency,
        fxBase: meta.currency,
        registry: '',
      },
    }),
  );
  backend.setItem(
    storageKeyForBook(id, 'qy.settings.prefs'),
    JSON.stringify({
      v: 1,
      data: {
        mode: meta.mode,
        fontScale: 1,
        reminder: { enabled: false, time: '08:00' },
        pin: null,
      },
    }),
  );

  booksRegistryStore.set([...current, meta]);
  setActiveBookId(id);
  return { ok: true, value: meta };
}

/** Switches to another registered book (or 'default'). */
export function switchBook(bookId: string): BookOutcome<string> {
  if (bookId !== DEFAULT_BOOK_ID) {
    const exists = booksRegistryStore.get().some((book) => book.id === bookId);
    if (!exists) return { ok: false, reason: 'book-not-found' };
  }
  setActiveBookId(bookId);
  return { ok: true, value: bookId };
}

/** Deletes a secondary book and all of its isolated keys. The primary book cannot be deleted here. */
export function deleteBook(bookId: string): BookOutcome<number> {
  if (bookId === DEFAULT_BOOK_ID) return { ok: false, reason: 'cannot-delete-default' };
  const existing = booksRegistryStore.get();
  if (!existing.some((book) => book.id === bookId)) return { ok: false, reason: 'book-not-found' };

  const backend = activeStorageBackend();
  const prefix = 'qy.b.' + bookId + '.';
  let removed = 0;
  for (const key of backend.keys?.() ?? []) {
    if (key.startsWith(prefix)) {
      backend.removeItem(key);
      removed += 1;
    }
  }
  booksRegistryStore.set(existing.filter((book) => book.id !== bookId));
  if (activeBookId() === bookId) {
    setActiveBookId(DEFAULT_BOOK_ID);
  }
  return { ok: true, value: removed };
}

export interface QuickModeOutcome {
  readonly ok: true;
  readonly mode: Mode;
  readonly bookId: string;
  readonly created: boolean;
  readonly changed: boolean;
}

/**
 * One-tap Personal ↔ Business switcher:
 *  - If the active book already has `targetMode`, does nothing (`changed: false`).
 *  - If an isolated book with `targetMode` already exists on this device, switches straight to it.
 *  - Otherwise, automatically creates a dedicated isolated book (`الدفتر الشخصي` or `الدفتر التجاري`)
 *    inheriting the user's country and currency, and switches to it immediately — zero data mixing.
 */
export function quickSwitchMode(
  targetMode: Mode,
  currentMeta: {
    readonly name: string;
    readonly mode: Mode;
    readonly country: string;
    readonly currency: string;
    readonly createdAt: number;
  },
  now: number = Date.now(),
): QuickModeOutcome {
  syncActiveBookMeta(currentMeta);
  const currentId = activeBookId();
  if (currentMeta.mode === targetMode) {
    return { ok: true, mode: targetMode, bookId: currentId, created: false, changed: false };
  }

  const all = listBooks(currentMeta);
  const existing = all.find((book) => book.mode === targetMode && book.id !== currentId);
  if (existing !== undefined) {
    setActiveBookId(existing.id);
    return { ok: true, mode: targetMode, bookId: existing.id, created: false, changed: true };
  }

  const country = currentMeta.country.trim() !== '' ? currentMeta.country.trim().toUpperCase() : 'YE';
  const currency =
    currentMeta.currency.trim() !== '' && isKnown(currentMeta.currency.trim().toUpperCase())
      ? currentMeta.currency.trim().toUpperCase()
      : 'YER';
  const defaultName = targetMode === 'personal' ? 'الدفتر الشخصي' : 'الدفتر التجاري';
  const created = createBook({ name: defaultName, mode: targetMode, country, currency }, now);
  if (created.ok) {
    return { ok: true, mode: targetMode, bookId: created.value.id, created: true, changed: true };
  }
  return { ok: true, mode: currentMeta.mode, bookId: currentId, created: false, changed: false };
}

