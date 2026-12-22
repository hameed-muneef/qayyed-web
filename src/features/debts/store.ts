/**
 * The debts stores, one per table as the port plan proposes: parties, entries, allocations, audit, counters.
 *
 * Keys are `qy.debts.*` and nobody outside this folder reads or writes them (the public entry point in
 * public.ts is the only way another feature may touch this data). Every store validates its payload on read,
 * so a hand-edited or half-written value is treated as absent instead of being passed to a screen.
 *
 * A write path commits all of its rows after it has validated everything: the stores are written in one
 * synchronous run, so a refusal never leaves a party without its entry or an entry without its audit row.
 */

import { defineStore, type Store } from '../../lib/storage';
import type { Allocation, LedgerEntry, Party } from '../../domain/types';
import type { AuditRow } from './audit';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function isParty(value: unknown): value is Party {
  if (!isRecord(value)) return false;
  return (
    typeof value['id'] === 'string' &&
    typeof value['name'] === 'string' &&
    (value['phone'] === null || typeof value['phone'] === 'string') &&
    typeof value['isCustomer'] === 'boolean' &&
    typeof value['isSupplier'] === 'boolean' &&
    (value['archivedAt'] === null || typeof value['archivedAt'] === 'number') &&
    typeof value['createdAt'] === 'number'
  );
}

function isEntry(value: unknown): value is LedgerEntry {
  if (!isRecord(value)) return false;
  const type = value['type'];
  return (
    typeof value['id'] === 'string' &&
    typeof value['reference'] === 'string' &&
    (type === 'DEBT' || type === 'PAYMENT' || type === 'REVERSAL') &&
    typeof value['partyId'] === 'string' &&
    (value['side'] === 'RECEIVABLE' || value['side'] === 'PAYABLE') &&
    typeof value['currency'] === 'string' &&
    typeof value['amountMinor'] === 'number' &&
    Number.isInteger(value['amountMinor']) &&
    typeof value['entryDate'] === 'string' &&
    (value['dueDate'] === null || typeof value['dueDate'] === 'string') &&
    (value['description'] === null || typeof value['description'] === 'string') &&
    typeof value['createdAt'] === 'number' &&
    (value['reversesEntryId'] === null || typeof value['reversesEntryId'] === 'string') &&
    (value['correctionOfId'] === null || typeof value['correctionOfId'] === 'string') &&
    typeof value['actor'] === 'string' &&
    (value['purpose'] === '' || value['purpose'] === 'wallet_deposit')
  );
}

function isAllocation(value: unknown): value is Allocation {
  if (!isRecord(value)) return false;
  return (
    typeof value['id'] === 'string' &&
    typeof value['paymentEntryId'] === 'string' &&
    typeof value['debtEntryId'] === 'string' &&
    typeof value['amountMinor'] === 'number' &&
    Number.isInteger(value['amountMinor']) &&
    typeof value['createdAt'] === 'number' &&
    (value['voidedAt'] === null || typeof value['voidedAt'] === 'number') &&
    (value['origin'] === 'manual' || value['origin'] === 'wallet' || value['origin'] === 'auto')
  );
}

function isAuditRow(value: unknown): value is AuditRow {
  if (!isRecord(value)) return false;
  return (
    typeof value['seq'] === 'number' &&
    typeof value['at'] === 'number' &&
    typeof value['actor'] === 'string' &&
    typeof value['action'] === 'string' &&
    typeof value['entityType'] === 'string' &&
    typeof value['entityId'] === 'string' &&
    (value['beforeJson'] === null || typeof value['beforeJson'] === 'string') &&
    (value['afterJson'] === null || typeof value['afterJson'] === 'string') &&
    (value['reason'] === null || typeof value['reason'] === 'string') &&
    typeof value['prevHash'] === 'string' &&
    typeof value['hash'] === 'string'
  );
}

function isArrayOf<T>(check: (value: unknown) => value is T): (value: unknown) => value is T[] {
  return (value: unknown): value is T[] => Array.isArray(value) && value.every(check);
}

export const partiesStore: Store<Party[]> = defineStore<Party[]>('qy.debts.parties', {
  version: 1,
  initial: () => [],
  validate: isArrayOf(isParty),
});

export const entriesStore: Store<LedgerEntry[]> = defineStore<LedgerEntry[]>('qy.debts.entries', {
  version: 1,
  initial: () => [],
  validate: isArrayOf(isEntry),
});

export const allocationsStore: Store<Allocation[]> = defineStore<Allocation[]>('qy.debts.allocations', {
  version: 1,
  initial: () => [],
  validate: isArrayOf(isAllocation),
});

export const auditStore: Store<AuditRow[]> = defineStore<AuditRow[]>('qy.debts.audit', {
  version: 1,
  initial: () => [],
  validate: isArrayOf(isAuditRow),
});

export const countersStore: Store<Record<string, number>> = defineStore<Record<string, number>>(
  'qy.debts.counters',
  {
    version: 1,
    initial: () => ({ entry: 0 }),
    validate: (value: unknown): value is Record<string, number> =>
      isRecord(value) && Object.values(value).every((item) => typeof item === 'number' && item >= 0),
  },
);

/** The keys this feature owns, for a test that proves nothing else was touched. */
export const DEBTS_KEYS = [
  partiesStore.key,
  entriesStore.key,
  allocationsStore.key,
  auditStore.key,
  countersStore.key,
] as const;

export type { Store };
export { isStringArray };
