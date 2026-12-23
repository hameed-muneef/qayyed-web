/**
 * The cashbook's contract for the rest of the app: what was actually spent, per category and currency, over a
 * period. The budgets feature reads spending through spendingTotals() and never counts cash rows itself
 * (docs/SHARED-CONTRACT.md, the budgets -> cashbook edge). Nothing else in this folder is public.
 */

import { addAmounts, type Minor } from '../../domain/money';
import type { CashSource } from '../../domain/types';
import { isIsoDate, periodContains } from '../../lib/dates';
import { cashbookStore, type CashRow } from './store';

/** One line of the answer: a category as the book stores it, in its own currency, in that currency's minor unit. */
interface SpendingLine {
  readonly category: string;
  readonly currency: string;
  readonly totalMinor: Minor;
}

/**
 * A row as it may arrive from the book: a row the merchant typed, or a ledger payment mirrored into the
 * cashbook with a source. The stored shape is a superset of CashRow (see store.ts), so the source is read off
 * the row rather than declared in the shared type.
 */
type StoredRow = CashRow & { readonly source?: CashSource };

/** A debt payment is the ledger's money, not spending: it settles a debt the book already recorded. */
function isDebtPayment(row: StoredRow): boolean {
  return row.source === 'AUTO_CUSTOMER' || row.source === 'AUTO_SUPPLIER';
}

/**
 * A period this selector can answer: two ISO days, the first not after the last. Anything else is not a period
 * it can read, and a guessed range would be a wrong figure, so it is refused like an unreadable book.
 */
function isUsablePeriod(period: { readonly start: string; readonly end: string }): boolean {
  return isIsoDate(period.start) && isIsoDate(period.end) && period.start <= period.end;
}

/**
 * What the book spent in each category, in each currency, over an inclusive period.
 *
 * Only expenses that still stand are counted: a cancelled row is left out, an income row is left out, and a
 * debt payment mirrored into the cashbook is left out. Categories are grouped by the text the book stores,
 * exactly as it is, and every amount stays in its own currency's minor unit: nothing is converted, and two
 * currencies are never added together.
 *
 * Returns:
 * - an empty list when the book is readable and nothing in the period matches;
 * - null when it cannot answer honestly: there is no book, the stored book cannot be read, or the period is not
 *   two ISO days in order. A book that cannot be read is never a book that spent nothing, so the caller is told
 *   null rather than a zero it would show as "no spending". Nothing here throws at a screen.
 *
 * Lines come back in the order their category and currency first appear in the book.
 */
/** The same period, read for money that came in: a report's income line is not a spending figure. */
export function incomeTotals(period: { start: string; end: string }): readonly SpendingLine[] | null {
  if (!isUsablePeriod(period)) return null;
  if (cashbookStore.readState() === 'unreadable') return null;
  const rows: readonly StoredRow[] = cashbookStore.get();
  const totals = new Map<string, SpendingLine>();
  for (const row of rows) {
    if (row.cancelled || row.kind !== 'INCOME' || isDebtPayment(row)) continue;
    if (!periodContains(period, row.dateIso)) continue;
    const key = JSON.stringify([row.category, row.currency]);
    const seen = totals.get(key);
    totals.set(
      key,
      seen === undefined
        ? { category: row.category, currency: row.currency, totalMinor: row.amountMinor }
        : { ...seen, totalMinor: addAmounts(seen.totalMinor, row.amountMinor) },
    );
  }
  return Array.from(totals.values());
}

export function spendingTotals(period: { start: string; end: string }): readonly SpendingLine[] | null {
  if (!isUsablePeriod(period)) return null;

  // A book that cannot be read is not a book that spent nothing, so it is refused. A cashbook that has never
  // been written is a real zero: the merchant has spent nothing yet, and the budgets screen must say so
  // instead of "not counted".
  if (cashbookStore.readState() === 'unreadable') return null;

  const rows: readonly StoredRow[] = cashbookStore.get();
  const totals = new Map<string, SpendingLine>();

  for (const row of rows) {
    if (row.cancelled || row.kind !== 'EXPENSE' || isDebtPayment(row)) continue;
    if (!periodContains(period, row.dateIso)) continue;
    // A category may hold any text, so the pair is keyed as JSON rather than glued together with a separator.
    const key = JSON.stringify([row.category, row.currency]);
    const seen = totals.get(key);
    totals.set(
      key,
      seen === undefined
        ? { category: row.category, currency: row.currency, totalMinor: row.amountMinor }
        : { ...seen, totalMinor: addAmounts(seen.totalMinor, row.amountMinor) },
    );
  }

  return Array.from(totals.values());
}
