import * as XLSX from 'xlsx';
import { allAmountsLabel, currencyLabel, formatDay } from './format';
import { formatIn, type Minor } from '../../domain/money';
import { Sheet, type SheetBand, type SheetCard, type SheetColumn, type SheetFact } from '../reports/sheet';

/**
 * A party's statement as files: the seven columns the screen draws, in the order it draws them.
 *
 * The PDF is a document, not a dump: the sheet module draws the header, the cards, the table and the footer
 * that every report in the app shares, and this file supplies the statement's own words and figures.
 */

/**
 * The columns the blocks under the table sit on: the name on «الوصف», the figure on «صافي الدين», so the blocks
 * read as the table continuing rather than a list stretched across the page.
 */
const GUIDES = { label: 1, value: 4 };

export interface StatementTotal {
  readonly currency: string;
  readonly label: string;
  readonly debt: string;
  readonly paid: string;
  readonly balance: string;
}

/** The three figures the reader wants before the rows: what was charged, what was paid, what is left. */
export interface StatementSummary {
  readonly debt: string;
  readonly paid: string;
  readonly balance: string;
  readonly state: string;
  readonly settled: boolean;
  readonly stateTone: 'ok' | 'due';
}

export interface StatementFile {
  readonly heading: string;
  readonly shopName: string;
  readonly registry: string | null;
  readonly reference: string;
  readonly referenceLabel: string;
  /** The code's own words: the reference, the issue date and the app, and nothing else. */
  readonly qrCaption: string;
  readonly partyName: string;
  readonly customerLabel: string;
  readonly partyPhone: string | null;
  readonly phoneLabel: string;
  readonly periodLabel: string;
  readonly period: string;
  readonly issuedLabel: string;
  readonly issued: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly summary: StatementSummary;
  /** What the account stood at before the first row, and the arithmetic that carries it to the closing figure. */
  readonly opening: string;
  readonly reconciliation: readonly { readonly label: string; readonly value: string }[];
  /** What was cancelled: money that is no longer owed, kept off the totals and named on its own line. */
  readonly cancelled: number;
  readonly cancelledDebt: number;
  readonly cancelledPayment: number;
  readonly cancelledDebtLabel: string;
  readonly cancelledPaymentLabel: string;
  readonly cancelledLabel: string;
  readonly cancelledFigure: string;
  readonly summaryLabels: readonly [string, string, string];
  readonly totals: readonly StatementTotal[];
  readonly pageLabel: string;
  readonly activeWord: string;
  readonly cancelledWord: string;
  /** The cancelled entries, one line each: what went away and why. Context, so it never touches the totals. */
  readonly audit: readonly { readonly label: string; readonly value: string }[];
  readonly auditTitle: string;
  /** The label the reconciliation block wears, the way the screen writes it. */
  readonly reconciliationTitle: string;
  /** The same figures over the window before this one, so the reader has a yardstick. */
  readonly previousPeriod: { readonly label: string; readonly value: string } | null;
  readonly reversalWord: string;
  readonly totalWord: string;
  readonly footerLine: string;
  readonly signature: string;
}

/** The statement as a workbook: one sheet, a header row, a column width that fits Arabic. */
export function statementXlsx(file: StatementFile): Uint8Array {
  const head = [...file.columns];
  const body = file.rows.map((row) => [...row]);
  const tail = file.totals.map((total) => [total.label, '', '', total.debt, total.paid, total.balance, '']);
  const sheet = XLSX.utils.aoa_to_sheet([[file.partyName], head, ...body, ...tail]);
  sheet['!cols'] = head.map(() => ({ wch: 18 }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'كشف');
  const out = XLSX.write(book, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(out);
}

export async function statementPdf(file: StatementFile): Promise<Uint8Array> {
  // The customer opens the facts, the way the reference sheet sets them; the number follows the phone.
  const facts: SheetFact[] = [{ label: file.customerLabel, value: file.partyName }];
  if (file.partyPhone !== null && file.partyPhone.trim() !== '') {
    facts.push({ label: file.phoneLabel, value: file.partyPhone });
  }
  facts.push(
    { label: file.referenceLabel, value: file.reference },
    { label: file.periodLabel, value: file.period },
    { label: file.issuedLabel, value: formatDay(file.issued) },
    { label: allAmountsLabel(file.totals[0]?.currency ?? 'YER'), value: '' },
  );

  const sheet = await Sheet.create(
    {
      brand: file.shopName,
      brandLine: file.registry,
      title: file.heading,
      subtitle: null,
      facts,
      qr: { payload: 'QAYYED|STATEMENT|' + file.reference + '|' + file.issued, caption: file.qrCaption },
    },
    { line: file.footerLine, pageLabel: file.pageLabel, signature: file.signature, issue: file.issued },
  );

  // The currency's whole name is written beside every figure, smaller: the number is what the card is for.
  const money = currencyLabel(file.totals[0]?.currency ?? 'YER');
  const bare = (text: string): string => text.replace(' ' + money, '');
  const cards: SheetCard[] = [
    { label: file.summaryLabels[0], value: bare(file.summary.debt), unit: money, accent: 'ink' },
    { label: file.summaryLabels[1], value: bare(file.summary.paid), unit: money, accent: 'ink' },
    {
      label: file.summaryLabels[2],
      value: bare(file.summary.balance),
      unit: money,
      accent: 'ink',
      chip:
        file.summary.state === ''
          ? undefined
          : { text: file.summary.state, tone: file.summary.stateTone },
    },
  ];
  sheet.start(cards);

  // The currency's whole name is long: it is written once, in the money columns' headings, and the cells keep
  // their figures alone.
  const columns: SheetColumn[] = [
    { title: file.columns[0] ?? '', width: 62 },
    { title: file.columns[1] ?? '', width: 205, align: 'right' },
    { title: file.columns[2] ?? '', width: 100, numeric: true },
    { title: file.columns[3] ?? '', width: 100, numeric: true },
    { title: file.columns[4] ?? '', width: 110, numeric: true },
    { title: file.columns[5] ?? '', width: 100 },
  ];
  // The currency rides with every figure, the way the reference sheet sets it; a normal row's state is a plain
  // word, and only a row something happened to gets a pill.
  // The cells are figures alone: the currency is named once, in the header, instead of on every row.
  const rows = file.rows;
  // A cancelled entry keeps its figure but wears the cancelled colour and a strike; a reversal is its own state.
  const tones = file.rows.map((row) => {
    const state = row[5] ?? '';
    // Only the three words the sheet knows carry a dot: an opening line, or a dash, is not a state.
    if (state === file.activeWord || state.trim() === '' || state === '—') return null;
    if (state === file.cancelledWord) return 'due' as const;
    if (state === file.reversalWord) return 'warn' as const;
    return null;
  });
  const struck = file.rows.map((row) => (row[5] ?? '') === file.cancelledWord);
  const tail = 40 + (file.totals.length + (file.cancelledDebt > 0 ? 1 : 0) + (file.cancelledPayment > 0 ? 1 : 0)) * 30;
  sheet.table(columns, rows, tones, tail + (file.reconciliation.length > 0 ? 34 : 0), struck);

  const amount = (minor: number): string => formatIn(file.totals[0]?.currency ?? 'YER', Math.abs(minor) as Minor);
  const cancelled: SheetBand[] = [];
  if (file.cancelledDebt > 0) {
    cancelled.push({ label: file.cancelledDebtLabel, cells: { 5: amount(file.cancelledDebt) + ' ' + money } });
  }
  if (file.cancelledPayment > 0) {
    cancelled.push({ label: file.cancelledPaymentLabel, cells: { 5: amount(file.cancelledPayment) + ' ' + money } });
  }
  // One label on the closing row, and nothing written in the middle of it: the row is a single sentence.
  const bands: SheetBand[] = file.totals.map((total) => ({
    label: total.label,
    cells: { 2: total.debt, 3: total.paid, 4: total.balance },
    chip: file.summary.state === '' ? undefined : { text: file.summary.state, tone: file.summary.stateTone },
  }));
  sheet.bands(bands);
  // The cancelled entries first, as their own block: a reader asking "what did I cancel" wants the list,
  // not a total.
  if (file.audit.length > 0) {
    sheet.block(file.auditTitle, file.audit.map((line) => ({ label: line.label, value: bare(line.value) })), GUIDES);
  }
  // What was cancelled is context, not a row of the ledger: it sits in the reference box with the rest of it.
  const notes = [...file.reconciliation];
  if (file.previousPeriod !== null) notes.push(file.previousPeriod);
  for (const band of cancelled) {
    const figure = band.cells[5] ?? '';
    if (figure !== '') notes.push({ label: band.label, value: figure });
  }
  sheet.block(file.reconciliationTitle, notes.map((line) => ({ label: line.label, value: bare(line.value) })), GUIDES);
  return sheet.finish();
}
