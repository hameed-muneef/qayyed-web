/**
 * The currency a new row starts in.
 *
 * The order: the book's own currency from settings first, then the currency this book wrote a row in last,
 * and only then the first currency the app knows. Nothing is hardcoded: a merchant in Cairo must not find a
 * Yemeni riyal in the form because the code said so.
 */

import { CURRENCIES } from '../../domain/currencies';
import type { LedgerEntry } from '../../domain/types';
import { bookCurrency } from '../settings/public';

/** The codes the app can actually hold, in the order CURRENCIES lists them. */
export function knownCodes(): readonly string[] {
  return CURRENCIES.map((currency) => currency.code);
}

/** The currencies this book has written rows in, the most recent first. */
export function currenciesInUse(entries: readonly LedgerEntry[]): readonly string[] {
  const seen: string[] = [];
  const ordered = entries.slice().sort((a, b) => b.createdAt - a.createdAt);
  for (const entry of ordered) {
    if (!seen.includes(entry.currency)) seen.push(entry.currency);
  }
  return seen;
}

/**
 * The currency the form opens in, from what the app knows right now. A code the app cannot hold is skipped
 * rather than shown in the form.
 */
export function resolveOpeningCurrency(
  book: string | null,
  inUse: readonly string[],
  known: readonly string[],
): string {
  for (const candidate of [book, ...inUse]) {
    if (candidate !== null && candidate !== '' && known.includes(candidate)) return candidate;
  }
  return known[0] ?? '';
}

/** What the form opens in, read from settings and this book's own rows. */
export function openingCurrency(entries: readonly LedgerEntry[]): string {
  return resolveOpeningCurrency(bookCurrency(), currenciesInUse(entries), knownCodes());
}
