/** Feature-local formatting for the budgets screen. */

import { currencyOf } from '../../domain/currencies';

export function formatDay(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return parts[2] + '/' + parts[1] + '/' + parts[0];
}

export function currencyLabel(code: string): string {
  return currencyOf(code)?.short ?? code;
}

/** The currency's whole name: «ريال يمني», never the abbreviation, on the report and in every file. */
export function currencyName(code: string): string {
  return currencyOf(code)?.nameAr ?? code;
}

/** The header's one line about money: the currency is named once, not on every figure. */
export function allAmountsLabel(code: string): string {
  return 'جميع المبالغ بـ' + currencyName(code);
}
