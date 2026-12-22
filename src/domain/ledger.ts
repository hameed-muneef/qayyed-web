/**
 * The ledger's arithmetic, and nothing else.
 *
 * Ported from core/domain/.../Ledger.kt. Pure: no storage, no React, no clock. The write path (which checks
 * an entry passes before it is stored, reversal, allocation caps, reference numbering) belongs to the
 * feature that owns debts and parties; this module is what every reader agrees on.
 *
 * The rules:
 * - an entry is DEBT (+amount), PAYMENT (-amount) or REVERSAL (minus the effect of the row it reverses);
 * - a balance is the sum of the effects of every row on one account;
 * - a reversal cancels its row exactly once, and a reversal of a reversal is refused.
 */

import { addAmounts, negateAmount, type Minor } from './money';
import type { LedgerEntry, Side } from './types';

export interface AccountKey {
  readonly partyId: string;
  readonly side: Side;
  readonly currency: string;
}

export function accountKeyOf(entry: LedgerEntry): AccountKey {
  return { partyId: entry.partyId, side: entry.side, currency: entry.currency };
}

export function sameAccount(a: AccountKey, b: AccountKey): boolean {
  return a.partyId === b.partyId && a.side === b.side && a.currency === b.currency;
}

/** The rows a reader needs to resolve a reversal: every entry by id. */
export type EntryIndex = ReadonlyMap<string, LedgerEntry>;

export function indexEntries(entries: readonly LedgerEntry[]): EntryIndex {
  return new Map(entries.map((entry) => [entry.id, entry]));
}

/**
 * The signed effect of one row on its account.
 *
 * A REVERSAL whose target is missing throws instead of guessing: a zero would quietly show a cancelled debt
 * as still owed, which is the one thing this function must never do.
 */
export function effectOf(entry: LedgerEntry, index: EntryIndex): Minor {
  switch (entry.type) {
    case 'DEBT':
      return entry.amountMinor;
    case 'PAYMENT':
      return negateAmount(entry.amountMinor);
    case 'REVERSAL': {
      if (entry.reversesEntryId === null) {
        throw new Error('reversal ' + entry.id + ' does not say which entry it reverses');
      }
      const target = index.get(entry.reversesEntryId);
      if (target === undefined) {
        throw new Error(
          'reversal ' + entry.id + ' points at an entry that is not here: ' + entry.reversesEntryId,
        );
      }
      if (target.type === 'REVERSAL') {
        throw new Error('reversal ' + entry.id + ' reverses another reversal: ' + target.id);
      }
      return negateAmount(effectOf(target, index));
    }
  }
}

/** The balance of one account: positive means owed to me (receivable) or by me (payable). */
export function balanceOf(entries: readonly LedgerEntry[], account: AccountKey): Minor {
  const index = indexEntries(entries);
  let total = 0 as Minor;
  for (const entry of entries) {
    if (!sameAccount(accountKeyOf(entry), account)) continue;
    total = addAmounts(total, effectOf(entry, index));
  }
  return total;
}

export interface AccountBalance {
  readonly account: AccountKey;
  readonly balance: Minor;
}

/** Every account with at least one row, and its balance. Order is not meaningful: callers sort. */
export function balancesOf(entries: readonly LedgerEntry[]): readonly AccountBalance[] {
  const index = indexEntries(entries);
  const totals = new Map<string, AccountBalance>();
  for (const entry of entries) {
    const account = accountKeyOf(entry);
    const id = account.partyId + '|' + account.side + '|' + account.currency;
    const current = totals.get(id);
    const effect = effectOf(entry, index);
    totals.set(id, {
      account,
      balance: current === undefined ? effect : addAmounts(current.balance, effect),
    });
  }
  return [...totals.values()];
}

/** Ids of the rows some reversal cancels. A cancelled row still exists; it just no longer moves the balance. */
export function reversedEntryIds(entries: readonly LedgerEntry[]): ReadonlySet<string> {
  const reversed = new Set<string>();
  for (const entry of entries) {
    if (entry.type === 'REVERSAL' && entry.reversesEntryId !== null) reversed.add(entry.reversesEntryId);
  }
  return reversed;
}

/** The rows still moving a balance: everything except a row a reversal cancels. */
export function liveEntries(entries: readonly LedgerEntry[]): readonly LedgerEntry[] {
  const reversed = reversedEntryIds(entries);
  return entries.filter((entry) => !reversed.has(entry.id));
}
