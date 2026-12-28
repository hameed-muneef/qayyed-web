/**
 * The one place a figure is computed from a book, for every caller that needs one.
 *
 * The named questions («كم صرفت الشهر ده؟») and a plan the model proposes are two ways of asking for the same
 * arithmetic, so both go through the functions here: the rows are filtered once, summed once and ordered once. A
 * second copy of "what counts as spending" is how two screens end up disagreeing about a number, and the merchant has
 * no way to tell which one is right.
 *
 * Nothing here formats a sentence or decides how to word an answer; that belongs to the caller. Nothing here invents a
 * row, a category or a currency: a filter that matches nothing comes back empty, and the caller says so in words.
 */

import { currencyOf } from '../domain/currencies';
import { accountKeyOf, balanceOf } from '../domain/ledger';
import { addAmounts, formatDisplayIn, formatMarkedIn, minor, type Minor } from '../domain/money';
import type { Side } from '../domain/types';
import type { AskCashRow, AskData } from './ask';
import { isDebtCashName } from '../features/cashbook/reserved';
import { addDays, monthPeriod } from './dates';

/** An inclusive span of ISO days. */
export interface DaySpan {
  readonly start: string;
  readonly end: string;
}

export interface CashFilter {
  readonly kind?: 'INCOME' | 'EXPENSE';
  readonly span?: DaySpan;
  readonly category?: string;
  /** The party the merchant named on the row, as the row spells it. */
  readonly party?: string;
  readonly currency?: string;
}

/** The rows a filter matches: a cancelled row is never one of them, and an empty filter is the whole book. */
export function cashRowsOf(data: AskData, filter: CashFilter = {}): readonly AskCashRow[] {
  return data.cashRows.filter((row) => {
    if (row.cancelled) return false;
    if (filter.kind !== undefined && row.kind !== filter.kind) return false;
    // A collection is money in and a settlement is money out, but neither is income or expense: the sale or the purchase
    // was recorded when the debt was created, and the cashbook, the reports and the budgets all leave it out. A question
    // that names a category still reads the rows as they are, so asking about that category is never a refusal.
    if (filter.kind !== undefined && filter.category === undefined && isDebtCashName(row.category))
      return false;
    if (filter.currency !== undefined && row.currency !== filter.currency) return false;
    if (filter.category !== undefined && row.category !== filter.category) return false;
    if (filter.party !== undefined && row.party !== filter.party) return false;
    if (filter.span !== undefined && (row.dateIso < filter.span.start || row.dateIso > filter.span.end))
      return false;
    return true;
  });
}

/** Money in, by currency. Nothing is converted and two currencies are never added together. */
export function sumsOf(rows: readonly AskCashRow[]): Map<string, Minor> {
  const totals = new Map<string, Minor>();
  for (const row of rows) {
    totals.set(row.currency, addAmounts(totals.get(row.currency) ?? minor(0), row.amountMinor));
  }
  return totals;
}

/** Money in minus money out, by currency: the drawer, or a period's net. */
export function netOf(rows: readonly AskCashRow[]): Map<string, Minor> {
  const totals = new Map<string, Minor>();
  for (const row of rows) {
    const signed = row.kind === 'INCOME' ? row.amountMinor : (-row.amountMinor as Minor);
    totals.set(row.currency, addAmounts(totals.get(row.currency) ?? minor(0), signed));
  }
  return totals;
}

/** The drawer as the book stands: every row from the first to the last, netted per currency. */
export function cashboxSums(data: AskData): Map<string, Minor> {
  return netOf(data.cashRows.filter((row) => !row.cancelled));
}

/** The rows summed under one key each, in one currency: a category, a party, a day. */
export function groupedSums(
  data: AskData,
  span: DaySpan | undefined,
  kind: 'INCOME' | 'EXPENSE',
  currency: string,
  key: (row: AskCashRow) => string,
): Map<string, Minor> {
  const totals = new Map<string, Minor>();
  for (const row of cashRowsOf(data, { kind, span, currency })) {
    const label = key(row);
    if (label === '') continue;
    totals.set(label, addAmounts(totals.get(label) ?? minor(0), row.amountMinor));
  }
  return totals;
}

/**
 * One party's balance on one side, per currency, read through the ledger's own rule: a debt adds, a payment subtracts,
 * a reversal mirrors the row it cancels. A party with a debt and a payment on it has one account, not two.
 */
export function partyAccountSums(data: AskData, partyId: string, side: Side): Map<string, Minor> {
  const totals = new Map<string, Minor>();
  const seen = new Set<string>();
  for (const entry of data.entries) {
    if (entry.partyId !== partyId) continue;
    const account = accountKeyOf(entry);
    if (account.side !== side) continue;
    const key = account.side + '|' + account.currency;
    if (seen.has(key)) continue;
    seen.add(key);
    totals.set(account.currency, balanceOf(data.entries, account));
  }
  return totals;
}

/** Every party whose balance on one side is not zero, with its balance per currency. */
export function sideBalances(
  data: AskData,
  side: Side,
): readonly { readonly partyId: string; readonly name: string; readonly sums: Map<string, Minor> }[] {
  const out: { partyId: string; name: string; sums: Map<string, Minor> }[] = [];
  for (const party of data.parties) {
    const sums = partyAccountSums(data, party.id, side);
    if (sums.size === 0) continue;
    out.push({ partyId: party.id, name: party.name, sums });
  }
  return out;
}

/** The latest row the book holds, and on that day the first one: what «آخر حركة» means. */
export function lastCashRow(data: AskData): AskCashRow | null {
  let latest: AskCashRow | null = null;
  for (const row of data.cashRows) {
    if (row.cancelled) continue;
    if (latest === null || row.dateIso > latest.dateIso) latest = row;
  }
  return latest;
}

/** A currency's total, ready to print. */
export interface CurrencyTotal {
  readonly currency: string;
  readonly amountMinor: Minor;
}

/** The display currency first, the rest in code order, zeros dropped: the order every answer prints in. */
export function orderedTotals(
  totals: ReadonlyMap<string, Minor>,
  displayCurrency: string,
): readonly CurrencyTotal[] {
  const codes = [...totals.keys()].filter((code) => totals.get(code) !== 0);
  codes.sort((a, b) => (a === displayCurrency ? -1 : b === displayCurrency ? 1 : a < b ? -1 : 1));
  return codes.map((code) => ({ currency: code, amountMinor: totals.get(code)! }));
}

/** Totals as rows, largest first or smallest, with ties broken by the label so the order never depends on luck. */
export function ranked(
  totals: ReadonlyMap<string, Minor>,
  order: 'DESC' | 'ASC',
): readonly { readonly label: string; readonly amountMinor: Minor }[] {
  const rows = [...totals.entries()]
    .filter(([, amount]) => amount !== 0)
    .map(([label, amountMinor]) => ({ label, amountMinor }));
  rows.sort((a, b) => {
    if (a.amountMinor === b.amountMinor) return a.label < b.label ? -1 : a.label > b.label ? 1 : 0;
    return order === 'DESC' ? b.amountMinor - a.amountMinor : a.amountMinor - b.amountMinor;
  });
  return rows;
}

/**
 * The period before this one: the calendar month before it when the span is a whole month, and otherwise a span of the
 * same length ending the day before it starts. «الشهر الماضي» has to mean November, not the thirty-one days to 30
 * November, or the comparison is against a period the merchant never asked about.
 */
export function previousSpan(span: DaySpan): DaySpan {
  const month = monthPeriod(span.start);
  if (span.start === month.start && span.end === month.end) {
    const before = monthPeriod(addDays(month.start, -1));
    return { start: before.start, end: before.end };
  }
  const day = 86_400_000;
  const startMs = Date.parse(span.start + 'T00:00:00Z');
  const endMs = Date.parse(span.end + 'T00:00:00Z');
  const length = Math.round((endMs - startMs) / day) + 1;
  const previousEnd = new Date(startMs - day);
  const previousStart = new Date(previousEnd.getTime() - (length - 1) * day);
  return { start: previousStart.toISOString().slice(0, 10), end: previousEnd.toISOString().slice(0, 10) };
}

/** A currency's name as the merchant reads it, or its code when the app does not know it. */
export function currencyNameOf(code: string): string {
  return currencyOf(code)?.nameAr ?? code;
}

/**
 * A figure with its currency's name. The app shows no sign on an amount (domain/money.ts, formatDisplayIn), so a
 * total that can honestly be below zero is printed with the word «عجز» beside it instead.
 */
export function moneyText(amount: Minor, currency: string, marked = false): string {
  const figure = marked ? formatMarkedIn(currency, amount) : formatDisplayIn(currency, amount);
  return figure + ' ' + currencyNameOf(currency);
}
