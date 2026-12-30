/**
 * The debts write path: every change to a party, an entry, an allocation or the edit log goes through here.
 *
 * Shape of a write: read the stores, validate everything with the pure rules, build every new row, hash the
 * audit row, then commit all the stores in one synchronous run. A refusal happens before anything is written,
 * so there is no half-written party and no entry without its log row.
 *
 * The ledger is append-only: a mistake is cancelled by a reversal row, never edited or deleted.
 */

import { reversedEntryIds } from '../../domain/ledger';
import { compareAmounts, formatIn, subtractAmounts, type Minor } from '../../domain/money';
import { recordAuditEvent } from '../../lib/auditLog';
import { todayIso } from '../../lib/dates';
import { newId } from '../../lib/ids';
import type { Allocation, LedgerEntry, Party, Side } from '../../domain/types';
import { appendAudit, type AuditRow } from './audit';
import {
  accept,
  checkAllocations,
  nextReference,
  refuse,
  validateEntry,
  validateParty,
  validateReversal,
  type AllocationRequest,
  type EntryInput,
  type Outcome,
  type PartyInput,
} from './rules';
import { debtRemaining, liveAllocations, paymentRemaining } from './selectors';
import { allocationsStore, auditStore, countersStore, entriesStore, partiesStore } from './store';

/** No accounts in this app yet: the book itself is the actor of every row. */
export const ACTOR = 'local';

/**
 * The one guard every write shares: a book that could not be read is never written over.
 *
 * Reading returns the empty book, so a save on top of it would replace records we never managed to read with a
 * single new row. That is the difference between an app that is annoying and one that destroys a merchant's
 * records, so the refusal happens before any store is touched.
 */
function refuseIfUnreadable(): { ok: false; code: 'bookUnreadable' } | null {
  const states = [partiesStore.readState(), entriesStore.readState(), allocationsStore.readState()];
  return states.includes('unreadable') ? { ok: false, code: 'bookUnreadable' } : null;
}

async function prepareLog(
  action: string,
  entityType: string,
  entityId: string,
  before: unknown,
  after: unknown,
  reason: string | null,
): Promise<AuditRow> {
  return appendAudit(auditStore.get(), {
    at: Date.now(),
    actor: ACTOR,
    action,
    entityType,
    entityId,
    beforeJson: before === null ? null : JSON.stringify(before),
    afterJson: after === null ? null : JSON.stringify(after),
    reason,
  });
}

function commitLog(row: AuditRow): void {
  auditStore.set([...auditStore.get(), row]);
}

export async function addParty(input: PartyInput): Promise<Outcome<Party>> {
  const blocked = refuseIfUnreadable();
  if (blocked !== null) return blocked;
  const parties = partiesStore.get();
  const valid = validateParty(input, parties);
  if (!valid.ok) return valid;

  const party: Party = {
    id: newId(),
    name: valid.value.name,
    phone: valid.value.phone,
    isCustomer: valid.value.isCustomer,
    isSupplier: valid.value.isSupplier,
    archivedAt: null,
    createdAt: Date.now(),
  };
  const log = await prepareLog('party.added', 'party', party.id, null, party, null);
  partiesStore.set([...parties, party]);
  commitLog(log);
  return accept(party);
}

export async function updateParty(id: string, input: PartyInput): Promise<Outcome<Party>> {
  const blocked = refuseIfUnreadable();
  if (blocked !== null) return blocked;
  const parties = partiesStore.get();
  const existing = parties.find((party) => party.id === id);
  if (existing === undefined) return refuse('partyMissing');
  const valid = validateParty(input, parties, id);
  if (!valid.ok) return valid;

  const next: Party = {
    ...existing,
    name: valid.value.name,
    phone: valid.value.phone,
    isCustomer: valid.value.isCustomer,
    isSupplier: valid.value.isSupplier,
  };
  const log = await prepareLog('party.updated', 'party', id, existing, next, null);
  partiesStore.set(parties.map((party) => (party.id === id ? next : party)));
  commitLog(log);
  return accept(next);
}

/** Archive keeps the history and takes the party out of the pickers; restore puts it back. */
export async function setPartyArchived(id: string, archived: boolean): Promise<Outcome<Party>> {
  const blocked = refuseIfUnreadable();
  if (blocked !== null) return blocked;
  const parties = partiesStore.get();
  const existing = parties.find((party) => party.id === id);
  if (existing === undefined) return refuse('partyMissing');
  const next: Party = { ...existing, archivedAt: archived ? Date.now() : null };
  const log = await prepareLog(
    archived ? 'party.archived' : 'party.restored',
    'party',
    id,
    existing,
    next,
    null,
  );
  partiesStore.set(parties.map((party) => (party.id === id ? next : party)));
  commitLog(log);
  return accept(next);
}

export async function addEntry(input: EntryInput, today: string = todayIso()): Promise<Outcome<LedgerEntry>> {
  const blocked = refuseIfUnreadable();
  if (blocked !== null) return blocked;
  const parties = partiesStore.get();
  const entries = entriesStore.get();
  const valid = validateEntry(input, parties, today);
  if (!valid.ok) return valid;

  const counters = countersStore.get();
  const nextCounter = (counters['entry'] ?? 0) + 1;
  const entry: LedgerEntry = {
    id: newId(),
    reference: nextReference(nextCounter),
    type: valid.value.type,
    partyId: valid.value.partyId,
    side: valid.value.side,
    currency: valid.value.currency,
    amountMinor: valid.value.amountMinor,
    entryDate: valid.value.entryDate,
    dueDate: valid.value.dueDate,
    description: valid.value.description,
    createdAt: Date.now(),
    reversesEntryId: null,
    correctionOfId: null,
    actor: ACTOR,
    purpose: '',
  };
  const log = await prepareLog('entry.added', 'entry', entry.id, null, entry, null);
  entriesStore.set([...entries, entry]);
  countersStore.set({ ...counters, entry: nextCounter });
  commitLog(log);
  const partyName = parties.find((p) => p.id === entry.partyId)?.name ?? '';
  recordAuditEvent({
    area: 'debts',
    action: 'CREATE',
    entityId: entry.id,
    summary:
      (entry.type === 'PAYMENT' ? 'تسجيل سداد' : 'إضافة دين') +
      (partyName ? ' (' + partyName + ')' : '') +
      ': ' +
      formatIn(entry.currency, entry.amountMinor) +
      ' ' +
      entry.currency,
    after: JSON.stringify({
      reference: entry.reference,
      type: entry.type,
      side: entry.side,
      amountMinor: entry.amountMinor,
      currency: entry.currency,
    }),
  });
  return accept(entry);
}

/**
 * Place a payment on the debts it covers. Every row is checked against what is still live before anything is
 * written, so the same money is never spread twice.
 */
export async function allocatePayment(
  paymentEntryId: string,
  requested: readonly AllocationRequest[],
  origin: Allocation['origin'] = 'manual',
): Promise<Outcome<readonly Allocation[]>> {
  const blocked = refuseIfUnreadable();
  if (blocked !== null) return blocked;
  const entries = entriesStore.get();
  const allocations = allocationsStore.get();
  const payment = entries.find((entry) => entry.id === paymentEntryId);
  if (payment === undefined) return refuse('entryMissing');

  const live = liveAllocations(entries, allocations);
  const remainingOfPayment = paymentRemaining(entries, live, paymentEntryId);
  const checked = checkAllocations(
    payment,
    entries,
    requested,
    (debtId) => debtRemaining(entries, live, debtId),
    remainingOfPayment,
  );
  if (!checked.ok) return checked;

  const at = Date.now();
  const rows: Allocation[] = checked.value.map((row) => ({
    id: newId(),
    paymentEntryId,
    debtEntryId: row.debtEntryId,
    amountMinor: row.amountMinor,
    createdAt: at,
    voidedAt: null,
    origin,
  }));
  const log = await prepareLog('allocation.saved', 'payment', paymentEntryId, null, rows, null);
  allocationsStore.set([...allocations, ...rows]);
  commitLog(log);
  return accept(rows);
}

/** Take a placement back without touching the ledger: the allocation is voided, both amounts return. */
export async function voidAllocation(id: string): Promise<Outcome<Allocation>> {
  const blocked = refuseIfUnreadable();
  if (blocked !== null) return blocked;
  const allocations = allocationsStore.get();
  const existing = allocations.find((allocation) => allocation.id === id);
  if (existing === undefined) return refuse('allocationMissing');
  if (existing.voidedAt !== null) return accept(existing);
  const next: Allocation = { ...existing, voidedAt: Date.now() };
  const log = await prepareLog('allocation.voided', 'allocation', id, existing, next, null);
  allocationsStore.set(allocations.map((allocation) => (allocation.id === id ? next : allocation)));
  commitLog(log);
  return accept(next);
}

/**
 * Cancel an entry with a reversal row. The target stays in the book, its allocations are voided, and the
 * balance moves back. A reversal is refused once the row is already cancelled, and never cancels a reversal.
 */
export async function reverseEntry(entryId: string, reason: string): Promise<Outcome<LedgerEntry>> {
  const blocked = refuseIfUnreadable();
  if (blocked !== null) return blocked;
  const entries = entriesStore.get();
  const allocations = allocationsStore.get();
  const target = entries.find((entry) => entry.id === entryId);
  const valid = validateReversal(target, entries);
  if (!valid.ok) return valid;

  const counters = countersStore.get();
  const nextCounter = (counters['entry'] ?? 0) + 1;
  const at = Date.now();
  const reversal: LedgerEntry = {
    id: newId(),
    reference: nextReference(nextCounter),
    type: 'REVERSAL',
    partyId: valid.value.partyId,
    side: valid.value.side,
    currency: valid.value.currency,
    amountMinor: valid.value.amountMinor,
    entryDate: todayIso(),
    dueDate: null,
    description: reason.trim() === '' ? null : reason.trim(),
    createdAt: at,
    reversesEntryId: valid.value.id,
    correctionOfId: valid.value.id,
    actor: ACTOR,
    purpose: '',
  };
  const touched = allocations
    .filter((allocation) => allocation.voidedAt === null)
    .filter(
      (allocation) =>
        allocation.paymentEntryId === valid.value.id || allocation.debtEntryId === valid.value.id,
    )
    .map((allocation) => ({ ...allocation, voidedAt: at }));

  const log = await prepareLog(
    'entry.reversed',
    'entry',
    reversal.id,
    valid.value,
    reversal,
    reason.trim() === '' ? null : reason.trim(),
  );

  entriesStore.set([...entries, reversal]);
  countersStore.set({ ...counters, entry: nextCounter });
  if (touched.length > 0) {
    const touchedIds = new Set(touched.map((allocation) => allocation.id));
    allocationsStore.set(
      allocations.map((allocation) =>
        touchedIds.has(allocation.id) ? { ...allocation, voidedAt: at } : allocation,
      ),
    );
  }
  commitLog(log);
  recordAuditEvent({
    area: 'debts',
    action: 'CANCEL',
    entityId: valid.value.id,
    summary:
      'إلغاء قيد ' +
      valid.value.reference +
      ' (' +
      formatIn(valid.value.currency, valid.value.amountMinor) +
      ' ' +
      valid.value.currency +
      ')',
    before: JSON.stringify({
      reference: valid.value.reference,
      type: valid.value.type,
      amountMinor: valid.value.amountMinor,
      currency: valid.value.currency,
    }),
    after: JSON.stringify({
      reversalReference: reversal.reference,
      reason: reason.trim() || null,
    }),
  });
  return accept(reversal);
}

/** The oldest open debts of one account, for the automatic split a payment form offers. */
export function oldestOpenDebts(
  partyId: string,
  side: Side,
  currency: string,
): readonly { readonly entry: LedgerEntry; readonly remaining: Minor }[] {
  const entries = entriesStore.get();
  const allocations = allocationsStore.get();
  const rows: { entry: LedgerEntry; remaining: Minor }[] = [];
  const reversed = reversedEntryIds(entries);
  const live = liveAllocations(entries, allocations);
  for (const entry of entries) {
    if (entry.type !== 'DEBT' || reversed.has(entry.id)) continue;
    if (entry.partyId !== partyId || entry.side !== side || entry.currency !== currency) continue;
    const remaining = debtRemaining(entries, live, entry.id);
    if (compareAmounts(remaining, 0 as Minor) === 0) continue;
    rows.push({ entry, remaining });
  }
  return rows.sort((a, b) =>
    a.entry.entryDate === b.entry.entryDate
      ? a.entry.createdAt - b.entry.createdAt
      : a.entry.entryDate < b.entry.entryDate
        ? -1
        : 1,
  );
}

/** Split a payment over the oldest debts first, never past the payment or past a debt. */
export function autoSplit(
  payment: LedgerEntry,
  debts: readonly { readonly entry: LedgerEntry; readonly remaining: Minor }[],
): readonly AllocationRequest[] {
  let left = payment.amountMinor;
  const rows: AllocationRequest[] = [];
  for (const debt of debts) {
    if (compareAmounts(left, 0 as Minor) <= 0) break;
    const take = compareAmounts(debt.remaining, left) <= 0 ? debt.remaining : left;
    rows.push({ debtEntryId: debt.entry.id, amountMinor: take });
    left = subtractAmounts(left, take);
  }
  return rows;
}
