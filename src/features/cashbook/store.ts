import type { CashKind, CashEntry, CashItem } from '../../domain/types';
import { defineStore } from '../../lib/storage';

/**
 * How the money moved. Only `cash` is in the drawer at closing time; the rest are real money in the book and out of
 * the drawer, which is why the closing has to know them (closing.ts, `reflectedMethodOf`).
 *
 * The list is closed and ordered: it is what the form offers, what the store validates, and what the CSV names.
 */
export const CASH_METHODS = ['cash', 'transfer', 'card', 'cheque', 'wallet'] as const;

export type CashMethod = (typeof CASH_METHODS)[number];

export function isCashMethod(value: unknown): value is CashMethod {
  return typeof value === 'string' && (CASH_METHODS as readonly string[]).includes(value);
}

/**
 * One typed cashbook row as this feature stores it: the shared CashEntry plus the party the merchant names on the
 * row and the method the money moved by. CashEntry has neither field (a ledger payment carries a party; a typed row
 * did not), and this folder may not edit the shared types, so the stored shape is a superset and the mapping to
 * CashItem puts both where the rest of the app reads them.
 */
export interface CashRow extends CashEntry {
  readonly party: string | null;
  /**
   * Absent only on a row written before version 2. The migration fills it with 'cash', and `methodOf()` reads an
   * absent one the same way, so a row keeps the meaning it had when the merchant wrote it.
   */
  readonly method?: CashMethod;
}

/** How a row was paid: the method it states, or cash when it states none (see CashRow.method). */
export function methodOf(row: CashRow): CashMethod {
  return isCashMethod(row.method) ? row.method : 'cash';
}

const KINDS: readonly CashKind[] = ['INCOME', 'EXPENSE'];

function isRow(value: unknown): value is CashRow {
  if (typeof value !== 'object' || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === 'string' &&
    row.id.length > 0 &&
    typeof row.kind === 'string' &&
    (KINDS as readonly string[]).includes(row.kind) &&
    typeof row.category === 'string' &&
    typeof row.currency === 'string' &&
    row.currency.length > 0 &&
    typeof row.amountMinor === 'number' &&
    Number.isInteger(row.amountMinor) &&
    row.amountMinor > 0 &&
    typeof row.dateIso === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(row.dateIso) &&
    (row.note === null || typeof row.note === 'string') &&
    (row.party === null || typeof row.party === 'string') &&
    (row.method === undefined || isCashMethod(row.method)) &&
    typeof row.cancelled === 'boolean' &&
    (row.cancelledAt === null || typeof row.cancelledAt === 'number')
  );
}

export function isRowList(value: unknown): value is CashRow[] {
  return Array.isArray(value) && value.every(isRow);
}

/**
 * qy.cashbook.entries — this feature's only key. Nobody else reads it.
 *
 * Version 2 adds the payment method. A row written by version 1 was cash by definition: this book is the cashbook,
 * and every row in it counted in the drawer. The migration says exactly that instead of inventing a transfer, so an
 * old row keeps the meaning it had when the merchant wrote it.
 */
export function migrateRows(raw: unknown, fromVersion: number): CashRow[] {
  if (fromVersion !== 1 || !Array.isArray(raw)) {
    throw new TypeError('cashbook: cannot migrate ' + String(fromVersion));
  }
  return raw.map((row: unknown) => {
    if (typeof row !== 'object' || row === null) throw new TypeError('cashbook: a v1 payload is not a row');
    return { ...(row as Record<string, unknown>), method: 'cash' } as unknown as CashRow;
  });
}

export const cashbookStore = defineStore<CashRow[]>('qy.cashbook.entries', {
  version: 2,
  initial: () => [],
  migrate: migrateRows,
  validate: isRowList,
});

/**
 * A stored row as the feed's CashItem: same figures, the party in the field the app reads, and the method in the
 * item's transaction type, which is where the closing reads it from (closing.ts, `reflectedMethodOf`).
 */
/**
 * Puts a row into the book by id: a row that is already there is replaced, never added twice. A save that is
 * retried after a refused write goes through here with the id it minted the first time, which is what keeps a
 * merchant from ending up with two of the same entry.
 */
export function upsertCashRow(current: readonly CashRow[], row: CashRow): CashRow[] {
  const at = current.findIndex((existing) => existing.id === row.id);
  if (at === -1) return [...current, row];
  const next = current.slice();
  next[at] = row;
  return next;
}

export function toCashItem(row: CashRow): CashItem {
  return {
    id: row.id,
    kind: row.kind,
    source: 'MANUAL',
    category: row.category,
    currency: row.currency,
    amountMinor: row.amountMinor,
    dateIso: row.dateIso,
    note: row.note,
    partyName: row.party,
    linkedEntryId: null,
    cancelled: row.cancelled,
    reference: null,
    transactionType: methodOf(row),
  };
}
