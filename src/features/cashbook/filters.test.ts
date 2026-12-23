import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { CashItem } from '../../domain/types';
import { activeFilterCount, dateRangeOf, filterItems, NO_FILTER, periodOf, type FeedFilter } from './filters';
import { totalsFor } from './selectors';

const TODAY = '2026-12-23';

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

/** A book with one row of each kind the filters have to tell apart. */
const BOOK: readonly CashItem[] = [
  item({ id: 'a', kind: 'INCOME', amountMinor: 10_000, category: 'مبيعات', partyName: 'سالم' }),
  item({ id: 'b', kind: 'EXPENSE', amountMinor: 5_000, category: 'طعام', note: 'غداء' }),
  item({
    id: 'c',
    kind: 'INCOME',
    amountMinor: 50_000,
    currency: 'EGP',
    category: 'تحصيل عملاء',
    source: 'AUTO_CUSTOMER',
    dateIso: '2026-12-19',
    partyName: 'مريم',
    reference: 'P-000007',
  }),
  item({
    id: 'd',
    kind: 'EXPENSE',
    amountMinor: 7_500,
    category: 'طعام',
    dateIso: '2026-12-10',
    cancelled: true,
  }),
  item({
    id: 'e',
    kind: 'EXPENSE',
    amountMinor: 200,
    currency: 'KWD',
    category: 'إيجار',
    dateIso: '2026-01-05',
  }),
];

function filter(over: Partial<FeedFilter> = {}): FeedFilter {
  return { ...NO_FILTER, ...over };
}

function ids(items: readonly CashItem[]): readonly string[] {
  return items.map((row) => row.id);
}

describe('each filter narrows the feed', () => {
  it('keeps only the kind asked for', () => {
    expect(ids(filterItems(BOOK, filter({ kind: 'INCOME' }), TODAY).items)).toEqual(['a', 'c']);
    expect(ids(filterItems(BOOK, filter({ kind: 'EXPENSE' }), TODAY).items)).toEqual(['b', 'd', 'e']);
  });

  it('keeps one category exactly as the book stores it', () => {
    expect(ids(filterItems(BOOK, filter({ category: 'طعام' }), TODAY).items)).toEqual(['b', 'd']);
    expect(ids(filterItems(BOOK, filter({ category: 'تحصيل عملاء' }), TODAY).items)).toEqual(['c']);
  });

  it('keeps one currency, and never converts another into it', () => {
    expect(ids(filterItems(BOOK, filter({ currency: 'SAR' }), TODAY).items)).toEqual(['a', 'b', 'd']);
    expect(ids(filterItems(BOOK, filter({ currency: 'KWD' }), TODAY).items)).toEqual(['e']);
  });

  it('keeps the rows of one source, so the ledger rows can be read alone', () => {
    expect(ids(filterItems(BOOK, filter({ source: 'AUTO_CUSTOMER' }), TODAY).items)).toEqual(['c']);
    expect(ids(filterItems(BOOK, filter({ source: 'MANUAL' }), TODAY).items)).toEqual(['a', 'b', 'd', 'e']);
  });

  it('keeps active or cancelled rows, and both when no status is chosen', () => {
    expect(ids(filterItems(BOOK, filter({ status: 'active' }), TODAY).items)).toEqual(['a', 'b', 'c', 'e']);
    expect(ids(filterItems(BOOK, filter({ status: 'cancelled' }), TODAY).items)).toEqual(['d']);
    expect(ids(filterItems(BOOK, filter({ status: 'all' }), TODAY).items)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('keeps the day, the Saturday week, the month and the year the preset names', () => {
    expect(ids(filterItems(BOOK, filter({ period: 'day' }), TODAY).items)).toEqual(['a', 'b']);
    // 2026-12-19 is a Saturday: the week it starts runs to Friday 2026-12-25.
    expect(ids(filterItems(BOOK, filter({ period: 'week' }), TODAY).items)).toEqual(['a', 'b', 'c']);
    expect(ids(filterItems(BOOK, filter({ period: 'month' }), TODAY).items)).toEqual(['a', 'b', 'c', 'd']);
    expect(ids(filterItems(BOOK, filter({ period: 'year' }), TODAY).items)).toEqual([
      'a',
      'b',
      'c',
      'd',
      'e',
    ]);
  });

  it('puts the date range on top of the period, narrowing it and never widening it', () => {
    expect(ids(filterItems(BOOK, filter({ from: '2026-12-19' }), TODAY).items)).toEqual(['a', 'b', 'c']);
    expect(ids(filterItems(BOOK, filter({ to: '2026-12-10' }), TODAY).items)).toEqual(['d', 'e']);
    expect(ids(filterItems(BOOK, filter({ period: 'month', from: '2026-12-23' }), TODAY).items)).toEqual([
      'a',
      'b',
    ]);
  });

  it('searches the category, the party, the note and the reference', () => {
    expect(ids(filterItems(BOOK, filter({ text: 'سالم' }), TODAY).items)).toEqual(['a']);
    expect(ids(filterItems(BOOK, filter({ text: 'غداء' }), TODAY).items)).toEqual(['b']);
    expect(ids(filterItems(BOOK, filter({ text: 'P-000007' }), TODAY).items)).toEqual(['c']);
    expect(ids(filterItems(BOOK, filter({ text: 'مبيعات' }), TODAY).items)).toEqual(['a']);
  });

  it('keeps the amounts between the two bounds, read in the row currency', () => {
    expect(ids(filterItems(BOOK, filter({ currency: 'SAR', minAmount: '60' }), TODAY).items)).toEqual([
      'a',
      'd',
    ]);
    // 75.00 is above the bound, and the cancelled row is not counted in it either way.
    expect(ids(filterItems(BOOK, filter({ currency: 'SAR', maxAmount: '60' }), TODAY).items)).toEqual(['b']);
    // A three-decimal currency takes a three-decimal bound: 0.200 is 200 fils, which the row has.
    expect(ids(filterItems(BOOK, filter({ currency: 'KWD', minAmount: '0.200' }), TODAY).items)).toEqual([
      'e',
    ]);
  });

  it('applies several filters together', () => {
    const result = filterItems(
      BOOK,
      filter({ kind: 'EXPENSE', currency: 'SAR', status: 'active', period: 'month' }),
      TODAY,
    );
    expect(ids(result.items)).toEqual(['b']);
  });
});

describe('the totals follow the filter', () => {
  it('adds up only the rows the filter kept, in one currency', () => {
    // The cancelled expense is out of the whole book's figure too, not only out of the filtered ones.
    const all = totalsFor(BOOK, 'SAR');
    expect(all.netMinor).toBe(10_000 - 5_000);

    const onlyIncome = filterItems(BOOK, filter({ kind: 'INCOME' }), TODAY);
    expect(totalsFor(onlyIncome.items, 'SAR').netMinor).toBe(10_000);

    const onlyActive = filterItems(BOOK, filter({ status: 'active' }), TODAY);
    expect(totalsFor(onlyActive.items, 'SAR').netMinor).toBe(10_000 - 5_000);
  });

  it('shows nothing rather than the whole book when the filter matches nothing', () => {
    const result = filterItems(BOOK, filter({ category: 'لا يوجد' }), TODAY);
    expect(result.items).toEqual([]);
    expect(result.problems).toEqual([]);
    expect(totalsFor(result.items, 'SAR').netMinor).toBe(0);
    expect(totalsFor(result.items, 'SAR').count).toBe(0);
  });
});

describe('a filter the app cannot read', () => {
  it('says so instead of quietly showing the whole book', () => {
    for (const bad of [
      { from: '23-12-2026' },
      { to: '2026-13-01' },
      { from: '2026-12-31', to: '2026-12-01' },
    ]) {
      const result = filterItems(BOOK, filter(bad), TODAY);
      expect(result.items).toEqual([]);
      expect(result.problems).toEqual([{ code: 'range' }]);
    }
  });

  it('refuses a bound the row currency cannot hold, and names the currency', () => {
    const result = filterItems(BOOK, filter({ currency: 'SAR', minAmount: '1.234' }), TODAY);
    expect(result.items).toEqual([]);
    expect(result.problems).toEqual([{ code: 'amount', currency: 'SAR' }]);
  });

  it('accepts a bound every row currency can hold', () => {
    expect(filterItems(BOOK, filter({ minAmount: '10' }), TODAY).problems).toEqual([]);
  });
});

describe('the period and the count', () => {
  it('answers the four presets the README names, and every day for none', () => {
    expect(periodOf('all', TODAY)).toBeNull();
    expect(periodOf('day', TODAY)).toEqual({ start: TODAY, end: TODAY });
    expect(periodOf('week', TODAY)).toEqual({ start: '2026-12-19', end: '2026-12-25' });
    expect(periodOf('month', TODAY)).toEqual({ start: '2026-12-01', end: '2026-12-31' });
    expect(periodOf('year', TODAY)).toEqual({ start: '2026-01-01', end: '2026-12-31' });
  });

  it('leaves the days unbounded when neither a period nor a range is chosen', () => {
    expect(dateRangeOf(NO_FILTER, TODAY)).toBeNull();
  });

  it('counts the fields that narrow, for the panel summary', () => {
    expect(activeFilterCount(NO_FILTER)).toBe(0);
    expect(activeFilterCount(filter({ kind: 'INCOME' }))).toBe(1);
    expect(activeFilterCount(filter({ kind: 'INCOME', period: 'month', text: 'سالم' }))).toBe(3);
    expect(activeFilterCount(filter({ from: '2026-12-01', to: '2026-12-31' }))).toBe(1);
    expect(activeFilterCount(filter({ minAmount: '10', maxAmount: '20' }))).toBe(1);
  });
});
