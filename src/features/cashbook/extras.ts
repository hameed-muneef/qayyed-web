/**
 * Cashbook enhancements:
 *  - Liquidity breakdown per currency (Cash Drawer vs. Bank/Card/Wallet) using integer Minor arithmetic.
 *  - Internal transfers between Cash Drawer and Bank/Wallet (never counted as income or expense).
 *  - Recurring transaction templates (monthly/weekly: salary, rent, subscriptions, daily sales) for 1-tap posting.
 *  - Compressed receipt / invoice photo attachments stored in a dedicated book-scoped store.
 */

import { exponentOf } from '../../domain/currencies';
import { addAmounts, amountTextPlain, parseAmountIn, subtractAmounts, type Minor } from '../../domain/money';
import type { CashItem, CashKind, Mode } from '../../domain/types';
import { daysBetween, isIsoDate } from '../../lib/dates';
import { newId } from '../../lib/ids';
import { defineStore } from '../../lib/storage';
import { exchangeAdjustmentFor, type CurrencyExchange } from './exchange';
import { isCashMethod, type CashMethod } from './store';

export interface CurrencyLiquidity {
  readonly currency: string;
  readonly drawerMinor: Minor;
  readonly nonCashMinor: Minor;
}

export type TransferChannel = 'drawer' | 'bank';

/**
 * Internal transfer between Cash Drawer ("نقداً") and Bank/Wallet ("بنك").
 * Never enters `qy.cashbook.entries`, so it never inflates Income, Expense, or Budget spending;
 * it only shifts liquidity between `drawerMinor` and `nonCashMinor` while keeping Net invariant.
 */
export interface InternalTransfer {
  readonly id: string;
  readonly dateIso: string;
  readonly currency: string;
  readonly amountMinor: Minor;
  readonly from: TransferChannel;
  readonly to: TransferChannel;
  readonly note: string | null;
  readonly cancelled: boolean;
}

function isTransferChannel(value: unknown): value is TransferChannel {
  return value === 'drawer' || value === 'bank';
}

function isInternalTransfer(value: unknown): value is InternalTransfer {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === 'string' &&
    row.id.length > 0 &&
    typeof row.dateIso === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(row.dateIso) &&
    typeof row.currency === 'string' &&
    row.currency.length > 0 &&
    typeof row.amountMinor === 'number' &&
    Number.isInteger(row.amountMinor) &&
    row.amountMinor > 0 &&
    isTransferChannel(row.from) &&
    isTransferChannel(row.to) &&
    row.from !== row.to &&
    (row.note === null || typeof row.note === 'string') &&
    typeof row.cancelled === 'boolean'
  );
}

export const internalTransfersStore = defineStore<readonly InternalTransfer[]>('qy.cashbook.transfers', {
  version: 1,
  initial: () => [],
  validate: (value): value is readonly InternalTransfer[] =>
    Array.isArray(value) && value.every(isInternalTransfer),
});

export type TransferOutcome =
  | { readonly ok: true; readonly value: InternalTransfer }
  | { readonly ok: false; readonly reason: 'amount' | 'sameChannel' | 'date' | 'refused' };

export function recordInternalTransfer(input: {
  readonly dateIso: string;
  readonly currency: string;
  readonly amountText: string;
  readonly from: TransferChannel;
  readonly to: TransferChannel;
  readonly note: string;
}): TransferOutcome {
  if (!internalTransfersStore.isWritable()) return { ok: false, reason: 'refused' };
  if (input.from === input.to) return { ok: false, reason: 'sameChannel' };
  if (!isIsoDate(input.dateIso)) return { ok: false, reason: 'date' };
  const amountMinor = parseAmountIn(input.currency, input.amountText.trim());
  if (amountMinor === null || amountMinor <= 0) return { ok: false, reason: 'amount' };
  const cleanNote = input.note.trim();
  const transfer: InternalTransfer = {
    id: newId(),
    dateIso: input.dateIso,
    currency: input.currency,
    amountMinor,
    from: input.from,
    to: input.to,
    note: cleanNote === '' ? null : cleanNote,
    cancelled: false,
  };
  internalTransfersStore.update((current) => [transfer, ...current]);
  return { ok: true, value: transfer };
}

export function cancelInternalTransfer(id: string): boolean {
  if (!internalTransfersStore.isWritable()) return false;
  internalTransfersStore.update((current) =>
    current.map((row) => (row.id === id ? { ...row, cancelled: true } : row)),
  );
  return true;
}

/**
 * Splits active cashbook items in a single currency into physical Cash Drawer (`cash`) vs.
 * non-cash channels (`transfer`, `card`, `cheque`, `wallet`), adjusted by any active internal transfers
 * and currency exchanges. Never sums across currencies.
 */
export function liquidityFor(
  items: readonly CashItem[],
  currency: string,
  transfers: readonly InternalTransfer[] = [],
  exchanges: readonly CurrencyExchange[] = [],
): CurrencyLiquidity {
  let drawer = 0 as Minor;
  let nonCash = 0 as Minor;
  for (const item of items) {
    if (item.cancelled || item.currency !== currency) continue;
    const isDrawer =
      item.source !== 'MANUAL' || item.transactionType === null || item.transactionType === 'cash';
    if (item.kind === 'INCOME') {
      if (isDrawer) drawer = addAmounts(drawer, item.amountMinor);
      else nonCash = addAmounts(nonCash, item.amountMinor);
    } else {
      if (isDrawer) drawer = subtractAmounts(drawer, item.amountMinor);
      else nonCash = subtractAmounts(nonCash, item.amountMinor);
    }
  }
  for (const transfer of transfers) {
    if (transfer.cancelled || transfer.currency !== currency) continue;
    if (transfer.from === 'drawer' && transfer.to === 'bank') {
      drawer = subtractAmounts(drawer, transfer.amountMinor);
      nonCash = addAmounts(nonCash, transfer.amountMinor);
    } else if (transfer.from === 'bank' && transfer.to === 'drawer') {
      nonCash = subtractAmounts(nonCash, transfer.amountMinor);
      drawer = addAmounts(drawer, transfer.amountMinor);
    }
  }
  if (exchanges.length > 0) {
    const ex = exchangeAdjustmentFor(exchanges, currency);
    drawer = addAmounts(drawer, ex.drawerDelta);
    nonCash = addAmounts(nonCash, ex.bankDelta);
  }
  return { currency, drawerMinor: drawer, nonCashMinor: nonCash };
}

export type RecurringFrequency = 'monthly' | 'weekly';

export interface RecurringTemplate {
  readonly id: string;
  readonly label: string;
  readonly kind: CashKind;
  readonly category: string;
  readonly currency: string;
  readonly amountMinor: Minor;
  readonly method: CashMethod;
  readonly dayOfMonth: number;
  readonly frequency?: RecurringFrequency;
  readonly lastPostedIso?: string | null;
}

function isRecurringTemplate(value: unknown): value is RecurringTemplate {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.id === 'string' &&
    row.id.length > 0 &&
    typeof row.label === 'string' &&
    row.label.trim().length > 0 &&
    (row.kind === 'INCOME' || row.kind === 'EXPENSE') &&
    typeof row.category === 'string' &&
    row.category.trim().length > 0 &&
    typeof row.currency === 'string' &&
    row.currency.length > 0 &&
    typeof row.amountMinor === 'number' &&
    Number.isInteger(row.amountMinor) &&
    row.amountMinor > 0 &&
    isCashMethod(row.method) &&
    typeof row.dayOfMonth === 'number' &&
    Number.isInteger(row.dayOfMonth) &&
    row.dayOfMonth >= 1 &&
    row.dayOfMonth <= 31 &&
    (row.frequency === undefined || row.frequency === 'monthly' || row.frequency === 'weekly') &&
    (row.lastPostedIso === undefined || row.lastPostedIso === null || typeof row.lastPostedIso === 'string')
  );
}

export const recurringStore = defineStore<readonly RecurringTemplate[]>('qy.cashbook.recurring', {
  version: 1,
  initial: () => [],
  validate: (value): value is readonly RecurringTemplate[] =>
    Array.isArray(value) && value.every(isRecurringTemplate),
});

/** True when a recurring template is due to be posted on or before `today` and hasn't been posted this cycle. */
export function isRecurringDue(tpl: RecurringTemplate, today: string): boolean {
  if (!isIsoDate(today)) return false;
  const freq: RecurringFrequency = tpl.frequency ?? 'monthly';
  const last = tpl.lastPostedIso ?? null;

  if (freq === 'weekly') {
    if (last === null || !isIsoDate(last)) return true;
    return daysBetween(last, today) >= 7;
  }

  // Monthly: due once we reach `dayOfMonth` (clamped to current month length) and haven't posted in `YYYY-MM`.
  const ym = today.slice(0, 7);
  if (last !== null && last.startsWith(ym)) return false;
  const dayNum = Number(today.slice(8, 10));
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const targetDay = Math.min(tpl.dayOfMonth, daysInMonth);
  return dayNum >= targetDay;
}

export function dueRecurringTemplates(
  templates: readonly RecurringTemplate[],
  today: string,
): readonly RecurringTemplate[] {
  return templates.filter((tpl) => isRecurringDue(tpl, today));
}

export function markRecurringPosted(id: string, dateIso: string): void {
  recurringStore.update((current) =>
    current.map((tpl) => (tpl.id === id ? { ...tpl, lastPostedIso: dateIso } : tpl)),
  );
}

/**
 * A template posted once per period, enforced where the money is written.
 *
 * The button used to post and only then remember that it had: a second tap, or a tap whose toast was missed,
 * wrote the expense twice and doubled the month. The guard lives here, beside the store that records the post, so
 * every caller - the sheet, a retry, anything added later - goes through it. A new period is due again on its own.
 */
/** dd/mm/yyyy, the way the book writes a day on screen. */
export function dayText(iso: string): string {
  const parts = iso.split('-');
  return parts.length === 3 ? parts[2] + '/' + parts[1] + '/' + parts[0] : iso;
}

export type RecurringPostReason =
  | 'already'
  | 'amountEmpty'
  | 'amountInvalid'
  | 'amountZero'
  | 'method'
  | 'category'
  | 'reserved'
  | 'date'
  | 'future';

export type RecurringPostOutcome<R extends string = never> =
  | { readonly ok: true; readonly postedIso: string }
  | { readonly ok: false; readonly reason: 'already' | 'refused' | R };

export function postRecurringTemplate<R extends string>(input: {
  readonly template: RecurringTemplate;
  readonly today: string;
  readonly add: (draft: {
    readonly kind: CashKind;
    readonly amountText: string;
    readonly currency: string;
    readonly category: string;
    readonly method: CashMethod;
    readonly party: string;
    readonly note: string;
    readonly dateIso: string;
  }) => { readonly ok: true } | { readonly ok: false; readonly reason: R };
}): RecurringPostOutcome<R> {
  const { template, today, add } = input;
  if (!recurringStore.isWritable()) return { ok: false, reason: 'refused' };
  // Not due means it is already posted for this period: the money is in the book, and writing it again would
  // count the same expense twice.
  if (!isRecurringDue(template, today)) return { ok: false, reason: 'already' };
  const result = add({
    kind: template.kind,
    amountText: amountTextPlain(template.amountMinor, exponentOf(template.currency)),
    currency: template.currency,
    category: template.category,
    method: template.method,
    party: '',
    note: 'متكرر · ' + template.label,
    dateIso: today,
  });
  if (!result.ok) return { ok: false, reason: result.reason };
  markRecurringPosted(template.id, today);
  return { ok: true, postedIso: today };
}

export type ReceiptMap = Readonly<Record<string, string>>;

function isReceiptMap(value: unknown): value is ReceiptMap {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  for (const val of Object.values(value as Record<string, unknown>)) {
    if (typeof val !== 'string' || !val.startsWith('data:image/')) return false;
  }
  return true;
}

export const receiptsStore = defineStore<ReceiptMap>('qy.cashbook.receipts', {
  version: 1,
  initial: () => ({}),
  validate: isReceiptMap,
});

export function attachReceipt(entryId: string, dataUrl: string): void {
  if (!dataUrl.startsWith('data:image/')) return;
  receiptsStore.update((current) => ({ ...current, [entryId]: dataUrl }));
}

export function removeReceipt(entryId: string): void {
  receiptsStore.update((current) => {
    const next: Record<string, string> = { ...current };
    delete next[entryId];
    return next;
  });
}

/** Compresses an uploaded receipt/invoice image to a small JPEG data URL so offline storage stays fast. */
export async function compressImageFile(file: File, maxDimension = 900, quality = 0.72): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('not-an-image');
  }
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('read-failed'));
    reader.readAsDataURL(file);
  });

  if (typeof document === 'undefined') return rawUrl;

  return new Promise<string>((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDimension / Math.max(img.width || 1, img.height || 1));
      const width = Math.max(1, Math.round(img.width * scale));
      const height = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (ctx === null) {
        resolve(rawUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', quality));
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });
}

export function modePresets(mode: Mode, kind: CashKind): readonly string[] {
  if (mode === 'personal') {
    return kind === 'INCOME'
      ? ['راتب', 'مكافأة', 'عمل حر', 'عائد', 'أخرى']
      : [
          'أكل وشرب',
          'بقالة',
          'مقاضي',
          'ملابس',
          'تسوق',
          'فواتير',
          'إيجار',
          'مواصلات',
          'صحة',
          'تعليم',
          'ادخار',
          'أخرى',
        ];
  }
  return kind === 'INCOME'
    ? ['مبيعات يومية', 'مبيعات جملة', 'خدمات', 'إيرادات أخرى']
    : ['بضاعة', 'إيجار المحل', 'رواتب', 'كهرباء ومياه', 'مواصلات', 'شحن وتوصيل', 'صيانة'];
}
