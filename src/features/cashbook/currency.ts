import { CURRENCIES } from '../../domain/currencies';
import { defineStore } from '../../lib/storage';
import { bookCurrency } from '../settings/public';

/**
 * The currency a new row starts in.
 *
 * The order is the one docs/SHARED-CONTRACT.md registers for the cashbook: the book's own currency from
 * settings first, then the currency this device last typed a row in, and only then the first currency the app
 * knows. Nothing is hardcoded: a merchant in Cairo must not find a Saudi riyal in the form because the code
 * said so, and a shop that works in one currency must not pick it again on every row.
 */

/** qy.cashbook.lastCurrency — this feature's key for the currency the last saved row used. */
export const lastCurrencyStore = defineStore<string>('qy.cashbook.lastCurrency', {
  version: 1,
  initial: () => '',
  validate: (value): value is string => typeof value === 'string',
});

/** The codes the app can actually hold, in the order CURRENCIES lists them. */
export function knownCodes(): readonly string[] {
  return CURRENCIES.map((currency) => currency.code);
}

/**
 * The currency the form opens in, from what the app knows right now: the book's currency when settings has
 * one, else the last currency this device used, else the first currency in the list. A code the app does not
 * know is skipped rather than shown in the form.
 */
export function resolveOpeningCurrency(book: string | null, last: string, known: readonly string[]): string {
  for (const candidate of [book, last]) {
    if (candidate !== null && candidate !== '' && known.includes(candidate)) return candidate;
  }
  return known[0] ?? '';
}

/** What the form opens in, read from settings, this feature's store and the currency list. */
export function openingCurrency(): string {
  return resolveOpeningCurrency(bookCurrency(), lastCurrencyStore.get(), knownCodes());
}

/** A row was saved in this currency: the next form opens in it, so a one-currency merchant never picks again. */
export function rememberCurrency(code: string): void {
  if (code !== '' && lastCurrencyStore.get() !== code) lastCurrencyStore.set(code);
}
