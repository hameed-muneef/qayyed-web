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
import type {
  AgingSectionData,
  BudgetSectionData,
  ClosingTableRow,
  IndicatorTone,
  MovementTableRow,
  UnifiedCurrencySection,
  UnifiedReportDocument,
} from './unifiedReportData';

type Rgb = readonly [number, number, number];

const PALETTE = {
  navy: [30, 58, 95] as Rgb,
  purple: [109, 40, 217] as Rgb,
  ink: [15, 23, 42] as Rgb,
  muted: [100, 116, 139] as Rgb,
  border: [226, 232, 240] as Rgb,
  slateBg: [248, 250, 252] as Rgb,
  headBg: [241, 245, 249] as Rgb,
  white: [255, 255, 255] as Rgb,
  ok: [16, 185, 129] as Rgb,
  okDark: [21, 128, 61] as Rgb,
  okSoft: [236, 253, 245] as Rgb,
  warn: [245, 158, 11] as Rgb,
  warnDark: [180, 83, 9] as Rgb,
  warnSoft: [254, 249, 195] as Rgb,
  orange: [249, 115, 22] as Rgb,
  orangeSoft: [255, 237, 213] as Rgb,
  danger: [239, 68, 68] as Rgb,
  dangerDark: [185, 28, 28] as Rgb,
  dangerSoft: [254, 226, 226] as Rgb,
  faded: [148, 163, 184] as Rgb,
} as const;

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

function toneRgb(tone: IndicatorTone): Rgb {
  switch (tone) {
    case 'ok':
      return PALETTE.ok;
    case 'warn':
      return PALETTE.warn;
    case 'orange':
      return PALETTE.orange;
    case 'danger':
      return PALETTE.danger;
  }
}

function toneTextRgb(tone: IndicatorTone): Rgb {
  switch (tone) {
    case 'ok':
      return PALETTE.okDark;
    case 'warn':
    case 'orange':
      return PALETTE.warnDark;
    case 'danger':
      return PALETTE.dangerDark;
  }
}

function toneSoftRgb(tone: IndicatorTone): Rgb {
  switch (tone) {
    case 'ok':
      return PALETTE.okSoft;
    case 'warn':
      return PALETTE.warnSoft;
    case 'orange':
      return PALETTE.orangeSoft;
    case 'danger':
      return PALETTE.dangerSoft;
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
    if (kind === 'arabic' && this.hasNotoArabic) {
      this.doc.setFont('NotoArabic', 'normal');
    } else if (this.hasTajawal) {
      this.doc.setFont('Tajawal', weight === 'bold' && this.hasBold ? 'bold' : 'normal');
    } else {
      this.doc.setFont('helvetica', weight);
    }
    this.doc.setFontSize(size);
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
        total += this.doc.getTextWidth(tok.text);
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
      const w = this.doc.getTextWidth(tok.text);
      if (minLeftX > 0 && cursor - w < minLeftX) {
        this.setRunFont('latin', weight, size);
        this.doc.text('…', cursor, baselineY, { align: 'right' });
        return;
      }
      if (tok.kind === 'arabic' && weight === 'bold' && this.hasNotoArabic) {
        this.stroke(colour);
        this.doc.setLineWidth(size * 0.026);
        this.doc.text(tok.text, cursor, baselineY, { align: 'right', renderingMode: 'fillThenStroke' });
      } else {
        this.doc.text(tok.text, cursor, baselineY, { align: 'right' });
      }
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

  /** Draw the horizontal Navy -> Purple gradient banner at the top of the page. */
  private drawHeaderBanner(report: UnifiedReportDocument, currencyLabel: string): void {
    const bannerH = 88;
    const steps = 48;
    const sliceW = this.pageW / steps;
    for (let i = 0; i < steps; i += 1) {
      const t = i / (steps - 1);
      // Left = Purple (#6D28D9) -> Right = Deep Navy (#1E3A5F) matching the reference screenshot
      const r = Math.round(PALETTE.purple[0] + (PALETTE.navy[0] - PALETTE.purple[0]) * t);
      const g = Math.round(PALETTE.purple[1] + (PALETTE.navy[1] - PALETTE.purple[1]) * t);
      const b = Math.round(PALETTE.purple[2] + (PALETTE.navy[2] - PALETTE.purple[2]) * t);
      this.doc.setFillColor(r, g, b);
      this.doc.rect(i * sliceW, 0, sliceW + 0.6, bannerH, 'F');
    }

    // Subtle light accent strip at the bottom of the banner
    this.fill([139, 92, 246]);
    this.doc.rect(0, bannerH, this.pageW, 2.5, 'F');

    // Right side: Qayyed icon + Brand title + Subtitle
    let brandRight = this.rightEdge;
    if (this.logo !== null) {
      const box = 46;
      const lx = this.rightEdge - box;
      const ly = 21;
      this.fill([91, 33, 182]);
      this.doc.roundedRect(lx, ly, box, box, 10, 10, 'F');
      try {
        this.doc.addImage(this.logo, 'PNG', lx + 3, ly + 3, box - 6, box - 6);
      } catch {
        // Ignore image decoding failure in headless/test contexts
      }
      brandRight = lx - 12;
    }

    this.drawRtl('قيّد • Qayyed', brandRight, 43, 19, PALETTE.white, 'bold');
    this.drawRtl('تطبيق الإدارة المالية والمحاسبية', brandRight, 62, 9.5, [226, 232, 240], 'normal');

    // Left side metadata lines (right-aligned inside left block)
    const metaRight = this.margin + 195;
    const metaLines = [
      `رقم التقرير: ${report.reportNumber}`,
      `تاريخ الإصدار: ${report.issueDateArabic}`,
      `الفترة: ${report.periodArabic}`,
      `العملة الرئيسية: ${currencyLabel}`,
    ];
    let my = 24;
    for (let i = 0; i < metaLines.length; i += 1) {
      this.drawRtl(
        metaLines[i]!,
        metaRight,
        my,
        8.5,
        i === 0 ? PALETTE.white : [226, 232, 240],
        i === 0 ? 'bold' : 'normal',
        this.margin,
      );
      my += 15;
    }

    this.y = bannerH + 14;
  }

  /** Beneficiary / Organization card adapting cleanly to Business vs Personal mode. */
  private drawBeneficiaryCard(report: UnifiedReportDocument): void {
    const ben = report.beneficiary;
    const isBiz = ben.mode === 'business';
    const cardH = isBiz ? 74 : 58;
    const headH = 20;

    this.fill(PALETTE.slateBg);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.75);
    this.doc.roundedRect(this.margin, this.y, this.usableW, cardH, 7, 7, 'FD');

    // Card top header separator
    this.fill(PALETTE.headBg);
    this.doc.roundedRect(this.margin, this.y, this.usableW, headH, 7, 7, 'F');
    this.doc.rect(this.margin, this.y + headH - 5, this.usableW, 5, 'F');
    this.stroke(PALETTE.border);
    this.doc.line(this.margin, this.y + headH, this.rightEdge, this.y + headH);

    this.drawRtl(ben.heading, this.rightEdge - 10, this.y + 13.5, 9, PALETTE.navy, 'bold');

    // Vertical divider between right & left halves
    const midX = this.margin + this.usableW / 2;
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.5);
    this.doc.line(midX, this.y + headH + 6, midX, this.y + cardH - 6);

    const rightColX = this.rightEdge - 12;
    const leftColX = midX - 12;
    let ry = this.y + headH + 15;

    if (isBiz) {
      this.drawRtl(`الجهة / المحل: ${ben.entityName}`, rightColX, ry, 8.5, PALETTE.ink, 'bold', midX + 8);
      this.drawRtl(
        `نوع الحساب: ${ben.accountTypeLabel}`,
        leftColX,
        ry,
        8.5,
        PALETTE.ink,
        'normal',
        this.margin + 8,
      );
      ry += 15;
      this.drawRtl(`المالك / المسؤول: ${ben.ownerName}`, rightColX, ry, 8.5, PALETTE.ink, 'normal', midX + 8);
      this.drawRtl(`الحالة: ${ben.statusLabel}`, leftColX, ry, 8.5, PALETTE.muted, 'normal', this.margin + 8);
      ry += 15;
      this.drawRtl(`نوع النشاط: ${ben.activity}`, rightColX, ry, 8.5, PALETTE.muted, 'normal', midX + 8);
      if (ben.phone !== '') {
        this.drawRtl(`الهاتف: ${ben.phone}`, leftColX, ry, 8.5, PALETTE.ink, 'normal', this.margin + 8);
      } else if (ben.registry !== '') {
        this.drawRtl(
          `السجل التجاري: ${ben.registry}`,
          leftColX,
          ry,
          8.5,
          PALETTE.ink,
          'normal',
          this.margin + 8,
        );
      }
    } else {
      this.drawRtl(`اسم المستخدم: ${ben.entityName}`, rightColX, ry, 9, PALETTE.ink, 'bold', midX + 8);
      this.drawRtl(
        `نوع الحساب: ${ben.accountTypeLabel}`,
        leftColX,
        ry,
        8.5,
        PALETTE.ink,
        'normal',
        this.margin + 8,
      );
      ry += 16;
      if (ben.phone !== '') {
        this.drawRtl(`الهاتف: ${ben.phone}`, rightColX, ry, 8.5, PALETTE.muted, 'normal', midX + 8);
      }
      this.drawRtl(`الحالة: ${ben.statusLabel}`, leftColX, ry, 8.5, PALETTE.muted, 'normal', this.margin + 8);
    }

    this.y += cardH + 10;
  }

  /** Centered soft-bordered Report Title frame. */
  private drawTitleBanner(report: UnifiedReportDocument): void {
    const h = 42;
    this.fill(PALETTE.slateBg);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.75);
    this.doc.roundedRect(this.margin, this.y, this.usableW, h, 7, 7, 'FD');

    const centerX = this.pageW / 2;
    this.drawRtlCentered(report.title, centerX, this.y + 18, 12.5, PALETTE.navy, 'bold', this.usableW - 24);
    this.drawRtlCentered(
      report.subtitle,
      centerX,
      this.y + 33,
      8.2,
      PALETTE.muted,
      'normal',
      this.usableW - 24,
    );

    this.y += h + 12;
  }

  private drawSectionHeading(title: string): void {
    // Purple marker dot on the right, then bold navy title
    this.fill(PALETTE.purple);
    this.doc.circle(this.rightEdge - 3, this.y + 5.5, 2.5, 'F');
    this.drawRtl(title, this.rightEdge - 10, this.y + 8.5, 10, PALETTE.navy, 'bold');
    this.y += 16;
  }

  /** 4 Executive Financial KPI cards side-by-side. */
  private drawExecutiveKpis(section: UnifiedCurrencySection): void {
    this.ensureSpace(78);
    this.drawSectionHeading('الملخص المالي التنفيذي');
    const gap = 8;
    const count = section.kpis.length;
    const cardW = (this.usableW - gap * (count - 1)) / count;
    const cardH = 58;

    section.kpis.forEach((kpi, idx) => {
      // Right-to-left card ordering: index 0 on the far right
      const x = this.rightEdge - cardW - idx * (cardW + gap);
      this.fill(PALETTE.slateBg);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.75);
      this.doc.roundedRect(x, this.y, cardW, cardH, 7, 7, 'FD');

      const centerX = x + cardW / 2;
      this.drawRtlCentered(kpi.label, centerX, this.y + 15, 8, PALETTE.muted, 'normal', cardW - 10);

      const valColour: Rgb =
        kpi.id === 'balance'
          ? PALETTE.navy
          : kpi.id === 'expense'
            ? PALETTE.dangerDark
            : kpi.sign === 'plus'
              ? PALETTE.okDark
              : PALETTE.navy;

      this.drawRtlCentered(
        `${kpi.amountText} ${kpi.currencyName}`,
        centerX,
        this.y + 34,
        10.5,
        valColour,
        'bold',
        cardW - 8,
      );

      if (kpi.badge !== undefined) {
        const badgeW = Math.min(cardW - 16, this.measureRtl(kpi.badge.label, 7.2, 'bold') + 18);
        const bx = centerX - badgeW / 2;
        const by = this.y + 41;
        this.fill(toneSoftRgb(kpi.badge.tone));
        this.doc.roundedRect(bx, by, badgeW, 12, 6, 6, 'F');
        this.fill(toneRgb(kpi.badge.tone));
        this.doc.circle(bx + badgeW - 6, by + 6, 2, 'F');
        this.drawRtl(
          kpi.badge.label,
          bx + badgeW - 11,
          by + 8.5,
          7.2,
          toneTextRgb(kpi.badge.tone),
          'bold',
          bx + 3,
        );
      }
    });

    this.y += cardH + 12;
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
      const h = 23;
      this.fill(PALETTE.headBg);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.6);
      this.doc.rect(this.margin, this.y, this.usableW, h, 'FD');
      boxes.forEach((box, idx) => {
        if (idx > 0) this.doc.line(box.right, this.y, box.right, this.y + h);
        this.drawRtlCentered(
          headers[idx]!,
          box.center,
          this.y + 14.5,
          8.2,
          PALETTE.navy,
          'bold',
          box.width - 6,
        );
      });
      this.y += h;
    };

    drawHead();
    const rowH = 21;

    budget.rows.forEach((row, idx) => {
      if (this.y + rowH > this.pageH - 72) {
        this.doc.addPage();
        this.y = this.margin;
        drawHead();
      }
      if (idx % 2 === 1) {
        this.fill(PALETTE.slateBg);
        this.doc.rect(this.margin, this.y, this.usableW, rowH, 'F');
      }
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.45);
      this.doc.rect(this.margin, this.y, this.usableW, rowH, 'S');

      const base = this.y + 13.5;
      boxes.forEach((box, colIdx) => {
        if (colIdx > 0) this.doc.line(box.right, this.y, box.right, this.y + rowH);
      });

      this.drawRtl(row.category, boxes[0]!.right - 7, base, 8.2, PALETTE.ink, 'normal', boxes[0]!.left + 4);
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
        PALETTE.ink,
        'normal',
        boxes[4]!.width - 6,
      );

      // Status dot + label in column 5
      const statusBox = boxes[5]!;
      const labelW = this.measureRtl(row.statusLabel, 8, 'bold');
      const totalW = labelW + 9;
      const rightStart = statusBox.center + totalW / 2;
      this.fill(toneRgb(row.statusTone));
      this.doc.circle(rightStart - 2.5, base - 2.5, 2.2, 'F');
      this.drawRtl(
        row.statusLabel,
        rightStart - 8,
        base,
        8,
        toneTextRgb(row.statusTone),
        'bold',
        statusBox.left + 3,
      );

      this.y += rowH;
    });

    // Totals row ("المجموع الكلي")
    if (this.y + 23 > this.pageH - 72) {
      this.doc.addPage();
      this.y = this.margin;
    }
    const totH = 23;
    this.fill(PALETTE.headBg);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.7);
    this.doc.rect(this.margin, this.y, this.usableW, totH, 'FD');
    const tBase = this.y + 15;
    boxes.forEach((box, idx) => {
      if (idx > 0) this.doc.line(box.right, this.y, box.right, this.y + totH);
    });
    this.drawRtl('المجموع الكلي', boxes[0]!.right - 7, tBase, 8.5, PALETTE.navy, 'bold', boxes[0]!.left + 4);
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

    this.y += totH + 12;
  }

  /** Debt Aging 4-segment horizontal bar + Receivable/Payable summary line (+ optional aging table). */
  private drawAgingSection(aging: AgingSectionData, currencyName: string, showPartyTable: boolean): void {
    this.ensureSpace(74);
    this.drawSectionHeading('تحليل أعمار الديون والذمم المستحقة');

    const barH = 22;
    const segW = this.usableW / aging.segments.length;

    aging.segments.forEach((seg, idx) => {
      // Right-to-left: d0 on far right, d90 on far left
      const x = this.rightEdge - segW - idx * segW;
      this.fill(toneSoftRgb(seg.tone));
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.55);
      this.doc.rect(x, this.y, segW, barH, 'FD');
      const label = `${seg.label} (${seg.tag}): ${seg.totalText}`;
      this.drawRtlCentered(label, x + segW / 2, this.y + 14, 7.4, PALETTE.ink, 'bold', segW - 8);
    });

    this.y += barH + 5;

    // Summary bar below
    const sumH = 24;
    this.fill(PALETTE.slateBg);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.6);
    this.doc.roundedRect(this.margin, this.y, this.usableW, sumH, 5, 5, 'FD');

    const midX = this.margin + this.usableW / 2;
    this.doc.line(midX, this.y + 5, midX, this.y + sumH - 5);

    const recText = `إجمالي ديون لك (مستحقات): ${aging.receivableTotalText} ${currencyName} (${String(aging.receivableCount)} ${aging.receivableUnitLabel})`;
    const payText = `إجمالي ديون عليك (التزامات): ${aging.payableTotalText} ${currencyName} (${String(aging.payableCount)} ${aging.payableUnitLabel})`;
    this.drawRtlCentered(
      recText,
      midX + this.usableW / 4,
      this.y + 15,
      7.8,
      PALETTE.ink,
      'bold',
      this.usableW / 2 - 12,
    );
    this.drawRtlCentered(
      payText,
      this.margin + this.usableW / 4,
      this.y + 15,
      7.8,
      PALETTE.ink,
      'bold',
      this.usableW / 2 - 12,
    );

    this.y += sumH + 12;

    if (showPartyTable && aging.partyRows.length > 0) {
      const colWidths = [110, 154, 105, 65, 105];
      const headers = ['الفئة الزمنية', 'الاسم', 'الهاتف', 'الديون', `المتبقي (${currencyName})`];
      const boxes = this.columnBoxes(colWidths);
      const drawHead = (): void => {
        const h = 22;
        this.fill(PALETTE.headBg);
        this.stroke(PALETTE.border);
        this.doc.rect(this.margin, this.y, this.usableW, h, 'FD');
        boxes.forEach((box, i) => {
          if (i > 0) this.doc.line(box.right, this.y, box.right, this.y + h);
          this.drawRtlCentered(headers[i]!, box.center, this.y + 14, 8, PALETTE.navy, 'bold', box.width - 6);
        });
        this.y += h;
      };
      drawHead();
      const rowH = 20;
      aging.partyRows.forEach((p, idx) => {
        if (this.y + rowH > this.pageH - 72) {
          this.doc.addPage();
          this.y = this.margin;
          drawHead();
        }
        if (idx % 2 === 1) {
          this.fill(PALETTE.slateBg);
          this.doc.rect(this.margin, this.y, this.usableW, rowH, 'F');
        }
        this.stroke(PALETTE.border);
        this.doc.setLineWidth(0.45);
        this.doc.rect(this.margin, this.y, this.usableW, rowH, 'S');
        boxes.forEach((box, i) => {
          if (i > 0) this.doc.line(box.right, this.y, box.right, this.y + rowH);
        });
        const base = this.y + 13;
        this.drawRtlCentered(
          p.bucketLabel,
          boxes[0]!.center,
          base,
          7.8,
          toneTextRgb(p.tone),
          'bold',
          boxes[0]!.width - 6,
        );
        this.drawRtl(p.partyName, boxes[1]!.right - 7, base, 8.2, PALETTE.ink, 'normal', boxes[1]!.left + 4);
        this.drawRtlCentered(
          p.phone,
          boxes[2]!.center,
          base,
          8,
          PALETTE.muted,
          'normal',
          boxes[2]!.width - 6,
        );
        this.drawRtlCentered(String(p.debtCount), boxes[3]!.center, base, 8.2, PALETTE.ink);
        this.drawRtlCentered(p.remainingText, boxes[4]!.center, base, 8.2, PALETTE.navy, 'bold');
        this.y += rowH;
      });
      this.y += 10;
    }
  }

  /** Detailed Statement / Movements table (6 columns matching reference design). */
  private drawMovementsTable(heading: string, rows: readonly MovementTableRow[], currencyName: string): void {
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
      'الرصيد التراكمي',
    ];
    const boxes = this.columnBoxes(colWidths);

    const drawHead = (): void => {
      const h = 23;
      this.fill(PALETTE.headBg);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.6);
      this.doc.rect(this.margin, this.y, this.usableW, h, 'FD');
      boxes.forEach((box, idx) => {
        if (idx > 0) this.doc.line(box.right, this.y, box.right, this.y + h);
        this.drawRtlCentered(
          headers[idx]!,
          box.center,
          this.y + 14.5,
          8,
          PALETTE.navy,
          'bold',
          box.width - 6,
        );
      });
      this.y += h;
    };

    drawHead();
    const rowH = 21;

    rows.forEach((row, idx) => {
      if (this.y + rowH > this.pageH - 96) {
        this.doc.addPage();
        this.y = this.margin;
        drawHead();
      }
      if (idx % 2 === 1) {
        this.fill(PALETTE.slateBg);
        this.doc.rect(this.margin, this.y, this.usableW, rowH, 'F');
      }
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.45);
      this.doc.rect(this.margin, this.y, this.usableW, rowH, 'S');
      boxes.forEach((box, i) => {
        if (i > 0) this.doc.line(box.right, this.y, box.right, this.y + rowH);
      });

      const base = this.y + 13.5;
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

    this.y += 10;
  }

  /** Business Daily Closing table. */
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
      const h = 23;
      this.fill(PALETTE.headBg);
      this.stroke(PALETTE.border);
      this.doc.rect(this.margin, this.y, this.usableW, h, 'FD');
      boxes.forEach((box, idx) => {
        if (idx > 0) this.doc.line(box.right, this.y, box.right, this.y + h);
        this.drawRtlCentered(
          headers[idx]!,
          box.center,
          this.y + 14.5,
          8,
          PALETTE.navy,
          'bold',
          box.width - 6,
        );
      });
      this.y += h;
    };
    drawHead();
    const rowH = 21;
    rows.forEach((row, idx) => {
      if (this.y + rowH > this.pageH - 96) {
        this.doc.addPage();
        this.y = this.margin;
        drawHead();
      }
      if (idx % 2 === 1) {
        this.fill(PALETTE.slateBg);
        this.doc.rect(this.margin, this.y, this.usableW, rowH, 'F');
      }
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.45);
      this.doc.rect(this.margin, this.y, this.usableW, rowH, 'S');
      boxes.forEach((box, i) => {
        if (i > 0) this.doc.line(box.right, this.y, box.right, this.y + rowH);
      });
      const base = this.y + 13.5;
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
    this.y += 10;
  }

  /** Draw QR verification block + Signature + Business-only Stamp box above the bottom footer strip. */
  private drawAuthenticationBlock(report: UnifiedReportDocument): void {
    const { showQr, showSignature, showStamp } = report.options;
    const includeStamp = report.mode === 'business' && showStamp;
    if (!showQr && !showSignature && !includeStamp) return;

    const blockH = 66;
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
        'توقيع المالك / المسؤول:',
        leftCursor + sigW / 2,
        targetY + 20,
        8.2,
        PALETTE.navy,
        'bold',
      );
      this.drawRtlCentered(
        report.beneficiary.ownerName,
        leftCursor + sigW / 2,
        targetY + 34,
        8.2,
        PALETTE.muted,
        'normal',
        sigW,
      );
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.7);
      this.doc.line(leftCursor + 12, targetY + 52, leftCursor + sigW - 12, targetY + 52);
      leftCursor += sigW + 14;
    }

    if (includeStamp) {
      const stampW = 92;
      const stampH = 44;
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
      this.drawRtlCentered('ختم المنشأة', leftCursor + stampW / 2, stampY + 25, 8.5, PALETTE.muted, 'bold');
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

  /** Render the complete document across all currencies and stamp the footer on every page. */
  render(report: UnifiedReportDocument): Uint8Array {
    report.sections.forEach((section, sectionIdx) => {
      if (sectionIdx > 0) {
        this.doc.addPage();
      }
      this.drawHeaderBanner(report, section.currencyHeaderLabel);
      this.drawBeneficiaryCard(report);
      this.drawTitleBanner(report);
      this.drawExecutiveKpis(section);

      if (section.budgetSection !== null) {
        this.drawBudgetTable(section.budgetSection);
      }

      if (section.agingSection !== null) {
        this.drawAgingSection(section.agingSection, section.currencyName, report.kind === 'aging');
      }

      if (section.closingRows !== null) {
        this.drawClosingTable(section.closingRows, section.currencyName);
      } else if (
        report.kind === 'statement' ||
        report.kind === 'cashbook' ||
        report.kind === 'comprehensive'
      ) {
        this.drawMovementsTable(section.movementsHeading, section.movements, section.currencyName);
      }

      // On the last section, draw QR + Signature + Stamp block
      if (sectionIdx === report.sections.length - 1) {
        this.drawAuthenticationBlock(report);
      }
    });

    // Stamp the bottom footer line on EVERY page: "تم التصدير تلقائياً عبر تطبيق قيّد (Qayyed) - بدون إنترنت - مشفّر وآمن • صفحة X من Y"
    const totalPages = this.doc.getNumberOfPages();
    for (let page = 1; page <= totalPages; page += 1) {
      this.doc.setPage(page);
      const lineY = this.pageH - 26;
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.6);
      this.doc.line(this.margin, lineY, this.rightEdge, lineY);
      const footerText = `تم التصدير تلقائياً عبر تطبيق قيّد (Qayyed) - بدون إنترنت - مشفّر وآمن • صفحة ${String(page)} من ${String(totalPages)}`;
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
