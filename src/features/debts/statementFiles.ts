import * as XLSX from 'xlsx';
import { Sheet, type SheetBand, type SheetCard, type SheetColumn, type SheetFact } from '../reports/sheet';

/**
 * A party's statement as files: the seven columns the screen draws, in the order it draws them.
 *
 * The PDF is a document, not a dump: the sheet module draws the header, the cards, the table and the footer
 * that every report in the app shares, and this file supplies the statement's own words and figures.
 */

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
}

export interface StatementFile {
  readonly heading: string;
  readonly shopName: string;
  readonly registry: string | null;
  readonly partyName: string;
  readonly partyPhone: string | null;
  readonly phoneLabel: string;
  readonly periodLabel: string;
  readonly period: string;
  readonly issuedLabel: string;
  readonly issued: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly summary: StatementSummary;
  readonly summaryLabels: readonly [string, string, string];
  readonly totals: readonly StatementTotal[];
  readonly pageLabel: string;
  readonly activeWord: string;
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
  const facts: SheetFact[] = [];
  if (file.partyPhone !== null && file.partyPhone.trim() !== '') {
    facts.push({ label: file.phoneLabel, value: file.partyPhone });
  }
  facts.push({ label: file.periodLabel, value: file.period }, { label: file.issuedLabel, value: file.issued });

  const sheet = await Sheet.create(
    { brand: file.shopName, brandLine: file.registry, title: file.heading, subtitle: file.partyName, facts },
    { line: file.footerLine, pageLabel: file.pageLabel, signature: file.signature, issue: file.issued },
  );

  const cards: SheetCard[] = [
    { label: file.summaryLabels[0], value: file.summary.debt, accent: 'teal' },
    { label: file.summaryLabels[1], value: file.summary.paid, accent: 'ink' },
    {
      label: file.summaryLabels[2],
      value: file.summary.balance,
      accent: 'teal',
      chip:
        file.summary.state === ''
          ? undefined
          : { text: file.summary.state, tone: file.summary.settled ? 'ok' : 'due' },
    },
  ];
  sheet.start(cards);

  const columns: SheetColumn[] = [
    { title: file.columns[0] ?? '', width: 66 },
    { title: file.columns[1] ?? '', width: 72 },
    { title: file.columns[2] ?? '', width: 232, align: 'right' },
    { title: file.columns[3] ?? '', width: 88 },
    { title: file.columns[4] ?? '', width: 92 },
    { title: file.columns[5] ?? '', width: 118 },
    { title: file.columns[6] ?? '', width: 90 },
  ];
  const tones = file.rows.map((row) => ((row[6] ?? '') === file.activeWord ? 'ok' : 'grey') as 'ok' | 'grey');
  sheet.table(columns, file.rows, tones);

  const bands: SheetBand[] = file.totals.map((total) => ({
    label: total.label,
    cells: { 3: total.debt, 4: total.paid, 5: total.balance },
    chip:
      file.summary.state === ''
        ? undefined
        : { text: file.summary.state, tone: file.summary.settled ? 'ok' : 'due' },
  }));
  sheet.bands(bands);
  return sheet.finish();
}
