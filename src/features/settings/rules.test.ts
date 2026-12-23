import { describe, expect, it } from 'vitest';
import type { Business } from '../../domain/types';
import {
  baseCurrencyOf,
  buildProfile,
  checkFontScale,
  checkMode,
  checkName,
  checkRate,
  checkReminderTime,
  currencyChoices,
  displayCurrencyOf,
  effectiveCurrencies,
  setCurrencyOn,
  setDisplayDecimals,
  upsertRate,
} from './rules';
import { rateText } from './fx';

const profile: Business = {
  name: 'بقالة النور',
  country: 'EG',
  createdAt: 1,
  defaultCurrency: 'EGP',
  fxBase: '',
};

describe('checkName', () => {
  it('collapses spaces and trims', () => {
    const result = checkName('  بقالة   النور  ');
    expect(result.ok && result.value).toBe('بقالة النور');
  });

  it('refuses a blank name, a long name and a control character', () => {
    expect(checkName('   ')).toEqual({ ok: false, reason: 'name-empty' });
    expect(checkName('ا'.repeat(61))).toEqual({ ok: false, reason: 'name-too-long' });
    expect(checkName('نور\u0007')).toEqual({ ok: false, reason: 'name-control' });
  });
});

describe('buildProfile', () => {
  it('keeps the creation time of an existing book', () => {
    const result = buildProfile(
      profile,
      { name: 'متجر', country: 'SA', defaultCurrency: 'SAR', fxBase: '' },
      999,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.createdAt).toBe(1);
      expect(result.value.defaultCurrency).toBe('SAR');
    }
  });

  it('stamps a new book and upper-cases the codes', () => {
    const empty: Business = { name: '', country: '', createdAt: 0, defaultCurrency: '', fxBase: '' };
    const result = buildProfile(
      empty,
      { name: 'متجر', country: 'EG', defaultCurrency: 'egp', fxBase: 'usd' },
      42,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.createdAt).toBe(42);
      expect(result.value.defaultCurrency).toBe('EGP');
      expect(result.value.fxBase).toBe('USD');
    }
  });

  it('refuses a currency the table does not know and a missing country', () => {
    expect(
      buildProfile(profile, { name: 'x', country: 'EG', defaultCurrency: 'XYZ', fxBase: '' }, 1),
    ).toEqual({
      ok: false,
      reason: 'currency-unknown',
    });
    expect(buildProfile(profile, { name: 'x', country: '', defaultCurrency: '', fxBase: '' }, 1)).toEqual({
      ok: false,
      reason: 'country-unknown',
    });
  });
});

describe('currencies', () => {
  it('falls back to the country currency, then to USD', () => {
    expect(baseCurrencyOf({ ...profile, defaultCurrency: '' })).toBe('EGP');
    expect(baseCurrencyOf({ ...profile, defaultCurrency: '', country: 'NOWHERE' })).toBe('USD');
    expect(baseCurrencyOf({ ...profile, defaultCurrency: 'SAR' })).toBe('SAR');
  });

  it('shows the book currency alone until another one is switched on', () => {
    const rows = effectiveCurrencies(profile, []);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.code).toBe('EGP');
    expect(rows[0]?.enabled).toBe(true);
  });

  it('switches a currency on, and refuses to switch the book currency off', () => {
    const added = setCurrencyOn(profile, [], 'USD', true);
    expect(added.ok).toBe(true);
    if (!added.ok) return;
    expect(added.value.map((row) => row.code)).toEqual(['EGP', 'USD']);
    expect(setCurrencyOn(profile, added.value, 'EGP', false)).toEqual({
      ok: false,
      reason: 'currency-is-base',
    });
    expect(setCurrencyOn(profile, added.value, 'USD', true)).toEqual({
      ok: false,
      reason: 'currency-already-on',
    });
    expect(setCurrencyOn(profile, added.value, 'AAA', true)).toEqual({
      ok: false,
      reason: 'currency-unknown',
    });
  });

  it('keeps the book currency on even when a stored row says otherwise', () => {
    const rows = effectiveCurrencies(profile, [
      { code: 'EGP', minorExponent: 2, displayDecimals: 2, enabled: false },
    ]);
    expect(rows[0]?.enabled).toBe(true);
  });

  it('refuses more display decimals than the currency has', () => {
    const kuwait = { ...profile, defaultCurrency: 'KWD' };
    const rows = effectiveCurrencies(kuwait, []);
    expect(setDisplayDecimals(kuwait, rows, 'KWD', 4)).toEqual({
      ok: false,
      reason: 'decimals-out-of-range',
    });
    const ok = setDisplayDecimals(kuwait, rows, 'KWD', 2);
    expect(ok.ok && ok.value[0]?.displayDecimals).toBe(2);
  });

  it('lists the whole table with what is on', () => {
    const rows = effectiveCurrencies(profile, []);
    const choices = currencyChoices(rows);
    expect(choices.find((choice) => choice.code === 'EGP')?.enabled).toBe(true);
    expect(choices.find((choice) => choice.code === 'USD')?.enabled).toBe(false);
  });
});

describe('rates', () => {
  it('accepts a dated rate against the display currency', () => {
    const result = checkRate(
      profile,
      { code: 'USD', scaledRate: 48_500_000, rateDate: '2026-12-20' },
      '2026-12-23',
    );
    expect(result.ok && result.value.code).toBe('USD');
  });

  it('refuses the display currency itself, a zero, and a future date', () => {
    expect(
      checkRate(profile, { code: 'EGP', scaledRate: 1_000_000, rateDate: '2026-12-20' }, '2026-12-23'),
    ).toEqual({
      ok: false,
      reason: 'rate-is-base',
    });
    expect(checkRate(profile, { code: 'USD', scaledRate: 0, rateDate: '2026-12-20' }, '2026-12-23')).toEqual({
      ok: false,
      reason: 'rate-zero',
    });
    expect(checkRate(profile, { code: 'USD', scaledRate: 1, rateDate: '2026-12-24' }, '2026-12-23')).toEqual({
      ok: false,
      reason: 'rate-date-future',
    });
    expect(checkRate(profile, { code: 'USD', scaledRate: 1, rateDate: '20-12-2026' }, '2026-12-23')).toEqual({
      ok: false,
      reason: 'rate-date-shape',
    });
  });

  it('replaces a rate for the same currency and keeps the list sorted', () => {
    const first = upsertRate([], { code: 'USD', scaledRate: 48_500_000, rateDate: '2026-12-20' });
    const second = upsertRate(first, { code: 'SAR', scaledRate: 12_900_000, rateDate: '2026-12-21' });
    expect(second.map((rate) => rate.code)).toEqual(['SAR', 'USD']);
    const third = upsertRate(second, { code: 'USD', scaledRate: 49_000_000, rateDate: '2026-12-22' });
    expect(third).toHaveLength(2);
    expect(rateText(third.find((rate) => rate.code === 'USD')?.scaledRate ?? 0)).toBe('49');
  });

  it('shows the display currency as the book currency when none is chosen', () => {
    expect(displayCurrencyOf(profile)).toBe('EGP');
    expect(displayCurrencyOf({ ...profile, fxBase: 'USD' })).toBe('USD');
  });
});

describe('preferences', () => {
  it('accepts a 24-hour time and refuses anything else', () => {
    expect(checkReminderTime('07:30')).toEqual({ ok: true, value: '07:30' });
    expect(checkReminderTime('7:30')).toEqual({ ok: false, reason: 'time-shape' });
    expect(checkReminderTime('24:00')).toEqual({ ok: false, reason: 'time-shape' });
  });

  it('only takes the three font sizes the app can apply', () => {
    expect(checkFontScale(1.15)).toEqual({ ok: true, value: 1.15 });
    expect(checkFontScale(2)).toEqual({ ok: false, reason: 'font-scale' });
  });

  it('only takes the two kinds of book', () => {
    expect(checkMode('personal')).toEqual({ ok: true, value: 'personal' });
    expect(checkMode('shop')).toEqual({ ok: false, reason: 'mode-unknown' });
  });
});

describe('the commercial registry', () => {
  const base = { name: 'متجر', country: 'YE', defaultCurrency: 'YER', fxBase: '' };
  it('is optional', () => {
    const result = buildProfile({ name: '', country: '', createdAt: 0, defaultCurrency: '', fxBase: '' }, base, 1);
    expect(result.ok && result.value.registry).toBe('');
  });
  it('keeps what the merchant wrote', () => {
    const result = buildProfile(
      { name: '', country: '', createdAt: 0, defaultCurrency: '', fxBase: '' },
      { ...base, registry: ' 1010456789 ' },
      1,
    );
    expect(result.ok && result.value.registry).toBe('1010456789');
  });
  it('refuses a line that could break the header', () => {
    const result = buildProfile(
      { name: '', country: '', createdAt: 0, defaultCurrency: '', fxBase: '' },
      { ...base, registry: '12|34' },
      1,
    );
    expect(result.ok).toBe(false);
  });
});
