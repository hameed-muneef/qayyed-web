/** Feature-local formatting: a day the merchant reads, and a currency's short name. */

import { currencyOf } from '../../domain/currencies';

/** 2026-12-23 -> 23/12/2026. A day is a day: no time, no zone. */
export function formatDay(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return parts[2] + '/' + parts[1] + '/' + parts[0];
}

export function currencyLabel(code: string): string {
  return currencyOf(code)?.short ?? code;
}

export function currencyName(code: string): string {
  return currencyOf(code)?.nameAr ?? code;
}
