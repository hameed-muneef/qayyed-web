/**
 * The shared entity types of the book.
 *
 * These mirror the tables of the Kotlin app (core/database/.../Entities.kt, data/CashbookStore.kt,
 * core/domain/.../Budgets.kt) with the same field names and the same meaning, so a book exported from the
 * Android app and one written here describe the same rows.
 *
 * This file is a shared contract: feature modules read and write these types, they do not redefine them.
 * Behaviour (validation, write paths, coverage rules) belongs to the feature that owns the area.
 */

import type { Minor } from './money';

/** Which book is open. The Kotlin app keeps a business book and a personal book apart, down to the file names. */
export type Mode = 'business' | 'personal';

/** Customer side (he owes me) or supplier side (I owe him). A party can be both. */
export type Side = 'RECEIVABLE' | 'PAYABLE';

/** A debt recorded, a payment made, or the reversal that cancels one of the two. Nothing is edited or deleted. */
export type EntryType = 'DEBT' | 'PAYMENT' | 'REVERSAL';

/** "" is an ordinary row; wallet_deposit is money the merchant put into a customer's prepaid wallet. */
export type EntryPurpose = '' | 'wallet_deposit';

export interface Business {
  readonly name: string;
  readonly country: string;
  readonly createdAt: number;
  /** What new entries start in. Empty means the country currency. */
  readonly defaultCurrency: string;
  /** The currency every amount is also shown in. Empty means the country currency. */
  readonly fxBase: string;
  /** The commercial registry, printed on a statement only when the merchant has filled it in. */
  readonly registry?: string;
}

export interface CurrencyRow {
  readonly code: string;
  readonly minorExponent: number;
  readonly displayDecimals: number;
  readonly enabled: boolean;
}

export interface FxRate {
  readonly code: string;
  /** 1 unit of `code` = scaledRate / 1e6 of the book's display currency, on rateDate. */
  readonly scaledRate: number;
  readonly rateDate: string;
}

export interface Party {
  readonly id: string;
  readonly name: string;
  readonly phone: string | null;
  readonly isCustomer: boolean;
  readonly isSupplier: boolean;
  /** Archived parties keep their history and leave the pickers. */
  readonly archivedAt: number | null;
  readonly createdAt: number;
}

export interface LedgerEntry {
  readonly id: string;
  /** The reference the merchant sees, e.g. D-000016. Unique. */
  readonly reference: string;
  readonly type: EntryType;
  readonly partyId: string;
  readonly side: Side;
  readonly currency: string;
  readonly amountMinor: Minor;
  readonly entryDate: string;
  readonly dueDate: string | null;
  readonly description: string | null;
  readonly createdAt: number;
  readonly reversesEntryId: string | null;
  readonly correctionOfId: string | null;
  readonly actor: string;
  readonly purpose: EntryPurpose;
}

/** A payment placed on a debt, by hand or by the wallet. The same money is never spread twice. */
export interface Allocation {
  readonly id: string;
  readonly paymentEntryId: string;
  readonly debtEntryId: string;
  readonly amountMinor: Minor;
  readonly createdAt: number;
  readonly voidedAt: number | null;
  readonly origin: 'manual' | 'wallet' | 'auto';
}

export type CashKind = 'INCOME' | 'EXPENSE';

/** MANUAL is typed in the cashbook; the AUTO_ ones are the ledger's own payments mirrored into it. */
export type CashSource = 'MANUAL' | 'AUTO_CUSTOMER' | 'AUTO_SUPPLIER';

/** A row the merchant typed into the cashbook. */
export interface CashEntry {
  readonly id: string;
  readonly kind: CashKind;
  readonly category: string;
  readonly currency: string;
  readonly amountMinor: Minor;
  readonly dateIso: string;
  readonly note: string | null;
  readonly cancelled: boolean;
  readonly cancelledAt: number | null;
}

/** A row the cashbook feed shows: a typed row, or a ledger payment seen through the cashbook. */
export interface CashItem {
  readonly id: string;
  readonly kind: CashKind;
  readonly source: CashSource;
  readonly category: string;
  readonly currency: string;
  readonly amountMinor: Minor;
  readonly dateIso: string;
  readonly note: string | null;
  readonly partyName: string | null;
  readonly linkedEntryId: string | null;
  readonly cancelled: boolean;
  readonly reference: string | null;
  readonly transactionType: string | null;
}

/** An inclusive span of ISO dates. A month is the common one; a term or a season is the same object. */
export interface BudgetPeriod {
  readonly start: string;
  readonly end: string;
}

/** One budget line: a spending category, what was budgeted for it, and who is responsible. */
export interface BudgetLine {
  readonly category: string;
  readonly budgetedMinor: Minor;
  readonly responsible: string;
  readonly partyId: string | null;
}

/** A budget is per currency and its lines are all in it. Nothing here converts. */
export interface Budget {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly period: BudgetPeriod;
  readonly lines: readonly BudgetLine[];
}

/** NOT_STARTED/ON_PACE/AHEAD/OVER read the money against the clock; ENDED says the period is over. */
export type BudgetState = 'NOT_STARTED' | 'ON_PACE' | 'AHEAD' | 'OVER' | 'ENDED';
