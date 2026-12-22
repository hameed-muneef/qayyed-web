import type { CashKind, CashEntry, CashItem } from '../../domain/types';
import { defineStore } from '../../lib/storage';

/**
 * One typed cashbook row as this feature stores it: the shared CashEntry plus the party the merchant names on
 * the row. CashEntry has no party field (a ledger payment carries one; a typed row did not), and this folder may
 * not edit the shared types, so the stored shape is a superset and the mapping to CashItem puts the party where
 * the rest of the app reads it.
 */
export interface CashRow extends CashEntry {
  readonly party: string | null;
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
    typeof row.cancelled === 'boolean' &&
    (row.cancelledAt === null || typeof row.cancelledAt === 'number')
  );
}

export function isRowList(value: unknown): value is CashRow[] {
  return Array.isArray(value) && value.every(isRow);
}

/** qy.cashbook.entries — this feature's only key. Nobody else reads it. */
export const cashbookStore = defineStore<CashRow[]>('qy.cashbook.entries', {
  version: 1,
  initial: () => [],
  validate: isRowList,
});

/** A stored row as the feed's CashItem: same figures, the party in the field the app reads. */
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
    transactionType: null,
  };
}
