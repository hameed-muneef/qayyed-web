/**
 * Professional A4 Portrait RTL PDF Engine for Qayyed ("قيّد").
 *
 * Renders an offline-first, print-grade A4 Arabic PDF with:
 *  - Embedded Noto Sans Arabic (`/fonts/noto_arabic_regular.ttf`) for 100% complete Arabic Presentation
 *    Forms-B glyph coverage (every isolated, initial, medial, final, and Lam-Alef ligature renders crisply
 *    with zero missing letters) paired with Tajawal Regular & Bold (`/fonts/tajawal_regular.ttf`,
 *    `/fonts/tajawal_bold.ttf`) for Latin letters, digits, and punctuation.
 *  - Deterministic RTL visual-order tokenizer with UAX #9 parenthesis mirroring so mixed Arabic,
 *    parenthetical phrases like `(طبيعي):` / `(0 أشخاص)`, codes like `#QYD-2026-7143`, ranges like
 *    `0–30` / `01 - 24`, and currency tags like `(YER)` render in exact reading order.
 *  - Full-width Deep Navy (#1E3A5F) -> Primary Purple (#6D28D9) gradient banner with Qayyed icon & metadata.
 *  - Adaptive Business / Personal Beneficiary card, centered Title frame, 4 Executive KPI cards,
 *    Budget Review table, 4-segment Debt Aging bar, Detailed Statement table with automatic pagination,
 *    and Footer with scannable QR code, Owner Signature, Business-only Stamp box, and page numbering.
 */

import { ArabicShaper } from 'arabic-persian-reshaper';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { base64 } from './files';
import { exportPageFooter } from './exportFooter';
import {
  formatArabicCount,
  formatReadableArabicPeriod,
  type AgingSectionData,
  type BudgetSectionData,
  type ClosingTableRow,
  type ExpenseCategoryRow,
  type IndicatorTone,
  type InstallmentReportRow,
  type MovementTableRow,
  type PartySummaryRow,
  type PartySummaryTotal,
  type UnifiedCurrencySection,
  type UnifiedReportDocument,
} from './unifiedReportData';

function detectImageFormat(dataUrl: string): 'PNG' | 'JPEG' {
  return dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg') ? 'JPEG' : 'PNG';
}

type Rgb = readonly [number, number, number];

const PALETTE = {
  navy: [30, 58, 95] as Rgb,
  ink: [15, 23, 42] as Rgb,
  slate700: [51, 65, 85] as Rgb,
  muted: [100, 116, 139] as Rgb,
  border: [226, 232, 240] as Rgb,
  hairline: [232, 238, 245] as Rgb,
  headRule: [30, 58, 95] as Rgb,
  slateBg: [248, 250, 252] as Rgb,
  rowTint: [248, 250, 252] as Rgb,
  headBg: [241, 245, 249] as Rgb,
  white: [255, 255, 255] as Rgb,
  // Color strictly reserved for monetary figures (positive/receivable vs negative/payable)
  ok: [15, 118, 110] as Rgb,
  okDark: [15, 118, 110] as Rgb,
  danger: [159, 18, 57] as Rgb,
  dangerDark: [159, 18, 57] as Rgb,
  neutralBar: [30, 58, 95] as Rgb,
  barTrack: [226, 232, 240] as Rgb,
  faded: [148, 163, 184] as Rgb,
} as const;

/**
 * Tajawal Regular & Bold include 100% of Arabic initial, medial, final, and Lam-Alef ligatures
 * in Presentation Forms-B, while mapping isolated letter forms to standard Unicode (U+0621..U+064A).
 * Normalizing those 36 isolated forms lets jsPDF render crisp native Tajawal Regular & Bold
 * uniformly across Arabic, Latin, and numbers — eliminating fuzzy stroke-faked bold.
 */
const ISOLATED_PFB_TO_BASE: Readonly<Record<number, number>> = {
  0xfe80: 0x0621,
  0xfe81: 0x0622,
  0xfe83: 0x0623,
  0xfe85: 0x0624,
  0xfe87: 0x0625,
  0xfe89: 0x0626,
  0xfe8d: 0x0627,
  0xfe8f: 0x0628,
  0xfe93: 0x0629,
  0xfe95: 0x062a,
  0xfe99: 0x062b,
  0xfe9d: 0x062c,
  0xfea1: 0x062d,
  0xfea5: 0x062e,
  0xfea9: 0x062f,
  0xfeab: 0x0630,
  0xfead: 0x0631,
  0xfeaf: 0x0632,
  0xfeb1: 0x0633,
  0xfeb5: 0x0634,
  0xfeb9: 0x0635,
  0xfebd: 0x0636,
  0xfec1: 0x0637,
  0xfec5: 0x0638,
  0xfec9: 0x0639,
  0xfecd: 0x063a,
  0xfed1: 0x0641,
  0xfed5: 0x0642,
  0xfed9: 0x0643,
  0xfedd: 0x0644,
  0xfee1: 0x0645,
  0xfee5: 0x0646,
  0xfee9: 0x0647,
  0xfeed: 0x0648,
  0xfeef: 0x0649,
  0xfef1: 0x064a,
};

export function normalizeArabicForTajawal(shaped: string): string {
  let out = '';
  for (let i = 0; i < shaped.length; i += 1) {
    const code = shaped.charCodeAt(i);
    const base = ISOLATED_PFB_TO_BASE[code];
    out += base !== undefined ? String.fromCharCode(base) : shaped[i]!;
  }
  return out;
}

export interface CachedAssets {
  notoArabicB64: string | null;
  regularFontB64: string | null;
  boldFontB64: string | null;
  logoDataUrl: string | null;
}

let cachedAssets: CachedAssets | null = null;

async function fetchAsBase64(url: string): Promise<string | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0) return null;
    return base64(buf);
  } catch {
    return null;
  }
}

export async function loadPdfAssets(): Promise<CachedAssets> {
  if (cachedAssets !== null) return cachedAssets;
  const [notoArabic, notoNaskhFallback, regular, bold, icon, fallbackLogo] = await Promise.all([
    fetchAsBase64('/fonts/noto_arabic_regular.ttf'),
    fetchAsBase64('/fonts/noto_naskh_regular.ttf'),
    fetchAsBase64('/fonts/tajawal_regular.ttf'),
    fetchAsBase64('/fonts/tajawal_bold.ttf'),
    fetchAsBase64('/icons/icon-192.png'),
    fetchAsBase64('/assets/logo_mark_pdf.png'),
  ]);
  const logoB64 = icon ?? fallbackLogo;
  cachedAssets = {
    notoArabicB64: notoArabic ?? notoNaskhFallback,
    regularFontB64: regular,
    boldFontB64: bold,
    logoDataUrl: logoB64 !== null ? `data:image/png;base64,${logoB64}` : null,
  };
  return cachedAssets;
}

export interface RtlPdfToken {
  readonly kind: 'arabic' | 'latin' | 'space';
  readonly text: string;
}

const RTL_MIRROR_BRACKETS: Readonly<Record<string, string>> = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '{': '}',
  '}': '{',
};

// Atomic LTR spans are matched before standalone brackets/punctuation so Latin parentheticals
// like `(YER)` / `(Qayyed)`, report IDs like `#QYD-2026-7143`, phones, and ranges like `0–30`
// stay intact while Arabic parentheticals like `(طبيعي):` and `(0 أشخاص)` get mirrored brackets.
const RTL_TOKEN_REGEX =
  /\([A-Za-z0-9#][A-Za-z0-9\s._+-]*\)|\+\d{2,4}(?:[\s-][0-9X]{2,4})+|#[A-Za-z0-9-]+|[+-]?\d[\d,./]*(?:\s*[-–]\s*\d[\d,./]*)+|[A-Za-z][A-Za-z0-9._/-]*|[+-]?\d[\d,.]*%?|[\u0600-\u06FF]+|\s+|./g;

/**
 * Tokenize a logical RTL Arabic/mixed line into visual right-to-left runs ready for jsPDF.
 * Arabic runs are shaped via `ArabicShaper.convertArabic` (preserving `لا/لأ/لإ/لآ` ligatures and
 * all isolated/initial/medial/final forms in Noto Sans Arabic); standalone brackets around RTL runs
 * are mirrored per UAX #9.
 */
export function tokenizeRtlPdfLine(line: string): readonly RtlPdfToken[] {
  const trimmed = line.trim();
  if (trimmed === '') return [];
  const tokens: RtlPdfToken[] = [];
  for (const match of trimmed.matchAll(RTL_TOKEN_REGEX)) {
    const raw = match[0];
    if (/^\s+$/.test(raw)) {
      tokens.push({ kind: 'space', text: ' ' });
    } else if (/^[\u0600-\u06FF]+$/.test(raw)) {
      tokens.push({ kind: 'arabic', text: ArabicShaper.convertArabic(raw) });
    } else if (raw.length === 1 && RTL_MIRROR_BRACKETS[raw] !== undefined) {
      tokens.push({ kind: 'latin', text: RTL_MIRROR_BRACKETS[raw] });
    } else {
      tokens.push({ kind: 'latin', text: raw });
    }
  }
  return tokens;
}

function toneTextRgb(tone: IndicatorTone): Rgb {
  switch (tone) {
    case 'ok':
      return PALETTE.slate700;
    case 'warn':
    case 'orange':
      return PALETTE.slate700;
    case 'danger':
      return PALETTE.navy;
  }
}

class UnifiedPdfWriter {
  private readonly doc: jsPDF;
  private readonly hasNotoArabic: boolean;
  private readonly hasTajawal: boolean;
  private readonly hasBold: boolean;
  private readonly logo: string | null;
  private readonly margin = 28;
  private readonly pageW: number;
  private readonly pageH: number;
  private readonly usableW: number;
  private readonly rightEdge: number;
  private y = 0;

  constructor(assets: CachedAssets) {
    this.doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4', compress: true });
    this.pageW = this.doc.internal.pageSize.getWidth();
    this.pageH = this.doc.internal.pageSize.getHeight();
    this.usableW = this.pageW - this.margin * 2;
    this.rightEdge = this.pageW - this.margin;
    this.logo = assets.logoDataUrl;

    if (assets.notoArabicB64 !== null) {
      this.doc.addFileToVFS('noto_arabic_regular.ttf', assets.notoArabicB64);
      this.doc.addFont('noto_arabic_regular.ttf', 'NotoArabic', 'normal');
      this.hasNotoArabic = true;
    } else {
      this.hasNotoArabic = false;
    }

    if (assets.regularFontB64 !== null) {
      this.doc.addFileToVFS('tajawal_regular.ttf', assets.regularFontB64);
      this.doc.addFont('tajawal_regular.ttf', 'Tajawal', 'normal');
      this.hasTajawal = true;
    } else {
      this.hasTajawal = false;
    }

    if (assets.boldFontB64 !== null) {
      this.doc.addFileToVFS('tajawal_bold.ttf', assets.boldFontB64);
      this.doc.addFont('tajawal_bold.ttf', 'Tajawal', 'bold');
      this.hasBold = true;
    } else {
      this.hasBold = false;
    }

    this.setRunFont('latin', 'normal', 10);
  }

  private setRunFont(kind: 'arabic' | 'latin', weight: 'normal' | 'bold', size: number): void {
    if (this.hasTajawal) {
      this.doc.setFont('Tajawal', weight === 'bold' && this.hasBold ? 'bold' : 'normal');
    } else if (kind === 'arabic' && this.hasNotoArabic) {
      this.doc.setFont('NotoArabic', 'normal');
    } else {
      this.doc.setFont('helvetica', weight);
    }
    this.doc.setFontSize(size);
  }

  private renderTokenText(tok: RtlPdfToken): string {
    return tok.kind === 'arabic' && this.hasTajawal ? normalizeArabicForTajawal(tok.text) : tok.text;
  }

  private fill(c: Rgb): void {
    this.doc.setFillColor(c[0], c[1], c[2]);
  }

  private stroke(c: Rgb): void {
    this.doc.setDrawColor(c[0], c[1], c[2]);
  }

  private ink(c: Rgb): void {
    this.doc.setTextColor(c[0], c[1], c[2]);
  }

  private spaceWidth(size: number): number {
    return size * 0.27;
  }

  private measureRtl(text: string, size: number, weight: 'normal' | 'bold' = 'normal'): number {
    const tokens = tokenizeRtlPdfLine(text);
    if (tokens.length === 0) return 0;
    const sp = this.spaceWidth(size);
    let total = 0;
    for (const tok of tokens) {
      if (tok.kind === 'space') {
        total += sp;
      } else {
        this.setRunFont(tok.kind, weight, size);
        total += this.doc.getTextWidth(this.renderTokenText(tok));
      }
    }
    return total;
  }

  /** Draw mixed Arabic/Latin text token-by-token from `rightX` towards the left, clipping safely at `minLeftX`. */
  private drawRtl(
    text: string,
    rightX: number,
    baselineY: number,
    size: number,
    colour: Rgb = PALETTE.ink,
    weight: 'normal' | 'bold' = 'normal',
    minLeftX = 0,
  ): void {
    const tokens = tokenizeRtlPdfLine(text);
    if (tokens.length === 0) return;
    this.ink(colour);
    const sp = this.spaceWidth(size);
    let cursor = rightX;

    for (const tok of tokens) {
      if (tok.kind === 'space') {
        cursor -= sp;
        continue;
      }
      this.setRunFont(tok.kind, weight, size);
      const rendered = this.renderTokenText(tok);
      const w = this.doc.getTextWidth(rendered);
      if (minLeftX > 0 && cursor - w < minLeftX) {
        this.setRunFont('latin', weight, size);
        this.doc.text('…', cursor, baselineY, { align: 'right' });
        return;
      }
      this.doc.text(rendered, cursor, baselineY, { align: 'right' });
      cursor -= w;
    }
  }

  private drawRtlCentered(
    text: string,
    centerX: number,
    baselineY: number,
    size: number,
    colour: Rgb = PALETTE.ink,
    weight: 'normal' | 'bold' = 'normal',
    maxWidth = 0,
  ): void {
    const measured = this.measureRtl(text, size, weight);
    const clamped = maxWidth > 0 ? Math.min(measured, maxWidth) : measured;
    const rightX = centerX + clamped / 2;
    const minLeft = maxWidth > 0 ? centerX - maxWidth / 2 : 0;
    this.drawRtl(text, rightX, baselineY, size, colour, weight, minLeft);
  }

  /** Draw a metadata line flush to `this.margin` with muted label and crisp dark value. */
  private drawMetaRowLeft(
    label: string,
    value: string,
    baselineY: number,
    size: number,
    valueColour: Rgb,
    valueWeight: 'normal' | 'bold',
    maxWidth = 210,
  ): void {
    const labelText = `${label} `;
    const labelW = this.measureRtl(labelText, Math.max(7.4, size - 0.3), 'normal');
    const sp = this.spaceWidth(size);
    const valueW = this.measureRtl(value, size, valueWeight);
    const totalW = Math.min(labelW + sp + valueW, maxWidth);
    const rightX = this.margin + totalW;
    this.drawRtl(
      labelText,
      rightX,
      baselineY,
      Math.max(7.4, size - 0.3),
      PALETTE.muted,
      'normal',
      this.margin,
    );
    this.drawRtl(value, rightX - labelW - sp, baselineY, size, valueColour, valueWeight, this.margin);
  }

  /** Draw the calm executive white header with a thin navy top strip and hairline divider. */
  private drawHeaderBanner(report: UnifiedReportDocument, currencyLabel: string, statusNote?: string): void {
    const isBiz = report.mode === 'business';
    const ben = report.beneficiary;
    const bizContactParts = [
      ben.phone !== '' ? ben.phone : '',
      ben.registry !== '' ? `سجل: ${ben.registry}` : '',
    ].filter((s) => s !== '');
    const bizContactLine = isBiz ? bizContactParts.join(' · ') : '';
    const bannerH = statusNote !== undefined && statusNote !== '' ? 94 : 88;

    this.fill(PALETTE.white);
    this.doc.rect(0, 0, this.pageW, bannerH, 'F');
    this.fill(PALETTE.navy);
    this.doc.rect(0, 0, this.pageW, 4, 'F');
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(1);
    this.doc.line(this.margin, bannerH, this.rightEdge, bannerH);

    // Right side: Custom business logo (if uploaded) or Qayyed mark + Brand / Business entity title
    let brandRight = this.rightEdge;
    const activeLogo = report.options.customLogoDataUrl ?? this.logo;
    if (activeLogo !== null) {
      const box = 46;
      const lx = this.rightEdge - box;
      const ly = Math.round((bannerH - box) / 2);
      try {
        this.doc.addImage(activeLogo, detectImageFormat(activeLogo), lx, ly, box, box);
      } catch {
        // Ignore image decoding failure in headless/test contexts
      }
      brandRight = lx - 12;
    }

    const brandTitle = isBiz && ben.entityName.trim() !== '' ? ben.entityName : 'قيّد • Qayyed';
    const minBrandLeft = this.margin + 215;

    if (isBiz) {
      if (bizContactLine !== '') {
        this.drawRtl(brandTitle, brandRight, 34, 15.5, PALETTE.navy, 'bold', minBrandLeft);
        this.drawRtl(bizContactLine, brandRight, 50, 8.2, PALETTE.slate700, 'normal', minBrandLeft);
        this.drawRtl('صادر عبر تطبيق قيّد', brandRight, 64, 7.6, PALETTE.muted, 'normal', minBrandLeft);
      } else {
        this.drawRtl(brandTitle, brandRight, 41, 16, PALETTE.navy, 'bold', minBrandLeft);
        this.drawRtl(
          'صادر عبر تطبيق قيّد للإدارة المالية',
          brandRight,
          59,
          8.6,
          PALETTE.muted,
          'normal',
          minBrandLeft,
        );
      }
    } else {
      this.drawRtl(brandTitle, brandRight, 43, 18, PALETTE.navy, 'bold', minBrandLeft);
      this.drawRtl(
        'تطبيق الإدارة المالية والمحاسبية',
        brandRight,
        62,
        9.2,
        PALETTE.muted,
        'normal',
        minBrandLeft,
      );
    }

    // Left side metadata rows (muted label + crisp navy value, flush to the far-left margin)
    const metaRows: readonly {
      readonly label: string;
      readonly value: string;
      readonly size: number;
      readonly weight: 'normal' | 'bold';
      readonly colour: Rgb;
    }[] = [
      { label: 'رقم التقرير:', value: report.reportNumber, size: 8.8, weight: 'bold', colour: PALETTE.navy },
      {
        label: 'تاريخ الإصدار:',
        value: report.issueDateArabic,
        size: 8.2,
        weight: 'normal',
        colour: PALETTE.navy,
      },
      {
        label: 'الفترة:',
        value: formatReadableArabicPeriod(report.periodArabic),
        size: 8.2,
        weight: 'normal',
        colour: PALETTE.navy,
      },
      { label: 'العملة:', value: currencyLabel, size: 8.2, weight: 'normal', colour: PALETTE.navy },
    ];
    let my = 24;
    for (const row of metaRows) {
      this.drawMetaRowLeft(row.label, row.value, my, row.size, row.colour, row.weight, 210);
      my += 15;
    }
    if (statusNote !== undefined && statusNote !== '') {
      const noteW = Math.min(this.measureRtl(statusNote, 7.6, 'bold'), 210);
      this.fill(PALETTE.ok);
      this.doc.circle(this.margin + noteW + 5, my - 2.3, 2, 'F');
      this.drawRtl(statusNote, this.margin + noteW, my, 7.6, PALETTE.okDark, 'bold', this.margin);
    }

    this.y = bannerH + 14;
  }

  /** Clean unboxed Executive Report Title Strip with crisp bottom divider. */
  private drawTitleBanner(report: UnifiedReportDocument): void {
    this.drawRtl(report.title, this.rightEdge, this.y + 13, 13.5, PALETTE.navy, 'bold', this.margin);
    this.drawRtl(report.subtitle, this.rightEdge, this.y + 27, 8.5, PALETTE.muted, 'normal', this.margin);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(1);
    this.doc.line(this.margin, this.y + 35, this.rightEdge, this.y + 35);
    this.y += 45;
  }

  /** Streamlined 2-column Beneficiary metadata strip. */
  private drawBeneficiaryCard(report: UnifiedReportDocument): void {
    const ben = report.beneficiary;
    const isBiz = ben.mode === 'business';
    const hasStatus = ben.statusLabel.trim() !== '';
    const cardH = isBiz ? 54 : ben.phone !== '' || hasStatus ? 40 : 28;

    this.fill(PALETTE.slateBg);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.65);
    this.doc.roundedRect(this.margin, this.y, this.usableW, cardH, 7, 7, 'FD');

    const midX = this.margin + this.usableW / 2;
    this.stroke(PALETTE.hairline);
    this.doc.setLineWidth(0.5);
    this.doc.line(midX, this.y + 8, midX, this.y + cardH - 8);

    const rightColX = this.rightEdge - 12;
    const leftColX = midX - 12;
    let ry = this.y + (isBiz || ben.phone !== '' || hasStatus ? 15 : 17);

    if (isBiz) {
      this.drawRtl(`الجهة / المحل: ${ben.entityName}`, rightColX, ry, 8.4, PALETTE.ink, 'bold', midX + 8);
      this.drawRtl(
        `نوع الحساب: ${ben.accountTypeLabel}`,
        leftColX,
        ry,
        8.4,
        PALETTE.ink,
        'normal',
        this.margin + 8,
      );
      ry += 15;
      this.drawRtl(
        `المالك / المسؤول: ${ben.ownerName}`,
        rightColX,
        ry,
        8.2,
        PALETTE.slate700,
        'normal',
        midX + 8,
      );
      if (hasStatus) {
        this.drawRtl(
          `الحالة: ${ben.statusLabel}`,
          leftColX,
          ry,
          8.2,
          PALETTE.muted,
          'normal',
          this.margin + 8,
        );
      } else if (ben.phone !== '') {
        this.drawRtl(`الهاتف: ${ben.phone}`, leftColX, ry, 8.2, PALETTE.ink, 'normal', this.margin + 8);
      } else if (ben.registry !== '') {
        this.drawRtl(
          `السجل التجاري: ${ben.registry}`,
          leftColX,
          ry,
          8.2,
          PALETTE.ink,
          'normal',
          this.margin + 8,
        );
      }
      ry += 15;
      this.drawRtl(`النشاط: ${ben.activity}`, rightColX, ry, 8.2, PALETTE.muted, 'normal', midX + 8);
      if (hasStatus) {
        if (ben.phone !== '') {
          this.drawRtl(`الهاتف: ${ben.phone}`, leftColX, ry, 8.2, PALETTE.ink, 'normal', this.margin + 8);
        } else if (ben.registry !== '') {
          this.drawRtl(
            `السجل التجاري: ${ben.registry}`,
            leftColX,
            ry,
            8.2,
            PALETTE.ink,
            'normal',
            this.margin + 8,
          );
        }
      } else if (ben.phone !== '' && ben.registry !== '') {
        this.drawRtl(
          `السجل التجاري: ${ben.registry}`,
          leftColX,
          ry,
          8.2,
          PALETTE.ink,
          'normal',
          this.margin + 8,
        );
      }
    } else {
      this.drawRtl(`المستخدم: ${ben.entityName}`, rightColX, ry, 8.6, PALETTE.ink, 'bold', midX + 8);
      this.drawRtl(
        `نوع الحساب: ${ben.accountTypeLabel}`,
        leftColX,
        ry,
        8.4,
        PALETTE.ink,
        'normal',
        this.margin + 8,
      );
      if (ben.phone !== '' || hasStatus) {
        ry += 15;
        if (ben.phone !== '') {
          this.drawRtl(`الهاتف: ${ben.phone}`, rightColX, ry, 8.2, PALETTE.muted, 'normal', midX + 8);
        }
        if (hasStatus) {
          this.drawRtl(
            `الحالة: ${ben.statusLabel}`,
            leftColX,
            ry,
            8.2,
            PALETTE.muted,
            'normal',
            this.margin + 8,
          );
        }
      }
    }

    this.y += cardH + 14;
  }

  private drawSectionHeading(title: string): void {
    // Sleek vertical Deep Navy accent bar on right + bold navy title + delicate hairline divider
    this.fill(PALETTE.navy);
    this.doc.roundedRect(this.rightEdge - 3, this.y, 3, 12, 1, 1, 'F');
    this.drawRtl(title, this.rightEdge - 9, this.y + 9.5, 10, PALETTE.navy, 'bold');
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.7);
    this.doc.line(this.margin, this.y + 15.5, this.rightEdge, this.y + 15.5);
    this.y += 22;
  }

  /** 4 Executive / Debt Summary KPI cards side-by-side (separated number & currency, quiet status text). */
  private drawExecutiveKpis(section: UnifiedCurrencySection, showCashNote: boolean): void {
    this.ensureSpace(90);
    this.drawSectionHeading(section.kpisHeading);
    const gap = 8;
    const count = section.kpis.length;
    const cardW = (this.usableW - gap * (count - 1)) / count;
    const cardH = 64;

    section.kpis.forEach((kpi, idx) => {
      // Right-to-left card ordering: index 0 on the far right
      const x = this.rightEdge - cardW - idx * (cardW + gap);
      this.fill(PALETTE.white);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.7);
      this.doc.roundedRect(x, this.y, cardW, cardH, 7, 7, 'FD');

      const rightInner = x + cardW - 10;
      const minLeft = x + 6;
      this.drawRtl(kpi.label, rightInner, this.y + 14, 7.6, PALETTE.muted, 'normal', minLeft);

      const valColour: Rgb =
        kpi.sign === 'minus' ? PALETTE.dangerDark : kpi.sign === 'plus' ? PALETTE.okDark : PALETTE.navy;

      const amtSize = this.measureRtl(kpi.amountText, 12, 'bold') > cardW - 16 ? 10.2 : 12;
      this.drawRtl(kpi.amountText, rightInner, this.y + 32, amtSize, valColour, 'bold', minLeft);
      this.drawRtl(kpi.currencyName, rightInner, this.y + 43, 7.2, PALETTE.muted, 'normal', minLeft);

      if (kpi.badge !== undefined) {
        const by = this.y + 55;
        this.drawRtl(kpi.badge.label, rightInner, by, 7.2, PALETTE.slate700, 'bold', minLeft);
      }
    });

    this.y += cardH + 10;
    // The cash balance disclaimer only applies to reports that show a cash balance (never debt-only statements).
    if (showCashNote) {
      this.ensureSpace(12);
      this.drawRtl(
        'الديون لا تدخل في هذا الرصيد.',
        this.rightEdge,
        this.y + 3,
        7.4,
        PALETTE.muted,
        'normal',
        this.margin,
      );
      this.y += 9;
    }
    // A collection is cash the shop did not earn this period: it is named here, under the figures, so the income above
    // is not read as all the money that came in.
    if (section.debtCashText !== null) {
      this.ensureSpace(12);
      this.drawRtl(
        section.debtCashText,
        this.rightEdge,
        this.y + 3,
        7.4,
        PALETTE.muted,
        'normal',
        this.margin,
      );
      this.y += 9;
    }
  }

  /** Draw formal Arabic Tafqeet bar right below KPIs when enabled. */
  private drawTafqeetStrip(tafqeet: string, printFriendly: boolean): void {
    this.ensureSpace(32);
    const h = 24;
    this.fill(printFriendly ? PALETTE.white : PALETTE.slateBg);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.65);
    this.doc.roundedRect(this.margin, this.y, this.usableW, h, 5, 5, 'FD');
    this.fill(PALETTE.navy);
    this.doc.rect(this.rightEdge - 3, this.y + 4, 3, h - 8, 'F');
    this.drawRtlCentered(
      `المبلغ كتابةً: ${tafqeet}`,
      this.pageW / 2,
      this.y + 15.2,
      8.2,
      PALETTE.navy,
      'bold',
      this.usableW - 22,
    );
    this.y += h + 12;
  }

  /** Scheduled installments table for party statements. */
  private drawInstallmentsTable(rows: readonly InstallmentReportRow[], currencyName: string): void {
    this.ensureSpace(78);
    this.drawSectionHeading(`جدول الأقساط ومواعيد السداد (${currencyName})`);

    const colWidths = [96, 86, 108, 86, 163];
    const headers = ['القسط', 'الاستحقاق', `المبلغ (${currencyName})`, 'الحالة', 'ملاحظة'];
    const boxes = this.columnBoxes(colWidths);

    const drawHead = (): void => {
      const h = 24;
      this.fill(PALETTE.navy);
      this.doc.rect(this.margin, this.y, this.usableW, h, 'F');
      boxes.forEach((box, idx) => {
        this.drawRtlCentered(headers[idx]!, box.center, this.y + 15, 8, PALETTE.white, 'bold', box.width - 6);
      });
      this.y += h;
    };

    drawHead();
    const rowH = 21;
    rows.forEach((row, idx) => {
      if (this.y + rowH > this.pageH - 72) {
        this.doc.addPage();
        this.y = this.margin;
        drawHead();
      }
      if (idx % 2 === 1) {
        this.fill(PALETTE.rowTint);
        this.doc.rect(this.margin, this.y, this.usableW, rowH, 'F');
      }
      this.stroke(PALETTE.hairline);
      this.doc.setLineWidth(0.45);
      this.doc.line(this.margin, this.y + rowH, this.rightEdge, this.y + rowH);

      const base = this.y + 13.5;
      this.drawRtlCentered(row.label, boxes[0]!.center, base, 8, PALETTE.ink, 'bold', boxes[0]!.width - 6);
      this.drawRtlCentered(row.dueDateIso, boxes[1]!.center, base, 8, PALETTE.slate700, 'normal');
      this.drawRtlCentered(
        row.amountText,
        boxes[2]!.center,
        base,
        8,
        PALETTE.navy,
        'bold',
        boxes[2]!.width - 6,
      );
      this.drawRtlCentered(
        row.statusLabel,
        boxes[3]!.center,
        base,
        7.8,
        toneTextRgb(row.tone),
        'bold',
        boxes[3]!.width - 6,
      );
      this.drawRtl(
        row.note !== '' ? row.note : '—',
        boxes[4]!.right - 6,
        base,
        7.8,
        PALETTE.muted,
        'normal',
        boxes[4]!.left + 4,
      );
      this.y += rowH;
    });
    this.y += 12;
  }

  /** Expense category breakdown table for comprehensive reports (horizontal hairlines only). */
  private drawExpenseBreakdownTable(rows: readonly ExpenseCategoryRow[], currencyName: string): void {
    this.ensureSpace(78);
    this.drawSectionHeading('توزيع المصروفات حسب التصنيف');

    const colWidths = [220, 85, 145, 89];
    const headers = ['التصنيف', 'العمليات', `الإجمالي (${currencyName})`, 'النسبة'];
    const boxes = this.columnBoxes(colWidths);

    const drawHead = (): void => {
      const h = 24;
      this.fill(PALETTE.navy);
      this.doc.rect(this.margin, this.y, this.usableW, h, 'F');
      boxes.forEach((box, idx) => {
        if (idx === 0) {
          this.drawRtl(headers[idx]!, box.right - 8, this.y + 15, 8.2, PALETTE.white, 'bold', box.left + 4);
        } else {
          this.drawRtlCentered(
            headers[idx]!,
            box.center,
            this.y + 15,
            8.2,
            PALETTE.white,
            'bold',
            box.width - 6,
          );
        }
      });
      this.y += h;
    };

    drawHead();
    const rowH = 22;
    rows.forEach((row, idx) => {
      if (this.y + rowH > this.pageH - 72) {
        this.doc.addPage();
        this.y = this.margin;
        drawHead();
      }
      if (idx % 2 === 1) {
        this.fill(PALETTE.rowTint);
        this.doc.rect(this.margin, this.y, this.usableW, rowH, 'F');
      }
      this.stroke(PALETTE.hairline);
      this.doc.setLineWidth(0.45);
      this.doc.line(this.margin, this.y + rowH, this.rightEdge, this.y + rowH);

      const base = this.y + 14;
      this.drawRtl(row.category, boxes[0]!.right - 8, base, 8.2, PALETTE.ink, 'bold', boxes[0]!.left + 4);
      this.drawRtlCentered(String(row.count), boxes[1]!.center, base, 8.2, PALETTE.muted);
      this.drawRtlCentered(row.amountText, boxes[2]!.center, base, 8.2, PALETTE.dangerDark, 'bold');
      this.drawRtlCentered(row.percentText, boxes[3]!.center, base, 8.2, PALETTE.slate700, 'bold');
      this.y += rowH;
    });

    this.y += 12;
  }

  /** Budget & Spending Review table (6 columns + bold totals row). */
  private drawBudgetTable(budget: BudgetSectionData): void {
    this.ensureSpace(95);
    const heading =
      budget.budgetName !== null
        ? `مراجعة الميزانيات وبنود الإنفاق — ${budget.budgetName}`
        : 'مراجعة الميزانيات وبنود الإنفاق';
    this.drawSectionHeading(heading);

    if (budget.rows.length === 0) {
      this.fill(PALETTE.slateBg);
      this.stroke(PALETTE.border);
      this.doc.roundedRect(this.margin, this.y, this.usableW, 28, 6, 6, 'FD');
      this.drawRtlCentered(
        'لا توجد بنود ميزانية مسجلة لهذه العملة حالياً.',
        this.pageW / 2,
        this.y + 17,
        8.5,
        PALETTE.muted,
      );
      this.y += 38;
      return;
    }

    const colWidths = [132, 78, 86, 78, 65, 100]; // sums to 539 (usableW = 539.28)
    const headers = ['البند / الفئة', 'المخطط', 'المصروف فعلياً', 'المتبقي', 'النسبة', 'الحالة'];
    const boxes = this.columnBoxes(colWidths);

    const drawHead = (): void => {
      const h = 24;
      this.fill(PALETTE.navy);
      this.doc.rect(this.margin, this.y, this.usableW, h, 'F');
      boxes.forEach((box, idx) => {
        if (idx === 0) {
          this.drawRtl(headers[idx]!, box.right - 8, this.y + 15, 8.2, PALETTE.white, 'bold', box.left + 4);
        } else {
          this.drawRtlCentered(
            headers[idx]!,
            box.center,
            this.y + 15,
            8.2,
            PALETTE.white,
            'bold',
            box.width - 6,
          );
        }
      });
      this.y += h;
    };

    drawHead();
    const rowH = 22;

    budget.rows.forEach((row, idx) => {
      if (this.y + rowH > this.pageH - 72) {
        this.doc.addPage();
        this.y = this.margin;
        drawHead();
      }
      if (idx % 2 === 1) {
        this.fill(PALETTE.rowTint);
        this.doc.rect(this.margin, this.y, this.usableW, rowH, 'F');
      }
      this.stroke(PALETTE.hairline);
      this.doc.setLineWidth(0.45);
      this.doc.line(this.margin, this.y + rowH, this.rightEdge, this.y + rowH);

      const base = this.y + 14;
      this.drawRtl(row.category, boxes[0]!.right - 8, base, 8.2, PALETTE.ink, 'bold', boxes[0]!.left + 4);
      this.drawRtlCentered(
        row.budgetedText,
        boxes[1]!.center,
        base,
        8.2,
        PALETTE.ink,
        'normal',
        boxes[1]!.width - 6,
      );
      this.drawRtlCentered(
        row.spentText,
        boxes[2]!.center,
        base,
        8.2,
        PALETTE.ink,
        'normal',
        boxes[2]!.width - 6,
      );
      this.drawRtlCentered(
        row.remainingText,
        boxes[3]!.center,
        base,
        8.2,
        PALETTE.ink,
        'normal',
        boxes[3]!.width - 6,
      );
      this.drawRtlCentered(
        row.percentText,
        boxes[4]!.center,
        base,
        8.2,
        PALETTE.muted,
        'normal',
        boxes[4]!.width - 6,
      );

      this.drawRtlCentered(
        row.statusLabel,
        boxes[5]!.center,
        base,
        8,
        PALETTE.slate700,
        'bold',
        boxes[5]!.width - 6,
      );

      this.y += rowH;
    });

    // Totals row ("المجموع الكلي")
    if (this.y + 24 > this.pageH - 72) {
      this.doc.addPage();
      this.y = this.margin;
    }
    const totH = 24;
    this.fill(PALETTE.headBg);
    this.doc.rect(this.margin, this.y, this.usableW, totH, 'F');
    this.stroke(PALETTE.headRule);
    this.doc.setLineWidth(0.9);
    this.doc.line(this.margin, this.y, this.rightEdge, this.y);
    const tBase = this.y + 15.5;
    this.drawRtl('المجموع الكلي', boxes[0]!.right - 8, tBase, 8.5, PALETTE.navy, 'bold', boxes[0]!.left + 4);
    this.drawRtlCentered(budget.totalBudgetedText, boxes[1]!.center, tBase, 8.5, PALETTE.navy, 'bold');
    this.drawRtlCentered(budget.totalSpentText, boxes[2]!.center, tBase, 8.5, PALETTE.navy, 'bold');
    this.drawRtlCentered(budget.totalRemainingText, boxes[3]!.center, tBase, 8.5, PALETTE.navy, 'bold');
    this.drawRtlCentered(budget.totalPercentText, boxes[4]!.center, tBase, 8.5, PALETTE.navy, 'bold');
    this.drawRtlCentered(
      budget.totalStatusLabel,
      boxes[5]!.center,
      tBase,
      8.2,
      toneTextRgb(budget.totalStatusTone),
      'bold',
    );

    this.y += totH + 14;
  }

  /** Structured Debt Aging Schedule Table (clean monochrome layout — no confusing rainbow/purple blocks). */
  private drawAgingSection(aging: AgingSectionData, currencyName: string, showPartyTable: boolean): void {
    this.ensureSpace(155);
    this.drawSectionHeading('أعمار الديون المستحقة لك');

    const totalAging = aging.segments.reduce((acc, s) => acc + Math.max(0, Number(s.totalMinor)), 0);
    const colWidths = [120, 100, 145, 174];
    const headers = ['الفئة الزمنية', 'الحالة', `المبلغ (${currencyName})`, 'النسبة من الإجمالي'];
    const boxes = this.columnBoxes(colWidths);

    // Unified Deep Navy Table Header
    const headH = 24;
    this.fill(PALETTE.navy);
    this.doc.rect(this.margin, this.y, this.usableW, headH, 'F');
    boxes.forEach((box, idx) => {
      if (idx === 0) {
        this.drawRtl(headers[idx]!, box.right - 8, this.y + 15, 8, PALETTE.white, 'bold', box.left + 4);
      } else {
        this.drawRtlCentered(headers[idx]!, box.center, this.y + 15, 8, PALETTE.white, 'bold', box.width - 6);
      }
    });
    this.y += headH;

    // 4 clean tabular aging rows with monochrome length-only share bars
    const rowH = 22;
    aging.segments.forEach((seg, idx) => {
      if (idx % 2 === 1) {
        this.fill(PALETTE.rowTint);
        this.doc.rect(this.margin, this.y, this.usableW, rowH, 'F');
      }
      this.stroke(PALETTE.hairline);
      this.doc.setLineWidth(0.5);
      this.doc.line(this.margin, this.y + rowH, this.rightEdge, this.y + rowH);

      const base = this.y + 14;
      const val = Math.max(0, Number(seg.totalMinor));
      const pct = totalAging > 0 ? Math.round((val / totalAging) * 100) : 0;

      this.drawRtl(seg.label, boxes[0]!.right - 8, base, 8.2, PALETTE.ink, 'bold', boxes[0]!.left + 4);
      this.drawRtlCentered(
        seg.tag,
        boxes[1]!.center,
        base,
        8,
        PALETTE.slate700,
        'normal',
        boxes[1]!.width - 6,
      );
      this.drawRtlCentered(
        seg.totalText,
        boxes[2]!.center,
        base,
        8.4,
        val > 0 ? PALETTE.navy : PALETTE.muted,
        'bold',
        boxes[2]!.width - 6,
      );

      // Monochrome Navy bar (length encodes share, never hue) + percentage text
      const shareBox = boxes[3]!;
      const pctText = `${String(pct)}%`;
      const trackW = 92;
      const trackH = 5;
      const trackX = shareBox.left + 12;
      const trackY = this.y + (rowH - trackH) / 2;
      this.fill(PALETTE.barTrack);
      this.doc.roundedRect(trackX, trackY, trackW, trackH, 2.5, 2.5, 'F');
      if (pct > 0) {
        const fillW = Math.max(3, (trackW * pct) / 100);
        this.fill(PALETTE.neutralBar);
        this.doc.roundedRect(trackX + trackW - fillW, trackY, fillW, trackH, 2.5, 2.5, 'F');
      }
      this.drawRtl(
        pctText,
        shareBox.right - 10,
        base,
        8,
        val > 0 ? PALETTE.navy : PALETTE.muted,
        'bold',
        trackX + trackW + 4,
      );

      this.y += rowH;
    });

    // Totals row ("الإجمالي")
    const totH = 24;
    this.fill(PALETTE.headBg);
    this.doc.rect(this.margin, this.y, this.usableW, totH, 'F');
    this.stroke(PALETTE.headRule);
    this.doc.setLineWidth(0.9);
    this.doc.line(this.margin, this.y, this.rightEdge, this.y);
    const tBase = this.y + 15.5;
    this.drawRtl('الإجمالي', boxes[0]!.right - 8, tBase, 8.4, PALETTE.navy, 'bold', boxes[0]!.left + 4);
    this.drawRtlCentered(
      formatArabicCount(aging.receivableCount, aging.receivableUnitLabel),
      boxes[1]!.center,
      tBase,
      7.8,
      PALETTE.slate700,
      'bold',
      boxes[1]!.width - 6,
    );
    this.drawRtlCentered(
      aging.receivableTotalText,
      boxes[2]!.center,
      tBase,
      8.5,
      PALETTE.okDark,
      'bold',
      boxes[2]!.width - 6,
    );
    this.drawRtlCentered(totalAging > 0 ? '100%' : '0%', boxes[3]!.center, tBase, 8.2, PALETTE.navy, 'bold');
    this.y += totH + 7;

    // Quiet 2-column summary line below table
    const midX = this.margin + this.usableW / 2;
    const recText = `إجمالي ديون لك: ${aging.receivableTotalText} ${currencyName} (${formatArabicCount(aging.receivableCount, aging.receivableUnitLabel)})`;
    const payText = `إجمالي ديون عليك: ${aging.payableTotalText} ${currencyName} (${formatArabicCount(aging.payableCount, aging.payableUnitLabel)})`;
    this.drawRtl(recText, this.rightEdge - 4, this.y + 8, 7.8, PALETTE.okDark, 'bold', midX + 6);
    this.drawRtl(payText, midX - 6, this.y + 8, 7.8, PALETTE.dangerDark, 'bold', this.margin + 4);
    this.y += 22;

    if (showPartyTable && aging.partyRows.length > 0) {
      const pColWidths = [110, 154, 105, 65, 105];
      const pHeaders = ['الفئة الزمنية', 'الاسم', 'الهاتف', 'الديون', `المتبقي (${currencyName})`];
      const pBoxes = this.columnBoxes(pColWidths);
      const drawHead = (): void => {
        const h = 24;
        this.fill(PALETTE.navy);
        this.doc.rect(this.margin, this.y, this.usableW, h, 'F');
        pBoxes.forEach((box, i) => {
          if (i === 0) {
            this.drawRtl(pHeaders[i]!, box.right - 8, this.y + 15, 8, PALETTE.white, 'bold', box.left + 4);
          } else {
            this.drawRtlCentered(
              pHeaders[i]!,
              box.center,
              this.y + 15,
              8,
              PALETTE.white,
              'bold',
              box.width - 6,
            );
          }
        });
        this.y += h;
      };
      drawHead();
      const pRowH = 22;
      aging.partyRows.forEach((p, idx) => {
        if (this.y + pRowH > this.pageH - 72) {
          this.doc.addPage();
          this.y = this.margin;
          drawHead();
        }
        if (idx % 2 === 1) {
          this.fill(PALETTE.rowTint);
          this.doc.rect(this.margin, this.y, this.usableW, pRowH, 'F');
        }
        this.stroke(PALETTE.hairline);
        this.doc.setLineWidth(0.45);
        this.doc.line(this.margin, this.y + pRowH, this.rightEdge, this.y + pRowH);

        const base = this.y + 14;
        this.drawRtl(
          p.bucketLabel,
          pBoxes[0]!.right - 8,
          base,
          7.8,
          PALETTE.slate700,
          'bold',
          pBoxes[0]!.left + 4,
        );
        this.drawRtl(p.partyName, pBoxes[1]!.right - 8, base, 8.2, PALETTE.ink, 'bold', pBoxes[1]!.left + 4);
        this.drawRtlCentered(
          p.phone,
          pBoxes[2]!.center,
          base,
          8,
          PALETTE.muted,
          'normal',
          pBoxes[2]!.width - 6,
        );
        this.drawRtlCentered(String(p.debtCount), pBoxes[3]!.center, base, 8.2, PALETTE.ink);
        this.drawRtlCentered(p.remainingText, pBoxes[4]!.center, base, 8.2, PALETTE.navy, 'bold');
        this.y += pRowH;
      });
      this.y += 12;
    }
  }

  /** Per-Party Balance Summary table for general debt statements (horizontal hairlines only). */
  private drawPartySummariesTable(
    heading: string,
    rows: readonly PartySummaryRow[],
    total: PartySummaryTotal | null | undefined,
    currencyName: string,
    mode: UnifiedReportDocument['mode'],
  ): void {
    this.ensureSpace(78);
    this.drawSectionHeading(heading);

    if (rows.length === 0) {
      this.fill(PALETTE.slateBg);
      this.stroke(PALETTE.border);
      this.doc.roundedRect(this.margin, this.y, this.usableW, 28, 6, 6, 'FD');
      this.drawRtlCentered(
        'لا توجد ديون مسجلة لهذه العملة حالياً.',
        this.pageW / 2,
        this.y + 17,
        8.5,
        PALETTE.muted,
      );
      this.y += 36;
      return;
    }

    const colWidths = [165, 95, 95, 110, 74];
    const headers = [
      mode === 'business' ? 'العميل / المورد' : 'الشخص',
      'إجمالي الديون',
      'المدفوعات',
      `الرصيد الصافي (${currencyName})`,
      'الحالة',
    ];
    const boxes = this.columnBoxes(colWidths);

    const drawHead = (): void => {
      const h = 24;
      this.fill(PALETTE.navy);
      this.doc.rect(this.margin, this.y, this.usableW, h, 'F');
      boxes.forEach((box, idx) => {
        if (idx === 0) {
          this.drawRtl(headers[idx]!, box.right - 8, this.y + 15, 8, PALETTE.white, 'bold', box.left + 4);
        } else {
          this.drawRtlCentered(
            headers[idx]!,
            box.center,
            this.y + 15,
            8,
            PALETTE.white,
            'bold',
            box.width - 6,
          );
        }
      });
      this.y += h;
    };

    drawHead();
    const rowH = 22;
    rows.forEach((p, idx) => {
      if (this.y + rowH > this.pageH - 96) {
        this.doc.addPage();
        this.y = this.margin;
        drawHead();
      }
      if (idx % 2 === 1) {
        this.fill(PALETTE.rowTint);
        this.doc.rect(this.margin, this.y, this.usableW, rowH, 'F');
      }
      this.stroke(PALETTE.hairline);
      this.doc.setLineWidth(0.45);
      this.doc.line(this.margin, this.y + rowH, this.rightEdge, this.y + rowH);

      const base = this.y + 14;
      const netColor: Rgb =
        p.tone === 'ok' ? PALETTE.okDark : p.tone === 'danger' ? PALETTE.dangerDark : PALETTE.ink;

      this.drawRtl(p.partyName, boxes[0]!.right - 8, base, 8.2, PALETTE.ink, 'bold', boxes[0]!.left + 4);
      this.drawRtlCentered(p.totalDebtsText, boxes[1]!.center, base, 8.2, PALETTE.ink);
      this.drawRtlCentered(p.totalPaidText, boxes[2]!.center, base, 8.2, PALETTE.muted);
      this.drawRtlCentered(p.netBalanceText, boxes[3]!.center, base, 8.4, netColor, 'bold');

      this.drawRtlCentered(
        p.directionLabel,
        boxes[4]!.center,
        base,
        8,
        PALETTE.slate700,
        'bold',
        boxes[4]!.width - 6,
      );

      this.y += rowH;
    });

    if (total !== null && total !== undefined) {
      if (this.y + 24 > this.pageH - 72) {
        this.doc.addPage();
        this.y = this.margin;
      }
      const totH = 24;
      this.fill(PALETTE.headBg);
      this.doc.rect(this.margin, this.y, this.usableW, totH, 'F');
      this.stroke(PALETTE.headRule);
      this.doc.setLineWidth(0.9);
      this.doc.line(this.margin, this.y, this.rightEdge, this.y);
      const tBase = this.y + 15.5;
      const totNetColor: Rgb =
        total.tone === 'ok' ? PALETTE.okDark : total.tone === 'danger' ? PALETTE.dangerDark : PALETTE.navy;
      this.drawRtl('الإجمالي', boxes[0]!.right - 8, tBase, 8.5, PALETTE.navy, 'bold', boxes[0]!.left + 4);
      this.drawRtlCentered(total.totalDebtsText, boxes[1]!.center, tBase, 8.5, PALETTE.navy, 'bold');
      this.drawRtlCentered(total.totalPaidText, boxes[2]!.center, tBase, 8.5, PALETTE.navy, 'bold');
      this.drawRtlCentered(total.netBalanceText, boxes[3]!.center, tBase, 8.6, totNetColor, 'bold');
      this.drawRtlCentered(total.directionLabel, boxes[4]!.center, tBase, 8.2, totNetColor, 'bold');
      this.y += totH;
    }

    this.y += 12;
  }

  /** Detailed Statement / Movements table (horizontal hairlines only). */
  private drawMovementsTable(
    heading: string,
    rows: readonly MovementTableRow[],
    currencyName: string,
    balanceColumnHeader: string,
  ): void {
    this.ensureSpace(78);
    this.drawSectionHeading(heading);

    if (rows.length === 0) {
      this.fill(PALETTE.slateBg);
      this.stroke(PALETTE.border);
      this.doc.roundedRect(this.margin, this.y, this.usableW, 28, 6, 6, 'FD');
      this.drawRtlCentered(
        'لا توجد حركات مسجلة خلال الفترة المختارة.',
        this.pageW / 2,
        this.y + 17,
        8.5,
        PALETTE.muted,
      );
      this.y += 36;
      return;
    }

    const colWidths = [74, 58, 148, 95, 82, 82];
    const headers = [
      'التاريخ',
      'رقم القيد',
      'البيان / الوصف',
      'الحساب / الفئة',
      `المبلغ (${currencyName})`,
      balanceColumnHeader,
    ];
    const boxes = this.columnBoxes(colWidths);

    const drawHead = (): void => {
      const h = 24;
      this.fill(PALETTE.navy);
      this.doc.rect(this.margin, this.y, this.usableW, h, 'F');
      boxes.forEach((box, idx) => {
        if (idx === 2) {
          this.drawRtl(headers[idx]!, box.right - 6, this.y + 15, 8, PALETTE.white, 'bold', box.left + 4);
        } else {
          this.drawRtlCentered(
            headers[idx]!,
            box.center,
            this.y + 15,
            8,
            PALETTE.white,
            'bold',
            box.width - 6,
          );
        }
      });
      this.y += h;
    };

    drawHead();
    const rowH = 22;

    rows.forEach((row, idx) => {
      if (this.y + rowH > this.pageH - 96) {
        this.doc.addPage();
        this.y = this.margin;
        drawHead();
      }
      if (idx % 2 === 1) {
        this.fill(PALETTE.rowTint);
        this.doc.rect(this.margin, this.y, this.usableW, rowH, 'F');
      }
      this.stroke(PALETTE.hairline);
      this.doc.setLineWidth(0.45);
      this.doc.line(this.margin, this.y + rowH, this.rightEdge, this.y + rowH);

      const base = this.y + 14;
      const textColour = row.cancelled ? PALETTE.faded : PALETTE.ink;
      const amountColour = row.cancelled
        ? PALETTE.faded
        : row.sign === 'plus'
          ? PALETTE.okDark
          : row.sign === 'minus'
            ? PALETTE.dangerDark
            : PALETTE.ink;

      this.drawRtlCentered(row.dateIso, boxes[0]!.center, base, 7.8, textColour);
      this.drawRtlCentered(row.refCode, boxes[1]!.center, base, 7.8, PALETTE.muted);
      this.drawRtl(row.description, boxes[2]!.right - 6, base, 8, textColour, 'normal', boxes[2]!.left + 4);
      this.drawRtlCentered(
        row.accountOrCategory,
        boxes[3]!.center,
        base,
        7.8,
        PALETTE.muted,
        'normal',
        boxes[3]!.width - 6,
      );
      this.drawRtlCentered(
        row.amountText,
        boxes[4]!.center,
        base,
        8.2,
        amountColour,
        'bold',
        boxes[4]!.width - 6,
      );
      this.drawRtlCentered(
        row.runningBalanceText,
        boxes[5]!.center,
        base,
        8.2,
        textColour,
        'bold',
        boxes[5]!.width - 6,
      );

      this.y += rowH;
    });

    this.y += 12;
  }

  /** Business Daily Closing table (horizontal hairlines only). */
  private drawClosingTable(rows: readonly ClosingTableRow[], currencyName: string): void {
    this.ensureSpace(78);
    this.drawSectionHeading(`سجل الجرد والإغلاق اليومي (${currencyName})`);

    if (rows.length === 0) {
      this.fill(PALETTE.slateBg);
      this.stroke(PALETTE.border);
      this.doc.roundedRect(this.margin, this.y, this.usableW, 28, 6, 6, 'FD');
      this.drawRtlCentered(
        'لا توجد عمليات جرد مسجلة خلال الفترة المختارة.',
        this.pageW / 2,
        this.y + 17,
        8.5,
        PALETTE.muted,
      );
      this.y += 36;
      return;
    }

    const colWidths = [78, 86, 86, 78, 70, 141];
    const headers = ['التاريخ', 'المتوقع', 'المعدود', 'الفرق', 'الحالة', 'ملاحظة'];
    const boxes = this.columnBoxes(colWidths);
    const drawHead = (): void => {
      const h = 24;
      this.fill(PALETTE.navy);
      this.doc.rect(this.margin, this.y, this.usableW, h, 'F');
      boxes.forEach((box, idx) => {
        this.drawRtlCentered(headers[idx]!, box.center, this.y + 15, 8, PALETTE.white, 'bold', box.width - 6);
      });
      this.y += h;
    };
    drawHead();
    const rowH = 22;
    rows.forEach((row, idx) => {
      if (this.y + rowH > this.pageH - 96) {
        this.doc.addPage();
        this.y = this.margin;
        drawHead();
      }
      if (idx % 2 === 1) {
        this.fill(PALETTE.rowTint);
        this.doc.rect(this.margin, this.y, this.usableW, rowH, 'F');
      }
      this.stroke(PALETTE.hairline);
      this.doc.setLineWidth(0.45);
      this.doc.line(this.margin, this.y + rowH, this.rightEdge, this.y + rowH);

      const base = this.y + 14;
      this.drawRtlCentered(row.dateIso, boxes[0]!.center, base, 8, PALETTE.ink);
      this.drawRtlCentered(row.expectedText, boxes[1]!.center, base, 8, PALETTE.ink);
      this.drawRtlCentered(row.countedText, boxes[2]!.center, base, 8, PALETTE.ink);
      this.drawRtlCentered(
        row.differenceText,
        boxes[3]!.center,
        base,
        8,
        toneTextRgb(row.statusTone),
        'bold',
      );
      this.drawRtlCentered(row.statusLabel, boxes[4]!.center, base, 8, toneTextRgb(row.statusTone), 'bold');
      this.drawRtl(row.note, boxes[5]!.right - 6, base, 8, PALETTE.muted, 'normal', boxes[5]!.left + 4);
      this.y += rowH;
    });
    this.y += 12;
  }

  /** Optional footer note (transfer details / payment terms) and customer balance confirmation strip. */
  private drawNotesAndConfirmation(report: UnifiedReportDocument): void {
    const note = (report.options.footerNote ?? '').trim();
    const confirm = report.options.showBalanceConfirmation === true;
    if (note === '' && !confirm) return;

    if (note !== '') {
      this.ensureSpace(36);
      const h = 28;
      this.fill(PALETTE.slateBg);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.6);
      this.doc.roundedRect(this.margin, this.y, this.usableW, h, 6, 6, 'FD');
      this.drawRtl(
        `ملاحظات وبيانات السداد: ${note}`,
        this.rightEdge - 10,
        this.y + 17,
        8,
        PALETTE.slate700,
        'normal',
        this.margin + 10,
      );
      this.y += h + 8;
    }

    if (confirm) {
      this.ensureSpace(54);
      const h = 44;
      this.fill(PALETTE.white);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.7);
      this.doc.roundedRect(this.margin, this.y, this.usableW, h, 6, 6, 'FD');
      this.drawRtl(
        'إقرار مطابقة الرصيد: أقرّ بصحة الرصيد والحركات الموضحة أعلاه حتى تاريخ الإصدار.',
        this.rightEdge - 10,
        this.y + 16,
        8,
        PALETTE.navy,
        'bold',
        this.margin + 10,
      );
      this.drawRtl('توقيع العميل / المستلم:', this.rightEdge - 10, this.y + 34, 8, PALETTE.muted, 'normal');
      this.stroke(PALETTE.headRule);
      this.doc.setLineWidth(0.6);
      this.doc.line(this.rightEdge - 250, this.y + 35, this.rightEdge - 102, this.y + 35);
      this.drawRtl('التاريخ:', this.margin + 150, this.y + 34, 8, PALETTE.muted, 'normal');
      this.doc.line(this.margin + 18, this.y + 35, this.margin + 115, this.y + 35);
      this.y += h + 10;
    }
  }

  /** Draw QR verification block + Signature + Business-only Stamp box above the bottom footer strip. */
  private drawAuthenticationBlock(report: UnifiedReportDocument): void {
    const { showQr, showSignature, showStamp, stampDataUrl, signatureDataUrl } = report.options;
    const includeStamp = report.mode === 'business' && showStamp;
    if (!showQr && !showSignature && !includeStamp) return;

    const blockH = 68;
    const bottomReserve = 30;
    if (this.y + blockH > this.pageH - bottomReserve) {
      this.doc.addPage();
      this.y = this.margin;
    }

    // Place cleanly near the bottom of the page if space allows, or right under content
    const targetY = Math.max(this.y + 6, this.pageH - bottomReserve - blockH - 6);
    this.fill(PALETTE.slateBg);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.6);
    this.doc.roundedRect(this.margin, targetY, this.usableW, blockH, 7, 7, 'FD');

    // Right side: QR Code + verification caption
    if (showQr) {
      const qrSize = 48;
      const qrX = this.rightEdge - qrSize - 10;
      const qrY = targetY + (blockH - qrSize) / 2;
      this.drawQr(report.qrPayload, qrX, qrY, qrSize);
      this.drawRtl('التحقق من صحة التقرير', qrX - 10, targetY + 28, 8.5, PALETTE.navy, 'bold');
      this.drawRtl('عبر تطبيق قيّد', qrX - 10, targetY + 42, 8.2, PALETTE.muted, 'normal');
    }

    // Left side: Signature + optional Business Stamp
    let leftCursor = this.margin + 14;
    if (showSignature) {
      const sigW = 135;
      this.drawRtlCentered(
        report.mode === 'personal' ? 'إعداد:' : 'توقيع المالك / المسؤول:',
        leftCursor + sigW / 2,
        targetY + 18,
        8.2,
        PALETTE.navy,
        'bold',
      );
      if (signatureDataUrl !== null && signatureDataUrl !== undefined) {
        try {
          this.doc.addImage(
            signatureDataUrl,
            detectImageFormat(signatureDataUrl),
            leftCursor + 22,
            targetY + 22,
            sigW - 44,
            28,
          );
        } catch {
          this.drawRtlCentered(
            report.beneficiary.ownerName,
            leftCursor + sigW / 2,
            targetY + 34,
            8.2,
            PALETTE.muted,
            'normal',
            sigW,
          );
        }
      } else {
        this.drawRtlCentered(
          report.beneficiary.ownerName,
          leftCursor + sigW / 2,
          targetY + 34,
          8.2,
          PALETTE.muted,
          'normal',
          sigW,
        );
      }
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.7);
      this.doc.line(leftCursor + 12, targetY + 54, leftCursor + sigW - 12, targetY + 54);
      leftCursor += sigW + 14;
    }

    if (includeStamp) {
      const stampW = 92;
      const stampH = 48;
      const stampY = targetY + (blockH - stampH) / 2;
      this.fill(PALETTE.white);
      this.stroke([148, 163, 184]);
      this.doc.setLineWidth(0.8);
      if (typeof this.doc.setLineDashPattern === 'function') {
        this.doc.setLineDashPattern([3, 2.5], 0);
      }
      this.doc.roundedRect(leftCursor, stampY, stampW, stampH, 6, 6, 'FD');
      if (typeof this.doc.setLineDashPattern === 'function') {
        this.doc.setLineDashPattern([], 0);
      }
      if (stampDataUrl !== null && stampDataUrl !== undefined) {
        try {
          this.doc.addImage(
            stampDataUrl,
            detectImageFormat(stampDataUrl),
            leftCursor + 22,
            stampY + 2,
            48,
            44,
          );
        } catch {
          this.drawRtlCentered(
            'ختم المنشأة',
            leftCursor + stampW / 2,
            stampY + 27,
            8.5,
            PALETTE.muted,
            'bold',
          );
        }
      } else {
        this.drawRtlCentered('ختم المنشأة', leftCursor + stampW / 2, stampY + 27, 8.5, PALETTE.muted, 'bold');
      }
    }

    this.y = targetY + blockH;
  }

  private drawQr(payload: string, x: number, y: number, size: number): void {
    try {
      const code = QRCode.create(payload, { errorCorrectionLevel: 'M' });
      const modules = code.modules;
      const quiet = 2;
      const cell = size / (modules.size + quiet * 2);
      this.fill(PALETTE.white);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.5);
      this.doc.rect(x, y, size, size, 'FD');
      this.fill(PALETTE.ink);
      for (let r = 0; r < modules.size; r += 1) {
        for (let c = 0; c < modules.size; c += 1) {
          if (modules.get(r, c) === 1) {
            this.doc.rect(x + (c + quiet) * cell, y + (r + quiet) * cell, cell, cell, 'F');
          }
        }
      }
    } catch {
      // Fallback box if QR encoding fails
      this.stroke(PALETTE.border);
      this.doc.rect(x, y, size, size, 'S');
    }
  }

  private columnBoxes(
    weights: readonly number[],
  ): { left: number; right: number; width: number; center: number }[] {
    const sum = weights.reduce((a, b) => a + b, 0);
    const out: { left: number; right: number; width: number; center: number }[] = [];
    let right = this.rightEdge;
    for (const w of weights) {
      const width = (w / sum) * this.usableW;
      out.push({ left: right - width, right, width, center: right - width / 2 });
      right -= width;
    }
    return out;
  }

  private ensureSpace(needed: number): void {
    if (this.y + needed > this.pageH - 72) {
      this.doc.addPage();
      this.y = this.margin;
    }
  }

  /** Render the complete document across all currencies and stamp the footer (and optional watermark) on every page. */
  render(report: UnifiedReportDocument): Uint8Array {
    const pageWatermark = new Map<number, string>();

    report.sections.forEach((section, sectionIdx) => {
      if (sectionIdx > 0) {
        this.doc.addPage();
      }
      const startPage = this.doc.getNumberOfPages();

      const headerStatus =
        report.kind === 'statement' && section.watermarkText === 'مسدّد بالكامل' ? 'مسدّد بالكامل' : undefined;
      this.drawHeaderBanner(report, section.currencyHeaderLabel, headerStatus);
      this.drawTitleBanner(report);
      this.drawBeneficiaryCard(report);
      this.drawExecutiveKpis(section, report.kind !== 'statement' && report.kind !== 'aging');

      if (
        report.options.showTafqeet !== false &&
        section.headlineTafqeet !== undefined &&
        section.headlineTafqeet !== ''
      ) {
        this.drawTafqeetStrip(section.headlineTafqeet, report.options.printFriendly === true);
      }

      if (section.expenseBreakdown !== null && section.expenseBreakdown.length > 0) {
        this.drawExpenseBreakdownTable(section.expenseBreakdown, section.currencyName);
      }

      if (section.budgetSection !== null) {
        this.drawBudgetTable(section.budgetSection);
      }

      if (section.partySummaries !== null) {
        this.drawPartySummariesTable(
          section.partySummariesHeading ?? 'ملخص الأرصدة حسب الشخص',
          section.partySummaries,
          section.partySummariesTotal,
          section.currencyName,
          report.mode,
        );
      }

      if (section.agingSection !== null) {
        this.drawAgingSection(section.agingSection, section.currencyName, report.kind === 'aging');
      }

      if (section.installments !== undefined && section.installments.length > 0) {
        this.drawInstallmentsTable(section.installments, section.currencyName);
      }

      if (section.closingRows !== null) {
        this.drawClosingTable(section.closingRows, section.currencyName);
      } else if (
        report.kind === 'statement' ||
        report.kind === 'cashbook' ||
        report.kind === 'comprehensive'
      ) {
        this.drawMovementsTable(
          section.movementsHeading,
          section.movements,
          section.currencyName,
          section.balanceColumnHeader,
        );
      }

      // On the last section, draw optional Notes + Balance Confirmation + QR/Signature/Stamp block
      if (sectionIdx === report.sections.length - 1) {
        this.drawNotesAndConfirmation(report);
        this.drawAuthenticationBlock(report);
      }

      const endPage = this.doc.getNumberOfPages();
      if (report.options.showWatermark === true && section.watermarkText !== undefined) {
        for (let p = startPage; p <= endPage; p += 1) {
          pageWatermark.set(p, section.watermarkText);
        }
      }
    });

    // Stamp the bottom footer line (and optional subtle watermark) on EVERY page
    const totalPages = this.doc.getNumberOfPages();
    for (let page = 1; page <= totalPages; page += 1) {
      this.doc.setPage(page);

      const wm = pageWatermark.get(page);
      if (wm !== undefined && wm !== '') {
        this.drawRtlCentered(
          wm,
          this.pageW / 2,
          this.pageH * 0.56,
          36,
          [238, 241, 248],
          'bold',
          this.usableW,
        );
      }

      const lineY = this.pageH - 26;
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.6);
      this.doc.line(this.margin, lineY, this.rightEdge, lineY);
      const footerText = exportPageFooter(page, totalPages);
      this.drawRtlCentered(
        footerText,
        this.pageW / 2,
        this.pageH - 12,
        7.6,
        PALETTE.muted,
        'normal',
        this.usableW,
      );
    }

    return new Uint8Array(this.doc.output('arraybuffer') as ArrayBuffer);
  }
}

export async function generateUnifiedReportPdf(report: UnifiedReportDocument): Promise<Blob> {
  const assets = await loadPdfAssets();
  const writer = new UnifiedPdfWriter(assets);
  const bytes = writer.render(report);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}
