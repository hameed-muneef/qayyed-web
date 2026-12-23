/**
 * The cashbook as a CSV file: what is on the screen, as the merchant sees it.
 *
 * Three rules from the owner, and nothing else is in the file:
 *
 * - the headers are Arabic, because the merchant opens the file in his own spreadsheet;
 * - an amount is plain: no thousands separator, no currency symbol inside the number, the currency in its own
 *   column, through `amountTextPlain` so a three-decimal currency keeps its three decimals;
 * - the file starts with a byte-order mark, so Excel reads the Arabic as UTF-8 instead of guessing.
 *
 * CSV only. No PDF (Arabic shaping is a separate decision, docs/REWRITE-PLAN.md risk 3) and no xlsx in this pass.
 * The rows are the feed's own order and the feed's own rows, so the file and the screen can never disagree.
 */

import { exponentOf } from '../../domain/currencies';
import { amountTextPlain } from '../../domain/money';
import type { CashItem } from '../../domain/types';
import { feedOf } from './selectors';
import { isCashMethod, type CashMethod } from './store';

/** The byte-order mark Excel needs to read a UTF-8 file as UTF-8. */
export const CSV_BOM = '\uFEFF';

export const CSV_HEADERS = [
  'التاريخ',
  'النوع',
  'التصنيف',
  'الطرف',
  'المبلغ',
  'العملة',
  'طريقة الدفع',
  'المصدر',
  'المرجع',
  'ملاحظة',
  'الحالة',
] as const;

const KIND_TEXT: Readonly<Record<CashItem['kind'], string>> = { INCOME: 'دخل', EXPENSE: 'مصروف' };

/** The method as the file names it. A mirrored row states none: the ledger does not record one. */
const METHOD_TEXT: Readonly<Record<CashMethod, string>> = {
  cash: 'نقدًا',
  transfer: 'تحويل بنكي',
  card: 'بطاقة',
  cheque: 'شيك',
  wallet: 'محفظة',
};

function methodText(item: CashItem): string {
  if (item.source !== 'MANUAL' || !isCashMethod(item.transactionType)) return '';
  return METHOD_TEXT[item.transactionType];
}

const SOURCE_TEXT: Readonly<Record<CashItem['source'], string>> = {
  MANUAL: 'يدوي',
  AUTO_CUSTOMER: 'تحصيل عميل',
  AUTO_SUPPLIER: 'سداد مورد',
};

/** One cell, quoted only when it has to be: a comma, a quote or a line break. */
export function csvCell(text: string): string {
  if (/[",\r\n]/.test(text)) return '"' + text.replace(/"/g, '""') + '"';
  return text;
}

/** The rows as cells, in the feed's order. Separated from the text so a test can assert cells, not a string. */
export function csvRows(items: readonly CashItem[]): readonly (readonly string[])[] {
  return feedOf(items).map((line) => {
    const item = line.item;
    return [
      item.dateIso,
      KIND_TEXT[item.kind],
      item.category,
      item.partyName ?? '',
      amountTextPlain(item.amountMinor, exponentOf(item.currency)),
      item.currency,
      methodText(item),
      SOURCE_TEXT[item.source],
      item.reference ?? '',
      item.note ?? '',
      item.cancelled ? 'ملغاة' : 'نشطة',
    ];
  });
}

/** The whole file: BOM, the Arabic header row, then one line per row. CRLF, which every spreadsheet accepts. */
export function toCsv(items: readonly CashItem[]): string {
  const lines = [CSV_HEADERS.join(','), ...csvRows(items).map((row) => row.map(csvCell).join(','))];
  return CSV_BOM + lines.join('\r\n') + '\r\n';
}

/** The name the browser saves it under: the day the file was made, so two exports never overwrite each other. */
export function csvFileName(today: string): string {
  return 'cashbook-' + today + '.csv';
}

/**
 * Hand the file to the browser. Returns false when there is no document to hand it to (a unit test, or a build
 * with no DOM), so the screen can say the export did not happen instead of claiming it did.
 */
export function downloadCsv(text: string, fileName: string): boolean {
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoked on the next turn of the loop: revoking at once cancels the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}
