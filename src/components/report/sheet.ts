import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { base64, shaped } from './files';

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
  /** A block under the table is a quiet panel: a 6% wash of the brand navy with its edge at 12% of the same hue. */
  blockBg: [239, 243, 248],
  /** The block's title and row names: dark enough to clear 4.5:1 on that wash. */
  blockLabel: [85, 100, 122],
  blockBorder: [223, 231, 241],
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
  /** The report design's banner: navy on the right, purple on the left, the way the screen draws it. */
  bannerStart: [30, 58, 95],
  bannerMid: [59, 48, 136],
  bannerEnd: [109, 40, 217],
  /** The banner's bottom edge, and the dot in front of a section's heading. */
  accent: [139, 92, 246],
  purple: [109, 40, 217],
  /** A card's wash, and the wash behind a table's head and its closing row. */
  cardBg: [248, 250, 252],
  headWash: [241, 245, 249],
  /** Words on the banner: white, and a light lavender for everything beside the brand. */
  onBanner: [255, 255, 255],
  onBannerSoft: [219, 219, 238],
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
  /** A figure column: its cells end on the column's right guide, the same edge the blocks below it use. */
  readonly numeric?: boolean;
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
  /**
   * The report design the screen shows: the purple banner, the party card, the dotted section heads and the
   * light table head. Unset keeps the plain sheet the budget report has always printed.
   */
  readonly design?: 'a4';
  /** The banner's left block, one line each: the document's own number, its dates and its currency. */
  readonly meta?: readonly SheetFact[];
  /** The card under the banner: who issued the sheet, and who it is addressed to. */
  readonly party?: {
    readonly heading: string;
    readonly columns: readonly {
      readonly icon: 'shop' | 'user';
      readonly facts: readonly SheetFact[];
    }[];
  };
  /** The headings the sheet draws itself, above the figures and above the table. */
  readonly headings?: { readonly summary: string; readonly table: string };
  /** Optional business logo data URL overriding the default Qayyed emblem. */
  readonly customLogoDataUrl?: string | null;
}

export interface SheetFooter {
  /** Where the sheet came from. Absent on a document that must not carry that line at all. */
  readonly line?: string;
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
    const loadFont = async (): Promise<ArrayBuffer> => {
      try {
        const primary = await fetch('/fonts/noto_arabic_regular.ttf');
        if (primary.ok) return primary.arrayBuffer();
      } catch {
        // Fallback to Noto Naskh below
      }
      const fallback = await fetch('/fonts/noto_naskh_regular.ttf');
      return fallback.arrayBuffer();
    };
    const [fontBuffer, defaultLogo] = await Promise.all([loadFont(), loadLogo()]);
    const effectiveLogo =
      header.customLogoDataUrl !== undefined &&
      header.customLogoDataUrl !== null &&
      header.customLogoDataUrl !== ''
        ? header.customLogoDataUrl
        : defaultLogo;
    const sheet = new Sheet(effectiveLogo, header, footer);
    sheet.doc.addFileToVFS('noto_naskh.ttf', base64(fontBuffer));
    sheet.doc.addFont('noto_naskh.ttf', 'NotoNaskh', 'normal');
    sheet.doc.setFont('NotoNaskh');
    return sheet;
  }

  private imageFormat(dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' {
    if (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg')) return 'JPEG';
    if (dataUrl.startsWith('data:image/webp')) return 'WEBP';
    return 'PNG';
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

  private measure(text: string, size: number): number {
    this.doc.setFont('NotoNaskh');
    this.doc.setFontSize(size);
    return this.doc.getTextWidth(text);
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
    if (/^[—-](\s|$)/.test(text)) {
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
    this.mixed(
      unit,
      align === 'right' ? x : x + this.mixedWidth(unit, unitSize) / 2,
      baseline + 8.5,
      unitSize,
      colour === SHEET.ink ? SHEET.text2 : colour,
    );
  }

  /** One word, drawn run by run: an Arabic run is shaped, a Latin run keeps its own face. */
  private token(text: string, right: number, baseline: number, size: number, colour: Colour): number {
    const runs = text.match(/[\u0600-\u06FF][\u0600-\u06FF\u060C\u061B\u061F\u0640]*|[^\u0600-\u06FF]+/g) ?? [
      text,
    ];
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
    const runs = text.match(/[\u0600-\u06FF][\u0600-\u06FF\u060C\u061B\u061F\u0640]*|[^\u0600-\u06FF]+/g) ?? [
      text,
    ];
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
    if (this.header.design === 'a4') {
      this.startA4(cards);
      return;
    }
    const { brand, brandLine, title, subtitle, facts } = this.header;
    let brandLeft = this.right;
    if (this.logo !== null) {
      const box = 40;
      try {
        this.doc.addImage(this.logo, this.imageFormat(this.logo), this.right - box, 34, box, box);
        brandLeft = this.right - 50;
      } catch {
        // Ignore malformed custom logo
      }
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

  /** The banner's colour at a point across the page: navy on the right, purple on the left. */
  private bannerColour(t: number): Colour {
    const lerp = (from: Colour, to: Colour, k: number): Colour => [
      Math.round(from[0] + (to[0] - from[0]) * k),
      Math.round(from[1] + (to[1] - from[1]) * k),
      Math.round(from[2] + (to[2] - from[2]) * k),
    ];
    const half = 0.55;
    if (t <= half) return lerp(SHEET.bannerStart, SHEET.bannerMid, t / half);
    return lerp(SHEET.bannerMid, SHEET.bannerEnd, (t - half) / (1 - half));
  }

  /** The banner itself: the wash, then the strip of accent along its bottom edge. */
  private bannerBand(top: number, height: number): void {
    const steps = 110;
    const step = this.width / steps;
    for (let index = 0; index < steps; index += 1) {
      const t = index / (steps - 1);
      this.fill(this.bannerColour(t));
      this.doc.rect(this.width - (index + 1) * step, top, step + 0.7, height, 'F');
    }
    this.fill(SHEET.accent);
    this.doc.rect(0, top + height, this.width, 3, 'F');
  }

  /**
   * The report design: the product's banner with the document's own number on it, the party card, the title,
   * the section heading and the figures. The screen draws this page; the paper has to be the same page.
   */
  private startA4(cards: readonly SheetCard[]): void {
    const height = 92;
    this.bannerBand(0, height);

    const tile = 44;
    const tileRight = this.width - 24;
    const tileTop = (height - tile) / 2;
    if (this.logo !== null) {
      try {
        this.doc.addImage(this.logo, this.imageFormat(this.logo), tileRight - tile, tileTop, tile, tile);
      } catch {
        // Ignore malformed custom logo
      }
    } else {
      const local = this.bannerColour((this.width - tileRight) / this.width);
      this.fill([
        Math.round(local[0] + (255 - local[0]) * 0.16),
        Math.round(local[1] + (255 - local[1]) * 0.16),
        Math.round(local[2] + (255 - local[2]) * 0.16),
      ]);
      this.doc.roundedRect(tileRight - tile, tileTop, tile, tile, 10, 10, 'F');
    }

    const hasCustomBrand =
      this.header.customLogoDataUrl !== undefined &&
      this.header.customLogoDataUrl !== null &&
      this.header.customLogoDataUrl !== '' &&
      this.header.brand.trim() !== '';
    const brandRight = tileRight - tile - 12;
    this.strong(
      hasCustomBrand ? this.header.brand : 'قيّد • Qayyed',
      brandRight,
      tileTop + 20,
      15,
      'right',
      SHEET.onBanner,
    );
    this.mixed(
      hasCustomBrand ? 'صادر عبر تطبيق قيّد للإدارة المالية' : 'تطبيق الإدارة المالية والمحاسبية',
      brandRight,
      tileTop + 34,
      8,
      SHEET.onBannerSoft,
    );

    // The document's own identity on the other side of the banner, one line each.
    const metaRight = this.width * 0.46;
    let line = tileTop + 8;
    (this.header.meta ?? []).forEach((fact, index) => {
      const text = fact.label + ': ' + fact.value;
      if (index === 0) this.strong(text, metaRight, line, 8.5, 'right', SHEET.onBanner);
      else this.mixed(text, metaRight, line, 8, SHEET.onBannerSoft);
      line += 12;
    });

    let y = height + 18;
    const party = this.header.party;
    if (party !== undefined) y = this.partyCard(party, y);
    y = this.titleBox(y);
    y = this.sectionHeadAt(this.header.headings?.summary ?? '', y);
    this.y = this.drawCards(cards, y);
  }

  /** Who issued the sheet and who it is for: one column each, under one heading. */
  private partyCard(party: NonNullable<SheetHeader['party']>, top: number): number {
    const padding = 12;
    const headHeight = 17;
    const rows = party.columns.reduce((most, column) => Math.max(most, column.facts.length), 1);
    const height = headHeight + padding + rows * 12 + 2;
    this.fill(SHEET.cardBg);
    this.stroke(SHEET.border);
    this.doc.setLineWidth(0.8);
    this.doc.roundedRect(this.margin, top, this.usable, height, 8, 8, 'FD');
    // The heading's wash keeps the card's top corners: a rounded strip, then the card drawn over its lower half.
    this.fill(SHEET.headWash);
    this.doc.roundedRect(this.margin, top, this.usable, headHeight * 2, 8, 8, 'F');
    this.fill(SHEET.cardBg);
    this.doc.rect(this.margin, top + headHeight, this.usable, headHeight, 'F');
    this.stroke(SHEET.border);
    this.doc.setLineWidth(0.8);
    this.doc.line(this.margin, top + headHeight, this.right, top + headHeight);
    this.strong(party.heading, this.right - padding, top + 12, 8.5, 'right', SHEET.primary);

    const columnRight = [this.right - padding, this.margin + this.usable / 2 - 6];
    party.columns.slice(0, 2).forEach((column, columnIndex) => {
      let row = top + headHeight + 12;
      const right = columnRight[columnIndex] ?? this.right - padding;
      column.facts.forEach((fact) => {
        const label = fact.label + ':';
        this.medium(label, right, row, 7.5, SHEET.text2);
        const width = this.mixedWidth(label, 7.5);
        this.mixed(fact.value, right - width - 5, row, 7.5, SHEET.ink, this.margin + 4);
        row += 12;
      });
    });
    return top + height + 12;
  }

  /** The document's title, stated once and centred, the way the reference sets it. */
  private titleBox(top: number): number {
    const height = 36;
    this.fill(SHEET.cardBg);
    this.stroke(SHEET.border);
    this.doc.setLineWidth(0.8);
    this.doc.roundedRect(this.margin, top, this.usable, height, 8, 8, 'FD');
    const title = this.header.title;
    const titleWidth = this.measure(shaped(title), 11.5);
    this.strong(title, this.width / 2 + titleWidth / 2, top + 16, 11.5, 'right', SHEET.primary);
    const subtitle = this.header.subtitle;
    if (subtitle !== null && subtitle.trim() !== '') {
      const width = this.mixedWidth(subtitle, 7.5);
      this.mixed(subtitle, this.width / 2 + width / 2, top + 28, 7.5, SHEET.text2);
    }
    return top + height + 12;
  }

  /** A section's heading: a purple dot and its name, the way every section on the screen opens. */
  private sectionHeadAt(title: string, top: number): number {
    if (title.trim() === '') return top;
    this.fill(SHEET.purple);
    this.doc.circle(this.right - 3, top + 4, 2.4, 'F');
    this.strong(title, this.right - 10, top + 8, 9.5, 'right', SHEET.primary);
    return top + 15;
  }

  /** A section heading in the flow of the sheet: the caller opens a section, then draws into it. */
  sectionHead(title: string): void {
    this.y = this.sectionHeadAt(title, this.y + 2);
  }

  private drawCards(cards: readonly SheetCard[], top: number): number {
    if (cards.length === 0) return top;
    const a4 = this.header.design === 'a4';
    const height = a4 ? 62 : 74;
    const gap = 12;
    const width = (this.usable - gap * (cards.length - 1)) / cards.length;
    cards.forEach((card, index) => {
      const left = this.right - width - index * (width + gap);
      // Every card is the same pale panel with the same hairline: the figures differ, the frame does not.
      this.fill(a4 ? SHEET.cardBg : SHEET.surface);
      this.stroke(SHEET.border);
      this.doc.setLineWidth(0.8);
      this.doc.roundedRect(left, top, width, height, a4 ? 10 : 8, a4 ? 10 : 8, 'FD');
      const centre = left + width / 2;
      if (a4) {
        const labelWidth = this.mixedWidth(card.label, 7.5);
        this.mixed(card.label, centre + labelWidth / 2, top + 15, 7.5, SHEET.text2);
      } else {
        this.mixed(card.label, left + width - 12, top + 17, 8, SHEET.text2);
      }

      // The figure on its own line, the currency's whole name under it, small and grey.
      const unit = card.unit === undefined ? '' : card.unit;
      // A card whose figure is not a figure («غير متاح») keeps the Arabic face, so the words still print.
      const arabicValue = /[\u0600-\u06FF]/.test(card.value);
      this.doc.setFont(arabicValue ? 'NotoNaskh' : 'helvetica');
      this.doc.setFontSize(arabicValue ? 12 : a4 ? 12 : 17);
      const right = left + width - 12;
      this.ink(SHEET.ink);
      if (a4) {
        // Centred on the card, the currency's whole name after the figure on the same line, smaller.
        const figure = arabicValue ? shaped(card.value) : card.value;
        const figureWidth = this.doc.getTextWidth(figure);
        const unitWidth = unit === '' ? 0 : this.mixedWidth(unit, 6.5) + 3;
        const start = centre + (figureWidth + unitWidth) / 2;
        this.doc.setFont(arabicValue ? 'NotoNaskh' : 'helvetica');
        this.doc.setFontSize(12);
        this.ink(SHEET.ink);
        this.doc.text(figure, start, top + 32, { align: 'right' });
        if (unit !== '') this.mixed(unit, start - figureWidth - 3, top + 32, 6.5, SHEET.text2);
        if (card.chip !== undefined) {
          const chipWidth = this.mixedWidth(card.chip.text, 7.5);
          this.dotChipAt(card.chip.text, centre + (chipWidth + 7) / 2, top + 48, card.chip.tone);
        }
      } else {
        this.doc.text(arabicValue ? shaped(card.value) : card.value, right, top + 40, { align: 'right' });
        if (unit !== '') {
          this.doc.setFont('NotoNaskh');
          this.doc.setFontSize(7);
          this.mixed(unit, right, top + 50, 7, SHEET.text2);
        }
        // Under the figure and aligned to it, with the card's own margin below: never on the card's edge.
        if (card.chip !== undefined)
          this.dotChipAt(card.chip.text, left + width - 12, top + 62, card.chip.tone);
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
    const a4 = this.header.design === 'a4';
    const height = tall ? 36 : 30;
    // The head is the navy band on the plain sheet; the report design sets a light one with navy words.
    this.fill(a4 ? SHEET.headWash : SHEET.primary);
    this.doc.rect(this.margin, this.y, this.usable, height, 'F');
    const boxes = this.columnBoxes(this.columns);
    this.stroke(a4 ? SHEET.border : SHEET.headRule);
    this.doc.setLineWidth(0.6);
    for (const box of boxes.slice(0, -1)) {
      this.doc.line(box.left, this.y, box.left, this.y + height);
    }
    const white: Colour = a4 ? SHEET.primary : [255, 255, 255];
    // The unit's ink: white at about 87% on the navy band, grey under the light one.
    const unitInk: Colour = a4 ? SHEET.text2 : [222, 230, 241];
    if (a4) {
      this.stroke(SHEET.border);
      this.doc.setLineWidth(0.8);
      this.doc.line(this.margin, this.y + height, this.right, this.y + height);
    }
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
    /** Which cells a cancellation is drawn through. Unset: everything but the date and the state word. */
    strikeColumns?: readonly number[],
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
      const baseline = this.y + 15;
      const gone = struck[index] === true;
      // A cancelled row is still on the page and no longer money: its ink fades before its words are struck.
      const inkColour = gone ? SHEET.faded : SHEET.ink;
      row.forEach((text, columnIndex) => {
        const column = columns[columnIndex];
        if (column === undefined) return;
        const box = boxes[columnIndex];
        if (column.numeric === true) {
          // A figure ends on its column's right guide, not in the middle of it: the block below shares that edge.
          this.moneyCell(text, (box?.left ?? 0) + (box?.width ?? 0) - 10, baseline, 9, 'right', inkColour);
          return;
        }
        if (column.align === 'right') {
          this.mixed(
            text,
            (box?.left ?? 0) + (box?.width ?? 0) - 10,
            baseline,
            9,
            inkColour,
            (box?.left ?? 0) + 6,
          );
          return;
        }
        if (columnIndex === columns.length - 1) {
          // The state word is plain unless something happened to the row: a page of coloured badges says nothing.
          const tone = tones[index] ?? null;
          if (tone === null || text.trim() === '') {
            this.doc.setFont('NotoNaskh');
            this.doc.setFontSize(9);
            this.ink(gone ? SHEET.faded : SHEET.text2);
            this.mixed(text, (box?.centre ?? 0) + this.mixedWidth(text, 9) / 2, baseline, 9, inkColour);
          }
          return;
        }
        this.moneyCell(text, box?.centre ?? 0, baseline, 9, 'center', inkColour);
      });
      if (gone) {
        // One line per cell, across the cell's own words and nothing else: a rule across the whole row reads as a
        // page divider, and a line wider than its text reads as a second copy of it. The line sits at the middle
        // of the glyphs it crosses, so a naskh's short letters are struck through and not under their tops.
        this.stroke(SHEET.faded);
        this.doc.setLineWidth(0.5);
        row.forEach((text, columnIndex) => {
          const box = boxes[columnIndex];
          // A dash is not money: an empty cell keeps its dash, and only the figures get a line through them.
          if (box === undefined || text.trim() === '' || /^[—-](\s|$)/.test(text)) return;
          // The date and the state word are not what was cancelled, and neither is a running balance that did not
          // move: the caller names the cells the cancellation is drawn through.
          const strikable =
            strikeColumns === undefined
              ? columnIndex !== 0 && columnIndex !== columns.length - 1
              : strikeColumns.includes(columnIndex);
          if (!strikable) return;
          const figure = /^([\d][\d.,]*)\s+[\u0600-\u06FF]/.exec(text);
          const arabic = /[\u0600-\u06FF]/.test(text) && figure === null;
          this.doc.setFont(figure === null ? 'NotoNaskh' : 'helvetica');
          this.doc.setFontSize(9);
          const width = this.doc.getTextWidth(figure === null ? shaped(text) : (figure[1] ?? ''));
          const right = columns[columnIndex]?.align === 'right' || columns[columnIndex]?.numeric === true;
          const centre = right ? box.left + box.width - 10 - width / 2 : box.centre;
          const height = arabic ? baseline - 1.6 : baseline - 3.2;
          this.doc.line(centre - width / 2 - 2, height, centre + width / 2 + 2, height);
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
        this.dotChipAt(
          state,
          (boxes[columns.length - 1]?.left ?? 0) + (boxes[columns.length - 1]?.width ?? 0) - 10,
          this.y - this.rowHeight + 15,
          tone,
        );
      }
    });
  }

  bands(bands: readonly SheetBand[]): void {
    const centres = this.columnCentres(this.columns);
    bands.forEach((band) => {
      this.y += 6;
      this.fill(this.header.design === 'a4' ? SHEET.headWash : SHEET.bandBg);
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
      const boxes = this.columnBoxes(this.columns);
      for (const key of Object.keys(band.cells)) {
        const index = Number(key);
        const text = band.cells[index] ?? '';
        const box = boxes[index];
        // The band is the table's last row: its figures end on the same guides as the rows above them.
        const numeric = this.columns[index]?.numeric === true;
        this.moneyCell(
          text,
          numeric ? (box === undefined ? 0 : box.left + box.width - 10) : (box?.centre ?? 0),
          this.y + 17,
          index === 5 ? 11.5 : 10,
          numeric ? 'right' : 'center',
        );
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
    // The caption is drawn word by word, like every other label: one shaped sentence puts its words in an order
    // the shaper decides, and «الإنفاق» came out as three pieces of itself.
    const captionWidth = this.mixedWidth(caption, 9);
    this.mixed(caption, this.right, this.y + 12, 9, SHEET.ink);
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

  /**
   * One of the blocks under a table: a label on its own line, then a row per line with the name on the right and
   * its figure on the left.
   *
   * Every block is drawn to the same width as the table above it, with the same border, the same corners and the
   * same padding, so the blocks read as one stack and not as three different panels. The rows sit on the table's
   * own columns: the name on the item column, the figure on the money column it belongs to, so the block reads as
   * the table continuing instead of a separate list stretched across the page.
   */
  block(
    title: string,
    items: readonly { readonly label: string; readonly value: string }[],
    guides?: { readonly label: number; readonly value: number },
  ): void {
    const lines = items.filter((item) => item.value !== '');
    if (lines.length === 0 && title.trim() === '') return;
    const padding = 12;
    const titleLine = title.trim() === '' ? 0 : 15;
    const rowHeight = 14;
    const height = padding * 2 + titleLine + Math.max(lines.length, 1) * rowHeight - 4;
    // The block never runs off the page: it moves to a fresh sheet with the header, the way a table does. The
    // footer rule is the floor, not the margin: the block may sit close to it, it may not cross it.
    if (this.y + 8 + height > this.height - 38) {
      this.doc.addPage();
      this.start([]);
    }
    this.y += 8;
    this.fill(this.header.design === 'a4' ? SHEET.cardBg : SHEET.blockBg);
    this.stroke(this.header.design === 'a4' ? SHEET.border : SHEET.blockBorder);
    this.doc.setLineWidth(0.8);
    this.doc.roundedRect(this.margin, this.y, this.usable, height, 6, 6, 'FD');
    let line = this.y + padding + 6;
    if (titleLine > 0) {
      this.mixed(title, this.right - padding, line, 9, SHEET.blockLabel);
      line += titleLine;
    }
    // The table's own columns, when the block follows one: the name starts where the item column starts and the
    // figure ends where its money column ends, so the block sits on the grid above it.
    const boxes = this.columns.length === 0 ? [] : this.columnBoxes(this.columns);
    const labelBox = guides === undefined ? undefined : boxes[guides.label];
    const valueBox = guides === undefined ? undefined : boxes[guides.value];
    const labelRight = labelBox === undefined ? this.right - padding : labelBox.left + labelBox.width - 10;
    const valueRight = valueBox === undefined ? this.margin + padding : valueBox.left + valueBox.width - 10;
    lines.forEach((item) => {
      this.medium(item.label, labelRight, line, 9, SHEET.blockLabel);
      // The figure is right-aligned on its column, the way the table sets the same column's figures, and a value
      // too long for its column stops at the block's edge instead of writing over it.
      this.mixed(item.value, valueRight, line, 9, SHEET.ink, this.margin + padding + 2);
      line += rowHeight;
    });
    this.y += height;
  }

  /** Renders a formal Arabic Tafqeet strip directly under the summary KPI cards. */
  tafqeetBar(text: string): void {
    const clean = text.trim();
    if (clean === '') return;
    const height = 22;
    if (this.y + height > this.height - 50) {
      this.doc.addPage();
      this.start([]);
    }
    this.fill(SHEET.cardBg);
    this.stroke(SHEET.border);
    this.doc.setLineWidth(0.7);
    this.doc.roundedRect(this.margin, this.y - 4, this.usable, height, 6, 6, 'FD');
    this.fill(SHEET.purple);
    this.doc.rect(this.right - 3, this.y - 4, 3, height, 'F');
    this.mixed('المبلغ كتابةً: ' + clean, this.right - 10, this.y + 10, 8.2, SHEET.primary, this.margin + 8);
    this.y += height + 4;
  }

  /** Renders optional payment details / footer note, customer balance confirmation box, and stamp/signature assets. */
  confirmationBlock(opts: {
    readonly footerNote?: string;
    readonly showConfirmation?: boolean;
    readonly stampDataUrl?: string | null;
    readonly signatureDataUrl?: string | null;
  }): void {
    const note = (opts.footerNote ?? '').trim();
    const showConfirm = opts.showConfirmation === true;
    const stamp = opts.stampDataUrl ?? null;
    const sig = opts.signatureDataUrl ?? null;
    if (note === '' && !showConfirm && stamp === null && sig === null) return;

    const noteLines =
      note === ''
        ? []
        : note
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => l !== '')
            .slice(0, 3);
    const noteH = noteLines.length > 0 ? 22 + noteLines.length * 13 : 0;
    const confirmH = showConfirm ? 54 : 0;
    const assetsH = stamp !== null || sig !== null ? 52 : 0;
    const totalNeeded = noteH + confirmH + assetsH + 22;
    if (this.y + totalNeeded > this.height - 60) {
      this.doc.addPage();
      this.start([]);
    }

    if (noteLines.length > 0) {
      this.y += 8;
      this.fill(SHEET.cardBg);
      this.stroke(SHEET.border);
      this.doc.setLineWidth(0.7);
      this.doc.roundedRect(this.margin, this.y, this.usable, noteH, 6, 6, 'FD');
      this.strong(
        'ملاحظات وتفاصيل السداد والتحويل:',
        this.right - 10,
        this.y + 13,
        8.2,
        'right',
        SHEET.primary,
      );
      noteLines.forEach((line, idx) => {
        this.mixed(line, this.right - 10, this.y + 26 + idx * 13, 8, SHEET.ink, this.margin + 10);
      });
      this.y += noteH;
    }

    if (showConfirm) {
      this.y += 8;
      this.fill(SHEET.surface);
      this.stroke(SHEET.border);
      this.doc.setLineWidth(0.8);
      this.doc.roundedRect(this.margin, this.y, this.usable, confirmH, 6, 6, 'FD');
      this.strong('إقرار مطابقة الرصيد:', this.right - 10, this.y + 14, 8.2, 'right', SHEET.primary);
      this.mixed(
        'أُقرّ بأنني اطّلعت على تفاصيل هذا الكشف وأوافق على صحة الرصيد الختامي المبيّن أعلاه.',
        this.right - 10,
        this.y + 27,
        7.8,
        SHEET.text2,
        this.margin + 10,
      );
      this.mixed(
        'اسم العميل / المستلم: ________________',
        this.right - 10,
        this.y + 44,
        7.8,
        SHEET.ink,
        this.width / 2,
      );
      this.mixed(
        'التوقيع والتاريخ: ________________',
        this.width / 2 - 10,
        this.y + 44,
        7.8,
        SHEET.ink,
        this.margin + 10,
      );
      this.y += confirmH;
    }

    if (stamp !== null || sig !== null) {
      this.y += 10;
      const boxY = this.y;
      if (sig !== null) {
        try {
          this.doc.addImage(sig, this.imageFormat(sig), this.margin + 8, boxY, 84, 34);
          this.mixed('التوقيع المعتمد', this.margin + 90, boxY + 44, 7.5, SHEET.text2);
        } catch {
          // Ignore invalid signature image
        }
      }
      if (stamp !== null) {
        try {
          this.doc.addImage(stamp, this.imageFormat(stamp), this.margin + 114, boxY - 2, 54, 42);
        } catch {
          // Ignore invalid stamp image
        }
      }
      this.y += assetsH;
    }
  }

  finish(): Uint8Array {
    const pages = this.doc.getNumberOfPages();
    for (let index = 1; index <= pages; index += 1) {
      this.doc.setPage(index);
      const baseline = this.height - 18;
      if (this.header.design === 'a4') {
        // The reference closes every page with a quiet strip, the words centred inside it.
        this.fill(SHEET.cardBg);
        this.doc.rect(0, this.height - 32, this.width, 32, 'F');
        this.stroke(SHEET.border);
        this.doc.setLineWidth(0.8);
        this.doc.line(0, this.height - 32, this.width, this.height - 32);
      }
      this.stroke(SHEET.border);
      this.doc.setLineWidth(0.7);
      this.doc.line(this.margin, this.height - 34, this.right, this.height - 34);

      // One line under the rule, centred: where the sheet came from, then the page it is of how many. Each
      // piece is measured in its own face, so the Arabic word and the figure beside it never swap places.
      const gap = 7;
      const origin = (this.footerInfo.line ?? '').trim();
      const pieces: { readonly text: string; readonly face: 'arabic' | 'latin'; readonly after: number }[] = [
        ...(origin === ''
          ? []
          : [
              { text: origin, face: 'arabic' as const, after: gap },
              { text: '•', face: 'latin' as const, after: gap },
            ]),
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
      const total = widths.reduce(
        (sum, width, pieceIndex) => sum + width + (pieces[pieceIndex]?.after ?? 0),
        0,
      );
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
