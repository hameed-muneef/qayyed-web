import { describe, expect, it } from 'vitest';
import { currencyName, currencyShort, dayText } from './format';
import { ageText } from './strings';

describe('dayText', () => {
  it('writes a day the way the merchant reads it', () => {
    expect(dayText('2026-12-23')).toBe('23/12/2026');
  });

  it('hands back something it cannot read rather than a broken date', () => {
    expect(dayText('not-a-day')).toBe('not-a-day');
  });
});

describe('currency labels', () => {
  it('names a currency in Arabic, and keeps a code the app does not know', () => {
    expect(currencyName('EGP')).toBe('جنيه مصري');
    expect(currencyShort('EGP')).toBe('ج.م');
    expect(currencyName('XYZ')).toBe('XYZ');
  });
});

describe('ageText', () => {
  it('counts a small number with its own word', () => {
    expect(ageText(0)).toBe('اليوم');
    expect(ageText(1)).toBe('منذ يوم');
    expect(ageText(2)).toBe('منذ يومين');
    expect(ageText(5)).toBe('منذ 5 أيام');
    expect(ageText(40)).toBe('منذ 40 يومًا');
  });
});
