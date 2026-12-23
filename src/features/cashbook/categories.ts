import type { CashKind } from '../../domain/types';

/**
 * The cashbook's categories, per book (CashbookStore.kt:76-107 on main).
 *
 * A book starts with the lists below, and the personal book's lists are its own: a household does not sell
 * goods for cash or pay for merchandise. The opening balance is reserved: it is always offered on the income
 * side even when a saved list has dropped it, it cannot be renamed or removed, and it stands once per currency.
 */

export const OPENING_BALANCE = 'رصيد افتتاحي';

const BUSINESS_INCOME = ['مبيعات نقدية', 'إيرادات خدمات', 'رأس مال / إيداع', OPENING_BALANCE, 'مدخول آخر'];
const BUSINESS_EXPENSE = [
  'إيجار',
  'كهرباء وماء',
  'رواتب',
  'نقل ومواصلات',
  'بضاعة نقدية',
  'صيانة',
  'سحب شخصي',
  'مصروف آخر',
];
const PERSONAL_INCOME = ['راتب', 'مدخول آخر', OPENING_BALANCE];
const PERSONAL_EXPENSE = ['طعام', 'إيجار', 'مواصلات', 'فواتير', 'صحة', 'تعليم', 'مصروف آخر'];

/** The list a book starts with, before anyone edits it. */
export function defaultCategories(personal: boolean, kind: CashKind): readonly string[] {
  if (kind === 'INCOME') return personal ? PERSONAL_INCOME : BUSINESS_INCOME;
  return personal ? PERSONAL_EXPENSE : BUSINESS_EXPENSE;
}

/**
 * What the category field offers: the saved list when the book has one, the defaults when it is empty, and the
 * opening balance on the income side whatever the saved list says.
 */
export function categoriesFor(
  saved: readonly string[],
  personal: boolean,
  kind: CashKind,
): readonly string[] {
  const base = saved.length > 0 ? saved : defaultCategories(personal, kind);
  if (kind === 'INCOME' && !base.includes(OPENING_BALANCE)) return [...base, OPENING_BALANCE];
  return base;
}

/** The opening balance stands once per currency: a second one in the same currency is refused. */
export function openingBalanceTaken(
  rows: readonly {
    readonly kind: CashKind;
    readonly currency: string;
    readonly category: string;
    readonly cancelled: boolean;
  }[],
  currency: string,
): boolean {
  return rows.some(
    (row) =>
      !row.cancelled &&
      row.kind === 'INCOME' &&
      row.currency === currency &&
      row.category === OPENING_BALANCE,
  );
}
