/**
 * The names the ledger's own rows carry in the cashbook, and the rule that keeps a merchant off them.
 *
 * The Kotlin app mirrors a payment into the cashbook under a fixed category, so the cashbook's totals for a
 * collection can never be confused with a category the merchant invented. Those names are per book mode and per
 * side:
 *
 *   receivable (a customer pays me)  ->  income   «تحصيل عملاء»  (business) / «تحصيل ديون»  (personal)
 *   payable    (I pay a supplier)    ->  expense  «سداد موردين»  (business) / «سداد ديون»   (personal)
 *
 * All four stay reserved for typed rows, in both modes: a merchant who typed the personal pair into a business
 * book would still be writing a name the app owns, and the two books can be switched in settings.
 *
 * What a mirrored row is *labelled* today is none of them. The book's mode is not readable through
 * settings/public.ts yet (`bookMode(): Mode | null` is planned, not pinned), so a row that carried a mode's name
 * would be guessing which book it is in. It carries the neutral bucket below instead: true in either mode, and
 * obvious in a filter or a grouping.
 *
 * Pure: no storage, no React. `ledgerRows.ts` reads the ledger and labels its rows; `selectors.ts` refuses a
 * typed row that tries to take a reserved name.
 */

import type { CashKind, CashSource, Mode, Side } from '../../domain/types';

/** The reserved category for a payment of this side, in this book mode. */
export const RESERVED_CATEGORIES: Readonly<Record<Mode, Readonly<Record<Side, string>>>> = {
  business: { RECEIVABLE: 'تحصيل عملاء', PAYABLE: 'سداد موردين' },
  personal: { RECEIVABLE: 'تحصيل ديون', PAYABLE: 'سداد ديون' },
};

/**
 * What a mirrored payment is called in the cashbook.
 *
 * It used to be one neutral bucket, «غير مصنّف من الديون», which said nothing and read like a failure. These two names say
 * what the row is in either book mode: a collection of a debt owed to the shop, or a settlement of a debt it owes. They are
 * not in RESERVED_NAMES, so the merchant may still type them - they describe, they do not claim ownership.
 */
export const LEDGER_CATEGORIES: Readonly<Record<Side, string>> = {
  RECEIVABLE: 'تحصيل دين',
  PAYABLE: 'سداد دين',
};

/** Kept for older books and for the migration path: the placeholder these rows used to carry. */
export const NEUTRAL_LEDGER_CATEGORY = 'غير مصنّف من الديون';

/** Every reserved name, in both modes. A typed row may not use any of them. */
export const RESERVED_NAMES: readonly string[] = [
  RESERVED_CATEGORIES.business.RECEIVABLE,
  RESERVED_CATEGORIES.business.PAYABLE,
  RESERVED_CATEGORIES.personal.RECEIVABLE,
  RESERVED_CATEGORIES.personal.PAYABLE,
];

/**
 * A category as it is compared: trimmed, with runs of whitespace collapsed. The book stores the text the
 * merchant typed, but a name is matched on its words, so « تحصيل  عملاء » is the same name as «تحصيل عملاء».
 * Arabic letter forms and diacritics are left alone: two names that differ in a letter are two names.
 */
export function normalizeCategory(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** True when the text is one of the names the app owns, so a typed row may not store it. */
export function isReservedCategory(text: string): boolean {
  const normalized = normalizeCategory(text);
  return RESERVED_NAMES.some((name) => normalizeCategory(name) === normalized);
}

/**
 * True when the category is one of the names a debt-moving row carries. Every such name is written by the app, never by
 * the merchant, so this cannot swallow a category he invented: a typed row may not store any of them (`RESERVED_NAMES`),
 * and the placeholder and the two ledger names below are equally the app's.
 */
export function isDebtCashName(text: string): boolean {
  const name = normalizeCategory(text);
  if (name === normalizeCategory(NEUTRAL_LEDGER_CATEGORY)) return true;
  if (name === normalizeCategory(LEDGER_CATEGORIES.RECEIVABLE)) return true;
  if (name === normalizeCategory(LEDGER_CATEGORIES.PAYABLE)) return true;
  return RESERVED_NAMES.some((reserved) => normalizeCategory(reserved) === name);
}

/**
 * THE RULE: this row is a debt moving, not trade.
 *
 * A collection of a debt owed to the shop, or a settlement of one it owes, is cash, but it is not income and it is not an
 * expense: the sale or the purchase was already recorded when the debt was created. Budgets, reports, the cashbook and
 * the ask all ask this one function, so no two of them can disagree about what counts as income.
 */
export function isDebtCashRow(row: { readonly source?: CashSource; readonly category: string }): boolean {
  return row.source === 'AUTO_CUSTOMER' || row.source === 'AUTO_SUPPLIER' || isDebtCashName(row.category);
}

/** A receivable payment is money in, a payable one is money out. */
export function ledgerKindOf(side: Side): CashKind {
  return side === 'RECEIVABLE' ? 'INCOME' : 'EXPENSE';
}

/** Which side of the ledger the row came from, as the cashbook's source says it. */
export function ledgerSourceOf(side: Side): CashSource {
  return side === 'RECEIVABLE' ? 'AUTO_CUSTOMER' : 'AUTO_SUPPLIER';
}
