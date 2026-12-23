import { describe, expect, it } from 'vitest';
import { categoriesFor, defaultCategories, OPENING_BALANCE, openingBalanceTaken } from './categories';

describe('defaultCategories', () => {
  it('gives the commercial book its own lists', () => {
    expect(defaultCategories(false, 'INCOME')).toEqual([
      'مبيعات نقدية',
      'إيرادات خدمات',
      'رأس مال / إيداع',
      'رصيد افتتاحي',
      'مدخول آخر',
    ]);
    expect(defaultCategories(false, 'EXPENSE')).toEqual([
      'إيجار',
      'كهرباء وماء',
      'رواتب',
      'نقل ومواصلات',
      'بضاعة نقدية',
      'صيانة',
      'سحب شخصي',
      'مصروف آخر',
    ]);
  });

  it('gives the personal book its own lists, with no merchandise in them', () => {
    expect(defaultCategories(true, 'INCOME')).toEqual(['راتب', 'مدخول آخر', 'رصيد افتتاحي']);
    expect(defaultCategories(true, 'EXPENSE')).toEqual([
      'طعام',
      'إيجار',
      'مواصلات',
      'فواتير',
      'صحة',
      'تعليم',
      'مصروف آخر',
    ]);
    expect(defaultCategories(true, 'EXPENSE')).not.toContain('بضاعة نقدية');
  });
});

describe('categoriesFor', () => {
  it('falls back to the defaults while the saved list is empty', () => {
    expect(categoriesFor([], true, 'EXPENSE')).toEqual(defaultCategories(true, 'EXPENSE'));
  });

  it('lets a saved list win over the defaults', () => {
    expect(categoriesFor(['بنزين'], true, 'EXPENSE')).toEqual(['بنزين']);
  });

  it('always offers the opening balance on the income side', () => {
    expect(categoriesFor(['مبيعات'], false, 'INCOME')).toEqual(['مبيعات', OPENING_BALANCE]);
    expect(categoriesFor(['مبيعات', OPENING_BALANCE], false, 'INCOME')).toEqual(['مبيعات', OPENING_BALANCE]);
  });

  it('never adds the opening balance to the expense side', () => {
    expect(categoriesFor(['طعام'], true, 'EXPENSE')).toEqual(['طعام']);
  });
});

describe('openingBalanceTaken', () => {
  const row = (
    over: Partial<{ kind: 'INCOME' | 'EXPENSE'; currency: string; category: string; cancelled: boolean }>,
  ) => ({
    kind: 'INCOME' as const,
    currency: 'YER',
    category: OPENING_BALANCE,
    cancelled: false,
    ...over,
  });

  it('holds once per currency', () => {
    expect(openingBalanceTaken([row({})], 'YER')).toBe(true);
    expect(openingBalanceTaken([row({})], 'SAR')).toBe(false);
  });

  it('does not count a cancelled one', () => {
    expect(openingBalanceTaken([row({ cancelled: true })], 'YER')).toBe(false);
  });

  it('ignores the same category name on the expense side', () => {
    expect(openingBalanceTaken([row({ kind: 'EXPENSE' })], 'YER')).toBe(false);
  });
});
