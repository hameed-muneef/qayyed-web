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
import { exchangeAdjustmentFor, type CurrencyExchange } from './exchange';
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
import type { InternalTransfer } from './extras';
import { defineStore } from '../../lib/storage';

export type ClosingStatus = 'BALANCED' | 'SHORTAGE' | 'SURPLUS';

/**
 * How a row was paid, as far as the drawer is concerned: cash moves it, a transfer or a card does not.
 *
 * A typed row carries its own method and is read through `reflectedMethodOf`. The ledger's rows carry none, so they
 * block their day rather than being counted on an assumption.
 */
export type PaymentMethod = 'cash' | 'non-cash';

/**
 * The payment method a row states, or null when the book does not record one.
 *
 * A row the merchant typed into the cashbook states its method (store.ts, `CashRow.method`), which arrives here as
 * the item's transaction type; a row written before that field existed reads as cash, because that is what it
 * counted as. A mirrored payment is the ledger's row, and the ledger does not record how it was paid: LedgerEntry
 * has no payment method and no cash flag (README, gaps). So this returns null for every mirrored row, and the day it
 * sits on cannot be closed.
 */
export function reflectedMethodOf(item: CashItem): PaymentMethod | null {
  if (item.source !== 'MANUAL') return null;
  if (item.transactionType === null) return 'cash';
  return item.transactionType === 'cash' ? 'cash' : 'non-cash';
}

/** Every row as the drawer sees it: the method the row states, and cash for the rest. */
export const METHOD_OF_ROW: (item: CashItem) => PaymentMethod = (item) =>
  reflectedMethodOf(item) === 'non-cash' ? 'non-cash' : 'cash';

/** A mirrored payment that stops its day being closed: the book cannot say whether its money entered the drawer. */
export interface BlockingEntry {
  readonly id: string;
  readonly partyName: string | null;
  readonly reference: string | null;
  readonly amountMinor: Minor;
  readonly currency: string;
}

/**
 * The entries that block closing this day in this currency: every reflected payment of the day whose payment
 * method is not recorded.
 *
 * A reversed payment is not one of them: it is out of the day's figures, so it cannot make them wrong. Nothing else
 * blocks a day: a day of rows the merchant typed closes normally.
 */
export function blockingEntries(
  items: readonly CashItem[],
  day: string,
  currency: string,
): readonly BlockingEntry[] {
  return items
    .filter(
      (item) =>
        !item.cancelled &&
        item.dateIso === day &&
        item.currency === currency &&
        reflectedMethodOf(item) === null,
    )
    .map((item) => ({
      id: item.id,
      partyName: item.partyName,
      reference: item.reference,
      amountMinor: item.amountMinor,
      currency: item.currency,
    }));
}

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
  /**
   * True when every row the figures counted was a cash row, which is all a closing is allowed to store: a day with
   * a payment whose method is unknown is never closed at all, so nothing assumed is written.
   */
  readonly methodsKnown: boolean;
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
  /** Money moved into the drawer from the bank that day, and out of it to the bank. */
  readonly transfersInMinor: Minor;
  readonly transfersOutMinor: Minor;
}

export type CloseRefusal =
  | 'method'
  | 'currency'
  | 'date'
  | 'future'
  | 'counted'
  | 'reason'
  | 'exists'
  | 'missing'
  | 'unreadable'
  /** The ledger could not be read, so the day's reflected payments are missing from the figures. */
  | 'ledger';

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
  methodOf: (item: CashItem) => PaymentMethod = METHOD_OF_ROW,
  transfers: readonly InternalTransfer[] = [],
  exchanges: readonly CurrencyExchange[] = [],
): DayFigures {
  let opening: Minor = 0 as Minor;
  let income: Minor = 0 as Minor;
  let expense: Minor = 0 as Minor;
  let collections: Minor = 0 as Minor;
  let supplierPayments: Minor = 0 as Minor;
  let nonCash: Minor = 0 as Minor;
  let nonCashRows = 0;
  let rows = 0;
  // Money moved between the drawer and the bank moves the drawer, so a correct count must not read as a shortage.
  let transfersIn: Minor = 0 as Minor;
  let transfersOut: Minor = 0 as Minor;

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

  for (const transfer of transfers) {
    if (transfer.cancelled || transfer.currency !== currency) continue;
    if (transfer.dateIso > day) continue;
    const intoDrawer = transfer.to === 'drawer';
    const outOfDrawer = transfer.from === 'drawer';
    if (!intoDrawer && !outOfDrawer) continue;
    if (transfer.dateIso < day) {
      opening = addAmounts(opening, intoDrawer ? transfer.amountMinor : negateAmount(transfer.amountMinor));
      continue;
    }
    if (intoDrawer) transfersIn = addAmounts(transfersIn, transfer.amountMinor);
    else transfersOut = addAmounts(transfersOut, transfer.amountMinor);
  }

  // An exchange moves money in or out of the drawer just as a transfer does: a merchant who changes 4,000 at the till
  // and counts what is actually there must not be told he is short. The same adjustment the cashbook and the home
  // screen apply is applied here, split by day so the opening carries the days before and today carries its own.
  let exchangesIn: Minor = 0 as Minor;
  let exchangesOut: Minor = 0 as Minor;
  for (const exchange of exchanges) {
    if (exchange.cancelled || exchange.dateIso > day) continue;
    const delta = exchangeAdjustmentFor([exchange], currency).drawerDelta;
    if (compareAmounts(delta, 0 as Minor) === 0) continue;
    if (exchange.dateIso < day) {
      opening = addAmounts(opening, delta);
      continue;
    }
    if (compareAmounts(delta, 0 as Minor) > 0) exchangesIn = addAmounts(exchangesIn, delta);
    else exchangesOut = addAmounts(exchangesOut, negateAmount(delta));
  }

  const expected = addAmounts(
    addAmounts(addAmounts(addAmounts(addAmounts(opening, income), collections), transfersIn), exchangesIn),
    negateAmount(addAmounts(addAmounts(addAmounts(expense, supplierPayments), transfersOut), exchangesOut)),
  );

  return {
    transfersInMinor: transfersIn,
    transfersOutMinor: transfersOut,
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
export function fingerprintOf(
  items: readonly CashItem[],
  day: string,
  currency: string,
  transfers: readonly InternalTransfer[] = [],
  exchanges: readonly CurrencyExchange[] = [],
): string {
  const parts = items
    .filter((item) => !item.cancelled && item.currency === currency && item.dateIso === day)
    .map((item) => [item.id, item.kind, item.source, String(item.amountMinor)].join(':'));
  for (const transfer of transfers) {
    if (transfer.cancelled || transfer.currency !== currency || transfer.dateIso !== day) continue;
    parts.push(['tr', transfer.id, transfer.from, transfer.to, String(transfer.amountMinor)].join(':'));
  }
  for (const exchange of exchanges) {
    if (exchange.cancelled || exchange.dateIso !== day) continue;
    if (exchange.fromCurrency !== currency && exchange.toCurrency !== currency) continue;
    parts.push(
      [
        'ex',
        exchange.id,
        exchange.fromCurrency,
        exchange.fromChannel,
        String(exchange.fromAmountMinor),
        exchange.toCurrency,
        exchange.toChannel,
        String(exchange.toAmountMinor),
      ].join(':'),
    );
  }
  parts.sort();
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
export function isStale(
  closing: DailyClosing,
  items: readonly CashItem[],
  transfers: readonly InternalTransfer[] = [],
  exchanges: readonly CurrencyExchange[] = [],
): boolean {
  const last = closing.revisions[closing.revisions.length - 1];
  if (last === undefined) return true;
  return last.fingerprint !== fingerprintOf(items, closing.dateIso, closing.currency, transfers, exchanges);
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
    typeof value['methodsKnown'] === 'boolean' &&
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
  version: 2,
  initial: () => [],
  /**
   * A closing written before the payment-method question was raised cannot say whether its figures rested on an
   * assumption, so it is read as having rested on one: `methodsKnown: false`. Refusing the payload instead would
   * throw away a merchant's closings over a field that did not exist when they were written.
   */
  migrate: (raw: unknown, fromVersion: number): DailyClosing[] => {
    if (fromVersion !== 1 || !Array.isArray(raw)) {
      throw new TypeError('closings: cannot migrate ' + String(fromVersion));
    }
    return raw.map((closing: unknown) => {
      if (!isRecord(closing) || !Array.isArray(closing['revisions'])) {
        throw new TypeError('closings: a v1 payload is not shaped like a closing');
      }
      const revisions = closing['revisions'].map((revision: unknown) =>
        isRecord(revision) ? { ...revision, methodsKnown: false } : revision,
      );
      return { ...closing, revisions };
    }) as unknown as DailyClosing[];
  },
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
  /**
   * The day's internal transfers. A transfer moves money between the drawer and the bank, so the closing that is
   * stored has to see it: the preview and the saved revision are the same figure or neither is worth keeping.
   */
  readonly transfers?: readonly InternalTransfer[];
  /**
   * The day's currency exchanges. Money changed at the drawer leaves it in one currency and arrives in another, so a
   * closing that ignores the exchange tells a merchant who counted correctly that he is short.
   */
  readonly exchanges?: readonly CurrencyExchange[];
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
    methodsKnown: true,
    fingerprint: fingerprintOf(
      input.items,
      input.day.trim(),
      input.currency,
      input.transfers,
      input.exchanges,
    ),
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

  // A day with a reflected payment whose method is not recorded cannot be closed: the expected figure would rest on
  // an assumption and the book would keep it as the day's truth.
  if (blockingEntries(input.items, day, input.currency).length > 0) return { ok: false, reason: 'method' };

  const figures = figuresFor(
    input.items,
    day,
    input.currency,
    input.methodOf,
    input.transfers,
    input.exchanges,
  );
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
  if (blockingEntries(input.items, day, input.currency).length > 0) return { ok: false, reason: 'method' };

  const figures = figuresFor(
    input.items,
    day,
    input.currency,
    input.methodOf,
    input.transfers,
    input.exchanges,
  );
  const revision = revisionOf(figures, counted, input, revisionNumber, reason);
  closingsStore.set(withRevision(closingsStore.get(), day, input.currency, revision));
  return {
    ok: true,
    value: { dateIso: day, currency: input.currency, revisions: [...existing.revisions, revision] },
  };
}
