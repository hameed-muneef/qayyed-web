import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { CashItem } from '../../domain/types';
import { createMemoryBackend, defineStore } from '../../lib/storage';
import {
  categoriesOf,
  currenciesOf,
  feedOf,
  mergeFeed,
  readDraft,
  totalsFor,
  type DraftInput,
} from './selectors';
import { cashbookStore, isRowList, migrateRows, methodOf, toCashItem, type CashRow } from './store';

const TODAY = '2026-12-23';
const YESTERDAY = '2026-12-22';

function item(
  over: Omit<Partial<CashItem>, 'amountMinor'> & {
    readonly kind: CashItem['kind'];
    readonly amountMinor: number;
  },
) {
  return {
    id: over.id ?? 'row-' + Math.random().toString(36).slice(2, 8),
    kind: over.kind,
    source: over.source ?? 'MANUAL',
    category: over.category ?? 'طعام',
    currency: over.currency ?? 'SAR',
    amountMinor: minor(over.amountMinor),
    dateIso: over.dateIso ?? TODAY,
    note: over.note ?? null,
    partyName: over.partyName ?? null,
    linkedEntryId: over.linkedEntryId ?? null,
    cancelled: over.cancelled ?? false,
    reference: over.reference ?? null,
    transactionType: over.transactionType ?? null,
  } satisfies CashItem;
}

function draft(over: Partial<DraftInput> = {}): DraftInput {
  return {
    kind: 'INCOME',
    amountText: '100',
    currency: 'SAR',
    category: 'مبيعات',
    party: '',
    note: '',
    dateIso: TODAY,
    method: 'cash',
    ...over,
  };
}

describe('the totals are what the rows say', () => {
  it('adds income, subtracts expense and reports both sides of the same currency', () => {
    const items = [
      item({ kind: 'INCOME', amountMinor: 10_000 }),
      item({ kind: 'EXPENSE', amountMinor: 3_000 }),
    ];
    const totals = totalsFor(items, 'SAR');
    expect(totals.netMinor).toBe(7_000);
    expect(totals.inMinor).toBe(10_000);
    expect(totals.outMinor).toBe(3_000);
    expect(totals.count).toBe(2);
  });

  it('keeps currencies apart instead of adding them together', () => {
    const items = [
      item({ kind: 'INCOME', amountMinor: 10_000, currency: 'SAR' }),
      item({ kind: 'INCOME', amountMinor: 5_000, currency: 'YER' }),
    ];
    expect(totalsFor(items, 'SAR').netMinor).toBe(10_000);
    expect(totalsFor(items, 'YER').netMinor).toBe(5_000);
    expect(currenciesOf(items)).toEqual(['SAR', 'YER']);
  });

  it('goes negative when the expense is larger, without losing the sign', () => {
    expect(totalsFor([item({ kind: 'EXPENSE', amountMinor: 3_000 })], 'SAR').netMinor).toBe(-3_000);
  });

  it('leaves a cancelled row out of every figure and out of the count', () => {
    const items = [
      item({ kind: 'INCOME', amountMinor: 10_000 }),
      item({ kind: 'EXPENSE', amountMinor: 3_000 }),
      item({ kind: 'EXPENSE', amountMinor: 9_000, cancelled: true }),
    ];
    const totals = totalsFor(items, 'SAR');
    expect(totals.netMinor).toBe(7_000);
    expect(totals.outMinor).toBe(3_000);
    expect(totals.count).toBe(2);
  });

  it('cancelling an expense raises the net by exactly that amount', () => {
    const expense = item({ kind: 'EXPENSE', amountMinor: 3_000 });
    expect(totalsFor([expense], 'SAR').netMinor).toBe(-3_000);
    expect(totalsFor([{ ...expense, cancelled: true }], 'SAR').netMinor).toBe(0);
  });

  it('counts a ledger payment in the currency the ledger recorded, with no conversion', () => {
    const items = [
      item({ kind: 'INCOME', amountMinor: 250_000, source: 'AUTO_CUSTOMER', currency: 'EGP' }),
      item({ kind: 'EXPENSE', amountMinor: 100_000, source: 'AUTO_SUPPLIER', currency: 'EGP' }),
      item({ kind: 'INCOME', amountMinor: 1_000, currency: 'SAR' }),
    ];
    expect(totalsFor(items, 'EGP').netMinor).toBe(150_000);
    expect(totalsFor(items, 'EGP').count).toBe(2);
    expect(totalsFor(items, 'SAR').count).toBe(1);
  });
});

describe('the feed', () => {
  it('prints the amount in the row currency, with no sign in front of it', () => {
    const feed = feedOf([
      item({ kind: 'INCOME', amountMinor: 10_000 }),
      item({ kind: 'EXPENSE', amountMinor: 1_234, currency: 'KWD' }),
    ]);
    const inLine = feed.find((line) => line.item.kind === 'INCOME');
    const outLine = feed.find((line) => line.item.kind === 'EXPENSE');
    // The app's own formatter drops a zero fraction: 100.00 is printed 100, and the test asks for what it prints.
    expect(inLine?.amountText).toBe('100');
    // No sign: the row's own colour carries the direction, so both fields print the same figure.
    expect(inLine?.signedText).toBe('100');
    // A three-decimal currency keeps its three decimals: the amount is not re-scaled to look like the others.
    expect(outLine?.amountText).toBe('1.234');
    expect(outLine?.signedText).toBe('1.234');
  });

  it('puts the newest day first and keeps cancelled rows in the list', () => {
    const feed = feedOf([
      item({ kind: 'INCOME', amountMinor: 100, dateIso: YESTERDAY }),
      item({ kind: 'INCOME', amountMinor: 200, dateIso: TODAY }),
      item({ kind: 'EXPENSE', amountMinor: 50, dateIso: TODAY, cancelled: true }),
    ]);
    expect(feed[0]?.item.dateIso).toBe(TODAY);
    expect(feed[1]?.item.dateIso).toBe(TODAY);
    expect(feed[2]?.item.dateIso).toBe(YESTERDAY);
    expect(feed.some((line) => line.item.cancelled)).toBe(true);
  });

  it('carries the party into the field the rest of the app reads', () => {
    const feed = feedOf([item({ kind: 'INCOME', amountMinor: 100, partyName: 'سالم' })]);
    expect(feed[0]?.item.partyName).toBe('سالم');
  });

  it('reads the ledger rows above the typed rows of the same day, and keeps both', () => {
    const typed = [item({ kind: 'EXPENSE', amountMinor: 100, category: 'طعام' })];
    const ledger = [
      item({
        kind: 'INCOME',
        amountMinor: 500,
        category: 'تحصيل عملاء',
        source: 'AUTO_CUSTOMER',
        linkedEntryId: 'e1',
      }),
    ];
    const feed = feedOf(mergeFeed(typed, ledger));
    expect(feed).toHaveLength(2);
    expect(feed[0]?.item.source).toBe('AUTO_CUSTOMER');
    expect(feed[1]?.item.category).toBe('طعام');
  });

  it('lists the category names the feed holds, once each, in the order they appear', () => {
    expect(
      categoriesOf([
        item({ kind: 'INCOME', amountMinor: 1, category: 'مبيعات' }),
        item({ kind: 'EXPENSE', amountMinor: 1, category: 'طعام' }),
        item({ kind: 'EXPENSE', amountMinor: 1, category: 'مبيعات' }),
      ]),
    ).toEqual(['مبيعات', 'طعام']);
  });
});

describe('a save refuses what it cannot store', () => {
  it('takes a good draft and keeps the figures it was given', () => {
    const result = readDraft(draft({ amountText: '1234.50', party: ' سالم ', note: ' ' }), TODAY);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.amountMinor).toBe(123_450);
      expect(result.value.party).toBe('سالم');
      expect(result.value.note).toBeNull();
    }
  });

  it('names the cause: a blank field, an unreadable amount and a zero are not the same mistake', () => {
    // Each one is refused for its own reason, so the screen can say what is actually wrong.
    expect(readDraft(draft({ amountText: '' }), TODAY)).toEqual({ ok: false, reason: 'amountEmpty' });
    for (const amountText of ['abc', '1.234', '-5']) {
      expect(readDraft(draft({ amountText, currency: 'SAR' }), TODAY)).toEqual({
        ok: false,
        reason: 'amountInvalid',
      });
    }
    expect(readDraft(draft({ amountText: '0' }), TODAY)).toEqual({ ok: false, reason: 'amountZero' });
    expect(readDraft(draft({ amountText: '10.005', currency: 'SAR' }), TODAY)).toEqual({
      ok: false,
      reason: 'amountInvalid',
    });
  });

  it('refuses a missing category, a malformed date and a date after today', () => {
    expect(readDraft(draft({ category: '   ' }), TODAY)).toEqual({ ok: false, reason: 'category' });
    expect(readDraft(draft({ dateIso: '23-12-2026' }), TODAY)).toEqual({ ok: false, reason: 'date' });
    expect(readDraft(draft({ dateIso: '2026-12-24' }), TODAY)).toEqual({ ok: false, reason: 'future' });
  });

  it('refuses a category name the ledger owns, in either book mode and whatever the spacing', () => {
    for (const category of ['تحصيل عملاء', ' تحصيل  عملاء ', 'سداد موردين', 'تحصيل ديون', 'سداد ديون']) {
      expect(readDraft(draft({ category }), TODAY)).toEqual({ ok: false, reason: 'reserved' });
    }
  });

  it('still accepts a category that only looks like one of them', () => {
    expect(readDraft(draft({ category: 'تحصيل' }), TODAY).ok).toBe(true);
    expect(readDraft(draft({ category: 'تحصيل عملاء جملة' }), TODAY).ok).toBe(true);
  });

  it('accepts today itself', () => {
    expect(readDraft(draft({ dateIso: TODAY }), TODAY).ok).toBe(true);
  });

  it('carries the method the merchant chose into the row it writes', () => {
    const result = readDraft(draft({ method: 'transfer' }), TODAY);
    expect(result.ok).toBe(true);
    expect(result.ok ? result.value.method : null).toBe('transfer');
  });

  it('refuses a save that names no method the book knows', () => {
    // The method decides whether the money is in the drawer tonight, so it is never guessed at save time.
    for (const method of ['', 'bank', 'CASH']) {
      expect(readDraft(draft({ method: method as DraftInput['method'] }), TODAY)).toEqual({
        ok: false,
        reason: 'method',
      });
    }
  });
});

describe('the store', () => {
  it('round-trips rows and refuses a hand-edited payload instead of trusting it', () => {
    const backend = createMemoryBackend();
    const store = defineStore<CashRow[]>(
      'qy.cashbook.entries',
      { version: 1, initial: () => [], validate: isRowList },
      backend,
    );

    expect(store.get()).toEqual([]);
    const saved: CashRow[] = [
      {
        id: 'row-1',
        kind: 'INCOME',
        category: 'مبيعات',
        currency: 'SAR',
        amountMinor: minor(500),
        dateIso: TODAY,
        note: null,
        party: null,
        cancelled: false,
        cancelledAt: null,
      },
    ];
    store.set(saved);
    expect(store.get()).toEqual(saved);

    // A row with a float amount is not a book this app wrote; the store falls back rather than passing it on.
    backend.setItem(store.key, JSON.stringify({ v: 1, data: [{ ...saved[0], amountMinor: 5.5 }] }));
    expect(store.get()).toEqual([]);
  });

  it('is the store the screen writes through, on its own key', () => {
    expect(cashbookStore.key).toBe('qy.cashbook.entries');
  });

  it('reads a row written before the method existed as cash, which is what it counted as', () => {
    const v1Row = {
      id: 'row-1',
      kind: 'INCOME',
      category: 'مبيعات',
      currency: 'SAR',
      amountMinor: 500,
      dateIso: TODAY,
      note: null,
      party: null,
      cancelled: false,
      cancelledAt: null,
    };
    const backend = createMemoryBackend();
    backend.setItem('qy.cashbook.entries', JSON.stringify({ v: 1, data: [v1Row] }));
    const store = defineStore<CashRow[]>(
      'qy.cashbook.entries',
      { version: 2, initial: () => [], migrate: migrateRows, validate: isRowList },
      backend,
    );

    const [migrated] = store.get();
    expect(store.readState()).toBe('ok');
    expect(migrated?.method).toBe('cash');
    expect(migrated?.amountMinor).toBe(500);

    // A payload from a version this build cannot read is refused, not guessed at.
    expect(() => migrateRows([v1Row], 7)).toThrow();
    expect(() => migrateRows('not a list', 1)).toThrow();
  });

  it('reads a row that states no method as cash, and keeps a stated one', () => {
    const base: CashRow = {
      id: 'row-1',
      kind: 'EXPENSE',
      category: 'طعام',
      currency: 'SAR',
      amountMinor: minor(1_000),
      dateIso: TODAY,
      note: null,
      party: null,
      cancelled: false,
      cancelledAt: null,
    };
    expect(methodOf(base)).toBe('cash');
    expect(methodOf({ ...base, method: 'cheque' })).toBe('cheque');
    expect(toCashItem({ ...base, method: 'wallet' }).transactionType).toBe('wallet');
  });

  it('maps a stored row to the feed shape with the source the merchant typed it under', () => {
    const mapped = toCashItem({
      id: 'row-1',
      kind: 'EXPENSE',
      category: 'طعام',
      currency: 'SAR',
      amountMinor: minor(1_000),
      dateIso: TODAY,
      note: 'غداء',
      party: 'سالم',
      cancelled: false,
      cancelledAt: null,
    });
    expect(mapped.source).toBe('MANUAL');
    expect(mapped.partyName).toBe('سالم');
    expect(mapped.linkedEntryId).toBeNull();
  });
});

describe('the feed order', () => {
  it('puts the newest day first and, within one day, the row written last first', () => {
    const items: CashItem[] = [
      item({ id: 'a', kind: 'EXPENSE', amountMinor: 100, category: 'أول', dateIso: '2026-12-20' }),
      item({ id: 'b', kind: 'EXPENSE', amountMinor: 200, category: 'ثاني', dateIso: '2026-12-22' }),
      item({ id: 'c', kind: 'EXPENSE', amountMinor: 300, category: 'ثالث', dateIso: '2026-12-20' }),
      item({ id: 'd', kind: 'EXPENSE', amountMinor: 400, category: 'رابع', dateIso: '2026-12-21' }),
    ];
    expect(feedOf(items).map((line) => line.item.category)).toEqual(['ثاني', 'رابع', 'ثالث', 'أول']);
  });
});
