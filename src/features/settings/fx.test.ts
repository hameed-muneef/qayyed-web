import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { FxRate } from '../../domain/types';
import { divideByPowerOfTen, multiplyDigits, timesPowerOfTen } from './fixed';
import { convertToBase, oneUnitInBase, parseRate, RATE_MAX, rateText } from './fx';

describe('exact decimal arithmetic', () => {
  it('multiplies digit strings without a float', () => {
    expect(multiplyDigits('999', '999')).toBe('998001');
    expect(multiplyDigits('0', '123')).toBe('0');
    expect(multiplyDigits('123456789', '1000000')).toBe('123456789000000');
  });

  it('divides by a power of ten, rounding half away from zero', () => {
    expect(divideByPowerOfTen('125', 1)).toBe('13');
    expect(divideByPowerOfTen('124', 1)).toBe('12');
    expect(divideByPowerOfTen('5', 2)).toBe('0');
    expect(divideByPowerOfTen('50', 2)).toBe('1');
    expect(divideByPowerOfTen('999', 0)).toBe('999');
  });

  it('appends zeros instead of multiplying', () => {
    expect(timesPowerOfTen('12', 3)).toBe('12000');
    expect(timesPowerOfTen('0', 5)).toBe('0');
  });
});

describe('parseRate', () => {
  it('reads a rate with up to six decimals', () => {
    expect(parseRate('48.5')).toEqual({ ok: true, value: 48_500_000 });
    expect(parseRate('1')).toEqual({ ok: true, value: 1_000_000 });
    expect(parseRate(' 0.123456 ')).toEqual({ ok: true, value: 123_456 });
  });

  it('refuses a zero, a grouping separator, a sign and a rate above the cap', () => {
    expect(parseRate('0')).toEqual({ ok: false, reason: 'rate-zero' });
    expect(parseRate('0.000000')).toEqual({ ok: false, reason: 'rate-zero' });
    expect(parseRate('1,000')).toEqual({ ok: false, reason: 'rate-shape' });
    expect(parseRate('-5')).toEqual({ ok: false, reason: 'rate-shape' });
    expect(parseRate('99999999')).toEqual({ ok: false, reason: 'rate-too-large' });
    expect(RATE_MAX).toBe(10_000_000 * 1_000_000);
  });
});

describe('rateText', () => {
  it('prints a rate the way it was typed', () => {
    expect(rateText(48_500_000)).toBe('48.5');
    expect(rateText(1_000_000)).toBe('1');
    expect(rateText(1_234_000_000)).toBe('1,234');
    expect(rateText(89_500_000_000)).toBe('89,500');
    expect(rateText(123_456)).toBe('0.123456');
  });
});

const rates: readonly FxRate[] = [
  { code: 'USD', scaledRate: 48_500_000, rateDate: '2026-12-20' },
  { code: 'KWD', scaledRate: 157_800_000, rateDate: '2026-12-20' },
];

describe('convertToBase', () => {
  it('returns the amount untouched when it is already in the book currency', () => {
    const result = convertToBase(minor(12_345), 'EGP', 'EGP', rates);
    expect(result.ok && result.value).toBe(12_345);
  });

  it('converts with one rounding, half away from zero', () => {
    // 0.01 USD at 48.5 EGP is 0.485 EGP: 49 piastres, not 48.
    const up = convertToBase(minor(1), 'USD', 'EGP', rates);
    expect(up.ok && up.value).toBe(49);
    const down = convertToBase(minor(-1), 'USD', 'EGP', rates);
    expect(down.ok && down.value).toBe(-49);
    // 100 USD is 4,850.00 EGP exactly.
    const hundred = convertToBase(minor(10_000), 'USD', 'EGP', rates);
    expect(hundred.ok && hundred.value).toBe(485_000);
  });

  it('scales between currencies with different exponents', () => {
    // 1 KWD (three decimals) at 157.8 EGP is 157.80 EGP (two decimals).
    const one = convertToBase(minor(1000), 'KWD', 'EGP', rates);
    expect(one.ok && one.value).toBe(15_780);
  });

  it('refuses a missing rate instead of guessing one', () => {
    expect(convertToBase(minor(100), 'SAR', 'EGP', rates)).toEqual({ ok: false, reason: 'rate-missing' });
  });

  it('refuses an amount too large to keep exact', () => {
    const huge = convertToBase(minor(Number.MAX_SAFE_INTEGER), 'KWD', 'EGP', [
      { code: 'KWD', scaledRate: 10_000_000 * 1_000_000, rateDate: '2026-12-20' },
    ]);
    expect(huge).toEqual({ ok: false, reason: 'amount-too-large' });
  });

  it('answers what one unit is worth in the book currency', () => {
    expect(oneUnitInBase('USD', 'EGP', rates)).toBe(4_850);
    expect(oneUnitInBase('EGP', 'EGP', rates)).toBe(100);
    expect(oneUnitInBase('SAR', 'EGP', rates)).toBeNull();
  });
});
