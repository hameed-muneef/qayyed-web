import type { CashKind, CashItem } from '../../domain/types';
import { addAmounts, formatIn, minor, parseAmountIn, subtractAmounts, type Minor } from '../../domain/money';
import { isFuture, isIsoDate } from '../../lib/dates';
import { toCashItem, type CashRow } from './store';
import { OPENING_BALANCE, openingBalanceTaken } from './categories';

/**
 * Every figure the cashbook shows is computed here from the stored rows, never kept beside them. A cancelled row
 * stays in the book (the ledger rule: a mistake is cancelled, not deleted) and is left out of every total.
 */

export interface CurrencyTotals {
  readonly currency: string;
  readonly balanceMinor: Minor;
  readonly todayInMinor: Minor;
  readonly todayOutMinor: Minor;
  readonly todayNetMinor: Minor;
}

/** The rows a total may count: everything that was not cancelled. */
export function liveRows(rows: readonly CashRow[]): readonly CashRow[] {
  return rows.filter((row) => !row.cancelled);
}

/** The currencies the book actually holds, in the order they first appear. */
export function currenciesOf(rows: readonly CashRow[]): readonly string[] {
  const seen: string[] = [];
  for (const row of rows) if (!seen.includes(row.currency)) seen.push(row.currency);
  return seen;
}

/**
 * Balance and today's figures for one currency.
 *
 * Balance is income minus expense over the whole book. Today is the same subtraction limited to rows dated
 * today, and the two sides are reported separately as well so a merchant can see what came in and what went out
 * rather than only the difference.
 */
export function totalsFor(rows: readonly CashRow[], currency: string, today: string): CurrencyTotals {
  let balance: Minor = minor(0);
  let todayIn: Minor = minor(0);
  let todayOut: Minor = minor(0);

  for (const row of liveRows(rows)) {
    if (row.currency !== currency) continue;
    const signed = row.kind === 'INCOME' ? row.amountMinor : subtractAmounts(minor(0), row.amountMinor);
    balance = addAmounts(balance, signed);
    if (row.dateIso === today) {
      if (row.kind === 'INCOME') todayIn = addAmounts(todayIn, row.amountMinor);
      else todayOut = addAmounts(todayOut, row.amountMinor);
    }
  }

  return {
    currency,
    balanceMinor: balance,
    todayInMinor: todayIn,
    todayOutMinor: todayOut,
    todayNetMinor: subtractAmounts(todayIn, todayOut),
  };
}

/** One line of the feed, printed the way the app prints money. */
export interface FeedLine {
  readonly item: CashItem;
  readonly amountText: string;
  readonly signedText: string;
}

/** The feed, newest day first and, within a day, newest row first. Cancelled rows stay visible and are marked. */
export function feedOf(rows: readonly CashRow[]): readonly FeedLine[] {
  // Newest day first and, on the same day, the row written last first: a merchant reads the top of the feed as what
  // just happened, so two rows typed in one sitting must not come back in the order they were typed.
  const ordered = rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) =>
      a.row.dateIso === b.row.dateIso ? b.index - a.index : a.row.dateIso < b.row.dateIso ? 1 : -1,
    )
    .map((entry) => entry.row);
  return ordered.map((row) => {
    const item = toCashItem(row);
    const amountText = formatIn(row.currency, row.amountMinor);
    return {
      item,
      amountText,
      signedText: (row.kind === 'INCOME' ? '+' : '−') + amountText,
    };
  });
}

export interface DraftInput {
  readonly kind: CashKind;
  readonly amountText: string;
  readonly currency: string;
  readonly category: string;
  readonly party: string;
  readonly note: string;
  readonly dateIso: string;
}

export type DraftResult =
  | {
      readonly ok: true;
      readonly value: {
        readonly kind: CashKind;
        readonly amountMinor: Minor;
        readonly currency: string;
        readonly category: string;
        readonly party: string | null;
        readonly note: string | null;
        readonly dateIso: string;
      };
    }
  | {
      readonly ok: false;
      readonly reason: 'amount' | 'category' | 'date' | 'future' | 'opening' | 'openingTaken';
    };

/**
 * What a save is allowed to write. Every refusal names the field it came from so the screen can say which one,
 * and nothing is defaulted or rounded: an amount the currency cannot hold is refused, not trimmed.
 */
export function readDraft(
  input: DraftInput,
  today: string,
  rules?: { readonly rows?: readonly CashRow[] },
): DraftResult {
  const amountMinor = parseAmountIn(input.currency, input.amountText.trim());
  if (amountMinor === null || amountMinor <= 0) return { ok: false, reason: 'amount' };

  const category = input.category.trim();
  if (category.length === 0) return { ok: false, reason: 'category' };
  // The opening balance is income, and it stands once per currency. It is reserved, so it cannot be typed into
  // the expense side where it would read as money going out.
  if (category === OPENING_BALANCE) {
    if (input.kind !== 'INCOME') return { ok: false, reason: 'opening' };
    if (openingBalanceTaken(rules?.rows ?? [], input.currency)) return { ok: false, reason: 'openingTaken' };
  }

  const dateIso = input.dateIso.trim();
  if (!isIsoDate(dateIso)) return { ok: false, reason: 'date' };
  if (isFuture(dateIso, today)) return { ok: false, reason: 'future' };

  const party = input.party.trim();
  const note = input.note.trim();

  return {
    ok: true,
    value: {
      kind: input.kind,
      amountMinor,
      currency: input.currency,
      category,
      party: party.length === 0 ? null : party,
      note: note.length === 0 ? null : note,
      dateIso,
    },
  };
}
