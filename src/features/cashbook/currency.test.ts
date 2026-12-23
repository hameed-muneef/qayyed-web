import { describe, expect, it } from 'vitest';
import { CURRENCIES } from '../../domain/currencies';
import { knownCodes, resolveOpeningCurrency } from './currency';

const known = knownCodes();

describe('the currency a new row starts in', () => {
  it('takes the book currency from settings when settings has one', () => {
    expect(resolveOpeningCurrency('EGP', 'KWD', known)).toBe('EGP');
  });

  it('falls to the last currency this device used when settings has none', () => {
    expect(resolveOpeningCurrency(null, 'KWD', known)).toBe('KWD');
  });

  it('falls to the first currency in the list when neither is there', () => {
    expect(resolveOpeningCurrency(null, '', known)).toBe(CURRENCIES[0]?.code);
  });

  it('never settles on SAR because the code said so', () => {
    // SAR is a real currency a merchant may choose; it must not be the default the app invents.
    expect(resolveOpeningCurrency(null, '', known)).not.toBe('SAR');
  });

  it('skips a code the app cannot hold instead of showing it in the form', () => {
    expect(resolveOpeningCurrency('XXX', 'KWD', known)).toBe('KWD');
    expect(resolveOpeningCurrency('XXX', '', known)).toBe(CURRENCIES[0]?.code);
    expect(resolveOpeningCurrency(null, 'YYY', known)).toBe(CURRENCIES[0]?.code);
  });

  it('accepts every currency the app lists, so the list and the form cannot drift apart', () => {
    for (const currency of CURRENCIES) {
      expect(resolveOpeningCurrency(currency.code, '', known)).toBe(currency.code);
    }
  });
});
