/**
 * The budgets screen's spending source.
 *
 * A unit test needs a book to read, so these tests seed the cashbook store directly, and only here. At runtime
 * nothing in `src/features/budgets` imports `cashbook/store`: the screen reads `cashbook/public.ts`, the
 * registered edge (docs/SHARED-CONTRACT.md). The seeding is a fixture for the test, never a second read path.
 */

import { beforeEach, describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { CashRow } from '../cashbook/store';
import { cashbookStore } from '../cashbook/store';
import {
  CASHBOOK,
  UNAVAILABLE,
  readSpending,
  registerSpendingSource,
  resetSpendingSource,
  subscribeSpending,
} from './spending';
import { spentFor } from './rules';

const DECEMBER = { start: '2026-12-01', end: '2026-12-31' };
const NOVEMBER = { start: '2026-11-01', end: '2026-11-30' };

/** A row as the cashbook stores a typed expense. */
function expense(id: string, category: string, amountMinor: number, dateIso: string): CashRow {
  return {
    id,
    kind: 'EXPENSE',
    category,
    currency: 'YER',
    amountMinor: minor(amountMinor),
    dateIso,
    note: null,
    cancelled: false,
    cancelledAt: null,
    party: null,
  };
}

beforeEach(() => {
  cashbookStore.clear();
  resetSpendingSource();
});

describe('the real source is the cashbook selector', () => {
  it('answers a budget period with what the book spent in it', () => {
    cashbookStore.set([
      expense('e1', 'بقالة', 20_000, '2026-12-03'),
      expense('e2', 'بقالة', 10_000, '2026-12-20'),
    ]);

    const rows = CASHBOOK.rowsFor(DECEMBER);

    expect(rows).toHaveLength(1);
    expect(rows?.[0]?.category).toBe('بقالة');
    expect(rows?.[0]?.amountMinor).toBe(30_000);
    expect(spentFor(rows ?? [], 'YER', 'بقالة', DECEMBER)).toBe(30_000);
  });

  it('asks the book again for each budget, so two periods are two answers', () => {
    cashbookStore.set([
      expense('e1', 'بقالة', 100_000, '2026-12-05'),
      expense('e2', 'بقالة', 50_000, '2026-11-05'),
    ]);

    expect(spentFor(CASHBOOK.rowsFor(DECEMBER) ?? [], 'YER', 'بقالة', DECEMBER)).toBe(100_000);
    expect(spentFor(CASHBOOK.rowsFor(NOVEMBER) ?? [], 'YER', 'بقالة', NOVEMBER)).toBe(50_000);
  });

  it('a readable book with nothing in the period is a real zero, not unavailable', () => {
    cashbookStore.set([expense('e1', 'بقالة', 40_000, '2026-11-05')]);

    const rows = CASHBOOK.rowsFor(DECEMBER);

    expect(rows).not.toBeNull();
    expect(rows).toEqual([]);
    expect(spentFor(rows ?? [], 'YER', 'بقالة', DECEMBER)).toBe(0);
  });

  it('an empty cashbook is a real zero, and only an unreadable one is unavailable', () => {
    cashbookStore.clear();

    expect(CASHBOOK.rowsFor(DECEMBER)).toEqual([]);
    expect(UNAVAILABLE.rowsFor(DECEMBER)).toBeNull();
  });
});

describe('the source registry', () => {
  it('starts on the cashbook and goes back to it', () => {
    expect(readSpending().id).toBe('cashbook');
    expect(readSpending()).toBe(CASHBOOK);

    registerSpendingSource(UNAVAILABLE);
    expect(readSpending().id).toBe('none');

    resetSpendingSource();
    expect(readSpending()).toBe(CASHBOOK);
  });

  it('tells a listener when the source changes', () => {
    const seen: string[] = [];
    const stop = subscribeSpending((next) => seen.push(next.id));
    registerSpendingSource(UNAVAILABLE);
    resetSpendingSource();
    stop();
    registerSpendingSource(UNAVAILABLE);

    expect(seen).toEqual(['none', 'cashbook']);
  });
});
