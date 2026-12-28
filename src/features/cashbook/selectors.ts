import type { CashItem, CashKind } from '../../domain/types';
import {
  addAmounts,
  minor,
  parseAmountIn,
  subtractAmounts,
  type Minor,
  formatDisplayIn,
} from '../../domain/money';
import { isFuture, isIsoDate } from '../../lib/dates';
import { isDebtCashRow, isReservedCategory } from './reserved';
import { isCashMethod, type CashMethod } from './store';

/**
 * Every figure the cashbook shows is computed here from the rows, never kept beside them.
 *
 * The rows are `CashItem`s: a row the merchant typed, or a payment the ledger recorded and the cashbook mirrors
 * (see ledgerRows.ts). Nothing in this file knows which is which except where it has to: a cancelled row stays in
 * the book (the ledger rule: a mistake is cancelled, not deleted) and is left out of every total.
 */

export interface CurrencyTotals {
  readonly currency: string;
  readonly netMinor: Minor;
  /** Money that came in as income. A debt collection is not here: it is cash, but it is not income. */
  readonly inMinor: Minor;
  /** Money that went out as an expense. A debt settlement is not here, for the same reason. */
  readonly outMinor: Minor;
  /** Debt collections in the window: cash that arrived against a receivable. */
  readonly collectedMinor: Minor;
  /** Debt settlements in the window: cash that left against a payable. */
  readonly settledMinor: Minor;
  readonly count: number;
}

/**
 * True for a row that is a debt moving, not trade: a collection of a debt owed to the shop, or a settlement of one it
 * owes. It is cash, but it is not income and it is not an expense, because the sale or the purchase was recorded when
 * the debt was created.
 *
 * Two rows are like this, and both are recognised here so every screen asks the same question:
 *  - the row the Kotlin app mirrors in, which carries one of the reserved category names (`reserved.ts`);
 *  - the row this app synthesises from the ledger, which carries `transactionType: 'PAYMENT'`.
 * A typed row can never take a reserved name, so this cannot swallow a category the merchant invented.
 */
export function isDebtCash(item: CashItem): boolean {
  return isDebtCashRow(item) || item.transactionType === 'PAYMENT';
}

/** The rows a total may count: everything that was not cancelled. */
export function liveItems(items: readonly CashItem[]): readonly CashItem[] {
  return items.filter((item) => !item.cancelled);
}

/** The currencies the rows actually hold, in the order they first appear. */
export function currenciesOf(items: readonly CashItem[]): readonly string[] {
  const seen: string[] = [];
  for (const item of items) if (!seen.includes(item.currency)) seen.push(item.currency);
  return seen;
}

/** The category names the rows hold, in the order they first appear, for the feed's category filter. */
export function categoriesOf(items: readonly CashItem[]): readonly string[] {
  const seen: string[] = [];
  for (const item of items) if (!seen.includes(item.category)) seen.push(item.category);
  return seen;
}

/**
 * What the given rows add up to in one currency.
 *
 * The three figures are the same money seen three ways: what came in, what went out, and the difference. They are
 * computed over the rows the caller passes, so a filtered view can never show an unfiltered figure: the screen
 * passes what the filter kept. A cancelled row is left out; the count is the live rows the figures came from.
 */
export function totalsFor(items: readonly CashItem[], currency: string): CurrencyTotals {
  let net: Minor = minor(0);
  let inMinor: Minor = minor(0);
  let outMinor: Minor = minor(0);
  let collected: Minor = minor(0);
  let settled: Minor = minor(0);
  let count = 0;

  for (const item of liveItems(items)) {
    if (item.currency !== currency) continue;
    count += 1;
    // A debt collection is money arriving, and a debt settlement is money leaving, but neither is income or expense: the
    // sale or the purchase was recorded when the debt was created. They move the balance and they are counted on their
    // own line, which is also how the budgets treat them.
    const settlement = isDebtCash(item);
    if (item.kind === 'INCOME') {
      net = addAmounts(net, item.amountMinor);
      if (settlement) collected = addAmounts(collected, item.amountMinor);
      else inMinor = addAmounts(inMinor, item.amountMinor);
    } else {
      net = subtractAmounts(net, item.amountMinor);
      if (settlement) settled = addAmounts(settled, item.amountMinor);
      else outMinor = addAmounts(outMinor, item.amountMinor);
    }
  }

  return {
    currency,
    netMinor: net,
    inMinor,
    outMinor,
    collectedMinor: collected,
    settledMinor: settled,
    count,
  };
}

/** One line of the feed, printed the way the app prints money. */
export interface FeedLine {
  readonly item: CashItem;
  readonly amountText: string;
  readonly signedText: string;
}

/**
 * The feed, newest day first and, within a day, the row that joined the book last first.
 *
 * A mirrored ledger payment joins after the typed rows (see mergeFeed), so on a day where both happened the
 * ledger's collections and supplier payments read above what was typed by hand, newest entry first, and the typed
 * rows keep the order they were written in. Cancelled rows stay visible and are marked.
 */
export function feedOf(items: readonly CashItem[]): readonly FeedLine[] {
  const ordered = items
    .map((item, index) => ({ item, index }))
    .sort((a, b) =>
      a.item.dateIso === b.item.dateIso ? b.index - a.index : a.item.dateIso < b.item.dateIso ? 1 : -1,
    )
    .map((entry) => entry.item);
  return ordered.map((item) => {
    const amountText = formatDisplayIn(item.currency, item.amountMinor);
    return {
      item,
      amountText,
      // No sign in front of an amount any more: the row's own colour says which way the money went, so the
      // figure is the figure. The field keeps its name because every row already reads it.
      signedText: amountText,
    };
  });
}

/**
 * The two sources of rows, in the order the feed reads them.
 *
 * Typed rows come first because they are the book's own order (the newest typed row is last in it), and the
 * ledger's rows are appended, which is what puts them at the top of their day. The merge is here rather than in
 * the screen so the unit tests and the browser see the same feed.
 */
export function mergeFeed(typed: readonly CashItem[], ledger: readonly CashItem[]): readonly CashItem[] {
  return [...typed, ...ledger];
}

export interface DraftInput {
  readonly kind: CashKind;
  readonly amountText: string;
  readonly currency: string;
  readonly category: string;
  readonly party: string;
  readonly note: string;
  readonly dateIso: string;
  /** How the money moved. Cash is the default the form opens in, and the only method that reaches the drawer. */
  readonly method: CashMethod;
  /** The id the row will have. A caller that may retry the same save mints it once, so the retry replaces the row. */
  readonly rowId?: string;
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
        readonly method: CashMethod;
      };
    }
  | {
      readonly ok: false;
      readonly reason:
        | 'amountEmpty'
        | 'amountInvalid'
        | 'amountZero'
        | 'method'
        | 'category'
        | 'reserved'
        | 'date'
        | 'future';
    };

/**
 * What a save is allowed to write. Every refusal names the field it came from so the screen can say which one,
 * and nothing is defaulted or rounded: an amount the currency cannot hold is refused, not trimmed.
 *
 * A category the ledger owns is refused too: the reserved names are how a payment the ledger recorded appears in
 * the cashbook, and a typed row carrying one would make two different kinds of money look the same.
 */
export function readDraft(input: DraftInput, today: string): DraftResult {
  // A blank field, letters or a currency that cannot hold that many decimals, and a zero are three different
  // mistakes: naming the wrong one sends the merchant looking in the wrong place.
  const amountText = input.amountText.trim();
  if (amountText === '') return { ok: false, reason: 'amountEmpty' };
  const amountMinor = parseAmountIn(input.currency, amountText);
  if (amountMinor === null) return { ok: false, reason: 'amountInvalid' };
  if (amountMinor === 0) return { ok: false, reason: 'amountZero' };

  // The method is a closed list, and it is not defaulted here: a save that names none is a save that would have to
  // guess whether the money is in the drawer.
  if (!isCashMethod(input.method)) return { ok: false, reason: 'method' };

  const category = input.category.trim();
  if (category.length === 0) return { ok: false, reason: 'category' };
  if (isReservedCategory(category)) return { ok: false, reason: 'reserved' };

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
      method: input.method,
    },
  };
}
