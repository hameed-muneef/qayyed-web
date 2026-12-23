/** Feature-local formatting: a day the merchant reads, and a currency's short name. */

import { CURRENCIES, currencyOf, exponentOf } from '../../domain/currencies';
import type { Minor } from '../../domain/money';
import type { LedgerEntry } from '../../domain/types';

/** 2026-12-23 -> 23/12/2026. A day is a day: no time, no zone. */
export function formatDay(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return parts[2] + '/' + parts[1] + '/' + parts[0];
}

/** The currency's whole name: «ريال يمني», never the abbreviation, in every screen and every file. */
export function currencyLabel(code: string): string {
  return currencyOf(code)?.nameAr ?? code;
}

/** A statement's own reference: the year it was issued and a stable six digits taken from the party. */
/**
 * One statement's own number: the party, the period it covers and the day it was issued. Printing the same
 * statement again gives the same number; the same party over another period is another statement, and another
 * number. Nothing here is a running counter, so a sheet can be printed on two devices and still match.
 */
export function statementReference(partyId: string, period: string, issued: string): string {
  const seed = partyId + '|' + period + '|' + issued;
  let hash = 0;
  for (const character of seed) hash = (hash * 31 + character.charCodeAt(0)) % 1000000;
  const year = issued.slice(0, 4);
  return 'S-' + year + '-' + String(hash).padStart(6, '0');
}

export function currencyName(code: string): string {
  return currencyOf(code)?.nameAr ?? code;
}

/** The currency a party's next entry starts in: the last one used, else the first the app knows. */
export function defaultCurrencyFor(entries: readonly LedgerEntry[], partyId: string): string {
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry !== undefined && entry.partyId === partyId) return entry.currency;
  }
  return CURRENCIES[0]?.code ?? 'YER';
}

/** Format an amount for an input: plain digits, no grouping, exactly the currency's places. */
export function amountForInput(amount: Minor, currency: string): string {
  const exponent = exponentOf(currency);
  const scale = 10 ** exponent;
  const whole = Math.trunc(amount / scale);
  const fraction = amount % scale;
  return exponent === 0 ? String(whole) : whole + '.' + String(fraction).padStart(exponent, '0');
}

/** The header's one line about money: the currency is named once, not on every figure. */
export function allAmountsLabel(code: string): string {
  return code === 'YER' ? 'جميع المبالغ بالريال اليمني' : 'جميع المبالغ بـ' + currencyLabel(code);
}
