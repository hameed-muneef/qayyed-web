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
  /** The one accent: the navy the heads, the titles and the bar share. */
  primary: [30, 58, 95],
  ink: [15, 23, 42],
  text2: [100, 116, 139],
  border: [226, 232, 240],
  /** The bar's empty track, and the light grey the totals and the reference box sit on. */
  headBg: [226, 232, 240],
  rowAlt: [248, 250, 252],
  bandBg: [248, 250, 252],
  infoBg: [248, 250, 252],
  surface: [255, 255, 255],
  /** A state is a dot and a word: grey is normal, amber is a warning, red is trouble. */
  okText: [100, 116, 139],
  dueText: [220, 38, 38],
  warnText: [180, 83, 9],
  infoText: [100, 116, 139],
  greyText: [100, 116, 139],
  tealText: [100, 116, 139],
  /** A cancelled row is faded and struck: it is still on the page, and it is not money any more. */
  faded: [148, 163, 184],
  footerGrey: [100, 116, 139],
  /** The vertical hairlines inside the navy head, light enough to read as a seam and not as a second colour. */
  headRule: [70, 93, 124],
} as const;

type Colour = readonly [number, number, number];
export type Tone = 'ok' | 'due' | 'info' | 'grey' | 'teal' | 'warn' | 'near';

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

const TONES: Record<Tone, { fg: Colour }> = {
  ok: { fg: SHEET.okText },
  due: { fg: SHEET.dueText },
  info: { fg: SHEET.infoText },
  grey: { fg: SHEET.greyText },
  teal: { fg: SHEET.tealText },
  warn: { fg: SHEET.warnText },
  near: { fg: SHEET.warnText },
};

export async function loadLogo(): Promise<string | null> {
  try {
    // The trimmed mark: the source carries a transparent border, and in a PDF that border is pixels the file
    // pays for and the page never shows.
    const response = await fetch('/assets/logo_mark_pdf.png');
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
  private readonly rowHeight = 34;
  private y = 0;
  private columns: readonly SheetColumn[] = [];

  constructor(logo: string | null, header: SheetHeader, footer: SheetFooter) {
    // `compress` is what keeps the file small: the logo is a 512px raster, and uncompressed it is most of a
    // megabyte on a page that carries three thousand bytes of text. Flate is lossless, so the page is identical.
    this.doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4', compress: true });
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
  strong(
    text: string,
    x: number,
    baseline: number,
    size: number,
    align: 'left' | 'right' | 'center',
    colour: Colour = SHEET.ink,
  ): void {
    const arabic = /[\u0600-\u06FF]/.test(text);
    if (arabic) {
      const right = align === 'right' ? x : align === 'center' ? x + this.mixedWidth(text, size) / 2 : x;
      this.mixed(text, right, baseline, size, colour);
      this.mixed(text, right + 0.3, baseline, size, colour);
      return;
    }
    this.doc.setFont('helvetica');
    this.doc.setFontSize(size);
    this.doc.text(text, x, baseline, { align });
    this.doc.text(text, x + 0.3, baseline, { align });
  }

  /**
   * A label set one step heavier than the value beside it, in the label's own ink.
   *
   * Noto Naskh draws «تاريخ» heavier than «الإصدار», so a two-word label reads as two tones; the second pass
   * thickens the lighter word until the whole label is one weight, the way the screen's medium face does.
   */
  private medium(text: string, right: number, baseline: number, size: number, colour: Colour): void {
    this.mixed(text, right, baseline, size, colour);
    this.mixed(text, right + 0.25, baseline, size, colour);
  }

  /** A figure or a date measured in the face it is drawn in: helvetica for Latin, Naskh for Arabic. */
  private measureValue(text: string, size: number): number {
    const arabic = /[\u0600-\u06FF]/.test(text);
    const latin = /[\x20-\x7E]/.test(text);
    if (arabic && latin) {
      const runs = text.match(/[\u0600-\u06FF][\u0600-\u06FF\s\u060C\u061B\u061F]*|[^\u0600-\u06FF]+/g) ?? [text];
      let width = 0;
      for (const run of runs) {
        const runArabic = /[\u0600-\u06FF]/.test(run);
        this.doc.setFont(runArabic ? 'NotoNaskh' : 'helvetica');
        this.doc.setFontSize(size);
        width += this.doc.getTextWidth(runArabic ? shaped(run) : run);
      }
      return width;
    }
    this.doc.setFont(arabic ? 'NotoNaskh' : 'helvetica');
    this.doc.setFontSize(size);
    return this.doc.getTextWidth(arabic ? shaped(text) : text);
  }

  /** A label and its value, as wide as the pair is drawn. */
  private pairWidth(label: string, value: string, size: number): number {
    return this.measure(shaped(label), size) + 10 + this.measureValue(value, size);
  }

  private measure(text: string, size: number): number {
    this.doc.setFont('NotoNaskh');
    this.doc.setFontSize(size);
    return this.doc.getTextWidth(text);
  }

  /** A label in Arabic and its value in digits: the shaper rewrites digits, so the two are drawn separately. */
  private pair(label: string, value: string, x: number, baseline: number, size: number): void {
    const labelWidth = this.mixedWidth(label, size);
    this.mixed(label, x, baseline, size, SHEET.text2);
    const arabic = /[\u0600-\u06FF]/.test(value);
    const latin = /[\x20-\x7E]/.test(value);
    // A value that is Arabic and a date at once («من 01/12/2026 إلى 20/12/2026») is drawn word by word too.
    if (arabic) {
      this.mixed(value, x - labelWidth - 10, baseline, size, SHEET.ink);
      return;
    }
    if (latin) {
      this.doc.setFont('helvetica');
      this.doc.setFontSize(size);
      this.ink(SHEET.ink);
      this.doc.text(value, x - labelWidth - 10, baseline, { align: 'right' });
      return;
    }
    this.doc.setFont('NotoNaskh');
    this.doc.setFontSize(size);
    this.ink(SHEET.ink);
    this.doc.text(value, x - labelWidth - 10, baseline, { align: 'right' });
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
  private moneyCell(
    text: string,
    x: number,
    baseline: number,
    size: number,
    align: 'right' | 'center',
    colour: Colour = SHEET.ink,
  ): void {
    // An empty money cell carries a light dash, not a hole: a dash is drawn as a line so it is always visible.
    if (/^[—\-](\s|$)/.test(text)) {
      this.stroke(colour);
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
      this.ink(colour);
      this.doc.text(plain ? text : shaped(text), x, baseline, { align });
      return;
    }
    const [, figure = '', unit = ''] = match;
    // The figure owns the first line and the currency takes the second, small and grey: the same two lines the
    // page shows, so the PDF and the screen are one document.
    const unitSize = 6.5;
    this.doc.setFont('helvetica');
    this.doc.setFontSize(size);
    this.ink(colour);
    this.doc.text(figure, x, baseline, { align });
    this.doc.setFont('NotoNaskh');
    this.doc.setFontSize(unitSize);
    this.ink(colour === SHEET.ink ? SHEET.text2 : colour);
    this.mixed(unit, align === 'right' ? x : x + this.mixedWidth(unit, unitSize) / 2, baseline + 8.5, unitSize, colour === SHEET.ink ? SHEET.text2 : colour);
  }

  /** One word, drawn run by run: an Arabic run is shaped, a Latin run keeps its own face. */
  private token(text: string, right: number, baseline: number, size: number, colour: Colour): number {
    const runs = text.match(/[\u0600-\u06FF][\u0600-\u06FF\u060C\u061B\u061F\u0640]*|[^\u0600-\u06FF]+/g) ?? [text];
    let cursor = right;
    for (const run of runs) {
      const arabic = /[\u0600-\u06FF]/.test(run);
      this.doc.setFont(arabic ? 'NotoNaskh' : 'helvetica');
      this.doc.setFontSize(size);
      this.ink(colour);
      const piece = arabic ? shaped(run) : run;
      this.doc.text(piece, cursor, baseline, { align: 'right' });
      cursor -= this.doc.getTextWidth(piece);
    }
    return right - cursor;
  }

  /**
   * The gap between two words. Not a guess: the drawn glyphs run a little wider than the font's advance widths
   * in jsPDF, so a gap of a plain space closes up on the page («تمالإصدار»). The gap carries that slack plus a
   * real space, which reads as one space at every size.
   */
  private gap(size: number): number {
    return size * 0.28 + Math.max(1, size * 0.16);
  }

  private tokenWidth(text: string, size: number): number {
    const runs = text.match(/[\u0600-\u06FF][\u0600-\u06FF\u060C\u061B\u061F\u0640]*|[^\u0600-\u06FF]+/g) ?? [text];
    let width = 0;
    for (const run of runs) {
      const arabic = /[\u0600-\u06FF]/.test(run);
      this.doc.setFont(arabic ? 'NotoNaskh' : 'helvetica');
      this.doc.setFontSize(size);
      width += this.doc.getTextWidth(arabic ? shaped(run) : run);
    }
    return width;
  }

  /**
   * Arabic drawn word by word.
   *
   * The shaper reverses a run, so a space left inside the run is a space the PDF loses: «تاريخ الإصدار» came out
   * as one glued word. Every word is therefore drawn on its own, at its own measured place, and the gap between
   * words is a gap this code owns.
   */
  private mixed(
    text: string,
    x: number,
    baseline: number,
    size: number,
    colour: Colour = SHEET.ink,
    limit = 0,
  ): void {
    const words = text.split(/\s+/).filter((word) => word !== '');
    if (words.length === 0) return;
    const space = this.gap(size);
    const widths = words.map((word) => this.tokenWidth(word, size));
    const total = widths.reduce((sum, width) => sum + width, 0) + space * (words.length - 1);
    let cursor = x;
    void total;
    words.forEach((word, index) => {
      const width = widths[index] ?? 0;
      // A description that does not fit its column stops at the column's edge: it never writes over its neighbour.
      if (limit > 0 && cursor - width < limit) {
        this.doc.setFont('NotoNaskh');
        this.doc.setFontSize(size);
        this.ink(colour);
        this.doc.text('…', cursor, baseline, { align: 'right' });
        return;
      }
      this.token(word, cursor, baseline, size, colour);
      cursor -= width + space;
    });
  }

  /** The same text, measured the way it is drawn. */
  private mixedWidth(text: string, size: number): number {
    const words = text.split(/\s+/).filter((word) => word !== '');
    if (words.length === 0) return 0;
    const space = this.gap(size);
    return words.reduce((sum, word) => sum + this.tokenWidth(word, size), 0) + space * (words.length - 1);
  }

  /** The brand block on the right and the document's own identity on the left, then the cards. */
  start(cards: readonly SheetCard[]): void {
    const { brand, brandLine, title, subtitle, facts } = this.header;
    let brandLeft = this.right;
    if (this.logo !== null) {
      // Drawn from the trimmed mark into the box the untrimmed one filled: same place, same size on the page,
      // a third of the pixels in the file.
      const box = 40;
      const trim = { x: 61 / 512, y: 26 / 512, w: 380 / 512, h: 429 / 512 };
      this.doc.addImage(
        this.logo,
        'PNG',
        this.right - box + box * trim.x,
        34 + box * trim.y,
        box * trim.w,
        box * trim.h,
      );
      brandLeft = this.right - 50;
    }
    this.ink(SHEET.ink);
    this.strong(brand, brandLeft, 52, 13, 'right');
    if (brandLine !== null && brandLine.trim() !== '') {
      this.doc.setFont('NotoNaskh');
      this.doc.setFontSize(8);
      this.ink(SHEET.text2);
      this.mixed(brandLine, brandLeft, 68, 8.5, SHEET.text2);
    }

    // Two columns, not a ragged list: every label ends on the same right edge and every value starts on the
    // same left edge, so the block reads as a table of facts.
    const labelColumn = facts.reduce((widest, fact) => Math.max(widest, this.mixedWidth(fact.label, 8.5)), 0);
    const valueColumn = facts.reduce((widest, fact) => Math.max(widest, this.mixedWidth(fact.value, 8.5)), 0);
    let widest = labelColumn + 10 + valueColumn;
    widest = Math.max(widest, this.measure(shaped(title), 16));
    if (subtitle !== null) widest = Math.max(widest, this.measure(shaped(subtitle), 10.5));
    const left = this.margin + Math.max(widest, 150);
    this.ink(SHEET.primary);
    this.strong(title, left, 50, 16, 'right');
    if (subtitle !== null) {
      this.doc.setFont('NotoNaskh');
      this.doc.setFontSize(10.5);
      this.ink(SHEET.ink);
      this.mixed(subtitle, left, 70, 9, SHEET.text2);
    }
    // The facts grow the header: a sheet with five of them gets the room it needs, and the rule and the cards
    // move down with it instead of being written over.
    let line = subtitle === null ? 74 : 90;
    facts.forEach((fact) => {
      this.medium(fact.label, left, line, 8.5, SHEET.text2);
      this.mixed(fact.value, left - labelColumn - 10, line, 8.5, SHEET.ink);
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
    const height = 74;
    const gap = 12;
    const width = (this.usable - gap * (cards.length - 1)) / cards.length;
    cards.forEach((card, index) => {
      const left = this.right - width - index * (width + gap);
      // Every card is the same white panel with the same hairline: the figures differ, the frame does not.
      this.fill(SHEET.surface);
      this.stroke(SHEET.border);
      this.doc.setLineWidth(0.8);
      this.doc.roundedRect(left, top, width, height, 8, 8, 'FD');
      this.mixed(card.label, left + width - 12, top + 17, 8, SHEET.text2);

      // The figure on its own line, the currency's whole name under it, small and grey.
      const unit = card.unit === undefined ? '' : card.unit;
      // A card whose figure is not a figure («غير متاح») keeps the Arabic face, so the words still print.
      const arabicValue = /[\u0600-\u06FF]/.test(card.value);
      this.doc.setFont(arabicValue ? 'NotoNaskh' : 'helvetica');
      this.doc.setFontSize(arabicValue ? 12 : 17);
      const right = left + width - 12;
      this.ink(SHEET.ink);
      this.doc.text(arabicValue ? shaped(card.value) : card.value, right, top + 40, { align: 'right' });
      if (unit !== '') {
        this.doc.setFont('NotoNaskh');
        this.doc.setFontSize(7);
        this.mixed(unit, right, top + 50, 7, SHEET.text2);
      }

      // Under the figure and aligned to it, with the card's own margin below: never on the card's edge.
      if (card.chip !== undefined) this.dotChipAt(card.chip.text, left + width - 12, top + 62, card.chip.tone);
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

  /**
   * A state on the sheet is a small filled dot and its word, in the tone's own ink: no badge, no wash.
   * The dot is drawn first because the line reads right to left.
   */
  private dotChip(text: string, centre: number, top: number, tone: Tone): void {
    const palette = TONES[tone];
    this.doc.setFont('NotoNaskh');
    this.doc.setFontSize(8);
    const label = shaped(text);
    const width = this.doc.getTextWidth(label);
    const total = width + 9;
    const left = centre - total / 2;
    this.fill(palette.fg);
    this.doc.circle(left + total - 2.5, top + 10, 2.1, 'F');
    this.ink(palette.fg);
    this.doc.text(label, left + total - 9, top + 13, { align: 'right' });
  }

  /** The same dot and word, ending at a given right edge: a card's state sits under its figure, aligned to it. */
  private dotChipAt(text: string, right: number, baseline: number, tone: Tone): void {
    const palette = TONES[tone];
    this.doc.setFont('NotoNaskh');
    this.doc.setFontSize(8);
    const label = shaped(text);
    const width = this.doc.getTextWidth(label);
    this.fill(palette.fg);
    this.doc.circle(right, baseline - 2.6, 2.1, 'F');
    this.ink(palette.fg);
    this.doc.text(label, right - 7, baseline, { align: 'right' });
    void width;
  }

  private tableHead(): void {
    const tall = this.columns.some((column) => column.unit !== undefined);
    // The band carries the page's smallest type on its darkest ground: it gets the height the heavier, larger
    // labels need, and every label sits on one baseline so the band reads as one row and not a ragged edge.
    const height = tall ? 36 : 30;
    // The head is the navy band on both sheets: the columns are the same instrument, so they wear the same ink.
    this.fill(SHEET.primary);
    this.doc.rect(this.margin, this.y, this.usable, height, 'F');
    const boxes = this.columnBoxes(this.columns);
    this.stroke(SHEET.headRule);
    this.doc.setLineWidth(0.6);
    for (const box of boxes.slice(0, -1)) {
      this.doc.line(box.left, this.y, box.left, this.y + height);
    }
    const white: Colour = [255, 255, 255];
    // The unit's ink: white at about 87%, readable on the band and plainly quieter than the label above it.
    const unitInk: Colour = [222, 230, 241];
    this.ink(white);
    this.columns.forEach((column, index) => {
      this.strong(column.title, boxes[index]?.centre ?? 0, this.y + (tall ? 16 : 19), 9.6, 'center', white);
      if (column.unit !== undefined) {
        this.doc.setFont('NotoNaskh');
        this.doc.setFontSize(7.2);
        // The unit sits on the navy band, so it takes a light ink of its own or it disappears into it.
        this.mixed(
          column.unit,
          (boxes[index]?.centre ?? 0) + this.mixedWidth(column.unit, 7.2) / 2,
          this.y + 29,
          7.2,
          unitInk,
        );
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
      const gone = struck[index] === true;
      // A cancelled row is still on the page and no longer money: its ink fades before its words are struck.
      const inkColour = gone ? SHEET.faded : SHEET.ink;
      row.forEach((text, columnIndex) => {
        const column = columns[columnIndex];
        if (column === undefined) return;
        const box = boxes[columnIndex];
        if (column.align === 'right') {
          this.mixed(text, (box?.left ?? 0) + (box?.width ?? 0) - 10, baseline, 9, inkColour, (box?.left ?? 0) + 6);
          return;
        }
        if (columnIndex === columns.length - 1) {
          // The state word is plain unless something happened to the row: a page of coloured badges says nothing.
          const tone = tones[index] ?? null;
          if (tone === null || text.trim() === '') {
            this.doc.setFont('NotoNaskh');
            this.doc.setFontSize(9);
            this.ink(gone ? SHEET.faded : SHEET.text2);
            this.mixed(
              text,
              (box?.centre ?? 0) + this.mixedWidth(text, 9) / 2,
              baseline,
              9,
              inkColour,
            );
          }
          return;
        }
        this.moneyCell(text, box?.centre ?? 0, baseline, 9, 'center', inkColour);
      });
      if (gone) {
        // Only the words are struck: a rule across the whole row reads as a page divider, not as a cancellation.
        this.stroke(SHEET.faded);
        this.doc.setLineWidth(0.6);
        row.forEach((text, columnIndex) => {
          const box = boxes[columnIndex];
          if (box === undefined || text.trim() === '' || text === '-') return;
          const width = Math.min(this.measure(shaped(text), 9) + 6, box.width - 10);
          this.doc.line(box.left + box.width / 2 - width / 2, this.y + 12, box.left + box.width / 2 + width / 2, this.y + 12);
        });
      }
      // The seams between the columns, the same hairline the rows are ruled with.
      this.stroke(SHEET.border);
      this.doc.setLineWidth(0.5);
      for (const box of boxes.slice(0, -1)) {
        this.doc.line(box.left, this.y, box.left, this.y + this.rowHeight);
      }
      this.doc.line(this.margin, this.y + this.rowHeight, this.right, this.y + this.rowHeight);
      this.y += this.rowHeight;
      const tone = tones[index] ?? null;
      const state = row[columns.length - 1] ?? '';
      if (tone !== null && state.trim() !== '') {
        this.dotChip(state, centres[columns.length - 1] ?? 0, this.y - this.rowHeight + 3, tone);
      }
    });
  }

  bands(bands: readonly SheetBand[]): void {
    const centres = this.columnCentres(this.columns);
    bands.forEach((band) => {
      this.y += 6;
      this.fill(SHEET.bandBg);
      this.stroke(SHEET.border);
      this.doc.setLineWidth(0.8);
      // Tall enough for the figure and the currency under it: a band is a row, and a row carries both lines.
      this.doc.roundedRect(this.margin, this.y, this.usable, 32, 6, 6, 'FD');
      this.ink(SHEET.ink);
      // The label keeps to the right of the first money column; the state word lives in its own column.
      this.strong(band.label, this.right - 14, this.y + 16, 10, 'right');
      if (band.middle !== undefined && band.middle.trim() !== '') {
        this.strong(band.middle, centres[1] ?? 0, this.y + 17, 10, 'center');
      }
      for (const key of Object.keys(band.cells)) {
        const index = Number(key);
        const text = band.cells[index] ?? '';
        this.moneyCell(text, centres[index] ?? 0, this.y + 17, index === 5 ? 11.5 : 10, 'center');
      }
      if (band.chip !== undefined) {
        this.dotChip(band.chip.text, centres[this.columns.length - 1] ?? 0, this.y + 5, band.chip.tone);
      }
      this.y += 34;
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
    this.doc.text(':', this.right - captionWidth - 2, this.y + 12, { align: 'right' });
    this.doc.text(String(percent) + '%', this.right - captionWidth - 8, this.y + 12, { align: 'right' });
    this.y += 20;
    const height = 10;
    this.fill(SHEET.headBg);
    this.doc.roundedRect(this.margin, this.y, this.usable, height, height / 2, height / 2, 'F');
    const filled = Math.min(Math.max(percent, 0), 100);
    if (filled > 0) {
      // The share is read from the right, like the sentence above it.
      const width = Math.max((filled * this.usable) / 100, height);
      this.fill(SHEET.primary);
      this.doc.rect(this.right - width, this.y, width, height, 'F');
      this.doc.roundedRect(this.right - width, this.y, width, height, height / 2, height / 2, 'F');
    }
    this.y += height + 12;
    if (subline !== '') {
      this.doc.setFont('NotoNaskh');
      this.doc.setFontSize(8.5);
      this.ink(SHEET.text2);
      this.mixed(subline, this.right, this.y, 8.5, SHEET.text2);
      this.y += 12;
    }
  }

  /** A quiet box of context: labelled figures the reader needs but did not come for, one to a line. */
  info(items: readonly { readonly label: string; readonly value: string }[]): void {
    const lines = items.filter((item) => item.value !== '');
    if (lines.length === 0) return;
    // One line when the pairs are short enough to sit side by side, stacked when they are not: the box is as
    // wide as its content, so a short reconciliation never becomes a tall empty panel.
    const widths = lines.map((item) => this.pairWidth(item.label, item.value, 9));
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
    // Full width, the way the reference box is: the two quiet boxes below a table line up on both edges.
    const width = this.usable;
    this.y += 6;
    this.fill(SHEET.infoBg);
    this.stroke(SHEET.border);
    this.doc.setLineWidth(0.8);
    // The box sits on the left, away from the corner the reference code owns.
    const boxLeft = this.margin;
    this.doc.roundedRect(boxLeft, this.y, width, height, 6, 6, 'FD');
    this.ink(SHEET.ink);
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

  /** The reference box: full width, a hairline, the grey the totals sit on, and nothing clipped. */
  infoBox(items: readonly { readonly label: string; readonly value: string }[], title = ''): void {
    const lines = items.filter((item) => item.value !== '');
    if (lines.length === 0) return;
    // The box hugs what it carries: a short note does not get a page-wide frame with an empty middle.
    const labelColumn = lines.reduce((widest, item) => Math.max(widest, this.mixedWidth(item.label, 9)), 0);
    const valueColumn = lines.reduce((widest, item) => Math.max(widest, this.mixedWidth(item.value, 9)), 0);
    const titleWidth = title.trim() === '' ? 0 : this.mixedWidth(title, 9);
    const width = Math.min(
      Math.max(labelColumn + 10 + valueColumn, titleWidth) + 30,
      this.usable,
    );
    const height = (title.trim() === '' ? 0 : 15) + lines.length * 14 + 12;
    if (this.y + 8 + height > this.height - 38) {
      this.doc.addPage();
      this.start([]);
    }
    this.y += 8;
    this.fill(SHEET.infoBg);
    this.stroke(SHEET.border);
    this.doc.setLineWidth(0.8);
    // The box sits on the left, away from the corner the reference code owns.
    const boxLeft = this.right - width;
    this.doc.roundedRect(boxLeft, this.y, width, height, 6, 6, 'FD');
    let line = this.y + 13;
    if (title.trim() !== '') {
      this.mixed(title, this.right - 14, line, 9, SHEET.text2);
      line += 15;
    }
    lines.forEach((item) => {
      this.medium(item.label, this.right - 14, line, 9, SHEET.text2);
      this.mixed(item.value, this.right - 14 - labelColumn - 10, line, 9, SHEET.ink);
      line += 14;
    });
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

      // One line under the rule, centred: where the sheet came from, then the page it is of how many. Each
      // piece is measured in its own face, so the Arabic word and the figure beside it never swap places.
      const gap = 7;
      const pieces: { readonly text: string; readonly face: 'arabic' | 'latin'; readonly after: number }[] = [
        { text: this.footerInfo.line, face: 'arabic', after: gap },
        { text: '•', face: 'latin', after: gap },
        { text: this.footerInfo.pageLabel, face: 'arabic', after: 3 },
        { text: String(index), face: 'latin', after: 3 },
        { text: 'من', face: 'arabic', after: 3 },
        { text: String(pages), face: 'latin', after: 0 },
      ];
      const widths = pieces.map((piece) => {
        if (piece.face === 'arabic') return this.mixedWidth(piece.text, 8);
        this.doc.setFont('helvetica');
        this.doc.setFontSize(8);
        return this.doc.getTextWidth(piece.text);
      });
      const total = widths.reduce((sum, width, pieceIndex) => sum + width + (pieces[pieceIndex]?.after ?? 0), 0);
      let cursor = this.width / 2 + total / 2;
      this.ink(SHEET.footerGrey);
      pieces.forEach((piece, pieceIndex) => {
        if (piece.face === 'arabic') {
          this.mixed(piece.text, cursor, baseline, 8, SHEET.footerGrey);
        } else {
          this.doc.setFont('helvetica');
          this.doc.setFontSize(8);
          this.ink(SHEET.footerGrey);
          this.doc.text(piece.text, cursor, baseline, { align: 'right' });
        }
        cursor -= (widths[pieceIndex] ?? 0) + piece.after;
      });

      // Right: the reference code, in the corner a scanner finds it, so a printed page can be traced back.
      if (this.header.qr !== undefined) this.drawQr(this.header.qr, this.right - 50, this.height - 56, 44);
    }
    return new Uint8Array(this.doc.output('arraybuffer') as ArrayBuffer);
  }

}
