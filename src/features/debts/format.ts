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

export function currencyLabel(code: string): string {
  return currencyOf(code)?.short ?? code;
}

export function currencyName(code: string): string {
  return currencyOf(code)?.nameAr ?? code;
}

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

/** The header's one line about money: the currency is named once, not on every figure. */
export function allAmountsLabel(code: string): string {
  return 'جميع المبالغ بـ' + currencyName(code);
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

/** Which way a single balance points, in words. */
export type BalanceDirection = 'settled' | 'owedToYou' | 'owedByYou';

/**
 * Which way a balance points, from the figure alone.
 *
 * The side of the entry that created a line says what the account is; it does not say which way the money goes today. A
 * payment in another currency leaves a negative line on a receivable account, and that line is money the shop owes - so a
 * caption taken from the side prints the opposite of the figure beside it. Every surface that names a direction asks
 * this, so there is one answer instead of one per screen.
 */
export function balanceDirection(balance: number): BalanceDirection {
  if (balance === 0) return 'settled';
  return balance > 0 ? 'owedToYou' : 'owedByYou';
}
