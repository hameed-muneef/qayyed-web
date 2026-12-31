import { describe, expect, it } from 'vitest';
import { ageInDays, agingCurrencies, agingReport, bucketOfDays, isOverdue, type AgedDebt } from './AgingCard';
import type { Minor } from '../../domain/money';

const debt = (over: Partial<AgedDebt> = {}): AgedDebt => ({
  partyName: 'سالم',
  currency: 'EGP',
  remaining: 1000 as Minor,
  entryDate: '2026-01-01',
  dueDate: null,
  ...over,
});

const today = '2026-03-15';

describe('ageInDays', () => {
  it('ages from the entry date, whatever the due date says', () => {
    // Entered 1 January, due 15 January: the debt is 73 days old on 15 March, and 73 is the age the debts feature
    // has always used.
    expect(ageInDays(debt({ entryDate: '2026-01-01', dueDate: '2026-01-15' }), today)).toBe(73);
  });

  it('ages from the entry date when there is no due date', () => {
    expect(ageInDays(debt({ entryDate: '2026-02-13' }), today)).toBe(30);
  });

  it('never goes below zero when the date is still ahead', () => {
    expect(ageInDays(debt({ entryDate: '2026-04-01', dueDate: '2026-04-01' }), today)).toBe(0);
  });

  it('reports an unreadable date as null rather than zero', () => {
    expect(ageInDays(debt({ dueDate: 'x', entryDate: 'y' }), today)).toBeNull();
  });
});

describe('a book with dated and undated debts', () => {
  // Two debts that the old rule sorted the wrong way round: the old one was due next week, the new one fell due long ago.
  const longAgoDueSoon = debt({ partyName: 'قديم', entryDate: '2025-08-27', dueDate: '2026-03-20' });
  const newButLate = debt({ partyName: 'متأخر', entryDate: '2026-03-14', dueDate: '2026-01-14' });

  it('bands the old debt as old and the new one as young', () => {
    expect(bucketOfDays(ageInDays(longAgoDueSoon, today))).toBe('d90');
    expect(bucketOfDays(ageInDays(newButLate, today))).toBe('d0');
  });

  it('still reports the new debt as late, because lateness reads the due date', () => {
    expect(isOverdue(newButLate, today)).toBe(true);
    expect(isOverdue(longAgoDueSoon, today)).toBe(false);
  });
});

describe('bucketOfDays', () => {
  it('uses the four buckets 0-30 / 31-60 / 61-90 / 91+', () => {
    expect([0, 30, 31, 60, 61, 90, 91].map((days) => bucketOfDays(days))).toEqual([
      'd0',
      'd0',
      'd30',
      'd30',
      'd60',
      'd60',
      'd90',
    ]);
  });

  it('puts an unreadable date in its own bucket', () => {
    expect(bucketOfDays(null)).toBe('unknown');
  });
});

describe('agingReport', () => {
  it('splits recent from old at two months', () => {
    const report = agingReport(
      [
        debt({ remaining: 500 as Minor, entryDate: '2026-03-01' }),
        debt({ remaining: 700 as Minor, entryDate: '2026-01-01' }),
      ],
      'EGP',
      today,
    );
    expect(report.recent).toBe(500);
    expect(report.old).toBe(700);
    expect(report.total).toBe(1200);
  });

  it('keeps an unreadable date out of the buckets but inside the total', () => {
    const report = agingReport(
      [
        debt({ remaining: 400 as Minor, entryDate: '2026-03-01' }),
        debt({ remaining: 600 as Minor, entryDate: 'x' }),
      ],
      'EGP',
      today,
    );
    const unknown = report.lines.find((line) => line.bucket === 'unknown');
    expect(unknown?.total).toBe(600);
    expect(report.total).toBe(1000);
    expect(report.lines.reduce((sum, line) => sum + line.total, 0)).toBe(report.total);
  });

  it('never adds one currency to another', () => {
    const report = agingReport(
      [debt({ remaining: 1000 as Minor }), debt({ currency: 'USD', remaining: 2000 as Minor })],
      'EGP',
      today,
    );
    expect(report.total).toBe(1000);
    expect(agingCurrencies([debt(), debt({ currency: 'USD' })])).toEqual(['EGP', 'USD']);
  });

  it('gives a share that sums to the whole', () => {
    const report = agingReport(
      [
        debt({ remaining: 250 as Minor, entryDate: '2026-03-01' }),
        debt({ remaining: 750 as Minor, entryDate: '2025-01-01' }),
      ],
      'EGP',
      today,
    );
    expect(report.lines.map((line) => line.share)).toEqual([25, 75]);
  });
});
