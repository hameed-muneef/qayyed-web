import { beforeEach, describe, expect, it } from 'vitest';
import type { Minor } from '../../domain/money';
import type { Budget } from '../../domain/types';
import {
  addQuickBudgetLine,
  daysRemainingInfo,
  formatArabicDays,
  formatMonthYearAr,
  totalOverspendMinor,
} from './helpers';
import { budgetProgress } from './rules';
import { budgetsStore } from './store';

describe('budget helpers', () => {
  beforeEach(() => {
    budgetsStore.set([]);
  });

  it('formats Arabic month and year', () => {
    expect(formatMonthYearAr('2026-12-01')).toBe('ديسمبر 2026');
    expect(formatMonthYearAr('2026-01-15')).toBe('يناير 2026');
  });

  it('pluralizes Arabic days cleanly', () => {
    expect(formatArabicDays(0)).toBe('0 أيام');
    expect(formatArabicDays(1)).toBe('يوم واحد');
    expect(formatArabicDays(2)).toBe('يومان');
    expect(formatArabicDays(8)).toBe('8 أيام');
    expect(formatArabicDays(15)).toBe('15 يوماً');
  });

  it('computes days remaining within a calendar month', () => {
    const info = daysRemainingInfo({ start: '2026-12-01', end: '2026-12-31' }, '2026-12-23');
    expect(info.count).toBe(8);
    expect(info.label).toBe('8 أيام');
    expect(info.subLabel).toBe('من الشهر');
  });

  it('computes per-line overspend even when overall budget still has remaining balance', () => {
    const budget: Budget = {
      id: 'b1',
      name: 'ميزانية ديسمبر',
      currency: 'YER',
      period: { start: '2026-12-01', end: '2026-12-31' },
      lines: [
        { category: 'مواد', budgetedMinor: 10000 as Minor, responsible: '', partyId: null },
        { category: 'كهرباء', budgetedMinor: 5000 as Minor, responsible: '', partyId: null },
      ],
    };
    const progress = budgetProgress(
      budget,
      [
        { category: 'مواد', currency: 'YER', amountMinor: 6900 as Minor, dateIso: '2026-12-10' },
        { category: 'كهرباء', currency: 'YER', amountMinor: 5400 as Minor, dateIso: '2026-12-11' },
      ],
      '2026-12-23',
    );
    expect(progress.remaining).toBe(2700);
    expect(totalOverspendMinor(progress)).toBe(400);
  });

  it('creates a new monthly budget when adding a quick line with no existing budget', () => {
    const res = addQuickBudgetLine({
      activeBudget: null,
      currency: 'YER',
      today: '2026-12-23',
      category: 'إيجار',
      amountText: '5000',
      responsible: 'أحمد',
    });
    expect(res.ok).toBe(true);
    expect(budgetsStore.get()).toHaveLength(1);
    expect(budgetsStore.get()[0]?.lines[0]?.category).toBe('إيجار');
  });

  it('appends a new line to an existing matching-currency budget', () => {
    const first = addQuickBudgetLine({
      activeBudget: null,
      currency: 'YER',
      today: '2026-12-23',
      category: 'إيجار',
      amountText: '5000',
      responsible: '',
    });
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const second = addQuickBudgetLine({
      activeBudget: first.value,
      currency: 'YER',
      today: '2026-12-23',
      category: 'كهرباء',
      amountText: '1500',
      responsible: '',
    });
    expect(second.ok).toBe(true);
    expect(budgetsStore.get()).toHaveLength(1);
    expect(budgetsStore.get()[0]?.lines).toHaveLength(2);
  });
});
