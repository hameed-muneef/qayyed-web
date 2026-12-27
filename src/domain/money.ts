/**
 * Amounts in integer minor units of their own currency.
 *
 * Ported from core/domain/.../Money.kt. No floating point anywhere: an amount is an integer count of the
 * currency's smallest unit, and the same integer means different things in different currencies. Every
 * conversion to or from text is told which exponent it is working with; nothing here assumes two decimals.
 *
 * Rules kept from the Kotlin app:
 * - more decimals than the currency has is a refusal (null), never a silent rounding;
 * - no sign and no grouping on input;
 * - up to 15 whole digits;
 * - output groups thousands and shows a fraction only when it is real.
 */

import { MAX_EXPONENT, exponentOf } from './currencies';

declare const minorBrand: unique symbol;

/** An integer count of a currency's minor unit. Construct it with minor() or parseAmount(). */
export type Minor = number & { readonly [minorBrand]: 'Minor' };

export const ZERO = 0 as Minor;

function checkSafe(value: number): Minor {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError('amount is outside the safe integer range: ' + String(value));
  }
  // -0 is 0: a negated zero must not reach storage or a comparison as a different value.
  return (value === 0 ? 0 : value) as Minor;
}

/** Wrap a value you already know is a whole number of minor units. */
export function minor(value: number): Minor {
  return checkSafe(value);
}

/** 10^exponent, with the exponent clamped to what the app can carry. */
export function scaleOf(exponent: number): number {
  const e = clampExponent(exponent);
  return 10 ** e;
}

function clampExponent(exponent: number): number {
  if (!Number.isInteger(exponent)) throw new RangeError('exponent must be an integer');
  return Math.min(Math.max(exponent, 0), MAX_EXPONENT);
}

/**
 * "12.5" -> 1250 at exponent 2, "12.345" -> 12345 at exponent 3, "500" -> 500 at exponent 0.
 * More decimals than the currency has, a sign, a grouping separator, or an empty string -> null.
 */
/**
 * A figure as a merchant may write it, in the digits his phone and his keyboard actually produce.
 *
 * Arabic-Indic (٠-٩) and Persian (۰-۹) digits become ASCII, the Arabic decimal separator ٫ becomes '.', and the Arabic
 * thousands separator ٬ is removed, because it only ever groups digits. Every parser below reads through this, so a
 * figure typed in Arabic digits is the same figure as one typed in Latin digits - and the mixed forms («1٢3») too.
 */
export function normalizeNumericText(text: string): string {
  let out = '';
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    if (code >= 0x0660 && code <= 0x0669) out += String(code - 0x0660);
    else if (code >= 0x06f0 && code <= 0x06f9) out += String(code - 0x06f0);
    else if (code === 0x066b) out += '.';
    else if (code === 0x066c) continue;
    else out += character;
  }
  return out;
}

export function parseAmount(text: string, exponent: number): Minor | null {
  const e = clampExponent(exponent);
  const trimmed = normalizeNumericText(text).trim();
  const pattern = e === 0 ? /^(\d{1,15})$/ : new RegExp('^(\\d{1,15})(?:\\.(\\d{1,' + e + '}))?$');
  const match = pattern.exec(trimmed);
  if (!match) return null;
  const wholeText = match[1];
  if (wholeText === undefined) return null;
  const whole = Number(wholeText);
  const fracText = match[2] ?? '';
  const frac = e === 0 ? 0 : Number(fracText.padEnd(e, '0'));
  const value = whole * scaleOf(e) + frac;
  if (!Number.isSafeInteger(value)) return null;
  return value as Minor;
}

/** The amount rule, written once: grouped thousands, and a fraction only when it is real. */
export function amountText(amount: number, exponent: number, grouped = true): string {
  const e = clampExponent(exponent);
  const scale = scaleOf(e);
  if (!Number.isInteger(amount)) throw new RangeError('amount must be an integer: ' + String(amount));
  const negative = amount < 0;
  const whole = negative ? -(amount / scale) : amount / scale;
  const frac = negative ? -(amount % scale) : amount % scale;
  const body = grouped ? groupThousands(Math.trunc(whole)) : String(Math.trunc(whole));
  const sign = negative ? '-' : '';
  return sign + body + (frac === 0 ? '' : '.' + String(frac).padStart(e, '0'));
}

function groupThousands(value: number): string {
  const digits = String(value);
  let out = '';
  for (let end = digits.length; end > 0; end -= 3) {
    const start = Math.max(0, end - 3);
    const part = digits.slice(start, end);
    out = out === '' ? part : part + ',' + out;
  }
  return out;
}

export function formatAmount(amount: Minor, exponent: number): string {
  return amountText(amount, exponent, true);
}

/** The machine shape for CSV cells and sheet values: no thousands separators. */
export function amountTextPlain(amount: Minor, exponent: number): string {
  return amountText(amount, exponent, false);
}

export function hasFraction(amount: number, exponent: number): boolean {
  return amount % scaleOf(exponent) !== 0;
}

export function addAmounts(a: Minor, b: Minor): Minor {
  return checkSafe(a + b);
}

export function subtractAmounts(a: Minor, b: Minor): Minor {
  return checkSafe(a - b);
}

export function negateAmount(a: Minor): Minor {
  return checkSafe(-a);
}

export function absAmount(a: Minor): Minor {
  return checkSafe(Math.abs(a));
}

export function sumAmounts(amounts: readonly Minor[]): Minor {
  let total = 0;
  for (const amount of amounts) total = checkSafe(total + amount);
  return total as Minor;
}

export function compareAmounts(a: Minor, b: Minor): number {
  return a === b ? 0 : a < b ? -1 : 1;
}

/* Currency-aware helpers: the ones screens should call, so no caller has to remember an exponent. */

export function parseAmountIn(currency: string, text: string): Minor | null {
  return parseAmount(text, exponentOf(currency));
}

export function formatIn(currency: string, amount: Minor): string {
  return formatAmount(amount, exponentOf(currency));
}

/**
 * The figure as a screen prints it: the magnitude, with no sign in front of it.
 *
 * The owner asked for no plus or minus on any amount the app shows. A direction that matters is carried by the
 * colour the screen already gives it (a cashbook row is coloured by its kind, a balance by its side), so the
 * number itself stays a plain figure with the same separators and the same decimals as before. The signed form
 * is still what formatIn() returns, because an export is a document for an accountant and keeps its sign.
 */
/**
 * A document's figure when it can legitimately be negative: the magnitude, and the word «عجز» beside it.
 *
 * No sign comes back into the app or into a document the owner reads, but a printed summary that showed a
 * negative net as a plain figure would be lying by omission, so the direction is carried by a word.
 */
export function formatMarkedIn(currency: string, amount: Minor): string {
  const magnitude = formatDisplayIn(currency, amount);
  return amount < 0 ? magnitude + ' عجز' : magnitude;
}

export function formatDisplayIn(currency: string, amount: Minor): string {
  const magnitude = (amount < 0 ? -amount : amount) as Minor;
  return formatAmount(magnitude, exponentOf(currency));
}
