import { formatIn, type Minor } from '../../domain/money';
import type { CashSource } from '../../domain/types';
import type { CashRow } from './store';

/**
 * The cashbook's report, as a table the merchant can hand to someone (CashbookExport.kt on main).
 *
 * The source column says where a row came from: a row the merchant typed is «يدوي», and a row the ledger
 * mirrored is «تلقائي · عميل» or «تلقائي · مورد». The personal book has no customers and no suppliers, so it
 * says «تلقائي» alone. The column is in the CSV, the XLSX and the PDF; the plain-text file leaves it out.
 */

export const REPORT_COLUMNS = [
  'العملة',
  'التاريخ',
  'النوع',
  'التصنيف',
  'المصدر',
  'الاسم أو ملاحظة',
  'مدخول',
  'مصروف',
  'الصافي',
  'حالة الصافي',
] as const;

/** The source of one row, in the book's own words. */
export function sourceLabel(source: CashSource, personal: boolean): string {
  if (source === 'MANUAL') return 'يدوي';
  if (personal) return 'تلقائي';
  return source === 'AUTO_CUSTOMER' ? 'تلقائي · عميل' : 'تلقائي · مورد';
}

/** The state of a row's net: a settled row says so instead of standing at zero with no word. */
function netState(net: number): string {
  if (net === 0) return 'مصفى';
  return net > 0 ? 'دخل' : 'مصروف';
}

export interface ReportLine {
  readonly currency: string;
  readonly dateIso: string;
  readonly kindWord: string;
  readonly category: string;
  readonly source: string;
  readonly subject: string;
  readonly income: string;
  readonly expense: string;
  readonly net: string;
  readonly netState: string;
}

/** Every row of the book as the report shows it: one line each, cancelled rows marked as cancelled. */
export function reportLines(rows: readonly CashRow[], personal: boolean): readonly ReportLine[] {
  return rows.map((row) => {
    const source = sourceLabel((row as CashRow & { source?: CashSource }).source ?? 'MANUAL', personal);
    const income = row.kind === 'INCOME' ? row.amountMinor : (0 as Minor);
    const expense = row.kind === 'EXPENSE' ? row.amountMinor : (0 as Minor);
    const net = (income - expense) as number;
    return {
      currency: row.currency,
      dateIso: row.dateIso,
      kindWord: row.cancelled ? 'ملغاة' : row.kind === 'INCOME' ? 'دخل' : 'مصروف',
      category: row.category,
      source,
      subject: row.party ?? row.note ?? '',
      income: row.kind === 'INCOME' ? formatIn(row.currency, row.amountMinor) : '',
      expense: row.kind === 'EXPENSE' ? formatIn(row.currency, row.amountMinor) : '',
      net: formatIn(row.currency, Math.abs(net) as Minor),
      netState: netState(net),
    };
  });
}

function cell(text: string): string {
  // A cell that could be read as a formula, or that holds a comma or a quote, is quoted and prefixed.
  const safe = /^[=+\-@]/.test(text) ? "'" + text : text;
  return '"' + safe.split('"').join('""') + '"';
}

export function toReportCsv(lines: readonly ReportLine[]): string {
  const rows: string[] = [REPORT_COLUMNS.map(cell).join(',')];
  for (const line of lines) {
    rows.push(
      [
        line.currency,
        line.dateIso,
        line.kindWord,
        line.category,
        line.source,
        line.subject,
        line.income,
        line.expense,
        line.net,
        line.netState,
      ]
        .map(cell)
        .join(','),
    );
  }
  return rows.join('\r\n') + '\r\n';
}

/** The plain-text report: the same lines, tab-separated, with no source column. */
export function toReportTxt(lines: readonly ReportLine[]): string {
  const head = REPORT_COLUMNS.filter((column) => column !== 'المصدر');
  const rows: string[] = [head.join('\t')];
  for (const line of lines) {
    rows.push(
      [
        line.currency,
        line.dateIso,
        line.kindWord,
        line.category,
        line.subject,
        line.income,
        line.expense,
        line.net,
        line.netState,
      ].join('\t'),
    );
  }
  return rows.join('\r\n') + '\r\n';
}
