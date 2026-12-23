/**
 * The home screen's figures, derived from the book's own rows.
 *
 * Pure: the caller passes the rows and today's date. Every figure comes from the shared arithmetic in
 * src/domain/ledger.ts, so a total here and a balance on the debts screen can never disagree. Nothing here
 * adds two currencies together: a total that mixed two is a number the merchant cannot spend.
 */

import { balancesOf, reversedEntryIds } from '../../domain/ledger';
import { addAmounts, compareAmounts, subtractAmounts, type Minor } from '../../domain/money';
import type { Allocation, LedgerEntry, Party } from '../../domain/types';
import type { OpenDebt } from '../debts/public';

export interface CurrencySummary {
  readonly currency: string;
  /** What customers owe the book, summed on this currency alone. */
  readonly receivable: Minor;
  /** What the book owes suppliers, summed on this currency alone. */
  readonly payable: Minor;
  /** The two sides against each other: positive means the book is owed, negative means it owes. */
  readonly net: Minor;
}

/** One row per currency the book touches, each side summed on its own. A settled currency is not a row. */
export function summaryByCurrency(entries: readonly LedgerEntry[]): readonly CurrencySummary[] {
  const sides = new Map<string, { receivable: Minor; payable: Minor }>();
  for (const { account, balance } of balancesOf(entries)) {
    const seen = sides.get(account.currency) ?? { receivable: 0 as Minor, payable: 0 as Minor };
    if (account.side === 'RECEIVABLE') seen.receivable = addAmounts(seen.receivable, balance);
    else seen.payable = addAmounts(seen.payable, balance);
    sides.set(account.currency, seen);
  }

  const rows: CurrencySummary[] = [];
  for (const [currency, side] of sides) {
    if (side.receivable === 0 && side.payable === 0) continue;
    rows.push({
      currency,
      receivable: side.receivable,
      payable: side.payable,
      net: subtractAmounts(side.receivable, side.payable),
    });
  }
  return rows.sort((a, b) => (a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : 0));
}

export interface CollectionRow {
  readonly partyId: string;
  readonly partyName: string;
  readonly currency: string;
  /** What is still to collect on this party's open debts of that currency. */
  readonly remaining: Minor;
  readonly debts: number;
  readonly oldestAgeDays: number;
  readonly overdue: boolean;
}

/**
 * Who owes the book, one row per person per currency, the oldest debt first — the order a merchant collects in.
 *
 * A payable debt is not here: that is money to pay, and the summary already carries that side. A person with
 * two currencies is two rows, because the two are never added.
 */
export function collectionByParty(
  debts: readonly OpenDebt[],
  parties: readonly Party[],
): readonly CollectionRow[] {
  const names = new Map(parties.map((party) => [party.id, party.name]));
  const rows = new Map<
    string,
    {
      partyId: string;
      currency: string;
      remaining: Minor;
      debts: number;
      oldestAgeDays: number;
      overdue: boolean;
    }
  >();

  for (const debt of debts) {
    if (debt.entry.side !== 'RECEIVABLE') continue;
    const key = debt.entry.partyId + '|' + debt.entry.currency;
    const seen = rows.get(key);
    if (seen === undefined) {
      rows.set(key, {
        partyId: debt.entry.partyId,
        currency: debt.entry.currency,
        remaining: debt.remaining,
        debts: 1,
        oldestAgeDays: debt.ageDays,
        overdue: debt.overdue,
      });
      continue;
    }
    seen.remaining = addAmounts(seen.remaining, debt.remaining);
    seen.debts += 1;
    seen.oldestAgeDays = Math.max(seen.oldestAgeDays, debt.ageDays);
    seen.overdue = seen.overdue || debt.overdue;
  }

  return [...rows.values()]
    .map((row) => ({ ...row, partyName: names.get(row.partyId) ?? '' }))
    .sort(
      (a, b) =>
        b.oldestAgeDays - a.oldestAgeDays ||
        compareAmounts(b.remaining, a.remaining) ||
        (a.partyName < b.partyName ? -1 : a.partyName > b.partyName ? 1 : 0),
    );
}

export interface MovementRow {
  readonly entry: LedgerEntry;
  readonly partyName: string;
  /** A row a reversal cancels: it stays in the book, and the screen says so. */
  readonly cancelled: boolean;
  /** How much of this debt the live payments have placed on it. */
  readonly allocated: Minor;
}

/** The last rows of the book, newest first. */
export function recentMovements(
  entries: readonly LedgerEntry[],
  parties: readonly Party[],
  allocations: readonly Allocation[],
  limit = 6,
): readonly MovementRow[] {
  const reversed = reversedEntryIds(entries);
  const names = new Map(parties.map((party) => [party.id, party.name]));
  const live = allocations.filter(
    (allocation) => allocation.voidedAt === null && !reversed.has(allocation.paymentEntryId),
  );

  const placed = new Map<string, Minor>();
  for (const allocation of live) {
    placed.set(
      allocation.debtEntryId,
      addAmounts(placed.get(allocation.debtEntryId) ?? (0 as Minor), allocation.amountMinor),
    );
  }

  return entries
    .slice()
    .sort(
      (a, b) =>
        b.createdAt - a.createdAt || (a.entryDate < b.entryDate ? 1 : a.entryDate > b.entryDate ? -1 : 0),
    )
    .slice(0, Math.max(0, limit))
    .map((entry) => ({
      entry,
      partyName: names.get(entry.partyId) ?? '',
      cancelled: reversed.has(entry.id),
      allocated: placed.get(entry.id) ?? (0 as Minor),
    }));
}
