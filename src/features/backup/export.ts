/**
 * Taking the book out: CSV per table for a spreadsheet, and one JSON file of the whole book.
 *
 * The CSV is written for the merchant and his accountant, not for a machine: Arabic column names for the
 * fields the app knows, Latin digits, and amounts as plain numbers (no thousands separator) so a spreadsheet
 * reads them as numbers. A cell that a spreadsheet would run as a formula is prefixed, which is the one place
 * a book export can be dangerous.
 *
 * The preferences store is left out of the CSV: it holds the lock's salt and hash, which belong in the
 * encrypted backup and nowhere else.
 */

import { exponentOf } from '../../domain/currencies';
import { amountTextPlain, minor } from '../../domain/money';
import { arabicFileStem } from '../../lib/fileNames';
import type { BackupBusiness, StoredPayload } from './container';
import { rowsIn, type BookSnapshot } from './book';

export interface TableExport {
  readonly key: string;
  readonly slug: string;
  readonly title: string;
  readonly csv: string;
  readonly rows: number;
  readonly skipped: number;
}

const TITLES: Record<string, string> = {
  'qy.settings.business': 'بيانات المتجر',
  'qy.settings.currencies': 'العملات',
  'qy.settings.rates': 'أسعار الصرف',
  'qy.debts.parties': 'الأشخاص',
  'qy.debts.entries': 'الديون والسداد',
  'qy.debts.allocations': 'تخصيص السداد',
  'qy.debts.audit': 'سجل التعديلات',
  'qy.cashbook.entries': 'الصندوق',
  'qy.cashbook.closings': 'إغلاق اليوم',
  'qy.budgets.books': 'الميزانيات',
};

const LABELS: Record<string, string> = {
  name: 'الاسم',
  country: 'البلد',
  createdAt: 'تاريخ الإنشاء',
  defaultCurrency: 'العملة الافتراضية',
  fxBase: 'عملة العرض',
  code: 'العملة',
  minorExponent: 'الخانات العشرية',
  displayDecimals: 'خانات العرض',
  enabled: 'مفعّلة',
  scaledRate: 'السعر (×1,000,000)',
  rateDate: 'تاريخ السعر',
  id: 'المعرّف',
  reference: 'الرقم',
  type: 'النوع',
  partyId: 'الشخص',
  side: 'الجهة',
  currency: 'العملة',
  amountMinor: 'المبلغ',
  entryDate: 'التاريخ',
  dueDate: 'الاستحقاق',
  description: 'الوصف',
  reversesEntryId: 'يلغي',
  correctionOfId: 'يصحّح',
  actor: 'المستخدم',
  purpose: 'الغرض',
  paymentEntryId: 'الدفعة',
  debtEntryId: 'الدين',
  voidedAt: 'أُلغي في',
  origin: 'المصدر',
  isCustomer: 'عميل',
  isSupplier: 'مورد',
  phone: 'الهاتف',
  archivedAt: 'أُرشف في',
  kind: 'النوع',
  category: 'الصنف',
  dateIso: 'التاريخ',
  note: 'ملاحظة',
  cancelled: 'ملغى',
  cancelledAt: 'أُلغي في',
  start: 'من',
  end: 'إلى',
  lines: 'البنود',
  period: 'الفترة',
  budgetedMinor: 'الميزانية',
  responsible: 'المسؤول',
};

/** Keys the CSV leaves out, because they hold a secret or a screen state and not a table. */
const CSV_SKIP = new Set(['qy.settings.prefs', 'qy.ledger.ui']);

export function tableTitle(key: string): string {
  const known = TITLES[key];
  if (known !== undefined) return known;
  const parts = key.split('.');
  return parts[parts.length - 1] ?? key;
}

export function fieldLabel(field: string): string {
  return LABELS[field] ?? field;
}

function slugOf(key: string): string {
  return key.replace(/^qy\./, '').replace(/\./g, '-');
}

function amountCell(value: number, row: Record<string, unknown>): string {
  const currency = typeof row.currency === 'string' ? row.currency : '';
  if (currency === '' || !Number.isInteger(value)) return String(value);
  try {
    return amountTextPlain(minor(value), exponentOf(currency));
  } catch {
    return String(value);
  }
}

function cellValue(field: string, row: Record<string, unknown>): { text: string; isText: boolean } {
  const value = row[field];
  if (value === null || value === undefined) return { text: '', isText: false };
  if (typeof value === 'string') return { text: value, isText: true };
  if (typeof value === 'number') {
    if (field.endsWith('Minor')) return { text: amountCell(value, row), isText: false };
    return { text: String(value), isText: false };
  }
  if (typeof value === 'boolean') return { text: value ? 'نعم' : 'لا', isText: true };
  return { text: JSON.stringify(value), isText: true };
}

/**
 * One CSV cell. Quotes where a quote is needed, and a leading apostrophe on any text a spreadsheet would run
 * as a formula (=, +, -, @): a merchant's note is data, never a command.
 */
export function csvCell(text: string, isText: boolean): string {
  let body = text;
  if (isText && /^[=+\-@\t\r]/.test(body)) body = "'" + body;
  if (/[",\r\n]/.test(body) || /^\s|\s$/.test(body)) return '"' + body.replace(/"/g, '""') + '"';
  return body;
}

function fieldsOf(rows: readonly Record<string, unknown>[]): string[] {
  const fields: string[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (seen.has(key)) continue;
      seen.add(key);
      fields.push(key);
    }
  }
  return fields;
}

/** Excel reads Arabic correctly only with a byte-order mark, and expects CRLF line endings. */
export function toCsv(rows: readonly Record<string, unknown>[]): string {
  const fields = fieldsOf(rows);
  const lines: string[] = [fields.map((field) => csvCell(fieldLabel(field), true)).join(',')];
  for (const row of rows) {
    lines.push(
      fields
        .map((field) => {
          const cell = cellValue(field, row);
          return csvCell(cell.text, cell.isText);
        })
        .join(','),
    );
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}

function asRows(data: unknown): { rows: Record<string, unknown>[]; skipped: number } {
  if (!Array.isArray(data)) {
    if (typeof data === 'object' && data !== null) {
      return { rows: [data as Record<string, unknown>], skipped: 0 };
    }
    return { rows: [], skipped: 0 };
  }
  const rows: Record<string, unknown>[] = [];
  let skipped = 0;
  for (const item of data) {
    if (typeof item === 'object' && item !== null && !Array.isArray(item)) {
      rows.push(item as Record<string, unknown>);
    } else {
      skipped += 1;
    }
  }
  return { rows, skipped };
}

/** Every table in the book that can be written as a spreadsheet, with what it could not read. */
export function tablesOf(snapshot: BookSnapshot): readonly TableExport[] {
  const out: TableExport[] = [];
  for (const store of snapshot.stores) {
    if (CSV_SKIP.has(store.key)) continue;
    const { rows, skipped } = asRows(store.data);
    if (rows.length === 0) continue;
    out.push({
      key: store.key,
      slug: slugOf(store.key),
      title: tableTitle(store.key),
      csv: toCsv(rows),
      rows: rows.length,
      skipped,
    });
  }
  return out;
}

export interface BookFile {
  readonly fileName: string;
  readonly json: string;
  readonly storeCount: number;
  readonly rowCount: number;
}

/** The whole book as one readable JSON file. Not encrypted: the screen says so before it is written. */
export function bookFile(snapshot: BookSnapshot, business: BackupBusiness | null, now: number): BookFile {
  const body = {
    format: 'qybook-plain/1',
    app: 'qayyed-web',
    exportedAt: new Date(now).toISOString(),
    business,
    stores: snapshot.stores,
  };
  return {
    fileName: 'دفتر-قيّد-' + stamp(now) + '.json',
    json: JSON.stringify(body, null, 2),
    storeCount: snapshot.stores.length,
    rowCount: snapshot.rowCount,
  };
}

const SLUG_AR: Record<string, string> = {
  'settings-business': 'بيانات-المتجر',
  'settings-currencies': 'العملات',
  'settings-rates': 'أسعار-الصرف',
  'debts-parties': 'الأشخاص',
  'debts-entries': 'الديون-والسداد',
  'debts-allocations': 'تخصيص-السداد',
  'debts-audit': 'سجل-التعديلات',
  'cashbook-entries': 'الصندوق',
  'cashbook-closings': 'إغلاق-اليوم',
  'budgets-books': 'الميزانيات',
};

export function fileNameForTable(slug: string, now: number): string {
  const arabicSlug = SLUG_AR[slug] ?? arabicFileStem(slug, 'جدول');
  return 'قيّد-' + arabicSlug + '-' + stamp(now) + '.csv';
}

function stamp(now: number): string {
  const date = new Date(now);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return (
    String(date.getFullYear()) +
    pad(date.getMonth() + 1) +
    pad(date.getDate()) +
    '-' +
    pad(date.getHours()) +
    pad(date.getMinutes())
  );
}

/** Rows a restore would bring in, for the summary shown before the swap. */
export function rowsInStores(stores: readonly StoredPayload[]): number {
  let rows = 0;
  for (const store of stores) rows += rowsIn(store.data);
  return rows;
}
