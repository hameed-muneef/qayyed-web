import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { Budget } from '../../domain/types';
import {
  budgetProgress,
  elapsedDays,
  lineState,
  periodDays,
  spentFor,
  validateBudget,
  type SpendingRow,
} from './rules';

const budget = (over: Partial<Budget> = {}): Budget => ({
  id: 'b1',
  name: 'ميزانية البيت',
  currency: 'YER',
  period: { start: '2026-12-01', end: '2026-12-31' },
  lines: [
    { category: 'بقالة', budgetedMinor: minor(100_000), responsible: 'حميد', partyId: null },
    { category: 'مواصلات', budgetedMinor: minor(20_000), responsible: '', partyId: null },
  ],
  ...over,
});

const row = (category: string, amount: number, over: Partial<SpendingRow> = {}): SpendingRow => ({
  category,
  currency: 'YER',
  amountMinor: minor(amount),
  dateIso: '2026-12-10',
  ...over,
});

describe('budget validation', () => {
  const base = {
    name: 'ميزانية البيت',
    currency: 'YER',
    start: '2026-12-01',
    end: '2026-12-31',
    lines: [{ category: 'بقالة', amountText: '1000.00', responsible: 'حميد' }],
  };

  it('accepts a plain budget', () => {
    const ok = validateBudget(base, []);
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.lines[0]?.budgetedMinor).toBe(100_000);
  });

  it('refuses the same category twice', () => {
    const refused = validateBudget(
      { ...base, lines: [...base.lines, { category: 'بقاله', amountText: '5.00', responsible: '' }] },
      [],
    );
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('categoryDuplicate');
  });

  it('refuses a zero line, an empty line and a line past the ceiling', () => {
    const zero = validateBudget(
      { ...base, lines: [{ category: 'بقالة', amountText: '0', responsible: '' }] },
      [],
    );
    expect(zero.ok).toBe(false);

    const empty = validateBudget({ ...base, lines: [] }, []);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.code).toBe('noLines');

    const huge = validateBudget(
      { ...base, lines: [{ category: 'بقالة', amountText: '999999999999.99', responsible: '' }] },
      [],
    );
    expect(huge.ok).toBe(false);
    if (!huge.ok) expect(huge.code).toBe('amountTooLarge');
  });

  it('refuses a period that ends before it starts', () => {
    const refused = validateBudget({ ...base, start: '2026-12-31', end: '2026-12-01' }, []);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('periodOrder');
  });

  it('refuses a duplicate budget name', () => {
    const refused = validateBudget(base, [budget({ name: 'ميزانية البيت' })]);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('nameDuplicate');
  });
});

describe('spending', () => {
  it('counts only the same currency, the same category and the period', () => {
    const rows = [
      row('بقالة', 30_000),
      row('بقالة', 5_000, { dateIso: '2026-12-31' }),
      row('بقالة', 9_000, { dateIso: '2027-01-01' }),
      row('بقالة', 7_000, { currency: 'USD' }),
      row('مواصلات', 1_000),
    ];
    expect(spentFor(rows, 'YER', 'بقالة', budget().period)).toBe(35_000);
  });

  it('reads a category the same way a person writes it', () => {
    expect(spentFor([row('بقاله', 2_000)], 'YER', 'بقالة', budget().period)).toBe(2_000);
  });
});

describe('period arithmetic', () => {
  it('counts both ends of a month', () => {
    expect(periodDays(budget().period)).toBe(31);
    expect(elapsedDays(budget().period, '2026-12-01')).toBe(1);
    expect(elapsedDays(budget().period, '2026-12-15')).toBe(15);
    expect(elapsedDays(budget().period, '2026-11-20')).toBe(0);
    expect(elapsedDays(budget().period, '2027-01-05')).toBe(31);
  });
});

describe('line state', () => {
  const period = budget().period;

  it('says not started before the period and ended after it', () => {
    expect(lineState(minor(1000), minor(0), period, '2026-11-30')).toBe('NOT_STARTED');
    expect(lineState(minor(1000), minor(0), period, '2027-01-01')).toBe('ENDED');
  });

  it('says over once spending passes the cap', () => {
    expect(lineState(minor(1000), minor(1001), period, '2026-12-02')).toBe('OVER');
  });

  it('says ahead when spending runs faster than the elapsed share', () => {
    // day 10 of 31: the elapsed share of 1000 is about 322, so 600 is ahead.
    expect(lineState(minor(1000), minor(600), period, '2026-12-10')).toBe('AHEAD');
    // day 30 of 31: the same 600 is behind the clock.
    expect(lineState(minor(1000), minor(600), period, '2026-12-30')).toBe('ON_PACE');
  });
});

describe('budget progress', () => {
  it('computes the remaining amount from the cashbook rows', () => {
    const progress = budgetProgress(budget(), [row('بقالة', 40_000), row('مواصلات', 5_000)], '2026-12-15');
    expect(progress.planned).toBe(120_000);
    expect(progress.spent).toBe(45_000);
    expect(progress.remaining).toBe(75_000);
    expect(progress.lines[0]?.remaining).toBe(60_000);
    expect(progress.lines[0]?.percent).toBe(40);
    expect(progress.nearLimit).toBe(false);
  });

  it('flags a line at 80 percent and one past its cap', () => {
    const progress = budgetProgress(budget(), [row('بقالة', 85_000), row('مواصلات', 21_000)], '2026-12-15');
    expect(progress.nearLimit).toBe(true);
    expect(progress.overLimit).toBe(true);
    expect(progress.lines[1]?.state).toBe('OVER');
    expect(progress.state).toBe('OVER');
  });

  it('never shows a figure when there is no spending source', () => {
    const progress = budgetProgress(budget(), null, '2026-12-15');
    expect(progress.spent).toBeNull();
    expect(progress.remaining).toBeNull();
    expect(progress.state).toBeNull();
    expect(progress.planned).toBe(120_000);
  });

  it('is ended once the period is over, whatever was spent', () => {
    const progress = budgetProgress(budget(), [row('بقالة', 10_000)], '2027-01-02');
    expect(progress.state).toBe('ENDED');
    expect(progress.remaining).toBe(110_000);
  });

  it('names the spending no line covers instead of hiding it inside the total', () => {
    const progress = budgetProgress(budget(), [row('بقالة', 10_000), row('قهوة', 3_000)], '2026-12-15');
    // The cards add up the lines; the coffee left the cashbook, no line names it, and it is said out loud.
    expect(progress.spent).toBe(10_000);
    expect(progress.unclassified).toBe(3_000);
  });

  it('reads the pace against the clock, and what is left per day', () => {
    // 15 of 31 days gone, half the plan spent: ahead of the clock, and the rest spread over the days left.
    const progress = budgetProgress(budget(), [row('بقالة', 70_000)], '2026-12-15');
    expect(progress.pacePoints).not.toBeNull();
    expect(progress.pacePoints ?? 0).toBeGreaterThan(2);
    expect(progress.availableToday).toBe(3_100);
  });

  it('states no pace and no daily figure when the book cannot be read', () => {
    const progress = budgetProgress(budget(), null, '2026-12-15');
    expect(progress.pacePoints).toBeNull();
    expect(progress.availableToday).toBeNull();
    expect(progress.unclassified).toBeNull();
    expect(progress.overBy).toBeNull();
  });

  it('rounds availableToday to the currency scale for zero-decimal currencies', () => {
    const jpyBudget = {
      ...budget(),
      currency: 'JPY',
      lines: [{ category: 'بقالة', budgetedMinor: minor(1_600), responsible: '', partyId: null }],
    };
    // 16 days left (Dec 16..31), 800 yen left => 50 yen/day (must NOT round to 100)
    const progress = budgetProgress(jpyBudget, [{ ...row('بقالة', 800), currency: 'JPY' }], '2026-12-15');
    expect(progress.availableToday).toBe(50);
  });
});

describe('one category under three names', () => {
  it('counts the cashbook chip against the budget line, whichever name each was typed with', () => {
    // The chip labelled «إيجار / كهرباء» stores «إيجار ومرافق»; the budget line is «إيجار المحل».
    const rows = [row('إيجار ومرافق', 125_075)];
    expect(spentFor(rows, 'YER', 'إيجار المحل', budget().period)).toBe(125_075);
    expect(spentFor(rows, 'YER', 'إيجار / كهرباء', budget().period)).toBe(125_075);
    expect(spentFor(rows, 'YER', 'إيجار ومرافق', budget().period)).toBe(125_075);
    // A different concept is still a different line.
    expect(spentFor(rows, 'YER', 'كهرباء ومياه', budget().period)).toBe(0);
  });
});
