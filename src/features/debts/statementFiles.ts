import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { base64, shaped } from '../cashbook/reportFiles';

/**
 * A party's statement as files. The same eight columns the screen draws, right to left, with the app's Arabic
 * face embedded in the PDF: a document that names a font the reader does not have prints squares.
 */

export interface StatementFile {
  readonly title: string;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

/** The statement as a workbook: one sheet, a header row, a column width that fits Arabic. */
export function statementXlsx(file: StatementFile): Uint8Array {
  const sheet = XLSX.utils.aoa_to_sheet([[...file.columns], ...file.rows.map((row) => [...row])]);
  sheet['!cols'] = file.columns.map(() => ({ wch: 18 }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'كشف');
  const out = XLSX.write(book, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(out);
}

/** The statement as a PDF: the title, the eight columns, one row each, right to left. */
export async function statementPdf(file: StatementFile): Promise<Uint8Array> {
  const response = await fetch('/fonts/noto_naskh_regular.ttf');
  const font = base64(await response.arrayBuffer());

  // Landscape: eight Arabic columns do not fit a portrait page without shrinking them to nothing.
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  doc.addFileToVFS('noto_naskh.ttf', font);
  doc.addFont('noto_naskh.ttf', 'NotoNaskh', 'normal');
  doc.setFont('NotoNaskh');

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 32;
  const widths = [64, 70, 190, 76, 76, 96, 76, 48];
  const columnX = (index: number): number => {
    let x = pageWidth - margin;
    for (let step = 0; step < index; step += 1) x -= widths[step] ?? 0;
    return x;
  };

  let y = margin;
  doc.setFontSize(14);
  doc.text(shaped(file.title), pageWidth - margin, y, { align: 'right' });
  y += 22;

  doc.setFontSize(9);
  file.columns.forEach((column, index) => doc.text(shaped(column), columnX(index), y, { align: 'right' }));
  y += 6;
  doc.line(margin, y, pageWidth - margin, y);
  y += 12;

  for (const row of file.rows) {
    if (y > pageHeight - margin) {
      doc.addPage();
      y = margin;
    }
    row.forEach((text, index) => {
      // The Latin face carries the hyphen and the digits: an Arabic face has no hyphen glyph, and a date drawn
      // through it stops at the first dash.
      if (!/[\u0600-\u06FF]/.test(text)) {
        doc.setFont('helvetica');
        doc.text(text, columnX(index), y, { align: 'right' });
        doc.setFont('NotoNaskh');
        return;
      }
      doc.text(shaped(text), columnX(index), y, { align: 'right' });
    });
    y += 15;
  }

  return new Uint8Array(doc.output('arraybuffer') as ArrayBuffer);
}
