import { addAmounts, compareAmounts, type Minor } from '../../domain/money';
import type { Allocation, LedgerEntry, Side } from '../../domain/types';
import { liveAllocations, paymentRemaining } from './selectors';

/**
 * The wallet (Store.kt:295-388 on main).
 *
 * A deposit into a person's wallet is a payment: it is spread over that person's debts oldest first, and whatever
 * is left unspread stays as a balance held for them. The unused part of a hand-made payment is held the same way,
 * so the balance is simply what a payment has not been applied to yet. Balances are per person, per side, per
 * currency — never added across currencies — and a total counts only the positive ones.
 */

export interface WalletBalance {
  readonly partyId: string;
  readonly side: Side;
  readonly currency: string;
  readonly balance: Minor;
}

export interface WalletTotal {
  readonly side: Side;
  readonly currency: string;
  readonly total: Minor;
}

/** Every person's held balance, from what their payments have not been applied to. */
export function walletBalances(
  entries: readonly LedgerEntry[],
  allocations: readonly Allocation[],
): readonly WalletBalance[] {
  const live = liveAllocations(entries, allocations);
  const rows = new Map<string, WalletBalance>();
  for (const entry of entries) {
    if (entry.type !== 'PAYMENT') continue;
    const remaining = paymentRemaining(entries, live, entry.id);
    if (compareAmounts(remaining, 0 as Minor) <= 0) continue;
    const key = entry.partyId + '\u001F' + entry.side + '\u001F' + entry.currency;
    const seen = rows.get(key);
    rows.set(key, {
      partyId: entry.partyId,
      side: entry.side,
      currency: entry.currency,
      balance: seen === undefined ? remaining : addAmounts(seen.balance, remaining),
    });
  }
  return [...rows.values()];
}

/** The held total per side and currency: positive balances only. */
export function walletTotals(balances: readonly WalletBalance[]): readonly WalletTotal[] {
  const rows = new Map<string, WalletTotal>();
  for (const balance of balances) {
    if (compareAmounts(balance.balance, 0 as Minor) <= 0) continue;
    const key = balance.side + '\u001F' + balance.currency;
    const seen = rows.get(key);
    rows.set(key, {
      side: balance.side,
      currency: balance.currency,
      total: seen === undefined ? balance.balance : addAmounts(seen.total, balance.balance),
    });
  }
  return [...rows.values()].sort((a, b) => (a.currency < b.currency ? -1 : 1));
}

/** What one person holds, per currency on one side: the line under their balance. */
export function heldByParty(balances: readonly WalletBalance[], partyId: string): readonly WalletBalance[] {
  return balances.filter(
    (balance) => balance.partyId === partyId && compareAmounts(balance.balance, 0 as Minor) > 0,
  );
}
