/** Feature-local formatting: the day a merchant reads, and a currency's own name. */

import { currencyOf } from '../../domain/currencies';
import { isIsoDate } from '../../lib/dates';

/** 2026-12-23 -> 23/12/2026. A day is a day: no time, no zone. */
export function dayText(iso: string): string {
  if (!isIsoDate(iso)) return iso;
  const [year, month, day] = iso.split('-');
  if (year === undefined || month === undefined || day === undefined) return iso;
  return day + '/' + month + '/' + year;
}

export function currencyName(code: string): string {
  return currencyOf(code)?.nameAr ?? code;
}

export function currencyShort(code: string): string {
  return currencyOf(code)?.short ?? code;
}
