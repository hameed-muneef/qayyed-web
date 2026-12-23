import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { base64, shaped } from '../cashbook/reportFiles';

/**
 * A party's statement as files: the eight columns the screen draws, in the order it draws them.
 *
 * The PDF is a document, not a dump: the app's mark and the party's name at the top, the period it covers and
 * the day it was issued, a table that uses the page, the currency beside every amount, and the closing balance.
 * Arabic is shaped into its joined forms before it is drawn, and the app's own face is embedded in the file.
 */

export interface StatementTotal {
  readonly currency: string;
  readonly label: string;
  readonly debt: string;
  readonly paid: string;
  readonly balance: string;
}

export interface StatementFile {
  readonly heading: string;
  readonly partyName: string;
  readonly periodLabel: string;
  readonly period: string;
  readonly issuedLabel: string;
  readonly issued: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly totals: readonly StatementTotal[];
  readonly totalLabel: string;
  readonly pageLabel: string;
  readonly balanceLabel: string;
  readonly reversedNote: string | null;
}

/** The statement as a workbook: one sheet, a header row, a column width that fits Arabic. */
export function statementXlsx(file: StatementFile): Uint8Array {
  const head = [...file.columns];
  const body = file.rows.map((row) => [...row]);
  const tail = file.totals.map((total) => [total.label, '', '', total.debt, total.paid, total.balance, '', '']);
  const sheet = XLSX.utils.aoa_to_sheet([[file.partyName], head, ...body, ...tail]);
  sheet['!cols'] = head.map(() => ({ wch: 18 }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'كشف');
  const out = XLSX.write(book, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(out);
}

async function logoData(): Promise<string | null> {
  try {
    const response = await fetch('/assets/logo_icon.png');
    if (!response.ok) return null;
    const buffer = await response.arrayBuffer();
    return 'data:image/png;base64,' + base64(buffer);
  } catch {
    return null;
  }
}

/** The statement as a PDF on one landscape page per screenful of rows. */
export async function statementPdf(file: StatementFile): Promise<Uint8Array> {
  const [fontResponse, logo] = await Promise.all([fetch('/fonts/noto_naskh_regular.ttf'), logoData()]);
  const font = base64(await fontResponse.arrayBuffer());

  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.addFileToVFS('noto_naskh.ttf', font);
  doc.addFont('noto_naskh.ttf', 'NotoNaskh', 'normal');
  doc.setFont('NotoNaskh');

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 36;
  const right = pageWidth - margin;
  const usable = pageWidth - margin * 2;

  // The table uses the page: eight columns sized to their content, right to left.
  const widths = [64, 68, 186, 82, 84, 108, 82, 62].map((width) => (width * usable) / 736);
  const columnX = (index: number): number => {
    let x = right;
    for (let step = 0; step < index; step += 1) x -= widths[step] ?? 0;
    return x;
  };
  const columnCentre = (index: number): number => columnX(index) - (widths[index] ?? 0) / 2;

  const header = (): number => {
    let y = margin;
    if (logo !== null) doc.addImage(logo, 'PNG', right - 34, y - 6, 34, 34);
    doc.setFontSize(9);
    doc.setTextColor(110);
    doc.text(shaped(file.heading), right - 44, y + 8, { align: 'right' });
    doc.setFontSize(15);
    doc.setTextColor(15);
    doc.text(shaped(file.partyName), right - 44, y + 26, { align: 'right' });
    // A label in Arabic and its value in digits: the shaper rewrites digits and hyphens, so the two are drawn
    // separately and the value keeps its own face.
    doc.setFontSize(9);
    doc.setTextColor(110);
    const line = (label: string, value: string, baseline: number): number => {
      doc.setFont('NotoNaskh');
      doc.text(shaped(label), right - 44, baseline, { align: 'right' });
      doc.setFont('helvetica');
      doc.text(value, right - 44, baseline + 11, { align: 'right' });
      return baseline + 11;
    };
    let cursor = line(file.periodLabel, file.period, y + 40);
    cursor = line(file.issuedLabel, file.issued, cursor + 14);
    y = cursor;
    y += 64;
    doc.setDrawColor(210);
    doc.line(margin, y, right, y);
    return y + 16;
  };

  let y = header();

  const tableHead = (): void => {
    // Every shaped string is drawn with the Arabic face: the header line above leaves the Latin one selected.
    doc.setFont('NotoNaskh');
    doc.setFontSize(8.5);
    doc.setTextColor(90);
    file.columns.forEach((column, index) => {
      doc.setFont('NotoNaskh');
      doc.text(shaped(column), columnCentre(index), y, { align: 'center' });
    });
    y += 5;
    doc.setDrawColor(180);
    doc.line(margin, y, right, y);
    y += 13;
  };

  const footer = (): void => {
    y += 6;
    doc.setDrawColor(210);
    doc.line(margin, y, right, y);
    y += 14;
    doc.setFontSize(9);
    doc.setTextColor(15);
    for (const total of file.totals) {
      doc.setFont('NotoNaskh');
      doc.text(shaped(total.label), right, y, { align: 'right' });
      for (const [index, value] of [
        [3, total.debt],
        [4, total.paid],
        [5, total.balance],
      ] as const) {
        doc.setFont('NotoNaskh');
        doc.text(shaped(value), columnCentre(index), y, { align: 'center' });
      }
      y += 13;
    }
    if (file.reversedNote !== null) {
      doc.setFontSize(8);
      doc.setTextColor(120);
      doc.setFont('NotoNaskh');
      doc.text(shaped(file.reversedNote), right, y + 4, { align: 'right' });
    }
  };

  tableHead();
  doc.setFontSize(8.5);
  doc.setTextColor(25);
  for (const row of file.rows) {
    if (y > pageHeight - margin - 40) {
      doc.addPage();
      y = header();
      tableHead();
      doc.setFontSize(8.5);
      doc.setTextColor(25);
    }
    row.forEach((text, index) => {
      // Digits and hyphens have no glyph in the Arabic face: those cells are drawn with the Latin one.
      if (!/[\u0600-\u06FF]/.test(text)) {
        doc.setFont('helvetica');
        doc.text(text, columnCentre(index), y, { align: 'center' });
        doc.setFont('NotoNaskh');
        return;
      }
      doc.setFont('NotoNaskh');
      doc.text(shaped(text), columnCentre(index), y, { align: 'center' });
    });
    y += 6;
    doc.setDrawColor(232);
    doc.line(margin, y, right, y);
    y += 10;
  }
  footer();

  const pages = doc.getNumberOfPages();
  for (let index = 1; index <= pages; index += 1) {
    doc.setPage(index);
    doc.setFont('NotoNaskh');
    doc.setFontSize(8);
    doc.setTextColor(130);
    doc.text(shaped('قيّد'), right, pageHeight - 18, { align: 'right' });
    // The word is Arabic and the numbers are not: each is drawn with the face that has its glyphs.
    doc.setFont('NotoNaskh');
    doc.text(shaped(file.pageLabel), pageWidth / 2 + 18, pageHeight - 18, { align: 'center' });
    doc.setFont('helvetica');
    doc.text(String(index) + ' / ' + String(pages), pageWidth / 2 - 10, pageHeight - 18, { align: 'center' });
    doc.text(file.issued, margin, pageHeight - 18, { align: 'left' });
    doc.setDrawColor(220);
    doc.line(margin, pageHeight - 28, right, pageHeight - 28);
  }

  return new Uint8Array(doc.output('arraybuffer') as ArrayBuffer);
}
