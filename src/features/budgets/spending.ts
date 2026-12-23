/**
 * Where a budget's "spent" figure comes from.
 *
 * The edge is registered (docs/SHARED-CONTRACT.md, the budgets -> cashbook edge): the rows come from
 * `spendingTotals()` in `src/features/cashbook/public.ts`, and from nowhere else. This module never reads
 * `qy.cashbook.entries` or any other feature's store: reading the key directly would be a second edge invented
 * in code instead of in the contract.
 *
 * A reading is per period, because that is what the selector answers: `rowsFor(period)` asks it once for the
 * period of the budget on screen. A source carrying one fixed list for every budget would be wrong for all but
 * one of them.
 *
 * `null` means the book cannot state what was spent: no book yet, a book that cannot be read, or a period the
 * selector refuses. That is not zero. A readable book with no matching expense answers with an empty list, and
 * the screen shows a real zero for it. Unavailable is only ever "nothing can state this".
 */

import type { BudgetPeriod } from '../../domain/types';
import type { Minor } from '../../domain/money';
import { incomeTotals, spendingTotals } from '../cashbook/public';
import type { SpendingRow } from './rules';

export interface SpendingSource {
  /** A short name for the source, for a screen or a test that wants to say where the figures came from. */
  readonly id: string;
  /** The rows spent inside the period, or null when the book cannot state them. */
  readonly rowsFor: (period: BudgetPeriod) => readonly SpendingRow[] | null;
}

/** The honest "nothing states the spending" source. */
export const UNAVAILABLE: SpendingSource = { id: 'none', rowsFor: () => null };

/**
 * The real source: the cashbook's own selector, which already leaves out cancelled rows, income and debt
 * payments, and already answers per category and currency without converting anything.
 *
 * The selector's total is the whole period's answer for that pair, so each line carries the period's last day as
 * its date: `spentFor` filters rows by date and has to keep every one of them.
 */
export const CASHBOOK: SpendingSource = {
  id: 'cashbook',
  rowsFor: (period) => {
    const lines = spendingTotals(period);
    if (lines === null) return null;
    return lines.map((line) => ({
      category: line.category,
      currency: line.currency,
      amountMinor: line.totalMinor,
      dateIso: period.end,
    }));
  },
};

/** What came in during the period, in the budget's own currency, or null when the book cannot say. */
export function incomeIn(period: BudgetPeriod, currency: string): Minor | null {
  const rows = incomeTotals(period);
  if (rows === null) return null;
  let total = 0;
  let seen = false;
  for (const row of rows) {
    if (row.currency !== currency) continue;
    total += row.totalMinor;
    seen = true;
  }
  return seen ? (total as Minor) : null;
}

let current: SpendingSource = CASHBOOK;
const listeners = new Set<(source: SpendingSource) => void>();

/** Hand budgets another source, or pass null to go back to the cashbook. */
export function registerSpendingSource(source: SpendingSource | null): void {
  current = source ?? CASHBOOK;
  for (const listener of listeners) listener(current);
}

export function readSpending(): SpendingSource {
  return current;
}

export function subscribeSpending(listener: (source: SpendingSource) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test and app-reset helper: back to the cashbook. */
export function resetSpendingSource(): void {
  registerSpendingSource(null);
}
