/**
 * What the screens read: balances, statements, open debts and what is left of a payment.
 *
 * All of it is derived from the shared ledger arithmetic in src/domain/ledger.ts, so a balance here and a
 * balance on the home screen can never disagree. Pure: the caller passes the rows and today's date.
 */

import { addAmounts, compareAmounts, subtractAmounts, type Minor } from '../../domain/money';
import {
  accountKeyOf,
  balanceOf,
  effectOf,
  indexEntries,
  reversedEntryIds,
  sameAccount,
  type AccountKey,
} from '../../domain/ledger';
import { daysBetween, isIsoDate } from '../../lib/dates';
import type { Allocation, LedgerEntry, Party, Side } from '../../domain/types';

export interface AccountBalanceRow {
  readonly side: Side;
  readonly currency: string;
  readonly balance: Minor;
}

/** Every account of one party that has a balance, receivable first, then payable, each by currency. */
export function partyBalances(
  entries: readonly LedgerEntry[],
  partyId: string,
): readonly AccountBalanceRow[] {
  const accounts = new Map<string, AccountKey>();
  for (const entry of entries) {
    if (entry.partyId !== partyId) continue;
    const account = accountKeyOf(entry);
    accounts.set(account.side + '|' + account.currency, account);
  }
  const rows: AccountBalanceRow[] = [];
  for (const account of accounts.values()) {
    const balance = balanceOf(entries, account);
    if (balance === 0) continue;
    rows.push({ side: account.side, currency: account.currency, balance });
  }
  const order: Record<Side, number> = { RECEIVABLE: 0, PAYABLE: 1 };
  return rows.sort(
    (a, b) =>
      order[a.side] - order[b.side] || (a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : 0),
  );
}

/** The same rows for every party at once, so a list renders in one pass. */
export function balancesByParty(
  entries: readonly LedgerEntry[],
): ReadonlyMap<string, readonly AccountBalanceRow[]> {
  const ids = new Set(entries.map((entry) => entry.partyId));
  const result = new Map<string, readonly AccountBalanceRow[]>();
  for (const id of ids) result.set(id, partyBalances(entries, id));
  return result;
}

export interface StatementRow {
  readonly entry: LedgerEntry;
  /** The balance of that entry's own account after this row. */
  readonly balance: Minor;
  readonly reversed: boolean;
}

/** One party's rows in date order, with the running balance of each account they belong to. */
export function statementOf(entries: readonly LedgerEntry[], partyId: string): readonly StatementRow[] {
  const mine = entries
    .filter((entry) => entry.partyId === partyId)
    .slice()
    .sort((a, b) =>
      a.entryDate === b.entryDate ? a.createdAt - b.createdAt : a.entryDate < b.entryDate ? -1 : 1,
    );
  const reversed = reversedEntryIds(entries);
  const index = indexEntries(entries);
  const running = new Map<string, Minor>();
  const rows: StatementRow[] = [];
  for (const entry of mine) {
    const key = entry.side + '|' + entry.currency;
    const current = running.get(key) ?? (0 as Minor);
    // A cancelled entry does not move the account, and neither does the reversal that cancels it: the pair is
    // shown in its own column, and the column's last figure is the balance the totals print.
    const cancelled = reversed.has(entry.id) || entry.type === 'REVERSAL';
    // A reversal moves the account the other way; effectOf() throws rather than guess a missing target.
    const effect = cancelled ? (0 as Minor) : effectOf(entry, index);
    const next = addAmounts(current, effect);
    running.set(key, next);
    rows.push({ entry, balance: next, reversed: reversed.has(entry.id) });
  }
  return rows;
}

export interface OpenDebt {
  readonly entry: LedgerEntry;
  readonly allocated: Minor;
  readonly remaining: Minor;
  /** Whole days since the entry, or null when its date cannot be read. */
  readonly ageDays: number | null;
  readonly overdue: boolean;
}

/** Live allocations: not voided, and their payment not cancelled by a reversal. */
export function liveAllocations(
  entries: readonly LedgerEntry[],
  allocations: readonly Allocation[],
): readonly Allocation[] {
  const reversed = reversedEntryIds(entries);
  return allocations.filter(
    (allocation) => allocation.voidedAt === null && !reversed.has(allocation.paymentEntryId),
  );
}

export function allocatedToDebt(allocations: readonly Allocation[], debtEntryId: string): Minor {
  let total = 0 as Minor;
  for (const allocation of allocations) {
    if (allocation.debtEntryId !== debtEntryId) continue;
    total = addAmounts(total, allocation.amountMinor);
  }
  return total;
}

/** What one debt still owes: its amount minus the live allocations placed on it. */
export function debtRemaining(
  entries: readonly LedgerEntry[],
  allocations: readonly Allocation[],
  debtEntryId: string,
): Minor {
  const debt = entries.find((entry) => entry.id === debtEntryId);
  if (debt === undefined || debt.type !== 'DEBT') return 0 as Minor;
  const live = liveAllocations(entries, allocations).filter(
    (allocation) => allocation.debtEntryId === debtEntryId,
  );
  const remaining = subtractAmounts(debt.amountMinor, allocatedToDebt(live, debtEntryId));
  return compareAmounts(remaining, 0 as Minor) < 0 ? (0 as Minor) : remaining;
}

/** What one payment still has to place: its amount minus the live allocations it already made. */
export function paymentRemaining(
  entries: readonly LedgerEntry[],
  allocations: readonly Allocation[],
  paymentEntryId: string,
): Minor {
  const payment = entries.find((entry) => entry.id === paymentEntryId);
  if (payment === undefined || payment.type !== 'PAYMENT') return 0 as Minor;
  const live = liveAllocations(entries, allocations).filter(
    (allocation) => allocation.paymentEntryId === paymentEntryId,
  );
  let used = 0 as Minor;
  for (const allocation of live) used = addAmounts(used, allocation.amountMinor);
  const remaining = subtractAmounts(payment.amountMinor, used);
  return compareAmounts(remaining, 0 as Minor) < 0 ? (0 as Minor) : remaining;
}

/**
 * The debts still owed, oldest first. A debt is open when something of it is left; it never sums two
 * currencies, and the age is counted from its own entry date.
 */
export function openDebts(
  entries: readonly LedgerEntry[],
  allocations: readonly Allocation[],
  today: string,
): readonly OpenDebt[] {
  const reversed = reversedEntryIds(entries);
  const rows: OpenDebt[] = [];
  for (const entry of entries) {
    if (entry.type !== 'DEBT' || reversed.has(entry.id)) continue;
    const remaining = debtRemaining(entries, allocations, entry.id);
    if (compareAmounts(remaining, 0 as Minor) === 0) continue;
    const allocated = subtractAmounts(entry.amountMinor, remaining);
    rows.push({
      entry,
      allocated,
      remaining,
      // A date that cannot be read is not zero days old: it is unknown, and the aging card says so.
      ageDays:
        isIsoDate(entry.entryDate) && isIsoDate(today)
          ? Math.max(0, daysBetween(entry.entryDate, today))
          : null,
      overdue: entry.dueDate !== null && entry.dueDate < today,
    });
  }
  return rows.sort((a, b) =>
    a.entry.entryDate === b.entry.entryDate
      ? a.entry.createdAt - b.entry.createdAt
      : a.entry.entryDate < b.entry.entryDate
        ? -1
        : 1,
  );
}

/** The parties a merchant picks from: everyone not archived, customers or suppliers as asked. */
export function selectableParties(
  parties: readonly Party[],
  role: 'customer' | 'supplier' | 'any',
): readonly Party[] {
  return parties
    .filter((party) => party.archivedAt === null)
    .filter((party) => {
      if (role === 'customer') return party.isCustomer;
      if (role === 'supplier') return party.isSupplier;
      return true;
    })
    .slice()
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** Search across names and phones, so a merchant with two hundred customers can still find one. */
export function searchParties(parties: readonly Party[], text: string): readonly Party[] {
  const query = text.trim().toLowerCase();
  if (query === '') return parties;
  return parties.filter(
    (party) => party.name.toLowerCase().includes(query) || (party.phone ?? '').toLowerCase().includes(query),
  );
}

/** Which side a debt sits on for the party it belongs to. */
export function sideFor(party: Party, side: Side): boolean {
  return side === 'RECEIVABLE' ? party.isCustomer : party.isSupplier;
}

export { sameAccount };
