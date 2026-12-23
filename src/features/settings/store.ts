/**
 * What the book remembers about itself: who the shop is, which currencies are on, the rates, and the
 * preferences a merchant changes by hand.
 *
 * Four keys, all under qy.settings.*, all written through defineStore with a validator, because every one of
 * them can be hand-edited in a browser's storage and none of them may reach a screen half-valid.
 *
 * The theme is not here: it stays a plain string at qy.prefs.theme, because index.html reads it before the
 * first paint (src/lib/theme.ts).
 */

import { isKnown } from '../../domain/currencies';
import type { Business, CurrencyRow, FxRate, Mode } from '../../domain/types';
import { defineStore } from '../../lib/storage';

export interface ReminderPref {
  readonly enabled: boolean;
  readonly time: string;
}

export interface PinRecord {
  /** Base64 salt and PBKDF2 hash. The PIN itself is never stored, here or anywhere. */
  readonly salt: string;
  readonly hash: string;
  readonly iterations: number;
  readonly digits: number;
  readonly updatedAt: number;
  readonly failedAttempts: number;
  /** Epoch milliseconds until which the lock refuses a PIN; 0 when it is not locked. */
  readonly lockedUntil: number;
}

export interface Prefs {
  readonly mode: Mode;
  readonly fontScale: number;
  readonly reminder: ReminderPref;
  readonly pin: PinRecord | null;
}

export const EMPTY_BUSINESS: Business = {
  name: '',
  country: '',
  createdAt: 0,
  defaultCurrency: '',
  fxBase: '',
  registry: '',
};

export const DEFAULT_PREFS: Prefs = {
  mode: 'business',
  fontScale: 1,
  reminder: { enabled: false, time: '08:00' },
  pin: null,
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isBusiness(value: unknown): value is Business {
  if (!isRecord(value)) return false;
  return (
    typeof value.name === 'string' &&
    typeof value.country === 'string' &&
    typeof value.createdAt === 'number' &&
    Number.isFinite(value.createdAt) &&
    typeof value.defaultCurrency === 'string' &&
    typeof value.fxBase === 'string' &&
    (value.registry === undefined || typeof value.registry === 'string') &&
    (value.defaultCurrency === '' || isKnown(value.defaultCurrency)) &&
    (value.fxBase === '' || isKnown(value.fxBase))
  );
}

export function isCurrencyRows(value: unknown): value is readonly CurrencyRow[] {
  if (!Array.isArray(value)) return false;
  return value.every((row: unknown) => {
    if (!isRecord(row)) return false;
    return (
      typeof row.code === 'string' &&
      isKnown(row.code) &&
      typeof row.minorExponent === 'number' &&
      Number.isInteger(row.minorExponent) &&
      typeof row.displayDecimals === 'number' &&
      Number.isInteger(row.displayDecimals) &&
      row.displayDecimals >= 0 &&
      row.displayDecimals <= row.minorExponent &&
      typeof row.enabled === 'boolean'
    );
  });
}

export function isRates(value: unknown): value is readonly FxRate[] {
  if (!Array.isArray(value)) return false;
  return value.every((row: unknown) => {
    if (!isRecord(row)) return false;
    return (
      typeof row.code === 'string' &&
      isKnown(row.code) &&
      typeof row.scaledRate === 'number' &&
      Number.isInteger(row.scaledRate) &&
      row.scaledRate > 0 &&
      typeof row.rateDate === 'string'
    );
  });
}

export function isPinRecord(value: unknown): value is PinRecord {
  if (!isRecord(value)) return false;
  return (
    typeof value.salt === 'string' &&
    typeof value.hash === 'string' &&
    typeof value.iterations === 'number' &&
    Number.isInteger(value.iterations) &&
    typeof value.digits === 'number' &&
    Number.isInteger(value.digits) &&
    typeof value.updatedAt === 'number' &&
    typeof value.failedAttempts === 'number' &&
    Number.isInteger(value.failedAttempts) &&
    typeof value.lockedUntil === 'number'
  );
}

export function isPrefs(value: unknown): value is Prefs {
  if (!isRecord(value)) return false;
  const reminder = value.reminder;
  if (!isRecord(reminder)) return false;
  return (
    (value.mode === 'business' || value.mode === 'personal') &&
    typeof value.fontScale === 'number' &&
    typeof reminder.enabled === 'boolean' &&
    typeof reminder.time === 'string' &&
    (value.pin === null || isPinRecord(value.pin))
  );
}

export const businessStore = defineStore<Business>('qy.settings.business', {
  version: 1,
  initial: () => EMPTY_BUSINESS,
  validate: isBusiness,
});

export const prefsStore = defineStore<Prefs>('qy.settings.prefs', {
  version: 1,
  initial: () => DEFAULT_PREFS,
  validate: isPrefs,
});

/**
 * The daily reminder belongs to the book, not to the device: each book keeps its own switch and time, the way
 * the Compose app prefixes every personal preference with p_ (Mode.kt:20). It is open by default in both books
 * (Prefs.kt:141-146).
 */
export const reminderStore = defineStore<ReminderPref>('qy.settings.reminder', {
  version: 1,
  initial: () => ({ enabled: true, time: '08:00' }),
  validate: (value): value is ReminderPref =>
    typeof value === 'object' &&
    value !== null &&
    typeof (value as ReminderPref).enabled === 'boolean' &&
    typeof (value as ReminderPref).time === 'string',
});

/**
 * This book's reminder. A book written before the split kept the reminder inside the shared preferences, so
 * the first read copies it into the book's own store and leaves the old field alone.
 */
export function readReminder(): ReminderPref {
  if (reminderStore.readState() !== 'absent') return reminderStore.get();
  const legacy = prefsStore.get().reminder;
  if (legacy !== undefined && typeof legacy.time === 'string') {
    reminderStore.set(legacy);
    return legacy;
  }
  return reminderStore.get();
}

export const currenciesStore = defineStore<readonly CurrencyRow[]>('qy.settings.currencies', {
  version: 1,
  initial: () => [],
  validate: isCurrencyRows,
});

export const ratesStore = defineStore<readonly FxRate[]>('qy.settings.rates', {
  version: 1,
  initial: () => [],
  validate: isRates,
});

/** True once the shop has a name: the difference between a fresh book and one in use. */
export function isBookNamed(profile: Business): boolean {
  return profile.name.trim() !== '' && profile.createdAt > 0;
}
