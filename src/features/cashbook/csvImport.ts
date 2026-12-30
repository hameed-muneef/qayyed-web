/**
 * Smart CSV / Excel Importer ("استيراد البيانات من Excel / CSV").
 *
 * Pure offline parser supporting UTF-8 BOM, Arabic/English headers, comma & semicolon delimiters,
 * quoted fields, auto column-mapping, row validation via `parseAmountIn`, and safe batch import.
 */

import { CURRENCIES } from '../../domain/currencies';
import { parseAmountIn, type Minor } from '../../domain/money';
import type { CashKind } from '../../domain/types';
import { isIsoDate } from '../../lib/dates';
import type { CashMethod } from './store';

export interface CsvParsedTable {
  readonly headers: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

export interface CsvColumnMapping {
  readonly dateCol: number;
  readonly kindCol: number;
  readonly amountCol: number;
  readonly categoryCol: number;
  readonly currencyCol: number;
  readonly methodCol: number;
  readonly noteCol: number;
}

export interface CsvImportCandidate {
  readonly rowIndex: number;
  readonly valid: boolean;
  readonly reason: string | null;
  readonly dateIso: string;
  readonly kind: CashKind;
  readonly amountText: string;
  readonly amountMinor: Minor | null;
  readonly currency: string;
  readonly category: string;
  readonly method: CashMethod;
  readonly note: string;
}

function detectDelimiter(firstLine: string): ',' | ';' | '\t' {
  const commas = (firstLine.match(/,/g) ?? []).length;
  const semis = (firstLine.match(/;/g) ?? []).length;
  const tabs = (firstLine.match(/\t/g) ?? []).length;
  if (tabs > commas && tabs > semis) return '\t';
  if (semis > commas) return ';';
  return ',';
}

export function parseCsvText(raw: string): CsvParsedTable {
  const cleaned = raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  const firstNewline = cleaned.indexOf('\n');
  const firstLine = firstNewline === -1 ? cleaned : cleaned.slice(0, firstNewline);
  const delim = detectDelimiter(firstLine);

  const allRows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i]!;
    const next = cleaned[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((c) => c !== '')) allRows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((c) => c !== '')) allRows.push(row);

  if (allRows.length === 0) return { headers: [], rows: [] };
  const headers = allRows[0] ?? [];
  return { headers, rows: allRows.slice(1) };
}

function findHeader(headers: readonly string[], keywords: readonly string[]): number {
  const lowered = headers.map((h) => h.trim().toLowerCase());
  for (const kw of keywords) {
    const idx = lowered.findIndex((h) => h.includes(kw));
    if (idx !== -1) return idx;
  }
  return -1;
}

export function guessCsvMapping(headers: readonly string[]): CsvColumnMapping {
  return {
    dateCol: findHeader(headers, ['التاريخ', 'تاريخ', 'date', 'day']),
    kindCol: findHeader(headers, ['النوع', 'نوع', 'kind', 'type', 'حركة']),
    amountCol: findHeader(headers, ['المبلغ', 'مبلغ', 'القيمة', 'amount', 'value', 'total']),
    categoryCol: findHeader(headers, ['التصنيف', 'الفئة', 'البند', 'category', 'label']),
    currencyCol: findHeader(headers, ['العملة', 'عملة', 'currency', 'cur']),
    methodCol: findHeader(headers, ['الطريقة', 'وسيلة', 'الدفع', 'method', 'channel']),
    noteCol: findHeader(headers, ['ملاحظة', 'البيان', 'الوصف', 'note', 'desc', 'memo']),
  };
}

function normalizeDate(raw: string, fallbackIso: string): string | null {
  const s = raw.trim();
  if (s === '') return fallbackIso;
  if (isIsoDate(s)) return s;
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2]!.padStart(2, '0')}-${dmy[1]!.padStart(2, '0')}`;
    if (isIsoDate(iso)) return iso;
  }
  const ymdSlash = /^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/.exec(s);
  if (ymdSlash) {
    const iso = `${ymdSlash[1]}-${ymdSlash[2]!.padStart(2, '0')}-${ymdSlash[3]!.padStart(2, '0')}`;
    if (isIsoDate(iso)) return iso;
  }
  return null;
}

function normalizeKind(raw: string, amountRaw: string): CashKind {
  const s = raw.trim().toLowerCase();
  if (
    s.includes('دخل') ||
    s.includes('إيراد') ||
    s.includes('ايراد') ||
    s.includes('مبيعات') ||
    s.includes('قبض') ||
    s === 'income' ||
    s === 'in' ||
    s === 'credit' ||
    s === '+'
  ) {
    return 'INCOME';
  }
  if (
    s.includes('مصروف') ||
    s.includes('صرف') ||
    s.includes('شراء') ||
    s === 'expense' ||
    s === 'out' ||
    s === 'debit' ||
    s === '-'
  ) {
    return 'EXPENSE';
  }
  if (amountRaw.trim().startsWith('-')) return 'EXPENSE';
  return 'EXPENSE';
}

function normalizeMethod(raw: string): CashMethod {
  const s = raw.trim().toLowerCase();
  if (s.includes('بنك') || s.includes('تحويل') || s.includes('transfer') || s.includes('bank'))
    return 'transfer';
  if (s.includes('بطاق') || s.includes('card')) return 'card';
  if (s.includes('شيك') || s.includes('cheque') || s.includes('check')) return 'cheque';
  if (s.includes('محفظ') || s.includes('wallet')) return 'wallet';
  return 'cash';
}

function normalizeCurrency(raw: string, defaultCurrency: string): string {
  const up = raw.trim().toUpperCase();
  if (CURRENCIES.some((c) => c.code === up)) return up;
  const byAr = CURRENCIES.find((c) => raw.trim().includes(c.nameAr));
  return byAr?.code ?? defaultCurrency;
}

export function buildCsvImportCandidates(input: {
  readonly rows: readonly (readonly string[])[];
  readonly mapping: CsvColumnMapping;
  readonly defaultCurrency: string;
  readonly defaultDateIso: string;
}): readonly CsvImportCandidate[] {
  const cell = (r: readonly string[], idx: number): string => (idx >= 0 ? (r[idx] ?? '').trim() : '');

  return input.rows.map((r, idx) => {
    const rawDate = cell(r, input.mapping.dateCol);
    const rawKind = cell(r, input.mapping.kindCol);
    const rawAmount = cell(r, input.mapping.amountCol);
    const rawCat = cell(r, input.mapping.categoryCol);
    const rawCur = cell(r, input.mapping.currencyCol);
    const rawMethod = cell(r, input.mapping.methodCol);
    const rawNote = cell(r, input.mapping.noteCol);

    const dateIso = normalizeDate(rawDate, input.defaultDateIso);
    const currency = normalizeCurrency(rawCur, input.defaultCurrency);
    const kind = normalizeKind(rawKind, rawAmount);
    const strippedAmount = rawAmount.replace(/[,\s٬،]/g, '');
    const isNegativeAmount = strippedAmount.startsWith('-');
    const unsignedAmount =
      strippedAmount.startsWith('-') || strippedAmount.startsWith('+')
        ? strippedAmount.slice(1)
        : strippedAmount;
    const amountMinor = unsignedAmount !== '' ? parseAmountIn(currency, unsignedAmount) : null;
    const category =
      rawCat !== '' ? rawCat.slice(0, 48) : kind === 'INCOME' ? 'إيرادات مستوردة' : 'مصروفات مستوردة';
    const method = normalizeMethod(rawMethod);
    const note = rawNote.slice(0, 140);

    let reason: string | null = null;
    if (isNegativeAmount && kind === 'INCOME') {
      reason = 'مبلغ سالب مع نوع دخل';
    } else if (amountMinor === null || amountMinor <= 0) {
      reason = 'مبلغ غير صالح';
    } else if (dateIso === null) {
      reason = 'تاريخ غير صالح';
    } else if (dateIso > input.defaultDateIso) {
      reason = 'تاريخ مستقبلي';
    }

    const cleanAmount = unsignedAmount;

    return {
      rowIndex: idx + 1,
      valid: reason === null,
      reason,
      dateIso: dateIso ?? input.defaultDateIso,
      kind,
      amountText: cleanAmount,
      amountMinor,
      currency,
      category,
      method,
      note,
    };
  });
}
