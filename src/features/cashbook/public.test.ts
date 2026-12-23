import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { CashSource } from '../../domain/types';
import { incomeTotals, spendingTotals } from './public';
import { cashbookStore, type CashRow } from './store';

const TODAY = '2026-12-23';
const PERIOD = { start: '2026-12-01', end: '2026-12-31' };

/** A stored row as the selector sees it: the typed row, plus the source a mirrored ledger payment carries. */
type Row = CashRow & { readonly source?: CashSource };

function row(over: Omit<Partial<Row>, 'amountMinor'> & { readonly amountMinor: number }): Row {
  return {
    id: over.id ?? 'row-' + Math.random().toString(36).slice(2, 8),
    kind: over.kind ?? 'EXPENSE',
    category: over.category ?? 'طعام',
    currency: over.currency ?? 'SAR',
    amountMinor: minor(over.amountMinor),
    dateIso: over.dateIso ?? TODAY,
    note: over.note ?? null,
    party: over.party ?? null,
    method: over.method ?? 'cash',
    cancelled: over.cancelled ?? false,
    cancelledAt: over.cancelledAt ?? null,
    source: over.source,
  };
}

/**
 * The book keeps its bytes in localStorage, so the test owns that disk. Rows are seeded through the store,
 * which is how the screen writes them; a damaged book is a hand-written payload in the same place, which is
 * what a hand-edited or half-written key looks like in the browser.
 */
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
  cashbookStore.clear();
  Reflect.deleteProperty(globalThis, 'localStorage');
});

function seed(rows: readonly Row[]): void {
  cashbookStore.set([...rows]);
}

describe('what the book spent', () => {
  it('adds up the matching expenses of one category and currency', () => {
    seed([
      row({ amountMinor: 1_200 }),
      row({ amountMinor: 3_450, dateIso: '2026-12-05' }),
      row({ amountMinor: 50, category: 'وقود' }),
    ]);

    const totals = spendingTotals(PERIOD);

    expect(totals).toEqual([
      { category: 'طعام', currency: 'SAR', totalMinor: 4_650 },
      { category: 'وقود', currency: 'SAR', totalMinor: 50 },
    ]);
  });

  it('groups by the category text exactly as it is stored, never normalised', () => {
    seed([
      row({ amountMinor: 100, category: 'طعام' }),
      row({ amountMinor: 200, category: ' طعام' }),
      row({ amountMinor: 300, category: 'الطعام' }),
    ]);

    const totals = spendingTotals(PERIOD);

    expect(totals).toEqual([
      { category: 'طعام', currency: 'SAR', totalMinor: 100 },
      { category: ' طعام', currency: 'SAR', totalMinor: 200 },
      { category: 'الطعام', currency: 'SAR', totalMinor: 300 },
    ]);
  });

  it('leaves a cancelled row out, and a category that is only cancelled out with it', () => {
    seed([
      row({ amountMinor: 1_000 }),
      row({ amountMinor: 9_000, cancelled: true, cancelledAt: 1 }),
      row({ amountMinor: 4_000, category: 'صيانة', cancelled: true, cancelledAt: 2 }),
    ]);

    expect(spendingTotals(PERIOD)).toEqual([{ category: 'طعام', currency: 'SAR', totalMinor: 1_000 }]);
  });

  it('leaves income out: spending is what went out, not what came in', () => {
    seed([
      row({ kind: 'INCOME', amountMinor: 90_000, category: 'مبيعات' }),
      row({ kind: 'EXPENSE', amountMinor: 2_000, category: 'مبيعات' }),
    ]);

    expect(spendingTotals(PERIOD)).toEqual([{ category: 'مبيعات', currency: 'SAR', totalMinor: 2_000 }]);
  });

  it('leaves a debt payment mirrored into the book out', () => {
    seed([
      row({ amountMinor: 5_000, category: 'عملاء', source: 'AUTO_CUSTOMER' }),
      row({ amountMinor: 7_000, category: 'موردون', source: 'AUTO_SUPPLIER' }),
      row({ amountMinor: 300, category: 'نقل', source: 'MANUAL' }),
    ]);

    expect(spendingTotals(PERIOD)).toEqual([{ category: 'نقل', currency: 'SAR', totalMinor: 300 }]);
  });

  it('keeps two currencies apart instead of adding them together', () => {
    seed([
      row({ amountMinor: 1_000, currency: 'SAR' }),
      row({ amountMinor: 2_000, currency: 'KWD' }),
      row({ amountMinor: 500, currency: 'SAR' }),
    ]);

    expect(spendingTotals(PERIOD)).toEqual([
      { category: 'طعام', currency: 'SAR', totalMinor: 1_500 },
      { category: 'طعام', currency: 'KWD', totalMinor: 2_000 },
    ]);
  });

  it('counts the first and the last day of the period, and nothing outside them', () => {
    seed([
      row({ amountMinor: 100, dateIso: '2026-11-30' }),
      row({ amountMinor: 200, dateIso: '2026-12-01' }),
      row({ amountMinor: 400, dateIso: '2026-12-31' }),
      row({ amountMinor: 800, dateIso: '2027-01-01' }),
    ]);

    expect(spendingTotals(PERIOD)).toEqual([{ category: 'طعام', currency: 'SAR', totalMinor: 600 }]);
  });
});

describe('a book that is read and a book that is not', () => {
  it('says [] for a book that is readable and has nothing in the period', () => {
    seed([]);

    expect(spendingTotals(PERIOD)).toEqual([]);
  });

  it('says [] for a readable book whose only rows fall outside the period', () => {
    seed([row({ amountMinor: 500, dateIso: '2026-10-02' })]);

    expect(spendingTotals(PERIOD)).toEqual([]);
  });

  it('says null, never a zero, when the stored book cannot be read', () => {
    disk.set(cashbookStore.key, '{"v":1,"data":[{"id":"x","kind":"EXPENSE","amountMinor":5.5}]}');

    expect(spendingTotals(PERIOD)).toBeNull();
  });

  it('says null when the stored book is not a payload this app wrote', () => {
    disk.set(cashbookStore.key, 'not json at all');

    expect(spendingTotals(PERIOD)).toBeNull();
  });

  it('says null when there is no book yet', () => {
    expect(spendingTotals(PERIOD)).toBeNull();
  });
});

describe('a period it cannot read', () => {
  it('says null for a day that is not an ISO date, even when the book is readable', () => {
    seed([row({ amountMinor: 1_000 })]);

    expect(spendingTotals({ start: '01-12-2026', end: '2026-12-31' })).toBeNull();
    expect(spendingTotals({ start: '2026-12-01', end: '31-12-2026' })).toBeNull();
  });

  it('says null for a period that ends before it starts', () => {
    seed([row({ amountMinor: 1_000 })]);

    expect(spendingTotals({ start: '2026-12-31', end: '2026-12-01' })).toBeNull();
  });

  it('still answers a single-day period', () => {
    seed([row({ amountMinor: 1_000, dateIso: TODAY })]);

    expect(spendingTotals({ start: TODAY, end: TODAY })).toEqual([
      { category: 'طعام', currency: 'SAR', totalMinor: 1_000 },
    ]);
  });
});

describe('what the book took in', () => {
  it('counts income in its own currency, and never as spending', () => {
    seed([
      row({ amountMinor: 5_000, kind: 'INCOME' }),
      row({ amountMinor: 2_000, kind: 'INCOME', dateIso: '2026-12-04' }),
      row({ amountMinor: 9_000, kind: 'EXPENSE' }),
    ]);

    expect(incomeTotals(PERIOD)).toEqual([{ category: 'طعام', currency: 'SAR', totalMinor: 7_000 }]);
    expect(spendingTotals(PERIOD)).toEqual([{ category: 'طعام', currency: 'SAR', totalMinor: 9_000 }]);
  });

  it('leaves a cancelled income out, and says null for a book it cannot read', () => {
    seed([
      row({ amountMinor: 5_000, kind: 'INCOME' }),
      row({ amountMinor: 4_000, kind: 'INCOME', cancelled: true, cancelledAt: 1 }),
    ]);
    expect(incomeTotals(PERIOD)).toEqual([{ category: 'طعام', currency: 'SAR', totalMinor: 5_000 }]);

    cashbookStore.clear();
    expect(incomeTotals(PERIOD)).toBeNull();
  });
});
