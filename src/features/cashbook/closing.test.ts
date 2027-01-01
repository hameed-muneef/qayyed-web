import { beforeEach, describe, expect, it } from 'vitest';
import { formatDisplayIn, formatMarkedIn, minor } from '../../domain/money';
import type { CashItem } from '../../domain/types';
import {
  blockingEntries,
  closingsStore,
  figuresFor,
  fingerprintOf,
  isClosingList,
  isStale,
  latestClosing,
  METHOD_OF_ROW,
  recordClosing,
  reflectedMethodOf,
  reviseClosing,
  statusOf,
} from './closing';

const TODAY = '2026-12-23';

/**
 * The case from the audit, exactly: a merchant changes 4,000 at the drawer, counts what is actually in it, and must
 * not be told he is short. Before this fix the exchange was invisible to the closing and the difference was -4,000.
 */
describe('a currency exchange at the drawer', () => {
  const exchange = {
    id: 'ex-1',
    dateIso: TODAY,
    fromCurrency: 'SAR',
    fromAmountMinor: minor(400_000),
    fromChannel: 'drawer' as const,
    toCurrency: 'YER',
    toAmountMinor: minor(26_000_000),
    toChannel: 'drawer' as const,
    rateNote: null,
    note: null,
    cancelled: false,
  };

  it('leaves the drawer, so a correct count is not a shortage', () => {
    const items = [item({ kind: 'INCOME', amountMinor: 100_000 })];
    const before = figuresFor(items, TODAY, 'SAR');
    // 1,000 came in and 4,000 left in another currency: what should be in the drawer is -3,000, not 1,000.
    expect(before.expectedMinor).toBe(minor(100_000));
    const after = figuresFor(items, TODAY, 'SAR', METHOD_OF_ROW, [], [exchange]);
    expect(after.expectedMinor).toBe(minor(100_000) - minor(400_000));
    expect(after.expectedMinor - before.expectedMinor).toBe(-400_000);
  });

  it('carries an exchange from an earlier day into the opening, not into today', () => {
    const earlier = { ...exchange, dateIso: YESTERDAY };
    const figures = figuresFor([], TODAY, 'SAR', METHOD_OF_ROW, [], [earlier]);
    expect(figures.openingMinor).toBe(-400_000);
  });

  it('ignores a cancelled exchange and one in another currency', () => {
    const cancelled = { ...exchange, cancelled: true };
    expect(figuresFor([], TODAY, 'SAR', METHOD_OF_ROW, [], [cancelled]).expectedMinor).toBe(0);
    const other = { ...exchange, fromCurrency: 'USD', toCurrency: 'EUR' };
    expect(figuresFor([], TODAY, 'SAR', METHOD_OF_ROW, [], [other]).expectedMinor).toBe(0);
  });
});

const YESTERDAY = '2026-12-22';
const TOMORROW = '2026-12-24';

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

/** A day of rows the merchant typed: 100.00 carried in, 250.00 in, 100.00 out, so 250.00 is expected. */
function typedDay(): readonly CashItem[] {
  return [
    item({ id: 'opening', kind: 'INCOME', amountMinor: 10_000, dateIso: YESTERDAY }),
    item({ id: 'in', kind: 'INCOME', amountMinor: 25_000 }),
    item({ id: 'out', kind: 'EXPENSE', amountMinor: 10_000 }),
  ];
}

/** The same day with a collection and a supplier payment from the ledger in it. */
function dayWithLedger(): readonly CashItem[] {
  return [
    ...typedDay(),
    item({
      id: 'collect',
      kind: 'INCOME',
      amountMinor: 50_000,
      source: 'AUTO_CUSTOMER',
      category: 'غير مصنّف من الديون',
      partyName: 'سالم',
      reference: 'P-000002',
    }),
    item({
      id: 'supplier',
      kind: 'EXPENSE',
      amountMinor: 20_000,
      source: 'AUTO_SUPPLIER',
      category: 'غير مصنّف من الديون',
      partyName: 'مورد الخضار',
      reference: 'P-000003',
    }),
  ];
}

beforeEach(() => {
  closingsStore.clear();
});

describe('what the book says should be in the drawer', () => {
  it('opens with the days before it and counts the day by where the money came from', () => {
    const figures = figuresFor(dayWithLedger(), TODAY, 'SAR');
    expect(figures.openingMinor).toBe(10_000);
    expect(figures.incomeMinor).toBe(25_000);
    expect(figures.expenseMinor).toBe(10_000);
    expect(figures.customerCollectionsMinor).toBe(50_000);
    expect(figures.supplierPaymentsMinor).toBe(20_000);
    // 100 opening + 250 in + 500 collected - 100 out - 200 to the supplier
    expect(figures.expectedMinor).toBe(55_000);
    expect(figures.rows).toBe(4);
  });

  it('leaves a cancelled row out, whether it was typed or mirrored from the ledger', () => {
    const items = [
      ...dayWithLedger(),
      item({ id: 'gone', kind: 'INCOME', amountMinor: 99_000, cancelled: true }),
      item({ id: 'reversed', kind: 'INCOME', amountMinor: 99_000, source: 'AUTO_CUSTOMER', cancelled: true }),
    ];
    expect(figuresFor(items, TODAY, 'SAR').expectedMinor).toBe(55_000);
  });

  it('ignores a row dated after the day: it cannot be in the drawer yet', () => {
    const items = [
      ...dayWithLedger(),
      item({ id: 'later', kind: 'INCOME', amountMinor: 70_000, dateIso: TOMORROW }),
    ];
    expect(figuresFor(items, TODAY, 'SAR').expectedMinor).toBe(55_000);
  });

  it('keeps the other currencies out of this currency closing', () => {
    const items = [...typedDay(), item({ id: 'kwd', kind: 'INCOME', amountMinor: 1_000, currency: 'KWD' })];
    expect(figuresFor(items, TODAY, 'SAR').expectedMinor).toBe(25_000);
    expect(figuresFor(items, TODAY, 'KWD').expectedMinor).toBe(1_000);
  });

  it('is the opening balance itself on a day with no rows', () => {
    const figures = figuresFor(
      [item({ kind: 'INCOME', amountMinor: 4_000, dateIso: YESTERDAY })],
      TODAY,
      'SAR',
    );
    expect(figures.expectedMinor).toBe(4_000);
    expect(figures.rows).toBe(0);
  });
});

describe('a payment method the book does not record', () => {
  it('is null for a mirrored payment and cash for a row the merchant typed', () => {
    expect(reflectedMethodOf(item({ kind: 'INCOME', amountMinor: 100 }))).toBe('cash');
    expect(reflectedMethodOf(item({ kind: 'INCOME', amountMinor: 100, source: 'AUTO_CUSTOMER' }))).toBeNull();
    expect(
      reflectedMethodOf(item({ kind: 'EXPENSE', amountMinor: 100, source: 'AUTO_SUPPLIER' })),
    ).toBeNull();
  });

  it('blocks its own day in its own currency, and nothing else', () => {
    const items = dayWithLedger();
    expect(blockingEntries(items, TODAY, 'SAR').map((entry) => entry.reference)).toEqual([
      'P-000002',
      'P-000003',
    ]);
    // A typed-only day has nothing blocking it.
    expect(blockingEntries(typedDay(), TODAY, 'SAR')).toEqual([]);
    // Another currency, another day, and a reversed payment do not block this one.
    expect(blockingEntries(items, TODAY, 'KWD')).toEqual([]);
    expect(blockingEntries(items, YESTERDAY, 'SAR')).toEqual([]);
    const reversed = items.map((row) => (row.source === 'MANUAL' ? row : { ...row, cancelled: true }));
    expect(blockingEntries(reversed, TODAY, 'SAR')).toEqual([]);
  });

  it('names the party and the reference of the entry that blocks the save', () => {
    const [first] = blockingEntries(dayWithLedger(), TODAY, 'SAR');
    expect(first?.partyName).toBe('سالم');
    expect(first?.reference).toBe('P-000002');
    expect(first?.amountMinor).toBe(50_000);
  });

  it('keeps a non-cash row out of the expected figure when the method is known', () => {
    const items = [
      item({ id: 'cash-in', kind: 'INCOME', amountMinor: 25_000 }),
      item({ id: 'transfer', kind: 'INCOME', amountMinor: 90_000 }),
    ];
    const methodOf = (row: CashItem) => (row.id === 'transfer' ? ('non-cash' as const) : ('cash' as const));

    const cashOnly = figuresFor(items, TODAY, 'SAR', methodOf);
    expect(cashOnly.expectedMinor).toBe(25_000);
    expect(cashOnly.nonCashMinor).toBe(90_000);
    expect(cashOnly.nonCashRows).toBe(1);
    expect(cashOnly.rows).toBe(1);

    // The default reads every row as the drawer sees it: a typed row is cash.
    expect(figuresFor(items, TODAY, 'SAR').expectedMinor).toBe(115_000);
    expect(METHOD_OF_ROW(items[0] as CashItem)).toBe('cash');
  });

  it('reads the method a typed row states, so a transfer is out of the drawer without a helper', () => {
    const items = [
      item({ id: 'cash-in', kind: 'INCOME', amountMinor: 25_000, transactionType: 'cash' }),
      item({ id: 'transfer', kind: 'INCOME', amountMinor: 90_000, transactionType: 'transfer' }),
      item({ id: 'card-out', kind: 'EXPENSE', amountMinor: 10_000, transactionType: 'card' }),
    ];

    // The default resolver reads what the row states: only the cash row is expected in the drawer.
    const figures = figuresFor(items, TODAY, 'SAR');
    expect(figures.expectedMinor).toBe(25_000);
    expect(figures.incomeMinor).toBe(25_000);
    expect(figures.expenseMinor).toBe(0);
    expect(figures.nonCashRows).toBe(2);
    expect(figures.nonCashMinor).toBe(80_000);
    expect(reflectedMethodOf(items[1] as CashItem)).toBe('non-cash');
    expect(reflectedMethodOf(items[0] as CashItem)).toBe('cash');

    // And a typed row never blocks the close: the merchant stated how it was paid.
    expect(blockingEntries(items, TODAY, 'SAR')).toEqual([]);
  });

  it('still treats a mirrored payment as unknown, whatever its day holds', () => {
    const mirrored = item({
      kind: 'INCOME',
      amountMinor: 50_000,
      source: 'AUTO_CUSTOMER',
      transactionType: 'PAYMENT',
    });
    expect(reflectedMethodOf(mirrored)).toBeNull();
  });
});

describe('the difference and the status', () => {
  it('is balanced at zero, a shortage below it and a surplus above it', () => {
    expect(statusOf(minor(0))).toBe('BALANCED');
    expect(statusOf(minor(-1))).toBe('SHORTAGE');
    expect(statusOf(minor(1))).toBe('SURPLUS');
  });
});

describe('the fingerprint', () => {
  it('does not change when the rows are given in another order', () => {
    const items = typedDay();
    expect(fingerprintOf(items, TODAY, 'SAR')).toBe(fingerprintOf([...items].reverse(), TODAY, 'SAR'));
  });

  it('changes when a row of the day is cancelled or another one arrives', () => {
    const before = fingerprintOf(typedDay(), TODAY, 'SAR');
    const cancelled = typedDay().map((row) => (row.id === 'in' ? { ...row, cancelled: true } : row));
    expect(fingerprintOf(cancelled, TODAY, 'SAR')).not.toBe(before);
    expect(fingerprintOf([...typedDay(), item({ kind: 'INCOME', amountMinor: 1 })], TODAY, 'SAR')).not.toBe(
      before,
    );
  });

  it('ignores another day and another currency', () => {
    const before = fingerprintOf(typedDay(), TODAY, 'SAR');
    const elsewhere = [...typedDay(), item({ kind: 'INCOME', amountMinor: 1, dateIso: YESTERDAY })];
    expect(fingerprintOf(elsewhere, TODAY, 'SAR')).toBe(before);
    expect(
      fingerprintOf([...typedDay(), item({ kind: 'INCOME', amountMinor: 1, currency: 'KWD' })], TODAY, 'SAR'),
    ).toBe(before);
  });
});

describe('closing a day the merchant typed', () => {
  const input = {
    day: TODAY,
    currency: 'SAR',
    countedText: '240',
    note: '',
    items: typedDay(),
    today: TODAY,
  };

  it('writes the first revision with the figures it computed', () => {
    const outcome = recordClosing({ ...input, note: 'درج الصباح', now: 1_000 });
    expect(outcome.ok).toBe(true);
    const revision = latestClosing(closingsStore.get(), TODAY, 'SAR')?.revisions[0];
    expect(revision?.revision).toBe(1);
    expect(revision?.expectedMinor).toBe(25_000);
    expect(revision?.countedMinor).toBe(24_000);
    expect(revision?.differenceMinor).toBe(-1_000);
    expect(revision?.status).toBe('SHORTAGE');
    expect(revision?.note).toBe('درج الصباح');
    expect(revision?.correctionReason).toBeNull();
    // The revision says what it was computed from: every row it counted was a cash row.
    expect(revision?.methodsKnown).toBe(true);
    expect(revision?.closedAt).toBe(1_000);
  });

  it('accepts a counted zero: an empty drawer is a count, not a missing number', () => {
    expect(recordClosing({ ...input, countedText: '0' }).ok).toBe(true);
    expect(latestClosing(closingsStore.get(), TODAY, 'SAR')?.revisions[0]?.differenceMinor).toBe(-25_000);
  });

  it('refuses a day that is already closed', () => {
    expect(recordClosing(input).ok).toBe(true);
    expect(recordClosing(input)).toEqual({ ok: false, reason: 'exists' });
  });

  it('refuses a day that has not come, a bad date, an unknown currency and a counted it cannot read', () => {
    expect(recordClosing({ ...input, day: TOMORROW })).toEqual({ ok: false, reason: 'future' });
    expect(recordClosing({ ...input, day: '23-12-2026' })).toEqual({ ok: false, reason: 'date' });
    expect(recordClosing({ ...input, currency: 'ZZZ' })).toEqual({ ok: false, reason: 'currency' });
    expect(recordClosing({ ...input, countedText: '' })).toEqual({ ok: false, reason: 'counted' });
    // More decimals than the currency holds is a refusal, never a rounding.
    expect(recordClosing({ ...input, countedText: '240.005' })).toEqual({ ok: false, reason: 'counted' });
    expect(closingsStore.get()).toEqual([]);
  });
});

describe('a day with a payment whose method is not recorded', () => {
  const input = {
    day: TODAY,
    currency: 'SAR',
    countedText: '240',
    note: '',
    items: dayWithLedger(),
    today: TODAY,
  };

  it('cannot be closed at all, and nothing is written', () => {
    expect(recordClosing(input)).toEqual({ ok: false, reason: 'method' });
    expect(closingsStore.get()).toEqual([]);
  });

  it('does not compute an expected figure the panel could show', () => {
    // The arithmetic still answers if it is asked directly, which is exactly why the panel does not ask: the
    // block is decided before a figure is put on the screen.
    expect(blockingEntries(input.items, TODAY, 'SAR')).not.toHaveLength(0);
  });

  it('cannot be corrected either, once its day holds such a payment', () => {
    recordClosing({ ...input, items: typedDay() });
    expect(reviseClosing({ ...input, reason: 'خطأ' })).toEqual({ ok: false, reason: 'method' });
    expect(latestClosing(closingsStore.get(), TODAY, 'SAR')?.revisions).toHaveLength(1);
  });
});

describe('correcting a closing', () => {
  const input = {
    day: TODAY,
    currency: 'SAR',
    countedText: '240',
    note: '',
    items: typedDay(),
    today: TODAY,
  };

  it('adds a revision after the day changed, and keeps the one before it', () => {
    recordClosing({ ...input, now: 1_000 });
    // A correction in the cashbook: the row is cancelled and another is recorded. The day's expected figure moves.
    const corrected = typedDay().map((row) => (row.id === 'in' ? { ...row, cancelled: true } : row));
    const outcome = reviseClosing({
      ...input,
      reason: 'أُلغي دخل مسجّل بالخطأ',
      items: corrected,
      now: 2_000,
    });
    expect(outcome.ok).toBe(true);

    const closing = latestClosing(closingsStore.get(), TODAY, 'SAR');
    expect(closing?.revisions.map((revision) => revision.revision)).toEqual([1, 2]);
    expect(closing?.revisions[0]?.expectedMinor).toBe(25_000);
    expect(closing?.revisions[1]?.expectedMinor).toBe(0);
    expect(closing?.revisions[1]?.differenceMinor).toBe(24_000);
    expect(closing?.revisions[1]?.status).toBe('SURPLUS');
    expect(closing?.revisions[1]?.correctionReason).toBe('أُلغي دخل مسجّل بالخطأ');
    expect(closing?.revisions[1]?.closedAt).toBe(2_000);
  });

  it('refuses a correction with no reason', () => {
    recordClosing(input);
    expect(reviseClosing({ ...input, reason: '   ' })).toEqual({ ok: false, reason: 'reason' });
    expect(latestClosing(closingsStore.get(), TODAY, 'SAR')?.revisions).toHaveLength(1);
  });

  it('refuses to correct a day that was never closed', () => {
    expect(reviseClosing({ ...input, reason: 'خطأ' })).toEqual({ ok: false, reason: 'missing' });
  });

  it('knows when the day moved under it', () => {
    recordClosing(input);
    const closing = latestClosing(closingsStore.get(), TODAY, 'SAR');
    expect(closing).toBeDefined();
    if (closing === undefined) return;
    expect(isStale(closing, typedDay())).toBe(false);
    const corrected = typedDay().map((row) => (row.id === 'out' ? { ...row, cancelled: true } : row));
    expect(isStale(closing, corrected)).toBe(true);
  });

  it('keeps currency exchanges when revising a closing and detects exchange/transfer changes as stale', () => {
    const exchanges = [
      {
        id: 'ex-1',
        dateIso: TODAY,
        fromCurrency: 'SAR',
        fromAmountMinor: minor(5_000),
        fromChannel: 'drawer' as const,
        toCurrency: 'USD',
        toAmountMinor: minor(1_300),
        toChannel: 'drawer' as const,
        rateNote: null,
        note: null,
        cancelled: false,
      },
    ];
    recordClosing({ ...input, exchanges, now: 1_000 });
    const first = latestClosing(closingsStore.get(), TODAY, 'SAR');
    expect(first?.revisions[0]?.expectedMinor).toBe(20_000);
    expect(isStale(first!, typedDay(), [], exchanges)).toBe(false);
    expect(isStale(first!, typedDay(), [], [{ ...exchanges[0]!, cancelled: true }])).toBe(true);

    const revised = reviseClosing({
      ...input,
      exchanges,
      countedText: '200',
      reason: 'إعادة عد الدرج',
      now: 2_000,
    });
    expect(revised.ok).toBe(true);
    expect(latestClosing(closingsStore.get(), TODAY, 'SAR')?.revisions[1]?.expectedMinor).toBe(20_000);
    expect(latestClosing(closingsStore.get(), TODAY, 'SAR')?.revisions[1]?.status).toBe('BALANCED');
  });

  it('keeps the closings of two currencies apart on the same day', () => {
    recordClosing({ ...input, countedText: '240' });
    recordClosing({ ...input, currency: 'KWD', countedText: '0' });
    expect(closingsStore.get()).toHaveLength(2);
    expect(latestClosing(closingsStore.get(), TODAY, 'SAR')?.revisions[0]?.countedMinor).toBe(24_000);
    expect(latestClosing(closingsStore.get(), TODAY, 'KWD')?.revisions[0]?.countedMinor).toBe(0);
  });
});

describe('the stored shape', () => {
  const revision = {
    revision: 1,
    closedAt: 1,
    openingMinor: 0,
    incomeMinor: 0,
    expenseMinor: 0,
    customerCollectionsMinor: 0,
    supplierPaymentsMinor: 0,
    expectedMinor: 0,
    countedMinor: 0,
    differenceMinor: 0,
    status: 'BALANCED',
    note: null,
    correctionReason: null,
    methodsKnown: true,
    fingerprint: 'abc',
  };

  it('refuses a payload whose revisions are out of order, or whose day is not a day', () => {
    expect(isClosingList([{ dateIso: TODAY, currency: 'SAR', revisions: [revision] }])).toBe(true);
    expect(
      isClosingList([{ dateIso: TODAY, currency: 'SAR', revisions: [{ ...revision, revision: 2 }] }]),
    ).toBe(false);
    expect(isClosingList([{ dateIso: '23-12-2026', currency: 'SAR', revisions: [revision] }])).toBe(false);
    expect(isClosingList([{ dateIso: TODAY, currency: 'SAR', revisions: [] }])).toBe(false);
    expect(
      isClosingList([{ dateIso: TODAY, currency: 'SAR', revisions: [{ ...revision, countedMinor: 1.5 }] }]),
    ).toBe(false);
  });

  it('refuses a revision that does not say whether its methods were known', () => {
    const withoutFlag: Record<string, unknown> = { ...revision };
    delete withoutFlag['methodsKnown'];
    expect(isClosingList([{ dateIso: TODAY, currency: 'SAR', revisions: [withoutFlag] }])).toBe(false);
  });
});

describe('a closing on a day with a transfer', () => {
  it('stores the drawer alone, the same figure the panel previews', () => {
    const items = [item({ id: 'sale', kind: 'INCOME', amountMinor: 415_025 })];
    const transfers = [
      {
        id: 't1',
        dateIso: TODAY,
        currency: 'SAR',
        amountMinor: minor(200_000),
        from: 'drawer' as const,
        to: 'bank' as const,
        note: null,
        cancelled: false,
      },
    ];
    const preview = figuresFor(items, TODAY, 'SAR', undefined, transfers);
    const outcome = recordClosing({
      day: TODAY,
      currency: 'SAR',
      countedText: '2150.25',
      note: '',
      items,
      today: TODAY,
      transfers,
    });
    expect(outcome.ok).toBe(true);
    const closing = latestClosing(closingsStore.get(), TODAY, 'SAR');
    // 4,150.25 in the drawer, 2,000 of it moved to the bank: 2,150.25 is expected, and the bank is not in it.
    expect(preview.expectedMinor).toBe(215_025);
    expect(closing?.revisions[0]?.expectedMinor).toBe(215_025);
    expect(closing?.revisions[0]?.differenceMinor).toBe(0);
  });
});

/**
 * The phone's numbers, reproduced without a device.
 *
 * The closing leg counted a day whose expected figure was below zero: it read «500» on the screen, typed 500, and the
 * app reported a difference of 1,000 with the status «فائض». A difference of +1,000 against a count of 500 can only mean
 * the expected figure was -500 — and the screen had printed it as «500», because the app never prints a sign. So the
 * arithmetic was right and the figure the merchant read was the defect.
 */
describe('a day whose expected figure is below zero', () => {
  it('reports the difference against the figure it computed, and says that figure is a deficit', () => {
    const items = [item({ kind: 'EXPENSE', amountMinor: 50_000 })];
    const figures = figuresFor(items, TODAY, 'SAR');
    expect(figures.expectedMinor).toBe(minor(-50_000));

    const outcome = recordClosing({
      day: TODAY,
      currency: 'SAR',
      countedText: '500',
      note: '',
      items,
      today: TODAY,
      methodOf: METHOD_OF_ROW,
    });
    expect(outcome.ok).toBe(true);
    const closing = latestClosing(closingsStore.get(), TODAY, 'SAR');
    expect(closing?.revisions[0]?.expectedMinor).toBe(minor(-50_000));
    expect(closing?.revisions[0]?.differenceMinor).toBe(minor(100_000));
    expect(closing?.revisions[0]?.status).toBe('SURPLUS');

    // What the screen shows: the deficit word carries the sign the app never prints.
    expect(formatMarkedIn('SAR', figures.expectedMinor)).toContain('عجز');
    expect(formatDisplayIn('SAR', figures.expectedMinor)).not.toContain('-');
  });
});
