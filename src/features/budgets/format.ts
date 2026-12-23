/** Feature-local formatting for the budgets screen. */

import { currencyOf } from '../../domain/currencies';

export function formatDay(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return parts[2] + '/' + parts[1] + '/' + parts[0];
}

/** The currency's whole name: «ريال يمني», never the abbreviation, in every screen and every file. */
export function currencyLabel(code: string): string {
  return currencyOf(code)?.nameAr ?? code;
}
