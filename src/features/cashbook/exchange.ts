/**
 * Currency Exchange ("المصارفة والتحويل بين العملات").
 *
 * Converts an exact integer Minor amount from one currency to another (e.g., 100 USD -> 53,000 YER)
 * across Cash Drawer or Bank/Wallet channels.
 * Never enters `qy.cashbook.entries`, so it never inflates Income, Expense, or Budget spending —
 * it strictly adjusts the physical/bank liquidity of the two currencies involved.
 */

import { addAmounts, parseAmountIn, subtractAmounts, type Minor } from '../../domain/money';
import { isIsoDate } from '../../lib/dates';
import { newId } from '../../lib/ids';
import { defineStore } from '../../lib/storage';
import type { TransferChannel } from './extras';

export interface CurrencyExchange {
  readonly id: string;
  readonly dateIso: string;
  readonly fromCurrency: string;
  readonly fromAmountMinor: Minor;
  readonly fromChannel: TransferChannel;
  readonly toCurrency: string;
  readonly toAmountMinor: Minor;
  readonly toChannel: TransferChannel;
  readonly rateNote: string | null;
  readonly note: string | null;
  readonly cancelled: boolean;
}

function isChannel(value: unknown): value is TransferChannel {
  return value === 'drawer' || value === 'bank';
}

function isCurrencyExchange(value: unknown): value is CurrencyExchange {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === 'string' &&
    row.id.length > 0 &&
    typeof row.dateIso === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(row.dateIso) &&
    typeof row.fromCurrency === 'string' &&
    row.fromCurrency.length > 0 &&
    typeof row.fromAmountMinor === 'number' &&
    Number.isInteger(row.fromAmountMinor) &&
    row.fromAmountMinor > 0 &&
    isChannel(row.fromChannel) &&
    typeof row.toCurrency === 'string' &&
    row.toCurrency.length > 0 &&
    row.fromCurrency !== row.toCurrency &&
    typeof row.toAmountMinor === 'number' &&
    Number.isInteger(row.toAmountMinor) &&
    row.toAmountMinor > 0 &&
    isChannel(row.toChannel) &&
    (row.rateNote === null || typeof row.rateNote === 'string') &&
    (row.note === null || typeof row.note === 'string') &&
    typeof row.cancelled === 'boolean'
  );
}

export const currencyExchangesStore = defineStore<readonly CurrencyExchange[]>('qy.cashbook.exchanges', {
  version: 1,
  initial: () => [],
  validate: (value): value is readonly CurrencyExchange[] =>
    Array.isArray(value) && value.every(isCurrencyExchange),
});

export type ExchangeOutcome =
  | { readonly ok: true; readonly value: CurrencyExchange }
  | { readonly ok: false; readonly reason: 'sameCurrency' | 'fromAmount' | 'toAmount' | 'date' | 'refused' };

/** The sentence a refused exchange shows: the same rule as every other money write in the book. */
export const EXCHANGE_REFUSAL =
  'سجل المصارفات على هذا الجهاز غير مقروء — ما اتسجلتش المصارفة. حركاتك القديمة ما زالت على الجهاز، ولن أكتب فوقها؛ استعد نسخة احتياطية أولاً.';

export function recordCurrencyExchange(input: {
  readonly dateIso: string;
  readonly fromCurrency: string;
  readonly fromAmountText: string;
  readonly fromChannel: TransferChannel;
  readonly toCurrency: string;
  readonly toAmountText: string;
  readonly toChannel: TransferChannel;
  readonly rateNote?: string;
  readonly note?: string;
}): ExchangeOutcome {
  // A store that could not be read refuses the write, and this function must not answer «تمت» over it: the merchant
  // would close the sheet believing the drawer matches his book.
  if (!currencyExchangesStore.isWritable()) return { ok: false, reason: 'refused' };
  if (input.fromCurrency === input.toCurrency) return { ok: false, reason: 'sameCurrency' };
  if (!isIsoDate(input.dateIso)) return { ok: false, reason: 'date' };
  const fromAmountMinor = parseAmountIn(input.fromCurrency, input.fromAmountText.trim());
  if (fromAmountMinor === null || fromAmountMinor <= 0) return { ok: false, reason: 'fromAmount' };
  const toAmountMinor = parseAmountIn(input.toCurrency, input.toAmountText.trim());
  if (toAmountMinor === null || toAmountMinor <= 0) return { ok: false, reason: 'toAmount' };

  const cleanRate = (input.rateNote ?? '').trim();
  const cleanNote = (input.note ?? '').trim();
  const entry: CurrencyExchange = {
    id: newId(),
    dateIso: input.dateIso,
    fromCurrency: input.fromCurrency,
    fromAmountMinor,
    fromChannel: input.fromChannel,
    toCurrency: input.toCurrency,
    toAmountMinor,
    toChannel: input.toChannel,
    rateNote: cleanRate === '' ? null : cleanRate.slice(0, 48),
    note: cleanNote === '' ? null : cleanNote.slice(0, 120),
    cancelled: false,
  };
  currencyExchangesStore.update((current) => [entry, ...current]);
  return { ok: true, value: entry };
}

/** True when the cancellation was written; false when the store refused it, so a screen cannot claim it happened. */
export function cancelCurrencyExchange(id: string): boolean {
  if (!currencyExchangesStore.isWritable()) return false;
  currencyExchangesStore.update((current) =>
    current.map((row) => (row.id === id ? { ...row, cancelled: true } : row)),
  );
  return true;
}

/**
 * Computes net adjustment (drawerMinor, nonCashMinor, netMinor) contributed by active
 * currency exchanges for a single currency.
 */
export function exchangeAdjustmentFor(
  exchanges: readonly CurrencyExchange[],
  currency: string,
): { readonly drawerDelta: Minor; readonly bankDelta: Minor; readonly netDelta: Minor } {
  let drawerDelta = 0 as Minor;
  let bankDelta = 0 as Minor;
  for (const ex of exchanges) {
    if (ex.cancelled) continue;
    if (ex.fromCurrency === currency) {
      if (ex.fromChannel === 'drawer') drawerDelta = subtractAmounts(drawerDelta, ex.fromAmountMinor);
      else bankDelta = subtractAmounts(bankDelta, ex.fromAmountMinor);
    }
    if (ex.toCurrency === currency) {
      if (ex.toChannel === 'drawer') drawerDelta = addAmounts(drawerDelta, ex.toAmountMinor);
      else bankDelta = addAmounts(bankDelta, ex.toAmountMinor);
    }
  }
  return {
    drawerDelta,
    bankDelta,
    netDelta: addAmounts(drawerDelta, bankDelta),
  };
}
