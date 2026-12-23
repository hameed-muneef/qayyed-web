/**
 * The rules of the book's own settings: the shop's identity, which currencies are on, what a rate must look
 * like, and the preferences. Pure functions with an explicit answer, so a screen shows the reason and a test
 * asserts it.
 *
 * The one rule that protects the book: the book's own currency and the display currency can never be switched
 * off. A book whose own currency is off has no way to print an amount.
 */

import { CURRENCIES, exponentOf, isKnown } from '../../domain/currencies';
import type { Business, CurrencyRow, FxRate, Mode } from '../../domain/types';
import { isIsoDate, isFuture } from '../../lib/dates';
import { currencyForCountry } from './countries';
import { accept, refuse, type Decision } from './decision';
import { RATE_MAX } from './fx';

export const NAME_MAX = 60;

export function normalizeName(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/** A control character in a name is a paste accident or worse; the ledger's party names refuse it too. */
function hasControl(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export function checkName(text: string): Decision<string> {
  const name = normalizeName(text);
  if (name === '') return refuse('name-empty');
  if (hasControl(name)) return refuse('name-control');
  if (name.length > NAME_MAX) return refuse('name-too-long');
  return accept(name);
}

/** The currency the book itself is in: the default currency, else the country's, else USD. */
export function baseCurrencyOf(profile: Business): string {
  if (profile.defaultCurrency !== '' && isKnown(profile.defaultCurrency)) return profile.defaultCurrency;
  const fromCountry = currencyForCountry(profile.country);
  if (fromCountry !== '' && isKnown(fromCountry)) return fromCountry;
  return 'USD';
}

/** The currency amounts are also shown in; empty means the book's own currency. */
export function displayCurrencyOf(profile: Business): string {
  if (profile.fxBase !== '' && isKnown(profile.fxBase)) return profile.fxBase;
  return baseCurrencyOf(profile);
}

export const REGISTRY_MAX = 25;

/**
 * The commercial registry is optional: a shop that has one writes it, and it is printed on a statement only
 * then. Digits, Latin letters and the separators registries actually use, and nothing that could break a line.
 */
export function checkRegistry(text: string): Decision<string> {
  const registry = text.trim().replace(/\s+/g, ' ');
  if (registry === '') return accept('');
  if (hasControl(registry)) return refuse('registry-shape');
  if (registry.length > REGISTRY_MAX) return refuse('registry-shape');
  if (!/^[\p{L}\p{N}][\p{L}\p{N} /.-]*$/u.test(registry)) return refuse('registry-shape');
  return accept(registry);
}

export interface ProfileInput {
  readonly name: string;
  readonly registry?: string;
  readonly country: string;
  readonly defaultCurrency: string;
  readonly fxBase: string;
}

export function buildProfile(current: Business, input: ProfileInput, now: number): Decision<Business> {
  const name = checkName(input.name);
  if (!name.ok) return name;
  const registry = checkRegistry(input.registry ?? '');
  if (!registry.ok) return registry;
  if (input.country.trim() === '') return refuse('country-unknown');
  const defaultCurrency = input.defaultCurrency.trim().toUpperCase();
  const fxBase = input.fxBase.trim().toUpperCase();
  if (defaultCurrency !== '' && !isKnown(defaultCurrency)) return refuse('currency-unknown');
  if (fxBase !== '' && !isKnown(fxBase)) return refuse('currency-unknown');
  return accept({
    name: name.value,
    registry: registry.value,
    country: input.country.trim(),
    createdAt: current.createdAt > 0 ? current.createdAt : now,
    defaultCurrency,
    fxBase,
  });
}

function rowFor(code: string): CurrencyRow {
  const exponent = exponentOf(code);
  return { code, minorExponent: exponent, displayDecimals: exponent, enabled: true };
}

/** The currencies the book has on. A book that never touched the list has exactly one: its own currency. */
export function effectiveCurrencies(profile: Business, rows: readonly CurrencyRow[]): readonly CurrencyRow[] {
  const base = baseCurrencyOf(profile);
  const kept = rows.filter((row) => isKnown(row.code));
  if (kept.length === 0) return [rowFor(base)];
  if (kept.some((row) => row.code === base)) {
    return kept.map((row) => (row.code === base ? { ...row, enabled: true } : row));
  }
  return [rowFor(base), ...kept];
}

/** Switch one currency on or off. The book's own currency stays on, always. */
export function setCurrencyOn(
  profile: Business,
  rows: readonly CurrencyRow[],
  code: string,
  on: boolean,
): Decision<readonly CurrencyRow[]> {
  const upper = code.trim().toUpperCase();
  if (!isKnown(upper)) return refuse('currency-unknown');
  if (!on && upper === baseCurrencyOf(profile)) return refuse('currency-is-base');
  const current = effectiveCurrencies(profile, rows);
  const found = current.find((row) => row.code === upper);
  if (found !== undefined && found.enabled === on) {
    return refuse(on ? 'currency-already-on' : 'currency-not-on');
  }
  const next =
    found === undefined
      ? [...current, rowFor(upper)]
      : current.map((row) => (row.code === upper ? { ...row, enabled: on } : row));
  return accept(next);
}

/** How many decimals a currency's amounts are printed with, never more than the currency really has. */
export function setDisplayDecimals(
  profile: Business,
  rows: readonly CurrencyRow[],
  code: string,
  decimals: number,
): Decision<readonly CurrencyRow[]> {
  const upper = code.trim().toUpperCase();
  if (!isKnown(upper)) return refuse('currency-unknown');
  const current = effectiveCurrencies(profile, rows);
  if (!current.some((row) => row.code === upper)) return refuse('currency-not-on');
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > exponentOf(upper)) {
    return refuse('decimals-out-of-range');
  }
  return accept(current.map((row) => (row.code === upper ? { ...row, displayDecimals: decimals } : row)));
}

export interface RateInput {
  readonly code: string;
  readonly scaledRate: number;
  readonly rateDate: string;
}

/** A rate is a positive integer against the display currency, dated, and never dated in the future. */
export function checkRate(profile: Business, input: RateInput, today: string): Decision<FxRate> {
  const code = input.code.trim().toUpperCase();
  if (!isKnown(code)) return refuse('currency-unknown');
  if (code === displayCurrencyOf(profile)) return refuse('rate-is-base');
  if (!Number.isInteger(input.scaledRate)) return refuse('rate-shape');
  if (input.scaledRate <= 0) return refuse('rate-zero');
  if (input.scaledRate > RATE_MAX) return refuse('rate-too-large');
  if (!isIsoDate(input.rateDate)) return refuse('rate-date-shape');
  if (isFuture(input.rateDate, today)) return refuse('rate-date-future');
  return accept({ code, scaledRate: input.scaledRate, rateDate: input.rateDate });
}

export function upsertRate(rates: readonly FxRate[], rate: FxRate): readonly FxRate[] {
  const others = rates.filter((row) => row.code !== rate.code);
  return [...others, rate].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
}

/** A reminder time is a 24-hour clock time, "07:30". */
export function checkReminderTime(text: string): Decision<string> {
  const trimmed = text.trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(trimmed)) return refuse('time-shape');
  return accept(trimmed);
}

export const FONT_SCALES = [1, 1.15, 1.3] as const;
export type FontScale = (typeof FONT_SCALES)[number];

export function checkFontScale(value: number): Decision<FontScale> {
  const found = FONT_SCALES.find((scale) => scale === value);
  return found === undefined ? refuse('font-scale') : accept(found);
}

export function checkMode(value: string): Decision<Mode> {
  if (value === 'business' || value === 'personal') return accept(value);
  return refuse('mode-unknown');
}

/** The currency table as the screens list it: the code, its Arabic name, and whether the book has it on. */
export function currencyChoices(
  rows: readonly CurrencyRow[],
): readonly { readonly code: string; readonly nameAr: string; readonly enabled: boolean }[] {
  const on = new Map(rows.map((row) => [row.code, row.enabled]));
  return CURRENCIES.map((currency) => ({
    code: currency.code,
    nameAr: currency.nameAr,
    enabled: on.get(currency.code) ?? false,
  }));
}

/** True when the rate was set within `days` of today, which is what the screen warns about. */
export function rateIsCurrent(rate: FxRate | undefined, today: string, days: number): boolean {
  if (rate === undefined) return false;
  if (!isIsoDate(rate.rateDate)) return false;
  const diff = Math.abs(Date.parse(today) - Date.parse(rate.rateDate));
  return diff <= days * 86_400_000;
}
