import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { Budget } from '../../domain/types';
import { budgetProgress } from './rules';
import { budgetReport } from './report';
import { S } from './strings';

const budget: Budget = {
  id: 'b1',
  name: 'ميزانية ديسمبر',
  currency: 'YER',
  period: { start: '2026-12-01', end: '2026-12-31' },
  lines: [
    { category: 'بضاعة', budgetedMinor: minor(500_000), responsible: 'حميد', partyId: null },
    { category: 'إيجار', budgetedMinor: minor(200_000), responsible: '', partyId: null },
    { category: 'رواتب', budgetedMinor: minor(500_000), responsible: 'سالم', partyId: null },
    { category: 'تسويق', budgetedMinor: minor(100_000), responsible: '', partyId: null },
  ],
};

const progress = budgetProgress(
  budget,
  [
    { category: 'بضاعة', currency: 'YER', amountMinor: minor(420_000), dateIso: '2026-12-10' },
    { category: 'رواتب', currency: 'YER', amountMinor: minor(420_000), dateIso: '2026-12-11' },
    { category: 'إيجار', currency: 'YER', amountMinor: minor(200_000), dateIso: '2026-12-12' },
  ],
  '2026-12-20',
);

describe('the budget report', () => {
  it('names the previous window when the book can state it, and says nothing when it cannot', () => {
    const withPrevious = budgetReport(budget, progress, '2026-12-20', minor(850_000));
    const line = withPrevious.info.find((item) => item.label === S.previousPeriod);
    expect(line?.value).toBe('8,500');

    const without = budgetReport(budget, progress, '2026-12-20', null);
    expect(without.info.some((item) => item.label === S.previousPeriod)).toBe(false);
  });

  it('lists the three lines that took the most, in that order', () => {
    const report = budgetReport(budget, progress, '2026-12-20');
    expect(report.top).toHaveLength(3);
    expect(report.top[0]?.category).toBe('بضاعة');
    expect(report.top.map((line) => line.category)).toContain('رواتب');
    expect(report.top.some((line) => line.category === 'تسويق')).toBe(false);
  });

  it('carries no sign on any figure: a shortfall is said in words', () => {
    const report = budgetReport(budget, progress, '2026-12-20');
    const figures = [
      report.totals.planned,
      report.totals.spent,
      report.totals.remaining,
      report.totals.over,
      ...report.info.map((item) => item.value),
      ...report.top.map((line) => line.amount),
    ];
    for (const figure of figures) {
      expect(figure).not.toMatch(/[+\-−]/);
    }
  });

  it('names a line with no responsible as a dash, never as a word', () => {
    const report = budgetReport(budget, progress, '2026-12-20');
    const cells = report.rows.map((row) => row.responsible);
    expect(cells).toContain('—');
    expect(cells.some((cell) => cell.includes('بدون'))).toBe(false);
  });

  it('says the currency once, in the header and in the column headings, never in a cell', () => {
    const report = budgetReport(budget, progress, '2026-12-20');
    const name = report.currencyLabel;
    expect(name).toBe('ريال يمني');
    expect(report.facts[0]?.label).toBe('جميع المبالغ بـ' + name);
    for (const row of report.rows) {
      for (const cell of [row.planned, row.spent, row.remaining, row.over]) {
        expect(cell).not.toContain(name);
      }
    }
  });

  it('says a book it cannot read is unreadable instead of showing a zero', () => {
    const dark = budgetProgress(budget, null, '2026-12-20');
    const report = budgetReport(budget, dark, '2026-12-20');
    expect(report.cards.spent).toBe(S.unavailableMark);
    expect(report.cards.remaining).toBe(S.unavailableMark);
    expect(report.cards.chipText).toBe(S.stateUnreadable);
    expect(report.rows.every((row) => row.state === S.stateUnreadable)).toBe(true);
  });
});
