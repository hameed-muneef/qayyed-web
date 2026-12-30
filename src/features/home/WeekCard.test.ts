import { describe, expect, it } from 'vitest';
import {
  customersWithDebtCount,
  peopleIOweCount,
  peopleOweMeCount,
  suppliersWithDebtCount,
  weekDays,
} from './WeekCard';
import type { LedgerEntry } from '../../domain/types';

function entry(overrides: Partial<LedgerEntry>): LedgerEntry {
  return {
    id: 'e1',
    reference: 'D-000001',
    type: 'DEBT',
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: 1000 as LedgerEntry['amountMinor'],
    entryDate: '2026-12-20',
    dueDate: null,
    description: null,
    createdAt: 1,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'owner',
    purpose: '',
    ...overrides,
  };
}

describe('the last seven days', () => {
  it('ends today, oldest first, and names each day by the letter the Compose app uses', () => {
    const days = weekDays([], 'YER', '2026-12-23');
    expect(days.map((day) => day.iso)).toEqual([
      '2026-12-17',
      '2026-12-18',
      '2026-12-19',
      '2026-12-20',
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
    ]);
    // 23 December 2026 is a Wednesday, and S.dayLetters starts at Monday: ن ث ر خ ج س ح.
    expect(days.map((day) => day.letter)).toEqual(['خ', 'ج', 'س', 'ح', 'ن', 'ث', 'ر']);
  });

  it('puts a day s payments on one bar and its new debt on the other, in one currency only', () => {
    const days = weekDays(
      [
        entry({
          id: 'a',
          type: 'PAYMENT',
          amountMinor: 4000 as LedgerEntry['amountMinor'],
          entryDate: '2026-12-22',
        }),
        entry({
          id: 'b',
          type: 'DEBT',
          amountMinor: 9000 as LedgerEntry['amountMinor'],
          entryDate: '2026-12-22',
        }),
        // Another currency is a different bar chart, and another side is not this chart at all.
        entry({ id: 'c', type: 'DEBT', currency: 'USD', entryDate: '2026-12-22' }),
        entry({ id: 'd', type: 'DEBT', side: 'PAYABLE', entryDate: '2026-12-22' }),
        // Outside the seven days, so it never reaches a bar.
        entry({ id: 'e', type: 'DEBT', entryDate: '2026-12-01' }),
      ],
      'YER',
      '2026-12-23',
    );
    const day = days.find((each) => each.iso === '2026-12-22');
    expect(day?.collected).toBe(4000);
    expect(day?.raised).toBe(9000);
    expect(days.reduce((sum, each) => sum + each.raised, 0)).toBe(9000);
  });

  it('ignores reversed debts, reversed payments, and reversal rows in the weekly bars', () => {
    const days = weekDays(
      [
        entry({
          id: 'orig-debt',
          type: 'DEBT',
          amountMinor: 5000 as LedgerEntry['amountMinor'],
          entryDate: '2026-12-22',
        }),
        entry({
          id: 'rev-debt',
          type: 'REVERSAL',
          reversesEntryId: 'orig-debt',
          amountMinor: 5000 as LedgerEntry['amountMinor'],
          entryDate: '2026-12-22',
        }),
        entry({
          id: 'orig-pay',
          type: 'PAYMENT',
          amountMinor: 2000 as LedgerEntry['amountMinor'],
          entryDate: '2026-12-22',
        }),
        entry({
          id: 'rev-pay',
          type: 'REVERSAL',
          reversesEntryId: 'orig-pay',
          amountMinor: 2000 as LedgerEntry['amountMinor'],
          entryDate: '2026-12-22',
        }),
      ],
      'YER',
      '2026-12-23',
    );
    const day = days.find((each) => each.iso === '2026-12-22');
    expect(day?.collected).toBe(0);
    expect(day?.raised).toBe(0);
  });
});

describe('the people a card counts', () => {
  it('says the zero in words, and names one and two instead of counting them', () => {
    expect(peopleOweMeCount(0)).toBe('لا يوجد أشخاص عليهم دين');
    expect(peopleIOweCount(0)).toBe('لا يوجد أشخاص لهم دين');
    expect(customersWithDebtCount(0)).toBe('لا يوجد عملاء عليهم دين');
    expect(suppliersWithDebtCount(0)).toBe('لا يوجد موردون لهم دين');
    expect(peopleOweMeCount(1)).toBe('شخص واحد عليه دين');
    expect(peopleIOweCount(2)).toBe('شخصان لهما دين');
    expect(customersWithDebtCount(2)).toBe('عميلان عليهما دين');
    expect(suppliersWithDebtCount(1)).toBe('مورد واحد له دين');
  });

  it('counts from three upwards', () => {
    expect(peopleOweMeCount(3)).toBe('3 أشخاص عليهم دين');
    expect(peopleIOweCount(11)).toBe('11 شخصًا لهم دين');
    expect(customersWithDebtCount(5)).toBe('5 عملاء عليهم دين');
    expect(suppliersWithDebtCount(12)).toBe('12 موردًا لهم دين');
  });
});
