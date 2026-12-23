import { describe, expect, it } from 'vitest';
import { createMemoryBackend, defineStore } from '../../lib/storage';
import { feedOf, currenciesOf, readDraft, totalsFor, type DraftInput } from './selectors';
import { minor } from '../../domain/money';
import { cashbookStore, isRowList, type CashRow } from './store';

const TODAY = '2026-12-23';
const YESTERDAY = '2026-12-22';

function row(
  over: Omit<Partial<CashRow>, 'amountMinor'> & {
    readonly kind: CashRow['kind'];
    readonly amountMinor: number;
  },
): CashRow {
  return {
    id: over.id ?? 'row-' + Math.random().toString(36).slice(2, 8),
    kind: over.kind,
    category: over.category ?? 'طعام',
    currency: over.currency ?? 'SAR',
    amountMinor: minor(over.amountMinor),
    dateIso: over.dateIso ?? TODAY,
    note: over.note ?? null,
    party: over.party ?? null,
    cancelled: over.cancelled ?? false,
    cancelledAt: over.cancelledAt ?? null,
  };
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
    ...over,
  };
}

describe('the balance is what the rows say', () => {
  it('adds income and subtracts expense in the same currency', () => {
    const rows = [row({ kind: 'INCOME', amountMinor: 10_000 }), row({ kind: 'EXPENSE', amountMinor: 3_000 })];
    expect(totalsFor(rows, 'SAR', TODAY).balanceMinor).toBe(7_000);
  });

  it('keeps currencies apart instead of adding them together', () => {
    const rows = [
      row({ kind: 'INCOME', amountMinor: 10_000, currency: 'SAR' }),
      row({ kind: 'INCOME', amountMinor: 5_000, currency: 'YER' }),
    ];
    expect(totalsFor(rows, 'SAR', TODAY).balanceMinor).toBe(10_000);
    expect(totalsFor(rows, 'YER', TODAY).balanceMinor).toBe(5_000);
    expect(currenciesOf(rows)).toEqual(['SAR', 'YER']);
  });

  it('goes negative when the expense is larger, without losing the sign', () => {
    const rows = [row({ kind: 'EXPENSE', amountMinor: 3_000 })];
    expect(totalsFor(rows, 'SAR', TODAY).balanceMinor).toBe(-3_000);
  });

  it('counts every day in the balance but only today in today', () => {
    const rows = [
      row({ kind: 'INCOME', amountMinor: 10_000, dateIso: YESTERDAY }),
      row({ kind: 'INCOME', amountMinor: 4_000, dateIso: TODAY }),
      row({ kind: 'EXPENSE', amountMinor: 1_500, dateIso: TODAY }),
    ];
    const t = totalsFor(rows, 'SAR', TODAY);
    expect(t.balanceMinor).toBe(12_500);
    expect(t.todayInMinor).toBe(4_000);
    expect(t.todayOutMinor).toBe(1_500);
    expect(t.todayNetMinor).toBe(2_500);
  });

  it('leaves a cancelled row out of the balance and out of today', () => {
    const live = row({ kind: 'EXPENSE', amountMinor: 3_000 });
    const cancelled = row({ kind: 'EXPENSE', amountMinor: 9_000, cancelled: true, cancelledAt: 1 });
    const rows = [row({ kind: 'INCOME', amountMinor: 10_000 }), live, cancelled];
    const t = totalsFor(rows, 'SAR', TODAY);
    expect(t.balanceMinor).toBe(7_000);
    expect(t.todayOutMinor).toBe(3_000);
    expect(t.todayNetMinor).toBe(7_000);
  });

  it('cancelling an expense raises the balance by exactly that amount', () => {
    const expense = row({ kind: 'EXPENSE', amountMinor: 3_000 });
    const before = totalsFor([expense], 'SAR', TODAY).balanceMinor;
    const after = totalsFor([{ ...expense, cancelled: true, cancelledAt: 2 }], 'SAR', TODAY).balanceMinor;
    expect(before).toBe(-3_000);
    expect(after).toBe(0);
  });
});

describe('the feed', () => {
  it('prints the amount in the row currency and marks the direction', () => {
    const feed = feedOf([
      row({ kind: 'INCOME', amountMinor: 10_000 }),
      row({ kind: 'EXPENSE', amountMinor: 1_234, currency: 'KWD' }),
    ]);
    const inLine = feed.find((line) => line.item.kind === 'INCOME');
    const outLine = feed.find((line) => line.item.kind === 'EXPENSE');
    // The app's own formatter drops a zero fraction: 100.00 is printed 100, and the test asks for what it prints.
    expect(inLine?.amountText).toBe('100');
    expect(inLine?.signedText).toBe('+100');
    // A three-decimal currency keeps its three decimals: the amount is not re-scaled to look like the others.
    expect(outLine?.amountText).toBe('1.234');
    expect(outLine?.signedText).toBe('−1.234');
  });

  it('puts the newest day first and keeps cancelled rows in the list', () => {
    const feed = feedOf([
      row({ kind: 'INCOME', amountMinor: 100, dateIso: YESTERDAY }),
      row({ kind: 'INCOME', amountMinor: 200, dateIso: TODAY }),
      row({ kind: 'EXPENSE', amountMinor: 50, dateIso: TODAY, cancelled: true, cancelledAt: 3 }),
    ]);
    expect(feed[0]?.item.dateIso).toBe(TODAY);
    expect(feed[1]?.item.dateIso).toBe(TODAY);
    expect(feed[2]?.item.dateIso).toBe(YESTERDAY);
    expect(feed.some((line) => line.item.cancelled)).toBe(true);
  });

  it('carries the party into the field the rest of the app reads', () => {
    const feed = feedOf([row({ kind: 'INCOME', amountMinor: 100, party: 'سالم' })]);
    expect(feed[0]?.item.partyName).toBe('سالم');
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

  it('refuses zero, a negative, text, and more decimals than the currency has', () => {
    for (const amountText of ['0', '-5', 'abc', '1.234', '']) {
      const result = readDraft(draft({ amountText, currency: 'SAR' }), TODAY);
      expect(result).toEqual({ ok: false, reason: 'amount' });
    }
  });

  it('refuses the opening balance on the expense side, and a second one in the same currency', () => {
    expect(readDraft(draft({ kind: 'EXPENSE', category: 'رصيد افتتاحي' }), TODAY)).toEqual({
      ok: false,
      reason: 'opening',
    });
    const rows = [
      {
        id: 'x',
        kind: 'INCOME' as const,
        category: 'رصيد افتتاحي',
        currency: 'SAR',
        amountMinor: minor(1000),
        dateIso: TODAY,
        note: null,
        party: null,
        cancelled: false,
        cancelledAt: null,
      },
    ];
    expect(readDraft(draft({ category: 'رصيد افتتاحي', currency: 'SAR' }), TODAY, { rows })).toEqual({
      ok: false,
      reason: 'openingTaken',
    });
    expect(readDraft(draft({ category: 'رصيد افتتاحي', currency: 'YER' }), TODAY, { rows }).ok).toBe(true);
  });

  it('refuses a missing category, a malformed date and a date after today', () => {
    expect(readDraft(draft({ category: '   ' }), TODAY)).toEqual({ ok: false, reason: 'category' });
    expect(readDraft(draft({ dateIso: '23-12-2026' }), TODAY)).toEqual({ ok: false, reason: 'date' });
    expect(readDraft(draft({ dateIso: '2026-12-24' }), TODAY)).toEqual({ ok: false, reason: 'future' });
  });

  it('accepts today itself', () => {
    const result = readDraft(draft({ dateIso: TODAY }), TODAY);
    expect(result.ok).toBe(true);
  });
});

describe('the store', () => {
  it('round-trips rows and refuses a hand-edited payload instead of trusting it', () => {
    const backend = createMemoryBackend();
    const store = defineStore<CashRow[]>(
      'qy.cashbook.entries',
      {
        version: 1,
        initial: () => [],
        validate: isRowList,
      },
      backend,
    );

    expect(store.get()).toEqual([]);
    const saved = [row({ kind: 'INCOME', amountMinor: 500 })];
    store.set(saved);
    expect(store.get()).toEqual(saved);

    // A row with a float amount is not a book this app wrote; the store falls back rather than passing it on.
    backend.setItem(store.key, JSON.stringify({ v: 1, data: [{ ...saved[0], amountMinor: 5.5 }] }));
    expect(store.get()).toEqual([]);
  });

  it('is the store the screen writes through, on its own key', () => {
    expect(cashbookStore.key).toBe('qy.business.cashbook.entries');
  });
});

describe('the feed order', () => {
  it('puts the newest day first and, within one day, the row written last first', () => {
    const base = {
      kind: 'EXPENSE' as const,
      currency: 'SAR',
      note: null,
      party: null,
      cancelled: false,
      cancelledAt: null,
    };
    const rows: CashRow[] = [
      { ...base, id: 'a', category: 'أول', amountMinor: minor(100), dateIso: '2026-12-20' },
      { ...base, id: 'b', category: 'ثاني', amountMinor: minor(200), dateIso: '2026-12-22' },
      { ...base, id: 'c', category: 'ثالث', amountMinor: minor(300), dateIso: '2026-12-20' },
      { ...base, id: 'd', category: 'رابع', amountMinor: minor(400), dateIso: '2026-12-21' },
    ];
    expect(feedOf(rows).map((line) => line.item.category)).toEqual(['ثاني', 'رابع', 'ثالث', 'أول']);
  });
});
