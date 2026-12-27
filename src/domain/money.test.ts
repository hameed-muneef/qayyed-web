import { describe, expect, it } from 'vitest';
import {
  addAmounts,
  amountText,
  amountTextPlain,
  compareAmounts,
  formatAmount,
  formatIn,
  hasFraction,
  minor,
  negateAmount,
  parseAmount,
  parseAmountIn,
  subtractAmounts,
  sumAmounts,
} from './money';
import { exponentOf, isKnown } from './currencies';

describe('parseAmount', () => {
  it('reads whole and fractional amounts at the currency exponent', () => {
    expect(parseAmount('12.5', 2)).toBe(1250);
    expect(parseAmount('12.345', 3)).toBe(12345);
    expect(parseAmount('500', 0)).toBe(500);
    expect(parseAmount('12', 3)).toBe(12000);
    expect(parseAmount(' 7 ', 2)).toBe(700);
  });

  it('refuses more decimals than the currency has instead of rounding', () => {
    expect(parseAmount('12.345', 2)).toBeNull();
    expect(parseAmount('12.5', 0)).toBeNull();
  });

  it('refuses signs, grouping, an empty field and junk', () => {
    expect(parseAmount('-5', 2)).toBeNull();
    expect(parseAmount('+5', 2)).toBeNull();
    expect(parseAmount('1,250', 2)).toBeNull();
    expect(parseAmount('', 2)).toBeNull();

    expect(parseAmount('12.', 2)).toBeNull();
    expect(parseAmount('.5', 2)).toBeNull();
  });

  it('reads the Arabic digits a merchant types as the same figure', () => {
    // It used to refuse them, which made a figure typed on an Arabic keyboard unreadable to the domain. The digits a
    // person actually types are the figure, and the Arabic separators go with them: ٫ is the decimal point, ٬ only groups.
    expect(parseAmount('١٢', 2)).toBe(1200);
    expect(parseAmount('۱۲', 2)).toBe(1200);
    expect(parseAmount('١٢٫٥', 2)).toBe(1250);
    expect(parseAmount('١٬٢٥٠', 2)).toBe(125000);
    expect(parseAmount('1٢3', 2)).toBe(12300);
  });

  it('refuses a value outside the safe integer range', () => {
    expect(parseAmount('999999999999999', 4)).toBeNull();
  });
});

describe('amountText', () => {
  it('groups thousands and shows a fraction only when it is real', () => {
    expect(amountText(1234575, 2)).toBe('12,345.75');
    expect(amountText(1200000, 2)).toBe('12,000');
    expect(amountText(5, 2)).toBe('0.05');
    expect(amountText(1250, 2)).toBe('12.50');
    expect(amountText(12345, 3)).toBe('12.345');
    expect(amountText(12000, 3)).toBe('12');
    expect(amountText(12345, 0)).toBe('12,345');
  });

  it('keeps the sign on a value below one unit', () => {
    expect(amountText(-5, 2)).toBe('-0.05');
    expect(amountText(-1234575, 2)).toBe('-12,345.75');
  });

  it('has a machine shape without separators for CSV and sheet cells', () => {
    expect(amountTextPlain(minor(1234575), 2)).toBe('12345.75');
    expect(amountTextPlain(minor(-5), 2)).toBe('-0.05');
  });
});

describe('currency-aware helpers', () => {
  it('uses the currency table rather than assuming two decimals', () => {
    expect(exponentOf('KWD')).toBe(3);
    expect(exponentOf('JPY')).toBe(0);
    expect(exponentOf('EGP')).toBe(2);
    expect(exponentOf('ZZZ')).toBe(2);
    expect(isKnown('KWD')).toBe(true);
    expect(isKnown('ZZZ')).toBe(false);
    expect(parseAmountIn('KWD', '12.345')).toBe(12345);
    expect(parseAmountIn('KWD', '12.3456')).toBeNull();
    expect(formatIn('KWD', minor(12345))).toBe('12.345');
    expect(formatIn('JPY', minor(12345))).toBe('12,345');
  });
});

describe('arithmetic', () => {
  it('adds, subtracts and negates without floating point', () => {
    expect(addAmounts(minor(10), minor(20))).toBe(30);
    expect(subtractAmounts(minor(10), minor(30))).toBe(-20);
    expect(negateAmount(minor(0))).toBe(0);
    expect(sumAmounts([minor(1), minor(2), minor(3)])).toBe(6);
    expect(compareAmounts(minor(1), minor(2))).toBe(-1);
    expect(compareAmounts(minor(2), minor(2))).toBe(0);
  });

  it('throws rather than returning a wrong number past the safe range', () => {
    expect(() => addAmounts(minor(Number.MAX_SAFE_INTEGER), minor(1))).toThrow(RangeError);
  });

  it('reports a real fraction only', () => {
    expect(hasFraction(1200, 2)).toBe(false);
    expect(hasFraction(1250, 2)).toBe(true);
    expect(hasFraction(12000, 3)).toBe(false);
    expect(formatAmount(minor(0), 2)).toBe('0');
  });
});
