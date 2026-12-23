/**
 * The ledger's payments, read into the cashbook's own row shape.
 *
 * The ledger is the only writer of entries, so this file reads it through the one registered edge
 * (`src/features/debts/public.ts`) and never touches a `qy.debts.*` key. The rule it mirrors is the Kotlin app's,
 * exactly:
 *
 * - a PAYMENT whose side is receivable is income, with source AUTO_CUSTOMER;
 * - a PAYMENT whose side is payable is expense, with source AUTO_SUPPLIER;
 * - every payment counts. There is no cash-only flag, and a wallet deposit is a payment like any other;
 * - a payment a reversal cancels is out of every total, but it stays in the feed, marked cancelled;
 * - the category is one neutral bucket (see reserved.ts): the book's mode is not readable yet, so a mirrored row
 *   does not carry a mode's own name, and a typed row may not take any of the reserved names.
 *
 * These rows are read-only here: the cashbook has no button that cancels, edits or deletes one, because the
 * ledger owns the row and a reversal is the only way to cancel it. The feed says where each one came from.
 */

import { reversedEntryIds } from '../../domain/ledger';
import type { CashItem, LedgerEntry, Party } from '../../domain/types';
import { readEntries, readParties } from '../debts/public';
import { ledgerKindOf, ledgerSourceOf, NEUTRAL_LEDGER_CATEGORY } from './reserved';

/** A mirrored row's id in the cashbook: the entry's own id, marked so it can never collide with a typed row. */
export const LEDGER_ID_PREFIX = 'ledger:';

/** Every payment in the ledger, as a cashbook row. Reversed payments are kept and marked cancelled. */
export function ledgerItems(entries: readonly LedgerEntry[], parties: readonly Party[]): readonly CashItem[] {
  const names = new Map(parties.map((party) => [party.id, party.name]));
  const reversed = reversedEntryIds(entries);
  const rows: CashItem[] = [];
  for (const entry of entries) {
    // A reversal is not cash of its own: it cancels its target, which is the row that stays visible.
    if (entry.type !== 'PAYMENT') continue;
    rows.push({
      id: LEDGER_ID_PREFIX + entry.id,
      kind: ledgerKindOf(entry.side),
      source: ledgerSourceOf(entry.side),
      category: NEUTRAL_LEDGER_CATEGORY,
      currency: entry.currency,
      amountMinor: entry.amountMinor,
      dateIso: entry.entryDate,
      note: entry.description,
      partyName: names.get(entry.partyId) ?? null,
      linkedEntryId: entry.id,
      cancelled: reversed.has(entry.id),
      reference: entry.reference,
      transactionType: 'PAYMENT',
    });
  }
  return rows;
}

/** What a read of the ledger found: its rows, or the fact that the read itself failed. */
export interface LedgerRead {
  readonly items: readonly CashItem[];
  /** True only when the read threw. An interface that returns an empty list is read as an empty list, not guessed. */
  readonly failed: boolean;
}

/**
 * The rows the screen shows, read from the ledger as it is now.
 *
 * Archived parties are included: a payment to a party the merchant archived still belongs to the day it was
 * taken, and a row with no name would be a row he cannot place.
 *
 * A read that throws is reported as failed rather than shown as no payments: the cashbook then shows its own rows
 * and says the ledger could not be read, because a zero standing in for a damaged ledger is the one figure a
 * merchant would act on. `debts/public.ts` exposes no read state yet (see README), so an interface that answers
 * with an empty list is taken at its word, not second-guessed.
 */
export function readLedgerItems(): LedgerRead {
  try {
    return { items: ledgerItems(readEntries(), readParties(true)), failed: false };
  } catch {
    return { items: [], failed: true };
  }
}
