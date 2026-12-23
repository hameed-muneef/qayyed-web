/**
 * Closing a day: what the book says should be in the drawer, what the merchant counted, and the difference.
 *
 * A closing is append-only, like the ledger. It is never edited and never deleted: a correction is a new revision
 * with a reason, and every earlier revision stays readable, so a merchant can see that a number changed and why.
 *
 * What the closing counts is the day's cash in one currency:
 *
 *   opening   the live rows dated before the day, net (income minus expense)
 *   income    the typed income rows of the day
 *   expense   the typed expense rows of the day
 *   collections  the ledger's receivable payments of the day (source AUTO_CUSTOMER)
 *   supplier payments  the ledger's payable payments of the day (source AUTO_SUPPLIER)
 *
 *   expected = opening + income + collections - expense - supplier payments
 *
 * Every payment counts, which is the same rule the feed mirrors: there is no cash-only flag, and a reversed
 * payment is out of the day's figures because it is out of every total.
 *
 * Each revision carries a fingerprint of the day's live rows. When a correction later changes the day (a row is
 * cancelled and another recorded), the fingerprint no longer matches, and the screen says so instead of showing a
 * difference that was computed against a day that no longer exists.
 */

import { isKnown } from '../../domain/currencies';
import {
  addAmounts,
  compareAmounts,
  negateAmount,
  parseAmountIn,
  subtractAmounts,
  type Minor,
} from '../../domain/money';
import { isFuture, isIsoDate } from '../../lib/dates';
import type { CashItem } from '../../domain/types';
import { defineStore } from '../../lib/storage';

export type ClosingStatus = 'BALANCED' | 'SHORTAGE' | 'SURPLUS';

/**
 * How a row was paid, as far as the drawer is concerned: cash moves it, a transfer or a card does not.
 *
 * The ledger entry and the typed cash row both carry no payment method today (see the README's gaps), so this is an
 * input the closing takes rather than a field it reads. Until it arrives, every row counts as cash, which is the
 * only reading that never invents a method, and the screen says so.
 */
export type PaymentMethod = 'cash' | 'non-cash';

/** Every row is cash: the default until a payment method exists on the rows. */
export const ALL_CASH: (item: CashItem) => PaymentMethod = () => 'cash';

/** One closing of one day: what was expected, what was counted, and what the merchant said about it. */
export interface ClosingRevision {
  /** 1 for the first closing of the day, then 2, 3 ... for each correction. */
  readonly revision: number;
  readonly closedAt: number;
  readonly openingMinor: Minor;
  readonly incomeMinor: Minor;
  readonly expenseMinor: Minor;
  readonly customerCollectionsMinor: Minor;
  readonly supplierPaymentsMinor: Minor;
  readonly expectedMinor: Minor;
  readonly countedMinor: Minor;
  readonly differenceMinor: Minor;
  readonly status: ClosingStatus;
  readonly note: string | null;
  /** Why the closing was revised. Null on the first closing, required on every later one. */
  readonly correctionReason: string | null;
  /** A fingerprint of the day's live rows at the moment of closing. */
  readonly fingerprint: string;
}

/** One day in one currency, with every revision it has had. */
export interface DailyClosing {
  readonly dateIso: string;
  readonly currency: string;
  readonly revisions: readonly ClosingRevision[];
}

/** The day's figures as the book states them now, whether or not the day was closed. */
export interface DayFigures {
  readonly openingMinor: Minor;
  readonly incomeMinor: Minor;
  readonly expenseMinor: Minor;
  readonly customerCollectionsMinor: Minor;
  readonly supplierPaymentsMinor: Minor;
  readonly expectedMinor: Minor;
  /** How many live rows of that day the figures came from. */
  readonly rows: number;
  /** The day's non-cash rows, net. They are in the feed and out of the drawer, so they are reported, not hidden. */
  readonly nonCashMinor: Minor;
  readonly nonCashRows: number;
}

export type CloseRefusal =
  'currency' | 'date' | 'future' | 'counted' | 'reason' | 'exists' | 'missing' | 'unreadable';

export type CloseOutcome =
  { readonly ok: true; readonly value: DailyClosing } | { readonly ok: false; readonly reason: CloseRefusal };

function signed(item: CashItem): Minor {
  return item.kind === 'INCOME' ? item.amountMinor : negateAmount(item.amountMinor);
}

/**
 * The day's figures in one currency.
 *
 * Rows dated after the day are ignored: they cannot be in the drawer on a day that has not happened yet, and a
 * closing is about one day's cash, not about the book as a whole.
 */
export function figuresFor(
  items: readonly CashItem[],
  day: string,
  currency: string,
  methodOf: (item: CashItem) => PaymentMethod = ALL_CASH,
): DayFigures {
  let opening: Minor = 0 as Minor;
  let income: Minor = 0 as Minor;
  let expense: Minor = 0 as Minor;
  let collections: Minor = 0 as Minor;
  let supplierPayments: Minor = 0 as Minor;
  let nonCash: Minor = 0 as Minor;
  let nonCashRows = 0;
  let rows = 0;

  for (const item of items) {
    if (item.cancelled) continue;
    if (item.currency !== currency) continue;
    if (item.dateIso > day) continue;
    // A transfer or a card payment is in the book but not in the drawer: it never moves the expected figure.
    const nonCashRow = methodOf(item) === 'non-cash';
    if (item.dateIso < day) {
      if (!nonCashRow) opening = addAmounts(opening, signed(item));
      continue;
    }
    if (nonCashRow) {
      nonCash = addAmounts(nonCash, signed(item));
      nonCashRows += 1;
      continue;
    }
    rows += 1;
    if (item.source === 'AUTO_CUSTOMER') collections = addAmounts(collections, item.amountMinor);
    else if (item.source === 'AUTO_SUPPLIER')
      supplierPayments = addAmounts(supplierPayments, item.amountMinor);
    else if (item.kind === 'INCOME') income = addAmounts(income, item.amountMinor);
    else expense = addAmounts(expense, item.amountMinor);
  }

  const expected = addAmounts(
    addAmounts(addAmounts(opening, income), collections),
    negateAmount(addAmounts(expense, supplierPayments)),
  );

  return {
    openingMinor: opening,
    incomeMinor: income,
    expenseMinor: expense,
    customerCollectionsMinor: collections,
    supplierPaymentsMinor: supplierPayments,
    expectedMinor: expected,
    rows,
    nonCashMinor: nonCash,
    nonCashRows,
  };
}

/**
 * A short fingerprint of the day's live rows: their ids, direction, source and amounts, sorted so the order rows
 * arrived in does not change it. Two days with the same money in the same rows have the same fingerprint, and a
 * cancellation or a new row changes it. FNV-1a, because it is four lines and this is not a security boundary.
 */
export function fingerprintOf(items: readonly CashItem[], day: string, currency: string): string {
  const parts = items
    .filter((item) => !item.cancelled && item.currency === currency && item.dateIso === day)
    .map((item) => [item.id, item.kind, item.source, String(item.amountMinor)].join(':'))
    .sort();
  const text = parts.join('|');
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** Balanced at zero, a shortage when less was counted than expected, a surplus when more. */
export function statusOf(difference: Minor): ClosingStatus {
  const zero = 0 as Minor;
  if (compareAmounts(difference, zero) === 0) return 'BALANCED';
  return compareAmounts(difference, zero) < 0 ? 'SHORTAGE' : 'SURPLUS';
}

/** The last revision of a day, which is the one the screen shows and the one a correction follows. */
export function latestClosing(
  closings: readonly DailyClosing[],
  day: string,
  currency: string,
): DailyClosing | undefined {
  return closings.find((closing) => closing.dateIso === day && closing.currency === currency);
}

/** True when the day's rows changed after the last revision was written. */
export function isStale(closing: DailyClosing, items: readonly CashItem[]): boolean {
  const last = closing.revisions[closing.revisions.length - 1];
  if (last === undefined) return true;
  return last.fingerprint !== fingerprintOf(items, closing.dateIso, closing.currency);
}

/* ---------- the store ---------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isMinor(value: unknown): value is Minor {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

function isRevision(value: unknown): value is ClosingRevision {
  if (!isRecord(value)) return false;
  return (
    typeof value['revision'] === 'number' &&
    Number.isInteger(value['revision']) &&
    value['revision'] >= 1 &&
    typeof value['closedAt'] === 'number' &&
    Number.isFinite(value['closedAt']) &&
    isMinor(value['openingMinor']) &&
    isMinor(value['incomeMinor']) &&
    isMinor(value['expenseMinor']) &&
    isMinor(value['customerCollectionsMinor']) &&
    isMinor(value['supplierPaymentsMinor']) &&
    isMinor(value['expectedMinor']) &&
    isMinor(value['countedMinor']) &&
    isMinor(value['differenceMinor']) &&
    (value['status'] === 'BALANCED' || value['status'] === 'SHORTAGE' || value['status'] === 'SURPLUS') &&
    (value['note'] === null || typeof value['note'] === 'string') &&
    (value['correctionReason'] === null || typeof value['correctionReason'] === 'string') &&
    typeof value['fingerprint'] === 'string'
  );
}

function isClosing(value: unknown): value is DailyClosing {
  if (!isRecord(value)) return false;
  if (typeof value['dateIso'] !== 'string' || !isIsoDate(value['dateIso'])) return false;
  if (typeof value['currency'] !== 'string' || !isKnown(value['currency'])) return false;
  const revisions = value['revisions'];
  if (!Array.isArray(revisions) || revisions.length === 0) return false;
  if (!revisions.every(isRevision)) return false;
  // Revisions are numbered from one, in order: a payload that says otherwise was not written here.
  return revisions.every((revision: ClosingRevision, index: number) => revision.revision === index + 1);
}

export function isClosingList(value: unknown): value is DailyClosing[] {
  return Array.isArray(value) && value.every(isClosing);
}

/** qy.cashbook.closings — this feature's own key, like the entries. Nobody else reads it. */
export const closingsStore = defineStore<DailyClosing[]>('qy.cashbook.closings', {
  version: 1,
  initial: () => [],
  validate: isClosingList,
});

/* ---------- writing one ---------- */

export interface CloseInput {
  readonly day: string;
  readonly currency: string;
  readonly countedText: string;
  readonly note: string;
  readonly items: readonly CashItem[];
  readonly today: string;
  readonly now?: number;
  /** How each row was paid. Omitted means every row is cash (see PaymentMethod). */
  readonly methodOf?: (item: CashItem) => PaymentMethod;
}

export interface ReviseInput extends CloseInput {
  readonly reason: string;
}

function readCounted(currency: string, countedText: string): Minor | null {
  return parseAmountIn(currency, countedText.trim());
}

/** The checks both a closing and a correction make, in the order the merchant would hit them. */
function checkDay(input: CloseInput): CloseRefusal | null {
  if (!isKnown(input.currency)) return 'currency';
  if (!isIsoDate(input.day.trim())) return 'date';
  if (isFuture(input.day.trim(), input.today)) return 'future';
  if (readCounted(input.currency, input.countedText) === null) return 'counted';
  return null;
}

function revisionOf(
  figures: DayFigures,
  counted: Minor,
  input: CloseInput,
  revision: number,
  correctionReason: string | null,
): ClosingRevision {
  const difference = subtractAmounts(counted, figures.expectedMinor);
  const note = input.note.trim();
  return {
    revision,
    closedAt: input.now ?? Date.now(),
    openingMinor: figures.openingMinor,
    incomeMinor: figures.incomeMinor,
    expenseMinor: figures.expenseMinor,
    customerCollectionsMinor: figures.customerCollectionsMinor,
    supplierPaymentsMinor: figures.supplierPaymentsMinor,
    expectedMinor: figures.expectedMinor,
    countedMinor: counted,
    differenceMinor: difference,
    status: statusOf(difference),
    note: note.length === 0 ? null : note,
    correctionReason,
    fingerprint: fingerprintOf(input.items, input.day.trim(), input.currency),
  };
}

function withRevision(
  closings: readonly DailyClosing[],
  day: string,
  currency: string,
  revision: ClosingRevision,
): DailyClosing[] {
  const existing = latestClosing(closings, day, currency);
  if (existing === undefined) return [...closings, { dateIso: day, currency, revisions: [revision] }];
  return closings.map((closing) =>
    closing.dateIso === day && closing.currency === currency
      ? { ...closing, revisions: [...closing.revisions, revision] }
      : closing,
  );
}

/** The first closing of a day. A day already closed is corrected through reviseClosing(), not closed again. */
export function recordClosing(input: CloseInput): CloseOutcome {
  const refusal = checkDay(input);
  if (refusal !== null) return { ok: false, reason: refusal };

  const day = input.day.trim();
  const existing = latestClosing(closingsStore.get(), day, input.currency);
  if (existing !== undefined) return { ok: false, reason: 'exists' };

  const counted = readCounted(input.currency, input.countedText);
  if (counted === null) return { ok: false, reason: 'counted' };

  const figures = figuresFor(input.items, day, input.currency, input.methodOf);
  const revision = revisionOf(figures, counted, input, 1, null);
  const next = withRevision(closingsStore.get(), day, input.currency, revision);
  closingsStore.set(next);
  return { ok: true, value: { dateIso: day, currency: input.currency, revisions: [revision] } };
}

/**
 * A correction: a new revision of a day that is already closed, with the reason it changed.
 *
 * The reason is required. Without it the next reader cannot tell a corrected count from a mistake, and the whole
 * point of keeping every revision is that the merchant can explain a number that moved.
 */
export function reviseClosing(input: ReviseInput): CloseOutcome {
  const refusal = checkDay(input);
  if (refusal !== null) return { ok: false, reason: refusal };

  const day = input.day.trim();
  const existing = latestClosing(closingsStore.get(), day, input.currency);
  if (existing === undefined) return { ok: false, reason: 'missing' };

  const reason = input.reason.trim();
  if (reason.length === 0) return { ok: false, reason: 'reason' };

  const counted = readCounted(input.currency, input.countedText);
  if (counted === null) return { ok: false, reason: 'counted' };

  const last = existing.revisions[existing.revisions.length - 1];
  const revisionNumber = (last?.revision ?? 0) + 1;
  const figures = figuresFor(input.items, day, input.currency, input.methodOf);
  const revision = revisionOf(figures, counted, input, revisionNumber, reason);
  closingsStore.set(withRevision(closingsStore.get(), day, input.currency, revision));
  return {
    ok: true,
    value: { dateIso: day, currency: input.currency, revisions: [...existing.revisions, revision] },
  };
}
