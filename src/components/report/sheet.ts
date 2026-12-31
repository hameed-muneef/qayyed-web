import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { base64, shaped } from './files';
import { wordsWithoutDirection } from './unifiedReportData';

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
  for (const url of ['/icons/icon-192.png', '/assets/logo_mark_pdf.png']) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return 'data:image/png;base64,' + base64(await response.arrayBuffer());
      }
    } catch {
      // Try next fallback asset
    }
  }
  return null;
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
  private inlineQrDrawn = false;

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

  /** Every report uses the unified calm Executive White header and layout. */
  start(cards: readonly SheetCard[]): void {
    this.startA4(cards);
  }

  /** Reference gradient banner: Deep Navy (#1A2E4C) sweeping smoothly to royal purple (#6D28D9). */
  private bannerBand(top: number, height: number): void {
    const steps = 64;
    const bandW = this.width / steps + 0.5;
    for (let i = 0; i < steps; i += 1) {
      // Right edge (i near steps-1) is vibrant purple; left/bottom-left is deep navy.
      const t = i / (steps - 1);
      const r = Math.round(26 + (109 - 26) * Math.pow(t, 1.35));
      const g = Math.round(46 + (40 - 46) * Math.pow(t, 1.1));
      const b = Math.round(76 + (217 - 76) * Math.pow(t, 1.2));
      this.fill([r, g, b]);
      this.doc.rect(i * (this.width / steps), top, bandW, height, 'F');
    }
  }

  /**
   * Unified report header matching the reference design:
   * Navy-to-purple gradient banner, white logo tile + white brand on the right,
   * crisp rounded white metadata card on the left, centered title + customer pill.
   */
  private startA4(cards: readonly SheetCard[]): void {
    const height = 98;
    this.bannerBand(0, height);

    const tile = 48;
    const tileRight = this.right;
    const tileTop = Math.round((height - tile) / 2);
    this.fill(SHEET.surface);
    this.doc.roundedRect(tileRight - tile, tileTop, tile, tile, 10, 10, 'F');
    if (this.logo !== null) {
      try {
        this.doc.addImage(
          this.logo,
          this.imageFormat(this.logo),
          tileRight - tile + 4,
          tileTop + 4,
          tile - 8,
          tile - 8,
        );
      } catch {
        // Ignore malformed custom logo
      }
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
      tileTop + 21,
      16.5,
      'right',
      SHEET.surface,
    );
    const subText = hasCustomBrand
      ? 'صادر عبر تطبيق قيّد للإدارة المالية'
      : this.header.brand.trim() !== '' && this.header.brand.trim() !== 'قيّد'
        ? this.header.brand.trim()
        : 'تطبيق الإدارة المالية والمحاسبية';
    this.mixed(subText, brandRight, tileTop + 37, 8.6, [226, 232, 248], this.width * 0.48);

    // White rounded metadata pill box on the far-left margin of the gradient banner.
    const metaFacts = this.header.meta ?? this.header.facts;
    const maxMetaW = 228;
    const lineWidths = metaFacts.slice(0, 4).map((fact, index) => {
      const cleanLabel = fact.label.replace(/:+$/, '').trim();
      const val = fact.value.trim();
      const size = index === 0 ? 8.6 : 8;
      if (val === '') return Math.min(this.mixedWidth(cleanLabel, size), maxMetaW - 22);
      return Math.min(
        this.mixedWidth(cleanLabel + ':', size) + this.gap(size) + this.mixedWidth(val, size),
        maxMetaW - 22,
      );
    });
    const boxW = Math.min(Math.max(...lineWidths, 148) + 24, 240);
    const boxH = Math.max(metaFacts.slice(0, 4).length, 1) * 14 + 16;
    const boxTop = Math.round((height - boxH) / 2);
    this.fill(SHEET.surface);
    this.doc.roundedRect(this.margin, boxTop, boxW, boxH, 9, 9, 'F');

    let line = boxTop + 16;
    metaFacts.slice(0, 4).forEach((fact, index) => {
      const cleanLabel = fact.label.replace(/:+$/, '').trim();
      const val = fact.value.trim();
      const size = index === 0 ? 8.6 : 8;
      const rightX = this.margin + boxW - 12;
      if (val === '') {
        this.strong(cleanLabel, rightX, line, size, 'right', SHEET.primary);
      } else {
        const lbl = cleanLabel + ':';
        const lblW = this.mixedWidth(lbl, size);
        const sp = this.gap(size);
        if (index === 0) {
          this.strong(lbl, rightX, line, size, 'right', SHEET.text2);
          this.strong(val, rightX - lblW - sp, line, size, 'right', SHEET.primary);
        } else {
          this.mixed(lbl, rightX, line, size, SHEET.text2);
          this.mixed(val, rightX - lblW - sp, line, size, SHEET.primary);
        }
      }
      line += 14;
    });

    // Continuation pages keep just the clean banner without repeating summary blocks.
    if (cards.length === 0) {
      this.y = height + 16;
      return;
    }

    let y = height + 20;
    y = this.titleBox(y);
    y = this.sectionHeadAt(this.header.headings?.summary ?? '', y);
    this.y = this.drawCards(cards, y);
  }

  /** Centered document title with calm blue-slate customer pill badge directly below. */
  private titleBox(top: number): number {
    const titleW = this.mixedWidth(this.header.title, 15.5);
    this.strong(this.header.title, this.width / 2 + titleW / 2, top + 14, 15.5, 'right', SHEET.primary);
    let y = top + 24;

    const party = this.header.party;
    const customerFact =
      party?.columns
        .flatMap((c) => c.facts)
        .find(
          (f) => f.label.includes('العميل') || f.label.includes('الطرف') || f.label.includes('المستفيد'),
        ) ?? party?.columns[1]?.facts[0];
    if (customerFact !== undefined && customerFact.value.trim() !== '') {
      const pillText = customerFact.label + ': ' + customerFact.value.trim();
      const pillW = Math.min(this.mixedWidth(pillText, 8.8) + 28, this.usable - 40);
      const pillH = 20;
      const pillX = this.width / 2 - pillW / 2;
      this.fill([232, 240, 250]);
      this.doc.roundedRect(pillX, y, pillW, pillH, 10, 10, 'F');
      this.fill([59, 130, 246]);
      this.doc.circle(pillX + pillW - 11, y + pillH / 2, 2.3, 'F');
      const tw = this.mixedWidth(pillText, 8.8);
      this.mixed(pillText, this.width / 2 + tw / 2 - 4, y + 13.5, 8.8, SHEET.primary);
      y += pillH + 10;
    } else if (this.header.subtitle !== null && this.header.subtitle.trim() !== '') {
      const sub = this.header.subtitle.trim();
      const sw = this.mixedWidth(sub, 8.6);
      this.mixed(sub, this.width / 2 + sw / 2, y + 4, 8.6, SHEET.text2);
      y += 14;
    }

    // Subtle secondary line with registry/phone if provided so no ledger contact data is lost.
    const extraFacts =
      party?.columns
        .flatMap((c) => c.facts)
        .filter((f) => f !== customerFact && f.value.trim() !== '' && !f.label.includes('المحل')) ?? [];
    if (extraFacts.length > 0) {
      const extraText = extraFacts.map((f) => f.label + ': ' + f.value.trim()).join('  ·  ');
      const ew = this.mixedWidth(extraText, 7.6);
      this.mixed(extraText, this.width / 2 + ew / 2, y + 3, 7.6, SHEET.text2, this.margin + 8);
      y += 12;
    }

    // Short centered hairline divider matching the reference image.
    this.stroke([203, 213, 225]);
    this.doc.setLineWidth(0.8);
    this.doc.line(this.width / 2 - 58, y + 2, this.width / 2 + 58, y + 2);
    return y + 14;
  }

  /** Section heading with vertical purple/indigo accent bar and generous breathing room above content. */
  private sectionHeadAt(title: string, top: number): number {
    if (title.trim() === '') return top;
    this.fill(SHEET.purple);
    this.doc.roundedRect(this.right - 3, top, 3, 13, 1.5, 1.5, 'F');
    this.strong(title, this.right - 9, top + 10, 10, 'right', SHEET.primary);
    this.stroke(SHEET.border);
    this.doc.setLineWidth(0.6);
    this.doc.line(this.margin, top + 16, this.right, top + 16);
    return top + 25;
  }

  /** A section heading in the flow of the sheet: the caller opens a section, then draws into it. */
  sectionHead(title: string): void {
    this.y = this.sectionHeadAt(title, this.y + 2);
  }

  private drawCards(cards: readonly SheetCard[], top: number): number {
    if (cards.length === 0) return top;
    const height = 82;
    const gap = 9;
    const width = (this.usable - gap * (cards.length - 1)) / cards.length;
    const bottomAccents: readonly Colour[] = [
      [148, 163, 184], // Opening / neutral slate
      [59, 130, 246], // Debts / income blue
      [16, 185, 129], // Payments / ok emerald
    ];
    cards.forEach((card, index) => {
      const isPrimary = index === cards.length - 1;
      const left = this.right - width - index * (width + gap);
      const centre = left + width / 2;

      if (isPrimary) {
        // Dark Navy filled hero card matching the reference screenshot.
        const isDue = card.chip?.tone === 'due';
        this.fill([27, 45, 71]);
        this.stroke(isDue ? [248, 113, 113] : [52, 211, 153]);
        this.doc.setLineWidth(1.1);
        this.doc.roundedRect(left, top, width, height, 8, 8, 'FD');

        const labelWidth = this.mixedWidth(card.label, 8);
        this.mixed(card.label, centre + labelWidth / 2, top + 18, 8, [226, 232, 240]);

        const arabicValue = /[\u0600-\u06FF]/.test(card.value);
        const figure = arabicValue ? shaped(card.value) : card.value;
        const figSize = card.value.length > 12 ? 12.5 : 15;
        this.doc.setFont(arabicValue ? 'NotoNaskh' : 'helvetica', arabicValue ? 'normal' : 'bold');
        this.doc.setFontSize(figSize);
        const figureWidth = this.doc.getTextWidth(figure);
        this.ink(isDue ? [252, 129, 129] : [110, 231, 183]);
        this.doc.text(figure, centre + figureWidth / 2, top + 38, { align: 'right' });
        this.doc.setFont('helvetica', 'normal');

        const unit = card.unit === undefined ? '' : card.unit;
        if (unit !== '') {
          const uw = this.mixedWidth(unit, 6.8);
          this.mixed(unit, centre + uw / 2, top + 51, 6.8, [203, 213, 225]);
        }
        if (card.chip !== undefined) {
          const chipW = Math.min(this.mixedWidth(card.chip.text, 7.2) + 20, width - 16);
          const chipH = 15;
          const chipX = centre - chipW / 2;
          const chipY = top + 59;
          this.fill(isDue ? [254, 226, 226] : [220, 252, 231]);
          this.doc.roundedRect(chipX, chipY, chipW, chipH, 7.5, 7.5, 'F');
          this.fill(isDue ? [220, 38, 38] : [22, 163, 74]);
          this.doc.circle(chipX + chipW - 8, chipY + chipH / 2, 1.9, 'F');
          const tw = this.mixedWidth(card.chip.text, 7.2);
          this.mixed(
            card.chip.text,
            centre + tw / 2 - 3,
            chipY + 10.5,
            7.2,
            isDue ? [153, 27, 27] : [22, 101, 52],
          );
        }
        return;
      }

      // First 3 cards: crisp white with subtle colored bottom accent bar.
      const accent = bottomAccents[index % bottomAccents.length] ?? [148, 163, 184];
      this.fill(SHEET.surface);
      this.stroke(SHEET.border);
      this.doc.setLineWidth(0.75);
      this.doc.roundedRect(left, top, width, height, 8, 8, 'FD');
      this.fill(accent);
      this.doc.roundedRect(left + 4, top + height - 2.8, width - 8, 2.8, 1.4, 1.4, 'F');

      const labelWidth = this.mixedWidth(card.label, 7.8);
      this.mixed(card.label, centre + labelWidth / 2, top + 19, 7.8, SHEET.text2);

      const arabicValue = /[\u0600-\u06FF]/.test(card.value);
      const figure = arabicValue ? shaped(card.value) : card.value;
      const figSize = card.value.length > 12 ? 12.5 : 15;
      this.doc.setFont(arabicValue ? 'NotoNaskh' : 'helvetica', arabicValue ? 'normal' : 'bold');
      this.doc.setFontSize(figSize);
      const figureWidth = this.doc.getTextWidth(figure);
      this.ink(SHEET.ink);
      this.doc.text(figure, centre + figureWidth / 2, top + 40, { align: 'right' });
      this.doc.setFont('helvetica', 'normal');

      const unit = card.unit === undefined ? '' : card.unit;
      if (unit !== '') {
        const uw = this.mixedWidth(unit, 6.8);
        this.mixed(unit, centre + uw / 2, top + 54, 6.8, SHEET.text2);
      }
      if (card.chip !== undefined) {
        const chipWidth = this.mixedWidth(card.chip.text, 7.5);
        this.dotChipAt(card.chip.text, centre + (chipWidth + 7) / 2, top + 64, card.chip.tone);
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
    const height = tall ? 36 : 30;
    // Unified Deep Navy table header (#1E3A5F) with crisp white titles across all exported reports.
    this.fill(SHEET.primary);
    this.doc.rect(this.margin, this.y, this.usable, height, 'F');
    const boxes = this.columnBoxes(this.columns);
    this.stroke(SHEET.headRule);
    this.doc.setLineWidth(0.5);
    for (const box of boxes.slice(0, -1)) {
      this.doc.line(box.left, this.y, box.left, this.y + height);
    }
    this.ink(SHEET.surface);
    this.columns.forEach((column, index) => {
      this.strong(
        column.title,
        boxes[index]?.centre ?? 0,
        this.y + (tall ? 16 : 19),
        9.4,
        'center',
        SHEET.surface,
      );
      if (column.unit !== undefined) {
        this.doc.setFont('NotoNaskh');
        this.doc.setFontSize(7.2);
        this.mixed(
          column.unit,
          (boxes[index]?.centre ?? 0) + this.mixedWidth(column.unit, 7.2) / 2,
          this.y + 29,
          7.2,
          [222, 230, 241],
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
          // Centered cleanly under its centered Deep Navy column header for crisp executive balance.
          this.moneyCell(text, box?.centre ?? 0, baseline, 9, 'center', inkColour);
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
          const right = columns[columnIndex]?.align === 'right';
          const centre = right ? box.left + box.width - 10 - width / 2 : box.centre;
          const height = arabic ? baseline - 1.6 : baseline - 3.2;
          this.doc.line(centre - width / 2 - 2, height, centre + width / 2 + 2, height);
        });
      }
      // Crisp outer frame + interior hairlines matching the Deep Navy table header width exactly.
      this.stroke(SHEET.border);
      this.doc.setLineWidth(0.5);
      for (const box of boxes.slice(0, -1)) {
        this.doc.line(box.left, this.y, box.left, this.y + this.rowHeight);
      }
      this.doc.line(this.margin, this.y, this.margin, this.y + this.rowHeight);
      this.doc.line(this.right, this.y, this.right, this.y + this.rowHeight);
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
    const boxes = this.columnBoxes(this.columns);
    bands.forEach((band) => {
      const bandH = 30;
      // Flush totals row connected directly to the table bottom with a crisp 2pt Deep Navy top border.
      this.fill([238, 242, 247]);
      this.doc.rect(this.margin, this.y, this.usable, bandH, 'F');
      this.stroke(SHEET.border);
      this.doc.setLineWidth(0.7);
      this.doc.line(this.margin, this.y, this.margin, this.y + bandH);
      this.doc.line(this.right, this.y, this.right, this.y + bandH);
      this.doc.line(this.margin, this.y + bandH, this.right, this.y + bandH);
      this.stroke(SHEET.primary);
      this.doc.setLineWidth(1.8);
      this.doc.line(this.margin, this.y, this.right, this.y);
      this.ink(SHEET.primary);
      this.strong(band.label, this.right - 10, this.y + 18, 9.8, 'right', SHEET.primary);
      if (band.middle !== undefined && band.middle.trim() !== '') {
        this.strong(band.middle, centres[1] ?? 0, this.y + 18, 9.6, 'center', SHEET.primary);
      }
      for (const key of Object.keys(band.cells)) {
        const index = Number(key);
        const text = band.cells[index] ?? '';
        const box = boxes[index];
        this.moneyCell(
          text,
          box?.centre ?? 0,
          this.y + 18,
          index === 4 ? 10.5 : 9.6,
          'center',
          SHEET.primary,
        );
      }
      if (band.chip !== undefined) {
        this.dotChip(band.chip.text, centres[this.columns.length - 1] ?? 0, this.y + 5, band.chip.tone);
      }
      this.y += bandH + 6;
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

  /** Renders a white Arabic Tafqeet bar with purple right accent and inline QR verification pill on the left. */
  tafqeetBar(text: string): void {
    const clean = wordsWithoutDirection(text);
    if (clean === '') return;
    const height = 34;
    if (this.y + height > this.height - 50) {
      this.doc.addPage();
      this.start([]);
    }
    this.fill(SHEET.surface);
    this.stroke(SHEET.border);
    this.doc.setLineWidth(0.75);
    this.doc.roundedRect(this.margin, this.y + 2, this.usable, height, 7, 7, 'FD');
    this.fill(SHEET.purple);
    this.doc.roundedRect(this.right - 3.5, this.y + 2, 3.5, height, 1.8, 1.8, 'F');

    let leftLimit = this.margin + 12;
    if (this.header.qr !== undefined) {
      const badgeW = 76;
      const badgeH = 22;
      const badgeX = this.margin + 8;
      const badgeY = this.y + 2 + (height - badgeH) / 2;
      this.fill([248, 250, 252]);
      this.stroke([203, 213, 225]);
      this.doc.setLineWidth(0.6);
      this.doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 5, 5, 'FD');
      this.drawQr({ payload: this.header.qr.payload, caption: '' }, badgeX + 4, badgeY + 3, 16);
      this.mixed('رمز التحقق', badgeX + badgeW - 6, badgeY + 14, 7.2, SHEET.text2);
      this.inlineQrDrawn = true;
      leftLimit = badgeX + badgeW + 10;
    }

    const label = 'المبلغ كتابةً:';
    const labelW = this.mixedWidth(label, 8.6);
    this.strong(label, this.right - 12, this.y + 22, 8.6, 'right', SHEET.primary);
    this.mixed(clean, this.right - 12 - labelW - 6, this.y + 22, 8.6, SHEET.ink, leftLimit);
    this.y += height + 16;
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
      this.fill(SHEET.cardBg);
      this.doc.rect(0, this.height - 32, this.width, 32, 'F');
      this.stroke(SHEET.primary);
      this.doc.setLineWidth(0.9);
      this.doc.line(this.margin, this.height - 32, this.right, this.height - 32);

      // Consistent page-number-only footer matching exportFooter.ts across every exported PDF.
      const pieces: { readonly text: string; readonly face: 'arabic' | 'latin'; readonly after: number }[] = [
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

      // Only render bottom-right QR if it was not already embedded inline in the Tafqeet strip.
      if (this.header.qr !== undefined && !this.inlineQrDrawn) {
        this.drawQr(this.header.qr, this.right - 50, this.height - 82, 44);
      }
    }
    return new Uint8Array(this.doc.output('arraybuffer') as ArrayBuffer);
  }
}
