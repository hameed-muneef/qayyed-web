import { beforeEach, describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { CashItem } from '../../domain/types';
import {
  closingsStore,
  figuresFor,
  fingerprintOf,
  isClosingList,
  isStale,
  latestClosing,
  recordClosing,
  reviseClosing,
  statusOf,
} from './closing';

const TODAY = '2026-12-23';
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

/** A day with a little of everything the closing has to tell apart. */
function day(): readonly CashItem[] {
  return [
    item({ id: 'opening', kind: 'INCOME', amountMinor: 10_000, dateIso: YESTERDAY }),
    item({ id: 'in', kind: 'INCOME', amountMinor: 25_000 }),
    item({ id: 'out', kind: 'EXPENSE', amountMinor: 10_000 }),
    item({
      id: 'collect',
      kind: 'INCOME',
      amountMinor: 50_000,
      source: 'AUTO_CUSTOMER',
      category: 'تحصيل عملاء',
      linkedEntryId: 'e1',
    }),
    item({
      id: 'supplier',
      kind: 'EXPENSE',
      amountMinor: 20_000,
      source: 'AUTO_SUPPLIER',
      category: 'سداد موردين',
      linkedEntryId: 'e2',
    }),
  ];
}

beforeEach(() => {
  closingsStore.clear();
});

describe('what the book says should be in the drawer', () => {
  it('opens with the days before it and counts the day by where the money came from', () => {
    const figures = figuresFor(day(), TODAY, 'SAR');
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
      ...day(),
      item({ id: 'gone', kind: 'INCOME', amountMinor: 99_000, cancelled: true }),
      item({ id: 'reversed', kind: 'INCOME', amountMinor: 99_000, source: 'AUTO_CUSTOMER', cancelled: true }),
    ];
    expect(figuresFor(items, TODAY, 'SAR').expectedMinor).toBe(55_000);
  });

  it('ignores a row dated after the day: it cannot be in the drawer yet', () => {
    const items = [...day(), item({ id: 'later', kind: 'INCOME', amountMinor: 70_000, dateIso: TOMORROW })];
    expect(figuresFor(items, TODAY, 'SAR').expectedMinor).toBe(55_000);
  });

  it('keeps the other currencies out of this currency closing', () => {
    const items = [...day(), item({ id: 'kwd', kind: 'INCOME', amountMinor: 1_000, currency: 'KWD' })];
    expect(figuresFor(items, TODAY, 'SAR').expectedMinor).toBe(55_000);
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

describe('the payment method decides the drawer', () => {
  it('leaves a transfer out of the expected figure and reports it instead', () => {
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

    // Until a method exists on the rows, every row is cash: the default never invents a transfer.
    const byDefault = figuresFor(items, TODAY, 'SAR');
    expect(byDefault.expectedMinor).toBe(115_000);
    expect(byDefault.nonCashRows).toBe(0);
  });

  it('keeps a non-cash row out of the opening balance too, since it never entered the drawer', () => {
    const items = [item({ id: 'old-transfer', kind: 'INCOME', amountMinor: 40_000, dateIso: YESTERDAY })];
    const methodOf = () => 'non-cash' as const;
    expect(figuresFor(items, TODAY, 'SAR', methodOf).expectedMinor).toBe(0);
    expect(figuresFor(items, TODAY, 'SAR').expectedMinor).toBe(40_000);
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
    const items = day();
    const shuffled = [...items].reverse();
    expect(fingerprintOf(items, TODAY, 'SAR')).toBe(fingerprintOf(shuffled, TODAY, 'SAR'));
  });

  it('changes when a row of the day is cancelled or another one arrives', () => {
    const before = fingerprintOf(day(), TODAY, 'SAR');
    const cancelled = day().map((row) => (row.id === 'in' ? { ...row, cancelled: true } : row));
    expect(fingerprintOf(cancelled, TODAY, 'SAR')).not.toBe(before);
    expect(fingerprintOf([...day(), item({ kind: 'INCOME', amountMinor: 1 })], TODAY, 'SAR')).not.toBe(
      before,
    );
  });

  it('ignores another day and another currency', () => {
    const before = fingerprintOf(day(), TODAY, 'SAR');
    const elsewhere = [...day(), item({ kind: 'INCOME', amountMinor: 1, dateIso: YESTERDAY })];
    expect(fingerprintOf(elsewhere, TODAY, 'SAR')).toBe(before);
    expect(
      fingerprintOf([...day(), item({ kind: 'INCOME', amountMinor: 1, currency: 'KWD' })], TODAY, 'SAR'),
    ).toBe(before);
  });
});

describe('closing a day', () => {
  it('writes the first revision with the figures it computed', () => {
    const outcome = recordClosing({
      day: TODAY,
      currency: 'SAR',
      countedText: '540',
      note: 'درج الصباح',
      items: day(),
      today: TODAY,
      now: 1_000,
    });
    expect(outcome.ok).toBe(true);
    const closing = latestClosing(closingsStore.get(), TODAY, 'SAR');
    const revision = closing?.revisions[0];
    expect(revision?.revision).toBe(1);
    expect(revision?.expectedMinor).toBe(55_000);
    expect(revision?.countedMinor).toBe(54_000);
    expect(revision?.differenceMinor).toBe(-1_000);
    expect(revision?.status).toBe('SHORTAGE');
    expect(revision?.note).toBe('درج الصباح');
    expect(revision?.correctionReason).toBeNull();
    expect(revision?.closedAt).toBe(1_000);
  });

  it('accepts a counted zero: an empty drawer is a count, not a missing number', () => {
    const outcome = recordClosing({
      day: TODAY,
      currency: 'SAR',
      countedText: '0',
      note: '',
      items: day(),
      today: TODAY,
    });
    expect(outcome.ok).toBe(true);
    expect(latestClosing(closingsStore.get(), TODAY, 'SAR')?.revisions[0]?.differenceMinor).toBe(-55_000);
  });

  it('refuses a day that is already closed', () => {
    const input = { day: TODAY, currency: 'SAR', countedText: '540', note: '', items: day(), today: TODAY };
    expect(recordClosing(input).ok).toBe(true);
    expect(recordClosing(input)).toEqual({ ok: false, reason: 'exists' });
  });

  it('refuses a day that has not come, a bad date, an unknown currency and a counted it cannot read', () => {
    const base = { day: TODAY, currency: 'SAR', countedText: '540', note: '', items: day(), today: TODAY };
    expect(recordClosing({ ...base, day: TOMORROW })).toEqual({ ok: false, reason: 'future' });
    expect(recordClosing({ ...base, day: '23-12-2026' })).toEqual({ ok: false, reason: 'date' });
    expect(recordClosing({ ...base, currency: 'ZZZ' })).toEqual({ ok: false, reason: 'currency' });
    expect(recordClosing({ ...base, countedText: '' })).toEqual({ ok: false, reason: 'counted' });
    // More decimals than the currency holds is a refusal, never a rounding.
    expect(recordClosing({ ...base, countedText: '540.005' })).toEqual({ ok: false, reason: 'counted' });
    expect(closingsStore.get()).toEqual([]);
  });
});

describe('correcting a closing', () => {
  const input = { day: TODAY, currency: 'SAR', countedText: '540', note: '', items: day(), today: TODAY };

  it('adds a revision after the day changed, and keeps the one before it', () => {
    recordClosing({ ...input, now: 1_000 });
    // A correction in the cashbook: the row is cancelled and another is recorded. The day's expected figure moves.
    const corrected = day().map((row) => (row.id === 'in' ? { ...row, cancelled: true } : row));
    const outcome = reviseClosing({
      ...input,
      countedText: '540',
      reason: 'أُلغي دخل مسجّل بالخطأ',
      items: corrected,
      now: 2_000,
    });
    expect(outcome.ok).toBe(true);

    const closing = latestClosing(closingsStore.get(), TODAY, 'SAR');
    expect(closing?.revisions.map((revision) => revision.revision)).toEqual([1, 2]);
    expect(closing?.revisions[0]?.expectedMinor).toBe(55_000);
    expect(closing?.revisions[1]?.expectedMinor).toBe(30_000);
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
    expect(isStale(closing, day())).toBe(false);
    const corrected = day().map((row) => (row.id === 'out' ? { ...row, cancelled: true } : row));
    expect(isStale(closing, corrected)).toBe(true);
  });

  it('keeps the closings of two currencies apart on the same day', () => {
    recordClosing({ ...input, countedText: '540' });
    recordClosing({ ...input, currency: 'KWD', countedText: '0' });
    expect(closingsStore.get()).toHaveLength(2);
    expect(latestClosing(closingsStore.get(), TODAY, 'SAR')?.revisions[0]?.countedMinor).toBe(54_000);
    expect(latestClosing(closingsStore.get(), TODAY, 'KWD')?.revisions[0]?.countedMinor).toBe(0);
  });
});

describe('the stored shape', () => {
  it('refuses a payload whose revisions are out of order, or whose day is not a day', () => {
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
      fingerprint: 'abc',
    };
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
});
