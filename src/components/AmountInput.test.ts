import { describe, expect, it } from 'vitest';
import {
  caretAfterFormatting,
  deleteAdjacentDigitForComma,
  formatAmountInputDisplay,
  normalizeAmountDigits,
  stripAmountFormatting,
} from './amountFormat';

describe('AmountInput formatting helpers', () => {
  it('groups integer digits every 3 digits for display only while keeping decimals intact', () => {
    expect(formatAmountInputDisplay('')).toBe('');
    expect(formatAmountInputDisplay('5')).toBe('5');
    expect(formatAmountInputDisplay('500')).toBe('500');
    expect(formatAmountInputDisplay('1000')).toBe('1,000');
    expect(formatAmountInputDisplay('15000')).toBe('15,000');
    expect(formatAmountInputDisplay('1234567')).toBe('1,234,567');
    expect(formatAmountInputDisplay('12345.')).toBe('12,345.');
    expect(formatAmountInputDisplay('12345.5')).toBe('12,345.5');
    expect(formatAmountInputDisplay('12345.50')).toBe('12,345.50');
    expect(formatAmountInputDisplay('0.25')).toBe('0.25');
  });

  it('strips commas and spaces so stored/raw values never contain grouping separators', () => {
    expect(stripAmountFormatting('1,250,000')).toBe('1250000');
    expect(stripAmountFormatting('12,345.50')).toBe('12345.50');
    expect(stripAmountFormatting('1 500')).toBe('1500');
    expect(stripAmountFormatting('12٬500')).toBe('12500');
  });

  it('normalizes Arabic-Indic and Persian digits and Arabic decimal mark', () => {
    expect(normalizeAmountDigits('١٢٣٤٥')).toBe('12345');
    expect(normalizeAmountDigits('۱۲۳۴۵٫۵۰')).toBe('12345.50');
    expect(formatAmountInputDisplay('١٥٠٠٠٠')).toBe('150,000');
    expect(stripAmountFormatting('١٥٠٬٠٠٠')).toBe('150000');
  });

  it('leaves non-numeric strings untouched so domain validation can refuse them cleanly', () => {
    expect(formatAmountInputDisplay('abc')).toBe('abc');
    expect(formatAmountInputDisplay('-500')).toBe('-500');
    expect(formatAmountInputDisplay('.5')).toBe('.5');
  });

  it('preserves caret position accurately when grouping commas are added or removed', () => {
    // Typing '4' at the end of '123' -> '1,234': caret at 4 -> moves to 5
    expect(caretAfterFormatting('1234', 4, '1,234')).toBe(5);
    // Inserting '9' after '1' in '1,234' -> edited '19,234' with caret 2 -> '19,234' caret 2
    expect(caretAfterFormatting('19,234', 2, '19,234')).toBe(2);
    // Inserting '9' after '12' in '12,345' -> edited '129,345' with caret 3 -> '129,345' caret 3
    expect(caretAfterFormatting('129,345', 3, '129,345')).toBe(3);
    // Inserting '9' in '123,456' after '1' -> edited '1923,456' (caret 2) -> '1,923,456' (caret 3, right after '9')
    expect(caretAfterFormatting('1923,456', 2, '1,923,456')).toBe(3);
  });

  it('skips over visual comma on Backspace and Delete to delete the adjacent digit', () => {
    // '1,234' with caret right after ',' (index 2): Backspace deletes '1' -> '234'
    const back = deleteAdjacentDigitForComma('1,234', 2, 'backward');
    expect(back).toEqual({ nextRaw: '234', nextCaret: 0 });

    // '12,345' with caret right after ',' (index 3): Backspace deletes '2' -> '1,345', caret after '1' (index 1)
    const back2 = deleteAdjacentDigitForComma('12,345', 3, 'backward');
    expect(back2).toEqual({ nextRaw: '1345', nextCaret: 1 });

    // '12,345' with caret right before ',' (index 2): Delete removes '3' -> '1,245', caret after '2' (index 3)
    const fwd = deleteAdjacentDigitForComma('12,345', 2, 'forward');
    expect(fwd).toEqual({ nextRaw: '1245', nextCaret: 3 });

    // Not adjacent to a comma -> returns null
    expect(deleteAdjacentDigitForComma('12,345', 1, 'backward')).toBeNull();
  });
});
