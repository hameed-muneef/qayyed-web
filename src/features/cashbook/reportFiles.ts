import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { ArabicShaper } from 'arabic-persian-reshaper';
import { REPORT_COLUMNS, type ReportLine } from './report';

/**
 * The cashbook report as files: a spreadsheet and a PDF, both real files a merchant can send to someone.
 *
 * The PDF carries its own Arabic font (the app's Tajawal, embedded in the file), because a PDF that names a font
 * the reader does not have prints squares. Arabic is shaped into its joined forms before it is drawn: a PDF
 * library places glyphs one by one, so the joining has to be done here.
 */

/**
 * Arabic as the PDF draws it: joined forms, right to left. The shaper also turns أ/إ/آ into presentation forms a
 * font may not carry, so those three letters are held aside and put back as themselves.
 */
export function shaped(text: string): string {
  // A string with no Arabic in it is left alone: the shaper rewrites digits and hyphens too, and a date drawn
  // through it loses everything after its first group.
  if (!/[\u0600-\u06FF]/.test(text)) return text;
  const held = text
    .replace(/\u0623/g, '\uE001')
    .replace(/\u0625/g, '\uE002')
    .replace(/\u0622/g, '\uE003');
  return ArabicShaper.convertArabic(held)
    .split('\uE001')
    .join('\u0623')
    .split('\uE002')
    .join('\u0625')
    .split('\uE003')
    .join('\u0622');
}

export function base64(bytes: ArrayBuffer): string {
  let binary = '';
  const view = new Uint8Array(bytes);
  for (let index = 0; index < view.length; index += 1) binary += String.fromCharCode(view[index] ?? 0);
  return btoa(binary);
}

/** The report as an Excel workbook: one sheet, the report's columns in its order, a header row. */
export function toXlsx(lines: readonly ReportLine[]): Uint8Array {
  const head = [...REPORT_COLUMNS];
  const body = lines.map((line) => [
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
  ]);
  const sheet = XLSX.utils.aoa_to_sheet([head, ...body]);
  sheet['!cols'] = head.map(() => ({ wch: 18 }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'الصندوق');
  const out = XLSX.write(book, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Uint8Array(out);
}

export const PDF_COLUMNS = ['التاريخ', 'التصنيف', 'البيان', 'المصدر', 'المبلغ'] as const;

/**
 * The report as a PDF: the columns التاريخ / التصنيف / البيان / المصدر / المبلغ, right to left, with the app's
 * own Arabic font inside the file.
 */
export async function toPdf(lines: readonly ReportLine[], title: string): Promise<Uint8Array> {
  // Noto Sans Arabic carries the joined forms the shaper produces; Tajawal does not, and a glyph the file lacks
  // is a letter missing from the page.
  const response = await fetch('/fonts/noto_naskh_regular.ttf');
  const font = base64(await response.arrayBuffer());

  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  doc.addFileToVFS('noto_naskh.ttf', font);
  doc.addFont('noto_naskh.ttf', 'NotoNaskh', 'normal');
  doc.setFont('NotoNaskh');

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 40;
  const columns = PDF_COLUMNS;
  const widths = [90, 110, 180, 110, 80];
  // Right to left: the first column starts at the right edge and each one moves left.
  const columnX = (index: number): number => {
    let x = pageWidth - margin;
    for (let step = 0; step < index; step += 1) x -= widths[step] ?? 0;
    return x;
  };

  let y = margin;
  doc.setFontSize(14);
  doc.text(shaped(title), pageWidth - margin, y, { align: 'right' });
  y += 24;

  doc.setFontSize(10);
  columns.forEach((column, index) => {
    doc.text(shaped(column), columnX(index), y, { align: 'right' });
  });
  y += 6;
  doc.line(margin, y, pageWidth - margin, y);
  y += 14;

  for (const line of lines) {
    const cells = [line.dateIso, line.category, line.subject, line.source, line.income || line.expense];
    if (y > doc.internal.pageSize.getHeight() - margin) {
      doc.addPage();
      y = margin;
    }
    cells.forEach((text, index) => {
      // The date is digits and plain hyphens, and the embedded Arabic face has no hyphen glyph: drawing it with
      // that face stopped the date at the first dash. The built-in Latin face carries the hyphen, so the date is
      // a date on the page (2026-12-20), and every other cell keeps the Arabic face.
      if (index === 0) {
        doc.setFont('helvetica');
        doc.text(text, columnX(index), y, { align: 'right' });
        doc.setFont('NotoNaskh');
        return;
      }
      // No maxWidth: a text cut after its first word is not that text, and the columns are already sized.
      doc.text(shaped(text), columnX(index), y, { align: 'right' });
    });
    y += 16;
  }

  const out = doc.output('arraybuffer') as ArrayBuffer;
  return new Uint8Array(out);
}
