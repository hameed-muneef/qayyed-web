/**
 * The one edge another feature may import.
 *
 * docs/SHARED-CONTRACT.md (pin b5a1828, "The one allowed edge between features") makes this file the whole
 * contract for `src/features/cashbook` and `src/features/ledger`: they read parties, entries and allocations
 * through the selectors here, and they write only through the functions here. Nothing else in this folder is
 * public, and nobody else reads a `qy.debts.*` key.
 *
 * The functions below read the stores themselves, so a caller never has to hold a debts row or a key. Changing
 * an exported name, parameter or return type is a contract change: it is said in the pull request, not slipped in.
 */

import { todayIso } from '../../lib/dates';
import type { Allocation, LedgerEntry, Party } from '../../domain/types';
import type { Minor } from '../../domain/money';
import type { StoreReadState } from '../../lib/storage';
import { accept, type EntryInput, type Outcome } from './rules';
import {
  balancesByParty,
  debtRemaining,
  liveAllocations,
  openDebts,
  partyBalances,
  paymentRemaining,
  searchParties,
  selectableParties,
  statementOf,
  type AccountBalanceRow,
  type OpenDebt,
  type StatementRow,
} from './selectors';
import {
  addEntry,
  addParty,
  allocatePayment,
  autoSplit,
  oldestOpenDebts,
  reverseEntry,
  setPartyArchived,
  updateParty,
  voidAllocation,
} from './write';
import { allocationsStore, entriesStore, partiesStore } from './store';

export type { Allocation, LedgerEntry, Party, Side } from '../../domain/types';
export type { AccountBalanceRow, OpenDebt, StatementRow } from './selectors';
export type { EntryInput, Outcome, PartyInput } from './rules';
export type { RefusalCode } from './strings';
export { REFUSALS } from './strings';

/* ---------- reads: the rows, for a caller that must show or count them ---------- */

export function readParties(includeArchived = false): readonly Party[] {
  const parties = partiesStore.get();
  return includeArchived ? parties : parties.filter((party) => party.archivedAt === null);
}

export function readEntries(): readonly LedgerEntry[] {
  return entriesStore.get();
}

export function readAllocations(): readonly Allocation[] {
  return allocationsStore.get();
}

/** The combined read state for the rows another feature can read from the debts book. */
export function debtsReadState(): StoreReadState {
  const states = [partiesStore.readState(), entriesStore.readState(), allocationsStore.readState()];
  if (states.includes('unreadable')) return 'unreadable';
  return states.every((state) => state === 'absent') ? 'absent' : 'ok';
}

/** The parties a picker offers, by role, alphabetically. */
export function partiesForPicker(role: 'customer' | 'supplier' | 'any' = 'any'): readonly Party[] {
  return selectableParties(partiesStore.get(), role);
}

export function findParty(partyId: string): Party | undefined {
  return partiesStore.get().find((party) => party.id === partyId);
}

export function findPartyByName(text: string): readonly Party[] {
  return searchParties(partiesStore.get(), text);
}

/** Every party with a non-zero balance, per side and currency. */
export function partyBalancesAll(): ReadonlyMap<string, readonly AccountBalanceRow[]> {
  return balancesByParty(entriesStore.get());
}

export function balancesOfParty(partyId: string): readonly AccountBalanceRow[] {
  return partyBalances(entriesStore.get(), partyId);
}

export function statementForParty(partyId: string): readonly StatementRow[] {
  return statementOf(entriesStore.get(), partyId);
}

/** The debts still owed today, oldest first, one currency per row. */
export function openDebtsToday(today: string = todayIso()): readonly OpenDebt[] {
  return openDebts(entriesStore.get(), allocationsStore.get(), today);
}

export function remainingOfDebt(debtEntryId: string): Minor {
  return debtRemaining(entriesStore.get(), allocationsStore.get(), debtEntryId);
}

export function remainingOfPayment(paymentEntryId: string): Minor {
  return paymentRemaining(entriesStore.get(), allocationsStore.get(), paymentEntryId);
}

export function liveAllocationRows(): readonly Allocation[] {
  return liveAllocations(entriesStore.get(), allocationsStore.get());
}

/* ---------- writes: the only way another feature may change the book ---------- */

export { addParty, updateParty, setPartyArchived, addEntry, allocatePayment, voidAllocation, reverseEntry };

/**
 * What the cashbook needs when a payment is taken at the counter: record the payment and place it on the
 * oldest open debts of the same party, side and currency. The payment is a valid row on its own, so a failed
 * split leaves an unallocated payment (visible, and placeable by hand) rather than a half-written one.
 */
export async function recordPaymentAndAllocate(input: EntryInput): Promise<Outcome<LedgerEntry>> {
  const created = await addEntry(input);
  if (!created.ok) return created;
  const entry = created.value;
  if (entry.type !== 'PAYMENT') return created;
  const debts = oldestOpenDebts(entry.partyId, entry.side, entry.currency);
  const rows = autoSplit(entry, debts);
  if (rows.length === 0) return created;
  const placed = await allocatePayment(entry.id, rows, 'auto');
  if (!placed.ok) {
    // The payment exists and is valid; the split is what failed. Say so instead of hiding it.
    return accept(entry);
  }
  return created;
}
