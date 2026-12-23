import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { base64, shaped } from '../cashbook/reportFiles';

/**
 * One sheet, drawn once and used by every report the app exports.
 *
 * A statement and a budget report are different documents about different things, and they must still look
 * like they came from the same product: the same mark in the same corner, the same three cards, the same
 * table, the same footer. So the drawing lives here, in one place, and each report only supplies its words
 * and its figures.
 *
 * Every colour is one of the app's light tokens and every one of them is a pale wash behind dark words, so a
 * sheet printed on a plain black-and-white printer still reads.
 */

export const SHEET = {
  primary: [13, 148, 136],
  ink: [15, 23, 42],
  text2: [100, 116, 139],
  border: [226, 232, 240],
  headBg: [241, 245, 249],
  rowAlt: [248, 250, 252],
  bandBg: [248, 250, 252],
  infoBg: [240, 253, 250],
  surface: [255, 255, 255],
  okTint: [220, 252, 231],
  okText: [21, 128, 61],
  dueTint: [254, 226, 226],
  dueText: [220, 38, 38],
  infoTint: [219, 234, 254],
  infoText: [37, 99, 235],
  greyTint: [241, 245, 249],
  greyText: [100, 116, 139],
  tealTint: [204, 251, 241],
  tealText: [15, 118, 110],
  footerGrey: [148, 163, 184],
  cardBg: [240, 253, 250],
  cardBorder: [204, 251, 241],
} as const;

type Colour = readonly [number, number, number];
export type Tone = 'ok' | 'due' | 'info' | 'grey' | 'teal' | 'warn';

export interface SheetFact {
  readonly label: string;
  readonly value: string;
}

export interface SheetCard {
  readonly label: string;
  /** The figure alone: the currency is drawn beside it, smaller, so the number stays the thing you read. */
  readonly value: string;
  readonly unit?: string;
  readonly accent: 'ink' | 'teal';
  readonly chip?: { readonly text: string; readonly tone: Tone };
  /** The card the report is about: it wears the accent wash and the accent border. */
  readonly tinted?: boolean;
  /** Which wash: the statement's teal, or the amber a budget wears when it is close to its limit. */
  readonly tint?: 'teal' | 'amber';
}

export interface SheetColumn {
  readonly title: string;
  /** A second, smaller line in the heading: the unit the column is in. */
  readonly unit?: string;
  /** A share of the table's width; the shares are normalised, so they can be written as plain numbers. */
  readonly width: number;
  readonly align?: 'right' | 'center';
}

export interface SheetBand {
  readonly label: string;
  /** A word in the middle of the band: «الإجمالي الكلي» over the figures it belongs to. */
  readonly middle?: string;
  readonly cells: Readonly<Record<number, string>>;
  readonly chip?: { readonly text: string; readonly tone: Tone };
}

export interface SheetQr {
  /** What the code carries: a reference and a date, never an amount and never a customer's details. */
  readonly payload: string;
  readonly caption: string;
}

export interface SheetHeader {
  readonly brand: string;
  readonly brandLine: string | null;
  readonly title: string;
  /** The one thing the sheet is about: the party on a statement, the budget on a report. */
  readonly subtitle: string | null;
  readonly facts: readonly SheetFact[];
  readonly qr?: SheetQr;
  /** A statement's table head is the dark teal band; a budget report keeps the quiet one. */
  readonly headAccent?: 'light' | 'teal';
}

export interface SheetFooter {
  readonly line: string;
  readonly pageLabel: string;
  readonly signature: string;
  readonly issue: string;
}

const TONES: Record<Tone, { bg: Colour; fg: Colour; bordered: boolean }> = {
  ok: { bg: SHEET.okTint, fg: SHEET.okText, bordered: false },
  due: { bg: SHEET.dueTint, fg: SHEET.dueText, bordered: false },
  info: { bg: SHEET.infoTint, fg: SHEET.infoText, bordered: false },
  grey: { bg: SHEET.greyTint, fg: SHEET.greyText, bordered: true },
  teal: { bg: SHEET.tealTint, fg: SHEET.tealText, bordered: false },
  warn: { bg: [254, 249, 195], fg: [161, 98, 7], bordered: false },
};

export async function loadLogo(): Promise<string | null> {
  try {
    const response = await fetch('/assets/logo_mark.png');
    if (!response.ok) return null;
    return 'data:image/png;base64,' + base64(await response.arrayBuffer());
  } catch {
    return null;
  }
}

export class Sheet {
  private readonly doc: jsPDF;
  private readonly logo: string | null;
  private readonly header: SheetHeader;
  private readonly footerInfo: SheetFooter;
  private readonly margin = 36;
  private readonly rowHeight = 24;
  private y = 0;
  private columns: readonly SheetColumn[] = [];

  constructor(logo: string | null, header: SheetHeader, footer: SheetFooter) {
    this.doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    this.logo = logo;
    this.header = header;
    this.footerInfo = footer;
  }

  static async create(header: SheetHeader, footer: SheetFooter): Promise<Sheet> {
    const [font, logo] = await Promise.all([fetch('/fonts/noto_naskh_regular.ttf'), loadLogo()]);
    const sheet = new Sheet(logo, header, footer);
    sheet.doc.addFileToVFS('noto_naskh.ttf', base64(await font.arrayBuffer()));
    sheet.doc.addFont('noto_naskh.ttf', 'NotoNaskh', 'normal');
    sheet.doc.setFont('NotoNaskh');
    return sheet;
  }

  get width(): number {
    return this.doc.internal.pageSize.getWidth();
  }

  get height(): number {
    return this.doc.internal.pageSize.getHeight();
  }

  get right(): number {
    return this.width - this.margin;
  }

  get usable(): number {
    return this.width - this.margin * 2;
  }

  private fill(colour: Colour): void {
    this.doc.setFillColor(colour[0], colour[1], colour[2]);
  }

  private ink(colour: Colour): void {
    this.doc.setTextColor(colour[0], colour[1], colour[2]);
  }

  private stroke(colour: Colour): void {
    this.doc.setDrawColor(colour[0], colour[1], colour[2]);
  }

  /** Weight without a second face: the same glyphs drawn twice, a quarter point apart. */
  strong(text: string, x: number, baseline: number, size: number, align: 'left' | 'right' | 'center'): void {
    this.doc.setFont('NotoNaskh');
    this.doc.setFontSize(size);
    this.doc.text(text, x, baseline, { align });
    this.doc.text(text, x + 0.3, baseline, { align });
  }

  private measure(text: string, size: number): number {
    this.doc.setFont('NotoNaskh');
    this.doc.setFontSize(size);
    return this.doc.getTextWidth(text);
  }

  /** A label in Arabic and its value in digits: the shaper rewrites digits, so the two are drawn separately. */
  private pair(label: string, value: string, x: number, baseline: number, size: number): void {
    this.doc.setFont('NotoNaskh');
    this.doc.setFontSize(size);
    this.ink(SHEET.text2);
    const labelWidth = this.doc.getTextWidth(shaped(label));
    this.doc.text(shaped(label), x, baseline, { align: 'right' });
    const arabic = /[\u0600-\u06FF]/.test(value);
    this.doc.setFont(arabic ? 'NotoNaskh' : 'helvetica');
    this.doc.setFontSize(size);
    this.ink(SHEET.ink);
    this.doc.text(arabic ? shaped(value) : value, x - labelWidth - 6, baseline, { align: 'right' });
  }

  /** A real QR, drawn from its own modules: it scans, and it carries nothing that identifies a person. */
  private drawQr(qr: SheetQr, x: number, top: number, size: number): void {
    const code = QRCode.create(qr.payload, { errorCorrectionLevel: 'M' });
    const modules = code.modules;
    const quiet = 2;
    const cell = size / (modules.size + quiet * 2);
    this.fill([255, 255, 255]);
    this.doc.rect(x, top, size, size, 'F');
    this.fill(SHEET.ink);
    for (let row = 0; row < modules.size; row += 1) {
      for (let column = 0; column < modules.size; column += 1) {
        if (modules.get(row, column) === 1) {
          this.doc.rect(x + (column + quiet) * cell, top + (row + quiet) * cell, cell, cell, 'F');
        }
      }
    }
    if (qr.caption.trim() !== '') {
      this.doc.setFont('NotoNaskh');
      this.doc.setFontSize(6.5);
      this.ink(SHEET.text2);
      this.doc.text(shaped(qr.caption), x + size / 2, top + size + 9, { align: 'center' });
    }
  }

  /**
   * A cell that is a figure followed by the currency's whole name. The two are drawn in their own faces, the
   * number in Latin and the name in Arabic, because the shaper reorders digits it meets.
   */
  private moneyCell(text: string, x: number, baseline: number, size: number, align: 'right' | 'center'): void {
    // An empty money cell carries a light dash, not a hole: a dash is drawn as a line so it is always visible.
    if (text === '-' || text === '—') {
      this.stroke(SHEET.text2);
      this.doc.setLineWidth(0.6);
      const half = 3.5;
      const centre = align === 'right' ? x - half : x;
      this.doc.line(centre - half, baseline - size * 0.3, centre + half, baseline - size * 0.3);
      return;
    }
    const match = /^([\d][\d.,]*)\s+([\u0600-\u06FF].*)$/.exec(text);
    if (match === null) {
      const plain = /^[\x20-\x7E]*$/.test(text);
      this.doc.setFont(plain ? 'helvetica' : 'NotoNaskh');
      this.doc.setFontSize(size);
      this.ink(SHEET.ink);
      this.doc.text(plain ? text : shaped(text), x, baseline, { align });
      return;
    }
    const [, figure = '', unit = ''] = match;
    this.doc.setFont('NotoNaskh');
    this.doc.setFontSize(size);
    const unitWidth = this.doc.getTextWidth(shaped(unit)) + 4;
    this.doc.setFont('helvetica');
    this.doc.setFontSize(size);
    this.ink(SHEET.ink);
    const figureWidth = this.doc.getTextWidth(figure);
    const total = unitWidth + figureWidth;
    // Right to left: the figure first, the currency's name in the space left of it.
    const start = align === 'right' ? x - total : x - total / 2;
    this.doc.text(figure, start + total, baseline, { align: 'right' });
    this.doc.setFont('NotoNaskh');
    this.doc.setFontSize(size);
    this.doc.text(shaped(unit), start + unitWidth - 4, baseline, { align: 'right' });
  }

  /**
   * A description that is a reference and a sentence: the Latin run keeps its own face and its own direction,
   * and the Arabic runs are shaped. Each run is measured, so the line reads right to left without gaps.
   */
  private mixed(text: string, x: number, baseline: number, size: number): void {
    const runs = text.match(/[\u0600-\u06FF][\u0600-\u06FF\s\u060C\u061B\u061F]*|[^\u0600-\u06FF]+/g) ?? [text];
    let cursor = x;
    for (const run of runs) {
      const arabic = /[\u0600-\u06FF]/.test(run);
      this.doc.setFont(arabic ? 'NotoNaskh' : 'helvetica');
      this.doc.setFontSize(size);
      this.ink(SHEET.ink);
      const piece = arabic ? shaped(run) : run.replace(/\s+$/, '');
      if (piece.trim() === '') {
        cursor -= this.doc.getTextWidth(piece);
        continue;
      }
      this.doc.text(piece, cursor, baseline, { align: 'right' });
      cursor -= this.doc.getTextWidth(piece) + 1;
    }
  }

  /** The brand block on the right and the document's own identity on the left, then the cards. */
  start(cards: readonly SheetCard[]): void {
    const { brand, brandLine, title, subtitle, facts } = this.header;
    let brandLeft = this.right;
    if (this.logo !== null) {
      this.doc.addImage(this.logo, 'PNG', this.right - 40, 34, 40, 40);
      brandLeft = this.right - 50;
    }
    this.ink(SHEET.ink);
    this.strong(shaped(brand), brandLeft, 52, 13, 'right');
    if (brandLine !== null && brandLine.trim() !== '') {
      this.doc.setFont('NotoNaskh');
      this.doc.setFontSize(8);
      this.ink(SHEET.text2);
      this.doc.text(shaped(brandLine), brandLeft, 68, { align: 'right' });
    }

    let widest = 0;
    for (const fact of facts) widest = Math.max(widest, this.measure(shaped(fact.label), 8.5) + 6 + this.measure(fact.value, 8.5));
    widest = Math.max(widest, this.measure(shaped(title), 16));
    if (subtitle !== null) widest = Math.max(widest, this.measure(shaped(subtitle), 10.5));
    const left = this.margin + Math.max(widest, 150);
    this.ink(SHEET.ink);
    this.strong(shaped(title), left, 50, 16, 'right');
    if (subtitle !== null) {
      this.doc.setFont('NotoNaskh');
      this.doc.setFontSize(10.5);
      this.ink(SHEET.ink);
      this.doc.text(shaped(subtitle), left, 70, { align: 'right' });
    }
    // The facts grow the header: a sheet with five of them gets the room it needs, and the rule and the cards
    // move down with it instead of being written over.
    let line = subtitle === null ? 74 : 90;
    facts.forEach((fact) => {
      this.pair(fact.label, fact.value, left, line, 8.5);
      line += 13;
    });
    const rule = Math.max(128, line + 6);

    this.stroke(SHEET.border);
    this.doc.setLineWidth(0.8);
    this.doc.line(this.margin, rule, this.right, rule);
    this.y = this.drawCards(cards, rule + 6);
  }

  private drawCards(cards: readonly SheetCard[], top: number): number {
    if (cards.length === 0) return top;
    const height = 60;
    const gap = 12;
    const width = (this.usable - gap * (cards.length - 1)) / cards.length;
    cards.forEach((card, index) => {
      const left = this.right - width - index * (width + gap);
      const amber = card.tint === 'amber';
      this.fill(amber ? [255, 251, 235] : card.tinted === true ? SHEET.cardBg : SHEET.surface);
      this.stroke(amber ? [245, 158, 11] : card.tinted === true ? SHEET.primary : SHEET.border);
      this.doc.setLineWidth(0.8);
      this.doc.roundedRect(left, top, width, height, 8, 8, 'FD');
      this.doc.setFont('NotoNaskh');
      this.doc.setFontSize(8);
      this.ink(SHEET.text2);
      this.doc.text(shaped(card.label), left + width - 12, top + 17, { align: 'right' });

      // The figure in its own face, the currency's whole name smaller to its left: a card reads as one number.
      const unit = card.unit === undefined ? '' : card.unit;
      this.doc.setFont('NotoNaskh');
      this.doc.setFontSize(8.5);
      const unitWidth = unit === '' ? 0 : this.doc.getTextWidth(shaped(unit)) + 5;
      // A card whose figure is not a figure («غير متاح») keeps the Arabic face, so the words still print.
      const arabicValue = /[\u0600-\u06FF]/.test(card.value);
      this.doc.setFont(arabicValue ? 'NotoNaskh' : 'helvetica');
      this.doc.setFontSize(arabicValue ? 12 : 17);
      const right = left + width - 12;
      this.ink(card.accent === 'teal' ? SHEET.primary : SHEET.ink);
      this.doc.text(arabicValue ? shaped(card.value) : card.value, right - unitWidth, top + 40, { align: 'right' });
      if (unit !== '') {
        this.doc.setFont('NotoNaskh');
        this.doc.setFontSize(8.5);
        this.doc.text(shaped(unit), right, top + 40, { align: 'right' });
      }

      if (card.chip !== undefined) {
        const tone = TONES[card.chip.tone];
        this.doc.setFont('NotoNaskh');
        this.doc.setFontSize(7.5);
        const label = shaped(card.chip.text);
        const chipWidth = this.doc.getTextWidth(label) + 14;
        const chipLeft = left + (width - chipWidth) / 2;
        this.fill(tone.bg);
        this.stroke(tone.bordered ? SHEET.border : tone.bg);
        this.doc.setLineWidth(0.7);
        this.doc.roundedRect(chipLeft, top + 46, chipWidth, 13, 6.5, 6.5, 'FD');
        this.ink(tone.fg);
        this.doc.text(label, chipLeft + chipWidth / 2, top + 55.5, { align: 'center' });
      }
    });
    return top + height + 14;
  }

  /** Each column's box, measured from the right edge in reading order. */
  private columnBoxes(columns: readonly SheetColumn[]): { left: number; width: number; centre: number }[] {
    const total = columns.reduce((sum, column) => sum + column.width, 0);
    const boxes: { left: number; width: number; centre: number }[] = [];
    let x = this.right;
    for (const column of columns) {
      const width = (column.width * this.usable) / total;
      boxes.push({ left: x - width, width, centre: x - width / 2 });
      x -= width;
    }
    return boxes;
  }

  private columnCentres(columns: readonly SheetColumn[]): number[] {
    return this.columnBoxes(columns).map((box) => box.centre);
  }

  private pill(text: string, centre: number, top: number, tone: Tone): void {
    const palette = TONES[tone];
    this.doc.setFont('NotoNaskh');
    this.doc.setFontSize(7.5);
    const label = shaped(text);
    const width = this.doc.getTextWidth(label) + 14;
    const left = centre - width / 2;
    this.fill(palette.bg);
    this.stroke(palette.bordered ? SHEET.border : palette.bg);
    this.doc.setLineWidth(0.7);
    this.doc.roundedRect(left, top + 5, width, 15, 7, 7, 'FD');
    this.ink(palette.fg);
    this.doc.text(label, centre, top + 16, { align: 'center' });
  }

  private tableHead(): void {
    const tall = this.columns.some((column) => column.unit !== undefined);
    const height = tall ? 32 : 26;
    const accent = this.header.headAccent === 'teal';
    if (accent) this.fill(SHEET.primary);
    else this.fill(SHEET.headBg);
    this.doc.rect(this.margin, this.y, this.usable, height, 'F');
    this.stroke(SHEET.border);
    this.doc.setLineWidth(0.8);
    this.doc.line(this.margin, this.y + height, this.right, this.y + height);
    const centres = this.columnCentres(this.columns);
    if (accent) this.ink([255, 255, 255]);
    else this.ink(SHEET.ink);
    this.columns.forEach((column, index) => {
      this.strong(shaped(column.title), centres[index] ?? 0, this.y + (tall ? 15 : 17), 8.5, 'center');
      if (column.unit !== undefined) {
        this.doc.setFont('NotoNaskh');
        this.doc.setFontSize(7);
        this.ink(SHEET.text2);
        this.doc.text(shaped(column.unit), centres[index] ?? 0, this.y + 26, { align: 'center' });
      }
    });
    this.y += height;
  }

  /**
   * `reserve` is the room the caller still needs under the last row: its bands, its reference box and the
   * footer. A sheet that ends in more of them says so, instead of letting them spill onto a page of their own.
   */
  table(
    columns: readonly SheetColumn[],
    rows: readonly (readonly string[])[],
    tones: readonly (Tone | null)[],
    reserve = 76,
    struck: readonly boolean[] = [],
  ): void {
    this.columns = columns;
    this.tableHead();
    // A statement that ends on this page keeps the room its bands need; a long one only has to clear the footer,
    // and its bands open the page they land on.
    const fits = rows.length * this.rowHeight <= this.height - this.margin - reserve - this.y;
    const keep = fits ? 0 : 44;
    rows.forEach((row, index) => {
      if (this.y + this.rowHeight > this.height - this.margin - keep) {
        this.doc.addPage();
        this.start([]);
        this.tableHead();
      }
      if (index % 2 === 1) {
        this.fill(SHEET.rowAlt);
        this.doc.rect(this.margin, this.y, this.usable, this.rowHeight, 'F');
      }
      const boxes = this.columnBoxes(columns);
      const centres = boxes.map((box) => box.centre);
      const baseline = this.y + 15;
      row.forEach((text, columnIndex) => {
        const column = columns[columnIndex];
        if (column === undefined) return;
        const box = boxes[columnIndex];
        if (column.align === 'right') {
          this.mixed(text, (box?.left ?? 0) + (box?.width ?? 0) - 10, baseline, 9);
          return;
        }
        if (columnIndex === columns.length - 1) {
          // The state word is plain unless something happened to the row: a page of green pills says nothing.
          const tone = tones[index] ?? null;
          if (tone === null || text.trim() === '') {
            this.doc.setFont('NotoNaskh');
            this.doc.setFontSize(9);
            this.ink(SHEET.text2);
            this.doc.text(shaped(text), box?.centre ?? 0, baseline, { align: 'center' });
          }
          return;
        }
        this.moneyCell(text, box?.centre ?? 0, baseline, 9, 'center');
      });
      if (struck[index] === true) {
        // Only the words are struck: a rule across the whole row reads as a page divider, not as a cancellation.
        this.stroke(SHEET.footerGrey);
        this.doc.setLineWidth(0.6);
        row.forEach((text, columnIndex) => {
          const box = boxes[columnIndex];
          if (box === undefined || text.trim() === '' || text === '-') return;
          const width = Math.min(this.measure(shaped(text), 9) + 6, box.width - 10);
          this.doc.line(box.left + box.width / 2 - width / 2, this.y + 12, box.left + box.width / 2 + width / 2, this.y + 12);
        });
      }
      this.stroke(SHEET.border);
      this.doc.setLineWidth(0.5);
      this.doc.line(this.margin, this.y + this.rowHeight, this.right, this.y + this.rowHeight);
      this.y += this.rowHeight;
      const tone = tones[index] ?? null;
      const state = row[columns.length - 1] ?? '';
      if (tone !== null && state.trim() !== '') this.pill(state, centres[columns.length - 1] ?? 0, this.y - this.rowHeight, tone);
    });
  }

  bands(bands: readonly SheetBand[]): void {
    const centres = this.columnCentres(this.columns);
    bands.forEach((band) => {
      this.y += 6;
      this.fill(SHEET.bandBg);
      this.stroke(SHEET.border);
      this.doc.setLineWidth(0.8);
      this.doc.roundedRect(this.margin, this.y, this.usable, 24, 6, 6, 'FD');
      this.ink(SHEET.ink);
      this.strong(shaped(band.label), this.right - 14, this.y + 16, 10, 'right');
      if (band.middle !== undefined && band.middle.trim() !== '') {
        this.strong(shaped(band.middle), centres[1] ?? 0, this.y + 16, 10, 'center');
      }
      for (const key of Object.keys(band.cells)) {
        const index = Number(key);
        const text = band.cells[index] ?? '';
        this.moneyCell(text, centres[index] ?? 0, this.y + 16, index === 5 ? 11.5 : 10, 'center');
      }
      if (band.chip !== undefined) {
        this.pill(band.chip.text, centres[this.columns.length - 1] ?? 0, this.y + 3, band.chip.tone);
      }
      this.y += 26;
    });
  }

  /** A pace bar: how much of the plan is spent, with the line the reader needs under it. */
  bar(caption: string, percent: number, subline: string): void {
    this.y += 4;
    // The caption and its share sit together on the right, the way a sentence reads.
    this.doc.setFont('NotoNaskh');
    this.doc.setFontSize(9);
    this.ink(SHEET.ink);
    const captionText = shaped(caption);
    const captionWidth = this.doc.getTextWidth(captionText);
    this.doc.text(captionText, this.right, this.y + 12, { align: 'right' });
    this.doc.setFont('helvetica');
    this.ink(SHEET.primary);
    this.doc.text(String(percent) + '%', this.right - captionWidth - 8, this.y + 12, { align: 'right' });
    this.y += 20;
    const height = 10;
    this.fill(SHEET.headBg);
    this.doc.roundedRect(this.margin, this.y, this.usable, height, height / 2, height / 2, 'F');
    const filled = Math.min(Math.max(percent, 0), 100);
    if (filled > 0) {
      const width = Math.max((filled * this.usable) / 100, height);
      this.fill(SHEET.primary);
      this.doc.roundedRect(this.right - width, this.y, width, height, height / 2, height / 2, 'F');
    }
    this.y += height + 12;
    if (subline !== '') {
      this.doc.setFont('NotoNaskh');
      this.doc.setFontSize(8.5);
      this.ink(SHEET.text2);
      this.doc.text(shaped(subline), this.right, this.y, { align: 'right' });
      this.y += 12;
    }
  }

  /** A quiet box of context: labelled figures the reader needs but did not come for, one to a line. */
  info(items: readonly { readonly label: string; readonly value: string }[]): void {
    const lines = items.filter((item) => item.value !== '');
    if (lines.length === 0) return;
    // One line when the pairs are short enough to sit side by side, stacked when they are not: the box is as
    // wide as its content, so a short reconciliation never becomes a tall empty panel.
    const widths = lines.map((item) => this.measure(shaped(item.label), 9) + 6 + this.measure(item.value, 9));
    const gap = 18;
    const sideBySide =
      widths.reduce((sum, width) => sum + width, 0) + gap * (lines.length - 1) + 28 <= this.usable;
    const height = sideBySide ? 22 : 12 + lines.length * 13;
    // The box never runs off the page: it moves to a fresh sheet with the header, the way a table does.
    // The footer rule is the floor, not the margin: the box may sit close to it, it may not cross it.
    if (this.y + 10 + height > this.height - 38) {
      this.doc.addPage();
      this.start([]);
    }
    const width = sideBySide
      ? widths.reduce((sum, w) => sum + w, 0) + gap * (lines.length - 1) + 28
      : Math.min(Math.max(...widths) + 28, this.usable);
    this.y += 6;
    this.fill(SHEET.infoBg);
    this.stroke(SHEET.infoBg);
    // The box sits on the left, away from the corner the reference code owns.
    const boxLeft = this.margin;
    this.doc.roundedRect(boxLeft, this.y, width, height, 6, 6, 'F');
    this.ink(SHEET.primary);
    if (sideBySide) {
      let cursor = boxLeft + width - 14;
      lines.forEach((item, index) => {
        this.pair(item.label, item.value, cursor, this.y + 6, 9);
        cursor -= (widths[index] ?? 0) + gap;
      });
    } else {
      lines.forEach((item, index) => {
        this.pair(item.label, item.value, boxLeft + width - 14, this.y + 2 + index * 13, 9);
      });
    }
    this.y += height;
  }

  finish(): Uint8Array {
    const pages = this.doc.getNumberOfPages();
    for (let index = 1; index <= pages; index += 1) {
      this.doc.setPage(index);
      const baseline = this.height - 18;
      this.stroke(SHEET.border);
      this.doc.setLineWidth(0.7);
      this.doc.line(this.margin, this.height - 34, this.right, this.height - 34);
      this.doc.setFont('NotoNaskh');
      this.doc.setFontSize(8);
      this.ink(SHEET.footerGrey);

      // Left: the label a printed copy is signed beside, and the rule to sign on.
      const signature = shaped(this.footerInfo.signature);
      const signatureWidth = this.doc.getTextWidth(signature);
      this.doc.text(signature, this.margin + signatureWidth, baseline, { align: 'right' });
      this.doc.setLineWidth(0.6);
      this.doc.line(this.margin + signatureWidth + 8, baseline + 2, this.margin + signatureWidth + 98, baseline + 2);

      // Centre: where the sheet came from, then the page it is. Each piece is measured in its own face.
      const source = shaped(this.footerInfo.line);
      const pageWord = shaped(this.footerInfo.pageLabel);
      const numbers = String(index) + ' / ' + String(pages);
      const sourceWidth = this.doc.getTextWidth(source);
      const wordWidth = this.doc.getTextWidth(pageWord);
      this.doc.setFont('helvetica');
      const numbersWidth = this.doc.getTextWidth(numbers);
      const bulletWidth = this.doc.getTextWidth('•');
      const gap = 7;
      const total = sourceWidth + gap + bulletWidth + gap + wordWidth + 3 + numbersWidth;
      let cursor = this.width / 2 + total / 2;
      this.doc.setFont('NotoNaskh');
      this.doc.text(source, cursor, baseline, { align: 'right' });
      cursor -= sourceWidth + gap;
      this.doc.setFont('helvetica');
      this.doc.text('•', cursor, baseline, { align: 'right' });
      cursor -= bulletWidth + gap;
      this.doc.setFont('NotoNaskh');
      this.doc.text(pageWord, cursor, baseline, { align: 'right' });
      cursor -= wordWidth + 3;
      this.doc.setFont('helvetica');
      this.doc.text(numbers, cursor, baseline, { align: 'right' });

      // Right: the reference code, in the corner a scanner finds it, so a printed page can be traced back.
      if (this.header.qr !== undefined) this.drawQr(this.header.qr, this.right - 50, this.height - 56, 44);
    }
    return new Uint8Array(this.doc.output('arraybuffer') as ArrayBuffer);
  }
}
