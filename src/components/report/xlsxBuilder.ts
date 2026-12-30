/**
 * Zero-dependency OpenXML RTL Excel (.xlsx) generator for Qayyed ("قيّد").
 *
 * Produces genuine `.xlsx` workbooks (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`)
 * using a pure TypeScript ZIP STORE writer (with standard IEEE CRC-32) so Excel, Google Sheets,
 * LibreOffice Calc, and Apple Numbers open every report with:
 *  - Right-to-Left (`rightToLeft="1"`) worksheet layout
 *  - Styled Deep Navy (`#1E3A5F`) title banner and table headers, clean slate section headers, zebra tables, and bold totals
 *  - Auto-sized column widths and clean numeric formatting (`#,##0` for whole numbers, `#,##0.00` when decimals exist)
 *  - Live Excel `=SUM(...)` formulas on numeric total rows
 *  - Separate worksheets per currency so currencies are NEVER mixed
 */

import type { StatementFile } from '../../features/debts/statementFiles';
import type { UnifiedReportDocument } from './unifiedReportData';

export type XlsxStyleId =
  | 0 // Default RTL text
  | 1 // Title banner (white bold on Navy #1E3A5F)
  | 2 // Section heading (bold Navy on calm slate #F1F5F9)
  | 3 // Table column header (white bold on Navy #1E3A5F)
  | 4 // Bordered body text (RTL right)
  | 5 // Bordered zebra body text (#F8FAFC)
  | 6 // Bordered numeric amount (#,##0 or #,##0.00 when sheet has decimals)
  | 7 // Bold total row (#E2E8F0, top/bottom Navy border, numeric #,##0 / #,##0.00)
  | 8 // Positive amount (teal bold)
  | 9 // Negative amount (crimson bold)
  | 10; // Muted / metadata note

export interface XlsxCell {
  readonly value: string | number;
  readonly style?: XlsxStyleId;
  readonly formula?: string;
}

export interface XlsxSheetInput {
  readonly name: string;
  readonly colWidths: readonly number[];
  readonly rows: readonly (readonly (XlsxCell | string | number)[])[];
  readonly merges?: readonly string[];
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeSheetName(raw: string, used: Set<string>): string {
  const cleaned = raw
    .replace(/[\\/*?:[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const base = (cleaned === '' ? 'تقرير' : cleaned).slice(0, 28);
  let candidate = base;
  let n = 2;
  while (used.has(candidate)) {
    candidate = `${base.slice(0, 25)} ${String(n)}`;
    n += 1;
  }
  used.add(candidate);
  return candidate;
}

function colLetter(index0: number): string {
  let n = index0 + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Parse a formatted Arabic/Latin display figure (e.g. "+1,250.50", "-500", "25,000") into a numeric Excel cell value when unambiguous. */
export function parseDisplayNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '—' || trimmed === '-') return null;
  // Convert Arabic-Indic digits if present and strip thousands separators & currency suffix
  const normalized = trimmed
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[٬,]/g, '')
    .replace(/[٫]/g, '.')
    .replace(/\s+/g, '');
  if (!/^[+-]?\d+(\.\d+)?$/.test(normalized)) return null;
  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

function buildStylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="7">
    <font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="14"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF1E3A5F"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF0F766E"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF9F1239"/><name val="Calibri"/></font>
  </fonts>
  <fills count="7">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1E3A5F"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
    </border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="medium"><color rgb="FF1E3A5F"/></top>
      <bottom style="medium"><color rgb="FF1E3A5F"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="16">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2" wrapText="1"/></xf>
    <xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="1"/></xf>
    <xf numFmtId="3" fontId="4" fillId="6" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="1"/></xf>
    <xf numFmtId="3" fontId="5" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="1"/></xf>
    <xf numFmtId="3" fontId="6" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" readingOrder="2" wrapText="1"/></xf>
    <xf numFmtId="4" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="1"/></xf>
    <xf numFmtId="4" fontId="4" fillId="6" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="1"/></xf>
    <xf numFmtId="4" fontId="5" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="1"/></xf>
    <xf numFmtId="4" fontId="6" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="6" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" readingOrder="2"/></xf>
  </cellXfs>
</styleSheet>`;
}

const DECIMAL_STYLE_MAP: Readonly<Partial<Record<XlsxStyleId, number>>> = {
  6: 11,
  7: 12,
  8: 13,
  9: 14,
};

function sheetHasDecimals(sheet: XlsxSheetInput): boolean {
  for (const row of sheet.rows) {
    for (const rawCell of row) {
      const value = typeof rawCell === 'object' && rawCell !== null ? rawCell.value : rawCell;
      if (typeof value === 'number' && Number.isFinite(value) && !Number.isInteger(value)) {
        return true;
      }
    }
  }
  return false;
}

function resolveCellStyle(cell: XlsxCell, isNumeric: boolean, useDecimals: boolean): number | undefined {
  if (cell.style === undefined) return undefined;
  if (!isNumeric) {
    return cell.style === 7 ? 15 : cell.style;
  }
  if (useDecimals) {
    return DECIMAL_STYLE_MAP[cell.style] ?? cell.style;
  }
  return cell.style;
}

function buildWorksheetXml(sheet: XlsxSheetInput, isFirst: boolean): string {
  const useDecimals = sheetHasDecimals(sheet);
  const colsXml = sheet.colWidths
    .map(
      (width, i) =>
        `<col min="${String(i + 1)}" max="${String(i + 1)}" width="${String(width)}" customWidth="1"/>`,
    )
    .join('');

  const rowsXml = sheet.rows
    .map((row, rIdx) => {
      const rNum = rIdx + 1;
      const isTitle = rIdx === 0;
      const cellsXml = row
        .map((rawCell, cIdx) => {
          const ref = `${colLetter(cIdx)}${String(rNum)}`;
          const cell: XlsxCell =
            typeof rawCell === 'object' && rawCell !== null ? rawCell : { value: rawCell, style: 4 };
          const hasFormula = cell.formula !== undefined && cell.formula !== '';
          const isNumeric = hasFormula || (typeof cell.value === 'number' && Number.isFinite(cell.value));
          const resolvedStyle = resolveCellStyle(cell, isNumeric, useDecimals);
          const sAttr = resolvedStyle !== undefined ? ` s="${String(resolvedStyle)}"` : '';
          if (hasFormula) {
            const valPart = typeof cell.value === 'number' ? `<v>${String(cell.value)}</v>` : '';
            return `<c r="${ref}"${sAttr}><f>${escapeXml(cell.formula!)}</f>${valPart}</c>`;
          }
          if (typeof cell.value === 'number' && Number.isFinite(cell.value)) {
            return `<c r="${ref}"${sAttr}><v>${String(cell.value)}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"${sAttr}><is><t xml:space="preserve">${escapeXml(String(cell.value))}</t></is></c>`;
        })
        .join('');
      const ht = isTitle ? ' ht="28" customHeight="1"' : '';
      return `<row r="${String(rNum)}"${ht}>${cellsXml}</row>`;
    })
    .join('');

  const mergesXml =
    sheet.merges !== undefined && sheet.merges.length > 0
      ? `<mergeCells count="${String(sheet.merges.length)}">${sheet.merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView rightToLeft="1" tabSelected="${isFirst ? '1' : '0'}" workbookViewId="0"/></sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowsXml}</sheetData>
  ${mergesXml}
  <pageSetup orientation="portrait" paperSize="9"/>
</worksheet>`;
}

// --- Minimal IEEE CRC-32 + ZIP (STORE) writer ---

const CRC_TABLE = ((): Uint32Array => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = (CRC_TABLE[(crc ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipBytes(entries: readonly { readonly path: string; readonly data: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.path);
    const data = entry.data;
    const crc = crc32(data);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true); // Local file header signature
    lv.setUint16(4, 20, true); // Version needed
    lv.setUint16(6, 0x0800, true); // UTF-8 flag
    lv.setUint16(8, 0, true); // Compression: STORE
    lv.setUint16(10, 0, true); // Mod time
    lv.setUint16(12, 0x5821, true); // Mod date
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // Central directory signature
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0x5821, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + data.length;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // EOCD signature
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const part of localParts) {
    out.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    out.set(part, pos);
    pos += part.length;
  }
  out.set(eocd, pos);
  return out;
}

/** Build raw `.xlsx` bytes from one or more RTL worksheet definitions. */
export function buildXlsxBytes(sheets: readonly XlsxSheetInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const used = new Set<string>();
  const normalized = sheets.map((sheet) => ({
    ...sheet,
    name: sanitizeSheetName(sheet.name, used),
  }));

  const sheetOverrides = normalized
    .map(
      (_, i) =>
        `<Override PartName="/xl/worksheets/sheet${String(i + 1)}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('');

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${sheetOverrides}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookSheetsXml = normalized
    .map(
      (s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${String(i + 1)}" r:id="rId${String(i + 1)}"/>`,
    )
    .join('');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${workbookSheetsXml}</sheets>
</workbook>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${normalized
    .map(
      (_, i) =>
        `<Relationship Id="rId${String(i + 1)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${String(i + 1)}.xml"/>`,
    )
    .join('')}
  <Relationship Id="rId${String(normalized.length + 1)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const zipEntries: { readonly path: string; readonly data: Uint8Array }[] = [
    { path: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
    { path: '_rels/.rels', data: encoder.encode(rootRelsXml) },
    { path: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    { path: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRelsXml) },
    { path: 'xl/styles.xml', data: encoder.encode(buildStylesXml()) },
    ...normalized.map((s, i) => ({
      path: `xl/worksheets/sheet${String(i + 1)}.xml`,
      data: encoder.encode(buildWorksheetXml(s, i === 0)),
    })),
  ];

  return buildZipBytes(zipEntries);
}

function numericOrTextCell(raw: string, style: XlsxStyleId = 6): XlsxCell {
  const num = parseDisplayNumber(raw);
  return num !== null ? { value: num, style } : { value: raw, style: 4 };
}

/** Build a styled, multi-sheet RTL Excel (.xlsx) Blob for any `UnifiedReportDocument`. */
export function buildUnifiedXlsxBlob(doc: UnifiedReportDocument): Blob {
  const sheets: XlsxSheetInput[] = doc.sections.map((section) => {
    const rows: (readonly (XlsxCell | string | number)[])[] = [];
    const merges: string[] = [];

    const pushBanner = (text: string): void => {
      const r = rows.length + 1;
      rows.push([
        { value: text, style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
        { value: '', style: 1 },
      ]);
      merges.push(`A${String(r)}:F${String(r)}`);
    };

    const pushSection = (text: string): void => {
      const r = rows.length + 1;
      rows.push([
        { value: text, style: 2 },
        { value: '', style: 2 },
        { value: '', style: 2 },
        { value: '', style: 2 },
        { value: '', style: 2 },
        { value: '', style: 2 },
      ]);
      merges.push(`A${String(r)}:F${String(r)}`);
    };

    pushBanner(`قيّد (Qayyed) — ${doc.title} (${section.currencyHeaderLabel})`);
    rows.push([
      { value: 'رقم التقرير', style: 10 },
      { value: doc.reportNumber, style: 4 },
      { value: 'تاريخ الإصدار', style: 10 },
      { value: doc.issueDateArabic, style: 4 },
      { value: 'الفترة', style: 10 },
      { value: doc.periodArabic, style: 4 },
    ]);
    rows.push([
      { value: doc.mode === 'business' ? 'المنشأة / المتجر' : 'المستخدم', style: 10 },
      { value: doc.beneficiary.entityName, style: 4 },
      { value: 'المسؤول', style: 10 },
      { value: doc.beneficiary.ownerName, style: 4 },
      { value: 'الهاتف', style: 10 },
      { value: doc.beneficiary.phone || '—', style: 4 },
    ]);
    if (
      doc.mode === 'business' &&
      (doc.beneficiary.activity.trim() !== '' || doc.beneficiary.registry.trim() !== '')
    ) {
      rows.push([
        { value: 'النشاط', style: 10 },
        { value: doc.beneficiary.activity || '—', style: 4 },
        { value: 'السجل التجاري', style: 10 },
        { value: doc.beneficiary.registry || '—', style: 4 },
        { value: '', style: 4 },
        { value: '', style: 4 },
      ]);
    }
    rows.push([]);

    // KPI Summary
    pushSection(section.kpisHeading);
    rows.push([
      { value: 'المؤشر', style: 3 },
      { value: 'المبلغ', style: 3 },
      { value: 'العملة', style: 3 },
      { value: 'ملاحظة / حالة', style: 3 },
    ]);
    section.kpis.forEach((kpi, idx) => {
      const rowStyle: XlsxStyleId = idx % 2 === 1 ? 5 : 4;
      const numStyle: XlsxStyleId = kpi.sign === 'plus' ? 8 : kpi.sign === 'minus' ? 9 : 6;
      rows.push([
        { value: kpi.label, style: rowStyle },
        numericOrTextCell(kpi.amountText, numStyle),
        { value: kpi.currencyName, style: rowStyle },
        { value: kpi.badge?.label ?? '—', style: rowStyle },
      ]);
    });
    if (section.headlineTafqeet !== undefined && section.headlineTafqeet !== '') {
      const r = rows.length + 1;
      rows.push([
        { value: `المبلغ بالحروف: ${section.headlineTafqeet}`, style: 10 },
        { value: '', style: 10 },
        { value: '', style: 10 },
        { value: '', style: 10 },
        { value: '', style: 10 },
        { value: '', style: 10 },
      ]);
      merges.push(`A${String(r)}:F${String(r)}`);
    }
    rows.push([]);

    // Expense Breakdown with live SUM formula
    if (section.expenseBreakdown !== null && section.expenseBreakdown.length > 0) {
      pushSection(`توزيع المصروفات حسب التصنيف (${section.currencyName})`);
      rows.push([
        { value: 'التصنيف', style: 3 },
        { value: 'عدد العمليات', style: 3 },
        { value: `المبلغ (${section.currencyName})`, style: 3 },
        { value: 'النسبة', style: 3 },
      ]);
      const startRow = rows.length + 1;
      let sumCount = 0;
      let sumAmt = 0;
      section.expenseBreakdown.forEach((row, idx) => {
        const s: XlsxStyleId = idx % 2 === 1 ? 5 : 4;
        sumCount += row.count;
        const parsed = parseDisplayNumber(row.amountText) ?? 0;
        sumAmt += parsed;
        rows.push([
          { value: row.category, style: s },
          { value: row.count, style: 6 },
          numericOrTextCell(row.amountText, 6),
          { value: row.percentText, style: s },
        ]);
      });
      const endRow = rows.length;
      rows.push([
        { value: 'الإجمالي', style: 7 },
        { value: sumCount, formula: `SUM(B${String(startRow)}:B${String(endRow)})`, style: 7 },
        { value: sumAmt, formula: `SUM(C${String(startRow)}:C${String(endRow)})`, style: 7 },
        { value: '100%', style: 7 },
      ]);
      rows.push([]);
    }

    // Budget Review with live SUM formulas
    if (section.budgetSection !== null && section.budgetSection.rows.length > 0) {
      pushSection(
        `مراجعة الميزانية${section.budgetSection.budgetName ? ` — ${section.budgetSection.budgetName}` : ''}`,
      );
      rows.push([
        { value: 'الفئة', style: 3 },
        { value: 'المخطط', style: 3 },
        { value: 'المصروف', style: 3 },
        { value: 'المتبقي', style: 3 },
        { value: 'النسبة', style: 3 },
        { value: 'الحالة', style: 3 },
      ]);
      const startRow = rows.length + 1;
      let sumB = 0;
      let sumS = 0;
      let sumR = 0;
      section.budgetSection.rows.forEach((row, idx) => {
        const s: XlsxStyleId = idx % 2 === 1 ? 5 : 4;
        sumB += parseDisplayNumber(row.budgetedText) ?? 0;
        sumS += parseDisplayNumber(row.spentText) ?? 0;
        sumR += parseDisplayNumber(row.remainingText) ?? 0;
        rows.push([
          { value: row.category, style: s },
          numericOrTextCell(row.budgetedText, 6),
          numericOrTextCell(row.spentText, 6),
          numericOrTextCell(row.remainingText, 6),
          { value: row.percentText, style: s },
          { value: row.statusLabel, style: s },
        ]);
      });
      const endRow = rows.length;
      rows.push([
        { value: 'المجموع الكلي', style: 7 },
        { value: sumB, formula: `SUM(B${String(startRow)}:B${String(endRow)})`, style: 7 },
        { value: sumS, formula: `SUM(C${String(startRow)}:C${String(endRow)})`, style: 7 },
        { value: sumR, formula: `SUM(D${String(startRow)}:D${String(endRow)})`, style: 7 },
        { value: section.budgetSection.totalPercentText, style: 7 },
        { value: section.budgetSection.totalStatusLabel, style: 7 },
      ]);
      rows.push([]);
    }

    // Installments schedule (when present on a customer statement)
    if (section.installments !== undefined && section.installments.length > 0) {
      pushSection(`جدول الأقساط ومواعيد السداد (${section.currencyName})`);
      rows.push([
        { value: 'القسط', style: 3 },
        { value: 'تاريخ الاستحقاق', style: 3 },
        { value: `المبلغ (${section.currencyName})`, style: 3 },
        { value: 'الحالة', style: 3 },
        { value: 'ملاحظة', style: 3 },
      ]);
      const startRow = rows.length + 1;
      let sumInst = 0;
      section.installments.forEach((inst, idx) => {
        const s: XlsxStyleId = idx % 2 === 1 ? 5 : 4;
        sumInst += parseDisplayNumber(inst.amountText) ?? 0;
        rows.push([
          { value: inst.label, style: s },
          { value: inst.dueDateIso, style: s },
          numericOrTextCell(inst.amountText, 6),
          { value: inst.statusLabel, style: s },
          { value: inst.note || '—', style: s },
        ]);
      });
      const endRow = rows.length;
      rows.push([
        { value: 'إجمالي الأقساط', style: 7 },
        { value: '', style: 7 },
        { value: sumInst, formula: `SUM(C${String(startRow)}:C${String(endRow)})`, style: 7 },
        { value: '', style: 7 },
        { value: '', style: 7 },
      ]);
      rows.push([]);
    }

    // Party summaries
    if (section.partySummaries !== null && section.partySummaries.length > 0) {
      pushSection(section.partySummariesHeading ?? 'ملخص الأرصدة حسب الشخص');
      rows.push([
        { value: doc.mode === 'business' ? 'العميل / المورد' : 'الشخص', style: 3 },
        { value: 'إجمالي الديون', style: 3 },
        { value: 'المدفوعات', style: 3 },
        { value: `الرصيد الصافي (${section.currencyName})`, style: 3 },
        { value: 'الحالة', style: 3 },
      ]);
      section.partySummaries.forEach((p, idx) => {
        const s: XlsxStyleId = idx % 2 === 1 ? 5 : 4;
        rows.push([
          { value: p.partyName, style: s },
          numericOrTextCell(p.totalDebtsText, 6),
          numericOrTextCell(p.totalPaidText, 6),
          numericOrTextCell(p.netBalanceText, 6),
          { value: p.directionLabel, style: s },
        ]);
      });
      if (section.partySummariesTotal !== undefined && section.partySummariesTotal !== null) {
        rows.push([
          { value: 'الإجمالي', style: 7 },
          numericOrTextCell(section.partySummariesTotal.totalDebtsText, 7),
          numericOrTextCell(section.partySummariesTotal.totalPaidText, 7),
          numericOrTextCell(section.partySummariesTotal.netBalanceText, 7),
          { value: section.partySummariesTotal.directionLabel, style: 7 },
        ]);
      }
      rows.push([]);
    }

    // Movements Table
    if (section.movements.length > 0) {
      pushSection(section.movementsHeading);
      rows.push([
        { value: 'التاريخ', style: 3 },
        { value: 'رقم القيد', style: 3 },
        { value: 'البيان / الوصف', style: 3 },
        { value: 'الحساب / الفئة', style: 3 },
        { value: `المبلغ (${section.currencyName})`, style: 3 },
        { value: section.balanceColumnHeader, style: 3 },
      ]);
      const startRow = rows.length + 1;
      let sumMov = 0;
      section.movements.forEach((m, idx) => {
        const s: XlsxStyleId = idx % 2 === 1 ? 5 : 4;
        const amtStyle: XlsxStyleId = m.cancelled ? 4 : m.sign === 'plus' ? 8 : m.sign === 'minus' ? 9 : 6;
        const parsed = m.cancelled ? 0 : (parseDisplayNumber(m.amountText) ?? 0);
        sumMov += parsed;
        rows.push([
          { value: m.dateIso, style: s },
          { value: m.refCode, style: s },
          { value: m.cancelled ? `${m.description} (ملغي)` : m.description, style: s },
          { value: m.accountOrCategory, style: s },
          numericOrTextCell(m.amountText, amtStyle),
          numericOrTextCell(m.runningBalanceText, 6),
        ]);
      });
      const endRow = rows.length;
      rows.push([
        { value: 'إجمالي الحركات', style: 7 },
        { value: `${String(section.movements.length)} حركة`, style: 7 },
        { value: '', style: 7 },
        { value: '', style: 7 },
        { value: sumMov, formula: `SUM(E${String(startRow)}:E${String(endRow)})`, style: 7 },
        { value: section.movements[section.movements.length - 1]?.runningBalanceText ?? '—', style: 7 },
      ]);
    }

    if (doc.options.footerNote !== undefined && doc.options.footerNote.trim() !== '') {
      rows.push([]);
      const r = rows.length + 1;
      rows.push([
        { value: `ملاحظة: ${doc.options.footerNote.trim()}`, style: 10 },
        { value: '', style: 10 },
        { value: '', style: 10 },
        { value: '', style: 10 },
        { value: '', style: 10 },
        { value: '', style: 10 },
      ]);
      merges.push(`A${String(r)}:F${String(r)}`);
    }

    if (doc.options.showBalanceConfirmation === true) {
      rows.push([]);
      const r = rows.length + 1;
      rows.push([
        {
          value: 'إقرار مطابقة الرصيد: أقرّ بصحة الرصيد والحركات الموضحة أعلاه حتى تاريخ الإصدار.',
          style: 10,
        },
        { value: '', style: 10 },
        { value: '', style: 10 },
        { value: '', style: 10 },
        { value: '', style: 10 },
        { value: '', style: 10 },
      ]);
      merges.push(`A${String(r)}:F${String(r)}`);
    }

    return {
      name: section.currencyName || section.currency,
      colWidths: [16, 16, 36, 20, 18, 20],
      rows,
      merges,
    };
  });

  const bytes = buildXlsxBytes(sheets);
  return new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

/** Build a styled RTL Excel (.xlsx) workbook directly for a Party `StatementFile`. */
export function buildStatementXlsxBytes(file: StatementFile): Uint8Array {
  const rows: (readonly (XlsxCell | string | number)[])[] = [];
  const merges: string[] = [];

  rows.push([
    { value: `${file.shopName !== '' ? file.shopName + ' — ' : ''}${file.heading}`, style: 1 },
    { value: '', style: 1 },
    { value: '', style: 1 },
    { value: '', style: 1 },
    { value: '', style: 1 },
    { value: '', style: 1 },
  ]);
  merges.push('A1:F1');

  rows.push([
    { value: file.customerLabel, style: 10 },
    { value: file.partyName, style: 4 },
    { value: file.referenceLabel, style: 10 },
    { value: file.reference, style: 4 },
    { value: file.periodLabel, style: 10 },
    { value: file.period, style: 4 },
  ]);
  rows.push([
    { value: file.summaryLabels[0], style: 10 },
    numericOrTextCell(file.summary.debt, 9),
    { value: file.summaryLabels[1], style: 10 },
    numericOrTextCell(file.summary.paid, 8),
    { value: file.summaryLabels[2], style: 10 },
    numericOrTextCell(file.summary.balance, 7),
  ]);
  if (file.balanceInWords !== undefined && file.balanceInWords !== '') {
    const r = rows.length + 1;
    rows.push([
      { value: `صافي الرصيد بالحروف: ${file.balanceInWords}`, style: 10 },
      { value: '', style: 10 },
      { value: '', style: 10 },
      { value: '', style: 10 },
      { value: '', style: 10 },
      { value: '', style: 10 },
    ]);
    merges.push(`A${String(r)}:F${String(r)}`);
  }
  rows.push([]);

  rows.push(file.columns.map((col) => ({ value: col, style: 3 as XlsxStyleId })));
  const startRow = rows.length + 1;
  let sumDebt = 0;
  let sumPaid = 0;

  file.rows.forEach((row, idx) => {
    const s: XlsxStyleId = idx % 2 === 1 ? 5 : 4;
    const isCancelled = row[5] === file.cancelledWord || row[5] === file.reversalWord;
    if (!isCancelled) {
      sumDebt += parseDisplayNumber(row[2] ?? '') ?? 0;
      sumPaid += parseDisplayNumber(row[3] ?? '') ?? 0;
    }
    rows.push([
      { value: row[0] ?? '', style: s },
      { value: row[1] ?? '', style: s },
      numericOrTextCell(row[2] ?? '', isCancelled ? 4 : 9),
      numericOrTextCell(row[3] ?? '', isCancelled ? 4 : 8),
      numericOrTextCell(row[4] ?? '', 6),
      { value: row[5] ?? '', style: s },
    ]);
  });
  const endRow = rows.length;

  for (const total of file.totals) {
    rows.push([
      { value: total.label, style: 7 },
      { value: total.currency, style: 7 },
      { value: sumDebt, formula: `SUM(C${String(startRow)}:C${String(endRow)})`, style: 7 },
      { value: sumPaid, formula: `SUM(D${String(startRow)}:D${String(endRow)})`, style: 7 },
      numericOrTextCell(total.balance, 7),
      { value: file.summary.state, style: 7 },
    ]);
  }

  return buildXlsxBytes([
    {
      name: file.partyName || 'كشف حساب',
      colWidths: [16, 38, 18, 18, 20, 16],
      rows,
      merges,
    },
  ]);
}
