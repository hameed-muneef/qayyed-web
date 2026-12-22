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
