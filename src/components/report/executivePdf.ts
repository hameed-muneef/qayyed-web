/**
 * Offline Executive Analytics A4 Portrait RTL PDF Engine ("التقرير التحليلي الذكي — Executive PDF").
 *
 * Pure vector charts drawn directly onto A4 PDF coordinates via jsPDF (zero internet, zero external images):
 *  - Section A: Deep Navy (#1E3A5F) -> Primary Purple (#6D28D9) gradient banner with Qayyed logo, entity name, metadata.
 *  - Section B: 4 Executive KPI cards (#F8FAFC, #E2E8F0) with uncolored deep-navy numbers + small colored-dot delta badges.
 *  - Section C: Monthly Trend Grouped Bar Chart (Income #1E3A5F vs Expense #6D28D9) + compact 5-column summary table
 *               (with automatic low-history card when fewer than 2 months of data exist).
 *  - Section D: Side-by-side Offline Vector Charts: Top 5 Expense Horizontal Bars + Daily Liquidity/Spending Line Chart.
 *  - Section E: "قراءة ذكية وتنبيهات" white card with 3–5 local rule-based insights and small colored dots.
 *  - Section F: Scannable QR verification code (right) + Offline/Encrypted page numbering footer (left).
 */

import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { formatIn, minor } from '../../domain/money';
import type { ExecutiveCurrencySection, ExecutiveReportDocument } from './executiveReportData';
import { loadPdfAssets, tokenizeRtlPdfLine, type CachedAssets } from './unifiedPdf';
import type { IndicatorTone } from './unifiedReportData';

type Rgb = readonly [number, number, number];

const PALETTE = {
  navy: [30, 58, 95] as Rgb,
  purple: [109, 40, 217] as Rgb,
  indigo: [79, 70, 229] as Rgb,
  ink: [15, 23, 42] as Rgb,
  slate700: [51, 65, 85] as Rgb,
  muted: [100, 116, 139] as Rgb,
  border: [226, 232, 240] as Rgb,
  gridLine: [236, 241, 248] as Rgb,
  slateBg: [248, 250, 252] as Rgb,
  headBg: [241, 245, 249] as Rgb,
  areaWash: [238, 242, 255] as Rgb,
  white: [255, 255, 255] as Rgb,
  ok: [16, 185, 129] as Rgb,
  okDark: [21, 128, 61] as Rgb,
  okSoft: [236, 253, 245] as Rgb,
  warn: [245, 158, 11] as Rgb,
  warnDark: [180, 83, 9] as Rgb,
  warnSoft: [254, 249, 195] as Rgb,
  danger: [239, 68, 68] as Rgb,
  dangerDark: [185, 28, 28] as Rgb,
  dangerSoft: [254, 226, 226] as Rgb,
} as const;

const BAR_SWATCHES: readonly Rgb[] = [
  [30, 58, 95],
  [109, 40, 217],
  [79, 70, 229],
  [51, 65, 85],
  [100, 116, 139],
];

function toneDotRgb(tone: IndicatorTone): Rgb {
  switch (tone) {
    case 'ok':
      return PALETTE.ok;
    case 'warn':
    case 'orange':
      return PALETTE.warn;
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
    case 'orange':
      return PALETTE.warnSoft;
    case 'danger':
      return PALETTE.dangerSoft;
  }
}

class ExecutivePdfWriter {
  private readonly doc: jsPDF;
  private readonly hasNotoArabic: boolean;
  private readonly hasTajawal: boolean;
  private readonly hasBold: boolean;
  private readonly logo: string | null;
  private readonly margin = 26;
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
    return size * 0.26;
  }

  private measureRtl(text: string, size: number, weight: 'normal' | 'bold' = 'normal'): number {
    const tokens = tokenizeRtlPdfLine(text);
    if (tokens.length === 0) return 0;
    const sp = this.spaceWidth(size);
    let total = 0;
    for (const tok of tokens) {
      if (tok.kind === 'space') total += sp;
      else {
        this.setRunFont(tok.kind, weight, size);
        total += this.doc.getTextWidth(tok.text);
      }
    }
    return total;
  }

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
        this.doc.setLineWidth(size * 0.025);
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

  /** Word-wrap an Arabic sentence cleanly into lines fitting `maxWidth`. */
  private wrapRtlLines(
    text: string,
    maxWidth: number,
    size: number,
    weight: 'normal' | 'bold' = 'normal',
  ): string[] {
    const words = text
      .trim()
      .split(/\s+/)
      .filter((w) => w !== '');
    if (words.length === 0) return [];
    const lines: string[] = [];
    let current = words[0]!;
    for (let i = 1; i < words.length; i += 1) {
      const candidate = `${current} ${words[i]!}`;
      if (this.measureRtl(candidate, size, weight) <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i]!;
      }
    }
    lines.push(current);
    return lines;
  }

  private drawSectionHeading(title: string, rightX = this.rightEdge): void {
    this.fill(PALETTE.purple);
    this.doc.circle(rightX - 3, this.y + 5, 2.5, 'F');
    this.drawRtl(title, rightX - 10, this.y + 8, 9.8, PALETTE.navy, 'bold');
    this.y += 15;
  }

  /** Draw tiny crisp vector triangle for delta badges (up/down) so arrows never depend on font glyphs. */
  private drawDeltaTriangle(cx: number, cy: number, dir: 'up' | 'down', colour: Rgb): void {
    this.fill(colour);
    const halfW = 2.4;
    const halfH = 2.1;
    if (dir === 'up') {
      this.doc.triangle(cx, cy - halfH, cx - halfW, cy + halfH, cx + halfW, cy + halfH, 'F');
    } else {
      this.doc.triangle(cx, cy + halfH, cx - halfW, cy - halfH, cx + halfW, cy - halfH, 'F');
    }
  }

  /** A. Gradient Header Banner (#1E3A5F -> #6D28D9). */
  private drawHeaderBanner(docData: ExecutiveReportDocument, currencyLabel: string): void {
    const bannerH = 84;
    const steps = 48;
    const sliceW = this.pageW / steps;
    for (let i = 0; i < steps; i += 1) {
      const t = i / (steps - 1);
      const r = Math.round(PALETTE.purple[0] + (PALETTE.navy[0] - PALETTE.purple[0]) * t);
      const g = Math.round(PALETTE.purple[1] + (PALETTE.navy[1] - PALETTE.purple[1]) * t);
      const b = Math.round(PALETTE.purple[2] + (PALETTE.navy[2] - PALETTE.purple[2]) * t);
      this.doc.setFillColor(r, g, b);
      this.doc.rect(i * sliceW, 0, sliceW + 0.6, bannerH, 'F');
    }

    this.fill([139, 92, 246]);
    this.doc.rect(0, bannerH, this.pageW, 2.5, 'F');

    // Right side: Logo + Qayyed brand + entity/user + Executive Title
    let brandRight = this.rightEdge;
    if (this.logo !== null) {
      const box = 44;
      const lx = this.rightEdge - box;
      const ly = 20;
      this.fill([91, 33, 182]);
      this.doc.roundedRect(lx, ly, box, box, 9, 9, 'F');
      try {
        this.doc.addImage(this.logo, 'PNG', lx + 3, ly + 3, box - 6, box - 6);
      } catch {
        // Ignore image decoding failure in headless/test contexts
      }
      brandRight = lx - 11;
    }

    this.drawRtl('قيّد • Qayyed', brandRight, 31, 16, PALETTE.white, 'bold');
    this.drawRtl(docData.title, brandRight, 49, 10.5, PALETTE.white, 'bold', this.margin + 210);
    this.drawRtl(docData.entityName, brandRight, 65, 8.8, [226, 232, 240], 'normal', this.margin + 210);

    // Left side: Metadata lines
    const metaRight = this.margin + 205;
    const metaLines = [
      `رقم التقرير: ${docData.reportNumber}`,
      `تاريخ الإصدار: ${docData.issueDateArabic}`,
      `الفترة: ${docData.comparisonLabel}`,
      `العملة: ${currencyLabel}`,
    ];
    let my = 22;
    for (let i = 0; i < metaLines.length; i += 1) {
      this.drawRtl(
        metaLines[i]!,
        metaRight,
        my,
        8.2,
        i === 0 ? PALETTE.white : [226, 232, 240],
        i === 0 ? 'bold' : 'normal',
        this.margin,
      );
      my += 15;
    }

    this.y = bannerH + 14;
  }

  /** B. 4 Executive KPI Cards — uncolored Deep Navy numbers + small colored-dot delta badges. */
  private drawKpiCards(section: ExecutiveCurrencySection): void {
    this.drawSectionHeading('الملخص التنفيذي والمقارنة');
    const gap = 8;
    const count = section.kpis.length;
    const cardW = (this.usableW - gap * (count - 1)) / count;
    const cardH = 62;

    section.kpis.forEach((kpi, idx) => {
      const x = this.rightEdge - cardW - idx * (cardW + gap);
      this.fill(PALETTE.slateBg);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.75);
      this.doc.roundedRect(x, this.y, cardW, cardH, 7, 7, 'FD');

      const cx = x + cardW / 2;
      this.drawRtlCentered(kpi.label, cx, this.y + 15, 7.8, PALETTE.muted, 'normal', cardW - 10);

      // Strict design rule: big numbers ALWAYS stay Deep Navy (#1E3A5F) — never colored!
      this.drawRtlCentered(
        `${kpi.amountText} ${kpi.currencyName}`,
        cx,
        this.y + 34,
        10,
        PALETTE.navy,
        'bold',
        cardW - 8,
      );

      // Comparison badge with small colored dot + optional vector arrow + percent text
      const bText = kpi.badge.text;
      const bTextW = this.measureRtl(bText, 7.3, 'bold');
      const hasArrow = kpi.badge.arrow !== 'flat';
      const innerW = bTextW + (hasArrow ? 18 : 11);
      const pillW = Math.min(cardW - 12, innerW + 10);
      const px = cx - pillW / 2;
      const py = this.y + 42;

      this.fill(toneSoftRgb(kpi.badge.tone));
      this.doc.roundedRect(px, py, pillW, 13, 6.5, 6.5, 'F');

      const dotX = px + pillW - 6.5;
      const dotY = py + 6.5;
      this.fill(toneDotRgb(kpi.badge.tone));
      this.doc.circle(dotX, dotY, 2.2, 'F');

      let textRight = dotX - 5;
      if (hasArrow) {
        this.drawDeltaTriangle(
          textRight - 2.5,
          dotY,
          kpi.badge.arrow === 'up' ? 'up' : 'down',
          toneTextRgb(kpi.badge.tone),
        );
        textRight -= 8;
      }

      this.drawRtl(bText, textRight, py + 9.2, 7.3, toneTextRgb(kpi.badge.tone), 'bold', px + 4);
    });

    this.y += cardH + 12;
  }

  /** C. Monthly Trend Analysis (Vector Grouped Bar Chart + 5-column Summary Table, or Low-History Card). */
  private drawTrendSection(section: ExecutiveCurrencySection): void {
    this.drawSectionHeading('مقارنة الأشهر الماضية والترند');

    if (!section.hasHistoricalComparison) {
      const boxH = 52;
      this.fill(PALETTE.slateBg);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.75);
      this.doc.roundedRect(this.margin, this.y, this.usableW, boxH, 8, 8, 'FD');

      this.fill(PALETTE.purple);
      this.doc.circle(this.pageW / 2, this.y + 16, 3.2, 'F');
      this.drawRtlCentered(
        section.emptyTrendMessage,
        this.pageW / 2,
        this.y + 34,
        9.2,
        PALETTE.navy,
        'bold',
        this.usableW - 24,
      );
      this.y += boxH + 12;
      return;
    }

    // 1. Vector Grouped Bar Chart Card
    const cardH = 128;
    this.fill(PALETTE.white);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.75);
    this.doc.roundedRect(this.margin, this.y, this.usableW, cardH, 8, 8, 'FD');

    // Legend top-left inside card
    const legY = this.y + 14;
    this.fill(PALETTE.navy);
    this.doc.roundedRect(this.margin + 12, legY - 5.5, 7, 7, 1.5, 1.5, 'F');
    this.drawRtl('الدخل', this.margin + 46, legY + 0.5, 7.5, PALETTE.navy, 'bold');

    this.fill(PALETTE.purple);
    this.doc.roundedRect(this.margin + 58, legY - 5.5, 7, 7, 1.5, 1.5, 'F');
    this.drawRtl('المصروف', this.margin + 104, legY + 0.5, 7.5, PALETTE.purple, 'bold');

    this.drawRtl(
      'مقارنة الدخل مقابل المصروف',
      this.rightEdge - 12,
      legY + 0.5,
      8.2,
      PALETTE.slate700,
      'bold',
    );

    const plotLeft = this.margin + 44;
    const plotRight = this.rightEdge - 14;
    const plotTop = this.y + 26;
    const plotBottom = this.y + cardH - 22;
    const plotW = plotRight - plotLeft;
    const plotH = plotBottom - plotTop;

    const maxAmount = Math.max(
      1,
      ...section.trendMonths.flatMap((m) => [Number(m.incomeMinor), Number(m.expenseMinor)]),
    );

    // Subtle horizontal gridlines + Y-axis labels (3 levels: 0, 50%, 100%)
    const ticks = [0, 0.5, 1];
    for (const frac of ticks) {
      const gy = plotBottom - frac * plotH;
      this.stroke(PALETTE.gridLine);
      this.doc.setLineWidth(0.5);
      this.doc.line(plotLeft, gy, plotRight, gy);
      const tickVal = Math.round(maxAmount * frac);
      const tickLabel = formatIn(section.currency, minor(tickVal));
      this.drawRtl(tickLabel, plotLeft - 5, gy + 2.5, 6.8, PALETTE.muted, 'normal', this.margin + 2);
    }

    // Grouped Bars (chronological left-to-right or right-to-left: oldest on left -> newest on right for clear time progression)
    const n = section.trendMonths.length;
    const groupW = plotW / n;
    const barW = Math.min(18, Math.max(8, groupW * 0.24));
    const pairGap = 3;

    section.trendMonths.forEach((m, idx) => {
      const gx = plotLeft + idx * groupW + groupW / 2;
      const incH = Math.max(m.incomeMinor > 0 ? 3 : 0, (Number(m.incomeMinor) / maxAmount) * plotH);
      const expH = Math.max(m.expenseMinor > 0 ? 3 : 0, (Number(m.expenseMinor) / maxAmount) * plotH);

      // Income bar (Navy)
      if (incH > 0) {
        this.fill(PALETTE.navy);
        this.doc.roundedRect(gx - barW - pairGap / 2, plotBottom - incH, barW, incH, 2.5, 2.5, 'F');
      }
      // Expense bar (Purple)
      if (expH > 0) {
        this.fill(PALETTE.purple);
        this.doc.roundedRect(gx + pairGap / 2, plotBottom - expH, barW, expH, 2.5, 2.5, 'F');
      }

      // Month label on X-axis
      this.drawRtlCentered(m.shortLabel, gx, plotBottom + 13, 7.6, PALETTE.slate700, 'bold', groupW - 4);
    });

    this.y += cardH + 7;

    // 2. Compact 5-column Monthly Summary Table
    const colWeights = [120, 110, 110, 110, 93];
    const sumW = colWeights.reduce((a, b) => a + b, 0);
    const boxes: { left: number; right: number; width: number; center: number }[] = [];
    let rEdge = this.rightEdge;
    for (const w of colWeights) {
      const width = (w / sumW) * this.usableW;
      boxes.push({ left: rEdge - width, right: rEdge, width, center: rEdge - width / 2 });
      rEdge -= width;
    }

    const headH = 20;
    this.fill(PALETTE.headBg);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.55);
    this.doc.rect(this.margin, this.y, this.usableW, headH, 'FD');
    const headers = ['الشهر', 'الدخل', 'المصروف', 'الصافي', 'نسبة التغير'];
    boxes.forEach((box, idx) => {
      if (idx > 0) this.doc.line(box.right, this.y, box.right, this.y + headH);
      this.drawRtlCentered(headers[idx]!, box.center, this.y + 13, 7.8, PALETTE.navy, 'bold', box.width - 6);
    });
    this.y += headH;

    const rowH = 18;
    section.trendMonths.forEach((row, idx) => {
      if (idx % 2 === 1) {
        this.fill(PALETTE.slateBg);
        this.doc.rect(this.margin, this.y, this.usableW, rowH, 'F');
      }
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.45);
      this.doc.rect(this.margin, this.y, this.usableW, rowH, 'S');
      boxes.forEach((box, colIdx) => {
        if (colIdx > 0) this.doc.line(box.right, this.y, box.right, this.y + rowH);
      });
      const base = this.y + 12;
      this.drawRtl(row.label, boxes[0]!.right - 7, base, 7.6, PALETTE.ink, 'bold', boxes[0]!.left + 4);
      this.drawRtlCentered(
        row.incomeText,
        boxes[1]!.center,
        base,
        7.6,
        PALETTE.navy,
        'normal',
        boxes[1]!.width - 6,
      );
      this.drawRtlCentered(
        row.expenseText,
        boxes[2]!.center,
        base,
        7.6,
        PALETTE.navy,
        'normal',
        boxes[2]!.width - 6,
      );
      this.drawRtlCentered(
        row.netText,
        boxes[3]!.center,
        base,
        7.6,
        PALETTE.navy,
        'bold',
        boxes[3]!.width - 6,
      );

      // Change column with tiny colored dot
      const changeClean = row.changeText.replace(/[▲▼]\s*/g, '');
      const chBox = boxes[4]!;
      if (row.changeText === '—') {
        this.drawRtlCentered('—', chBox.center, base, 7.6, PALETTE.muted);
      } else {
        const tw = this.measureRtl(changeClean, 7.4, 'bold');
        const rightStart = chBox.center + (tw + 8) / 2;
        this.fill(toneDotRgb(row.changeTone));
        this.doc.circle(rightStart - 2.2, base - 2.4, 2, 'F');
        this.drawRtl(
          changeClean,
          rightStart - 7,
          base,
          7.4,
          toneTextRgb(row.changeTone),
          'bold',
          chBox.left + 3,
        );
      }
      this.y += rowH;
    });

    this.y += 12;
  }

  /** D. Dual Offline Vector Analytics Charts (Right: Top 5 Expenses Horizontal Bars, Left: Daily Liquidity Line). */
  private drawAnalyticsChartsRow(section: ExecutiveCurrencySection): void {
    const gap = 10;
    const cardW = (this.usableW - gap) / 2;
    const cardH = 148;
    const rightCardX = this.rightEdge - cardW;
    const leftCardX = this.margin;

    // 1. RIGHT CARD: Top 5 Expense Distribution (Horizontal Bar Chart)
    this.fill(PALETTE.white);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.75);
    this.doc.roundedRect(rightCardX, this.y, cardW, cardH, 8, 8, 'FD');

    this.fill(PALETTE.purple);
    this.doc.circle(rightCardX + cardW - 12, this.y + 15, 2.3, 'F');
    this.drawRtl(
      'توزيع المصروفات (أعلى 5 بنود)',
      rightCardX + cardW - 18,
      this.y + 18,
      8.6,
      PALETTE.navy,
      'bold',
      rightCardX + 10,
    );

    if (section.topExpenses.length === 0) {
      this.drawRtlCentered(
        'لا توجد مصروفات مسجلة خلال الفترة.',
        rightCardX + cardW / 2,
        this.y + cardH / 2 + 6,
        8.2,
        PALETTE.muted,
        'normal',
        cardW - 20,
      );
    } else {
      const innerLeft = rightCardX + 12;
      const innerRight = rightCardX + cardW - 12;
      const innerW = innerRight - innerLeft;
      let rowY = this.y + 33;
      const stepY = 22;

      section.topExpenses.forEach((slice, idx) => {
        const swatch = BAR_SWATCHES[idx % BAR_SWATCHES.length]!;
        // Label on right, Amount + Percent on left
        this.drawRtl(slice.category, innerRight, rowY, 7.6, PALETTE.ink, 'bold', innerLeft + 74);
        this.drawRtl(
          `${slice.amountText} (${slice.percentText})`,
          innerLeft + 72,
          rowY,
          7.2,
          PALETTE.muted,
          'bold',
          innerLeft,
        );

        // Track + Fill (grows from right to left for natural RTL reading)
        const barY = rowY + 4;
        const barH = 6;
        this.fill(PALETTE.headBg);
        this.doc.roundedRect(innerLeft, barY, innerW, barH, 3, 3, 'F');

        const fillW = Math.max(4, (Math.min(100, slice.percent) / 100) * innerW);
        this.fill(swatch);
        this.doc.roundedRect(innerRight - fillW, barY, fillW, barH, 3, 3, 'F');

        rowY += stepY;
      });
    }

    // 2. LEFT CARD: Daily Liquidity / Spending Line Chart
    this.fill(PALETTE.white);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.75);
    this.doc.roundedRect(leftCardX, this.y, cardW, cardH, 8, 8, 'FD');

    this.fill(PALETTE.navy);
    this.doc.circle(leftCardX + cardW - 12, this.y + 15, 2.3, 'F');
    this.drawRtl(
      section.dailySeriesTitle,
      leftCardX + cardW - 18,
      this.y + 18,
      8.6,
      PALETTE.navy,
      'bold',
      leftCardX + 10,
    );
    this.drawRtl(
      section.dailySeriesSubtitle,
      leftCardX + cardW - 12,
      this.y + 29,
      7,
      PALETTE.muted,
      'normal',
      leftCardX + 10,
    );

    const pLeft = leftCardX + 42;
    const pRight = leftCardX + cardW - 12;
    const pTop = this.y + 42;
    const pBottom = this.y + cardH - 22;
    const pW = pRight - pLeft;
    const pH = pBottom - pTop;

    const points = section.dailySeries;
    const values = points.map((pt) => Number(pt.balanceMinor));
    const minV = values.length > 0 ? Math.min(...values) : 0;
    const maxV = values.length > 0 ? Math.max(...values) : 0;
    const span = maxV - minV;

    // Horizontal guide lines (top, middle, bottom)
    for (const frac of [0, 0.5, 1]) {
      const gy = pBottom - frac * pH;
      this.stroke(PALETTE.gridLine);
      this.doc.setLineWidth(0.5);
      this.doc.line(pLeft, gy, pRight, gy);
    }

    // Min/Max labels on Y-axis
    this.drawRtl(section.dailyMaxText, pLeft - 4, pTop + 3, 6.5, PALETTE.muted, 'normal', leftCardX + 2);
    this.drawRtl(section.dailyMinText, pLeft - 4, pBottom + 2, 6.5, PALETTE.muted, 'normal', leftCardX + 2);

    if (points.length >= 2) {
      const coords = points.map((pt, i) => {
        const x = pLeft + (i / (points.length - 1)) * pW;
        const norm = span === 0 ? 0.5 : (Number(pt.balanceMinor) - minV) / span;
        const y = pBottom - norm * pH;
        return { x, y, day: pt.day };
      });

      // Subtle area wash polygon under the line
      this.fill(PALETTE.areaWash);
      const polySegments: [number, number][] = [];
      for (let i = 1; i < coords.length; i += 1) {
        polySegments.push([coords[i]!.x - coords[i - 1]!.x, coords[i]!.y - coords[i - 1]!.y]);
      }
      polySegments.push([0, pBottom - coords[coords.length - 1]!.y]);
      polySegments.push([coords[0]!.x - coords[coords.length - 1]!.x, 0]);
      this.doc.lines(polySegments, coords[0]!.x, coords[0]!.y, [1, 1], 'F', true);

      // Crisp Navy trajectory line
      this.stroke(PALETTE.navy);
      this.doc.setLineWidth(1.6);
      for (let i = 1; i < coords.length; i += 1) {
        this.doc.line(coords[i - 1]!.x, coords[i - 1]!.y, coords[i]!.x, coords[i]!.y);
      }

      // Highlight dot on latest day
      const lastPt = coords[coords.length - 1]!;
      this.fill(PALETTE.purple);
      this.doc.circle(lastPt.x, lastPt.y, 2.8, 'F');
      this.fill(PALETTE.white);
      this.doc.circle(lastPt.x, lastPt.y, 1.1, 'F');

      // X-axis day ticks (Start, Mid, End)
      const firstDay = coords[0]!;
      const midDay = coords[Math.floor(coords.length / 2)]!;
      this.drawRtlCentered(`يوم ${String(firstDay.day)}`, firstDay.x + 8, pBottom + 12, 6.8, PALETTE.muted);
      if (coords.length >= 4) {
        this.drawRtlCentered(`يوم ${String(midDay.day)}`, midDay.x, pBottom + 12, 6.8, PALETTE.muted);
      }
      this.drawRtlCentered(`يوم ${String(lastPt.day)}`, lastPt.x - 8, pBottom + 12, 6.8, PALETTE.muted);
    } else if (points.length === 1) {
      const midY = pTop + pH / 2;
      this.stroke(PALETTE.navy);
      this.doc.setLineWidth(1.5);
      this.doc.line(pLeft, midY, pRight, midY);
      this.fill(PALETTE.purple);
      this.doc.circle(pRight - 4, midY, 2.8, 'F');
      this.drawRtlCentered(`يوم ${String(points[0]!.day)}`, pLeft + pW / 2, pBottom + 12, 6.8, PALETTE.muted);
    }

    this.y += cardH + 12;
  }

  /** E. Auto-Insights Card ("قراءة ذكية وتنبيهات") — 3–5 concise local insights with small colored dots. */
  private drawInsightsCard(section: ExecutiveCurrencySection): void {
    const lineH = 12;
    const textMaxW = this.usableW - 36;
    const wrapped = section.insights.map((ins) => ({
      ins,
      lines: this.wrapRtlLines(ins.text, textMaxW, 8.2, 'normal'),
    }));

    const contentH = wrapped.reduce((acc, item) => acc + Math.max(1, item.lines.length) * lineH + 5, 0);
    const cardH = Math.max(54, contentH + 30);

    // Ensure card + footer fit cleanly on page
    if (this.y + cardH > this.pageH - 74) {
      this.doc.addPage();
      this.y = this.margin;
    }

    this.fill(PALETTE.white);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.75);
    this.doc.roundedRect(this.margin, this.y, this.usableW, cardH, 8, 8, 'FD');

    // Card header bar
    this.fill(PALETTE.slateBg);
    this.doc.roundedRect(this.margin, this.y, this.usableW, 22, 8, 8, 'F');
    this.doc.rect(this.margin, this.y + 16, this.usableW, 6, 'F');
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.5);
    this.doc.line(this.margin, this.y + 22, this.rightEdge, this.y + 22);

    this.fill(PALETTE.purple);
    this.doc.circle(this.rightEdge - 12, this.y + 11, 2.5, 'F');
    this.drawRtl('قراءة ذكية وتنبيهات', this.rightEdge - 19, this.y + 14.5, 9, PALETTE.navy, 'bold');

    let iy = this.y + 35;
    for (const item of wrapped) {
      this.fill(toneDotRgb(item.ins.tone));
      this.doc.circle(this.rightEdge - 13, iy - 2.6, 2.7, 'F');
      for (const line of item.lines) {
        this.drawRtl(line, this.rightEdge - 22, iy, 8.2, PALETTE.ink, 'normal', this.margin + 10);
        iy += lineH;
      }
      iy += 5;
    }

    this.y += cardH + 10;
  }

  /** F. Footer: Small QR on the right + Offline/Encrypted verification line & page X of Y on the left. */
  private drawFooterOnAllPages(docData: ExecutiveReportDocument): void {
    const totalPages = this.doc.getNumberOfPages();
    for (let page = 1; page <= totalPages; page += 1) {
      this.doc.setPage(page);
      const sepY = this.pageH - 58;
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.6);
      this.doc.line(this.margin, sepY, this.rightEdge, sepY);

      if (docData.showQr) {
        const qrSize = 40;
        const qrX = this.rightEdge - qrSize;
        const qrY = sepY + 8;
        this.drawQr(docData.qrPayload, qrX, qrY, qrSize);
        this.drawRtl('التحقق من صحة التقرير', qrX - 8, qrY + 16, 7.8, PALETTE.navy, 'bold');
        this.drawRtl('عبر تطبيق قيّد', qrX - 8, qrY + 28, 7.4, PALETTE.muted, 'normal');
      }

      const footerLine = `تم التوليد محلياً عبر تطبيق قيّد (Qayyed) - بدون إنترنت - مشفّر وآمن • صفحة ${String(page)} من ${String(totalPages)}`;
      const rightLimit = docData.showQr ? this.rightEdge - 140 : this.rightEdge;
      this.drawRtl(footerLine, rightLimit, sepY + 30, 7.5, PALETTE.muted, 'normal', this.margin);
    }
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
      this.stroke(PALETTE.border);
      this.doc.rect(x, y, size, size, 'S');
    }
  }

  render(docData: ExecutiveReportDocument): Uint8Array {
    docData.sections.forEach((section, idx) => {
      if (idx > 0) this.doc.addPage();
      this.drawHeaderBanner(docData, section.currencyHeaderLabel);
      this.drawKpiCards(section);
      this.drawTrendSection(section);
      this.drawAnalyticsChartsRow(section);
      this.drawInsightsCard(section);
    });
    this.drawFooterOnAllPages(docData);
    return new Uint8Array(this.doc.output('arraybuffer') as ArrayBuffer);
  }
}

export async function generateExecutiveReportPdf(docData: ExecutiveReportDocument): Promise<Blob> {
  const assets = await loadPdfAssets();
  const writer = new ExecutivePdfWriter(assets);
  const bytes = writer.render(docData);
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}
