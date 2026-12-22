/**
 * Turning an amount in one currency into the book's display currency, exactly.
 *
 * A rate is stored as an integer scaled by RATE_SCALE, so "1 USD = 48.50 EGP" is 48_500_000. The conversion
 * is amount × rate ÷ RATE_SCALE × (scale of the target ÷ scale of the source), and the only division that
 * rounds happens once, at the end: two roundings would drift by a minor unit per step.
 *
 * The book never adds two currencies together, so this is display only: a merchant sees what his dinar is
 * worth in his display currency, and every total stays inside one currency.
 */

import { exponentOf } from '../../domain/currencies';
import { minor, scaleOf, type Minor } from '../../domain/money';
import type { FxRate } from '../../domain/types';
import { refuse, accept, type Decision } from './decision';
import { divideByPowerOfTen, multiplyDigits, timesPowerOfTen, toSafeNumber } from './fixed';

/** Rates are integers: 1 unit of the currency = scaledRate / RATE_SCALE of the display currency. */
export const RATE_SCALE = 1_000_000;

/** The largest rate a book accepts: 10,000,000 display units for one unit. */
export const RATE_MAX = 10_000_000 * RATE_SCALE;

/** The most decimals a rate can be typed with. */
export const RATE_DECIMALS = 6;

/** "48.5" -> 48_500_000. Refuses a sign, a grouping separator, a zero, or a rate above RATE_MAX. */
export function parseRate(text: string): Decision<number> {
  const trimmed = text.trim();
  const pattern = new RegExp('^(\\d{1,8})(?:\\.(\\d{1,' + String(RATE_DECIMALS) + '}))?$');
  const match = pattern.exec(trimmed);
  if (!match) return refuse('rate-shape');
  const wholeText = match[1];
  if (wholeText === undefined) return refuse('rate-shape');
  const fracText = (match[2] ?? '').padEnd(RATE_DECIMALS, '0');
  const scaled = Number(wholeText) * RATE_SCALE + Number(fracText);
  if (!Number.isSafeInteger(scaled)) return refuse('rate-too-large');
  if (scaled === 0) return refuse('rate-zero');
  if (scaled > RATE_MAX) return refuse('rate-too-large');
  return accept(scaled);
}

/** 48_500_000 -> "48.5". Grouped thousands, trailing zeros dropped, never a fraction that is not there. */
export function rateText(scaled: number): string {
  if (!Number.isInteger(scaled) || scaled < 0) throw new RangeError('rate must be a whole number');
  const whole = Math.floor(scaled / RATE_SCALE);
  const frac = scaled - whole * RATE_SCALE;
  const grouped = groupThousands(whole);
  if (frac === 0) return grouped;
  const fracText = String(frac).padStart(RATE_DECIMALS, '0').replace(/0+$/, '');
  return grouped + '.' + fracText;
}

function groupThousands(value: number): string {
  const digits = String(value);
  let out = '';
  for (let end = digits.length; end > 0; end -= 3) {
    const part = digits.slice(Math.max(0, end - 3), end);
    out = out === '' ? part : part + ',' + out;
  }
  return out;
}

export function rateFor(rates: readonly FxRate[], code: string): FxRate | undefined {
  return rates.find((rate) => rate.code === code);
}

/**
 * `amount` in `from`, expressed in `base`.
 *
 * Refuses rather than guessing: a missing rate, an amount too large for exact arithmetic, or a result
 * outside the exact integer range is a refusal the screen shows, never a rounded number.
 */
export function convertToBase(
  amount: Minor,
  from: string,
  base: string,
  rates: readonly FxRate[],
): Decision<Minor> {
  if (from === base) return accept(amount);
  const rate = rateFor(rates, from);
  if (rate === undefined || !Number.isInteger(rate.scaledRate) || rate.scaledRate <= 0) {
    return refuse('rate-missing');
  }
  const negative = amount < 0;
  const magnitude = Math.abs(amount);
  if (!Number.isSafeInteger(magnitude)) return refuse('amount-too-large');

  // amount × scaledRate × 10^expBase ÷ 10^(RATE_DECIMALS + expFrom), one rounding at the end.
  const expBase = exponentOf(base);
  const expFrom = exponentOf(from);
  let digits = multiplyDigits(String(magnitude), String(rate.scaledRate));
  digits = timesPowerOfTen(digits, expBase);
  digits = divideByPowerOfTen(digits, RATE_DECIMALS + expFrom);
  const value = toSafeNumber(digits);
  if (value === null) return refuse('amount-too-large');
  if (value > Number.MAX_SAFE_INTEGER) return refuse('amount-too-large');
  return accept(minor(negative ? -value : value));
}

/** How much of the display currency one unit of `code` is worth, as an amount in `base`. */
export function oneUnitInBase(code: string, base: string, rates: readonly FxRate[]): Minor | null {
  const unit = minor(scaleOf(exponentOf(code)));
  const converted = convertToBase(unit, code, base, rates);
  return converted.ok ? converted.value : null;
}
