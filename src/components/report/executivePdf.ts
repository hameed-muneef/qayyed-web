/**
 * Offline Executive Analytics A4 Portrait RTL PDF Engine ("التقرير التحليلي الذكي — Executive PDF").
 *
 * Pure vector charts drawn directly onto A4 PDF coordinates via jsPDF (zero internet, zero external images):
 *  - Section A: Calm white executive header with thin Deep Navy (#1E3A5F) top strip.
 *  - Section B: 4 Executive KPI cards (#F8FAFC, #E2E8F0) with crisp Deep Navy figures + calm neutral delta text.
 *  - Section C: Monthly Trend Grouped Bar Chart (Income #1E3A5F vs Expense #94A3B8) + Navy-header 5-column summary table.
 *  - Section D: Side-by-side Offline Vector Charts: Top 5 Expense Horizontal Bars (monochrome Navy/Slate) + Daily Line Chart.
 *  - Section E: "قراءة ذكية وتنبيهات" white card with calm concise insights.
 *  - Section F: Scannable QR verification code (right) + Offline page numbering footer (left).
 */

import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { formatIn, minor } from '../../domain/money';
import type { ExecutiveCurrencySection, ExecutiveReportDocument } from './executiveReportData';
import { loadPdfAssets, tokenizeRtlPdfLine, type CachedAssets } from './unifiedPdf';
import type { IndicatorTone } from './unifiedReportData';
import { exportPageFooter } from './exportFooter';

type Rgb = readonly [number, number, number];

const PALETTE = {
  navy: [30, 58, 95] as Rgb,
  ink: [15, 23, 42] as Rgb,
  slate700: [51, 65, 85] as Rgb,
  slate500: [100, 116, 139] as Rgb,
  slate400: [148, 163, 184] as Rgb,
  muted: [100, 116, 139] as Rgb,
  border: [226, 232, 240] as Rgb,
  gridLine: [236, 241, 248] as Rgb,
  slateBg: [248, 250, 252] as Rgb,
  headBg: [241, 245, 249] as Rgb,
  areaWash: [241, 245, 249] as Rgb,
  white: [255, 255, 255] as Rgb,
  purple: [109, 40, 217] as Rgb,
  heroNavy: [27, 45, 71] as Rgb,
  heroBlue: [96, 165, 250] as Rgb,
  bottomSlate: [148, 163, 184] as Rgb,
  bottomBlue: [59, 130, 246] as Rgb,
  bottomEmerald: [16, 185, 129] as Rgb,
  // Color strictly reserved for monetary figures (positive vs negative)
  ok: [15, 118, 110] as Rgb,
  danger: [159, 18, 57] as Rgb,
} as const;

const BAR_SWATCHES: readonly Rgb[] = [
  [30, 58, 95],
  [51, 65, 85],
  [71, 85, 105],
  [100, 116, 139],
  [148, 163, 184],
];

function toneNumberRgb(tone: IndicatorTone): Rgb {
  switch (tone) {
    case 'ok':
      return PALETTE.ok;
    case 'danger':
      return PALETTE.danger;
    case 'warn':
    case 'orange':
      return PALETTE.slate700;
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
    return size * 0.25;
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
      if (minLeftX > 0 && cursor - w < minLeftX - 1.5) {
        this.setRunFont('latin', weight, size);
        this.doc.text('…', cursor, baselineY, { align: 'right' });
        return;
      }
      if (tok.kind === 'arabic' && weight === 'bold' && this.hasNotoArabic) {
        this.stroke(colour);
        this.doc.setLineWidth(size * 0.014);
        if (typeof this.doc.setLineJoin === 'function') {
          this.doc.setLineJoin('round');
        }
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
    this.doc.roundedRect(rightX - 3, this.y - 1, 3, 11, 1, 1, 'F');
    this.drawRtl(title, rightX - 9, this.y + 8, 9.8, PALETTE.navy, 'bold');
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.6);
    this.doc.line(this.margin, this.y + 13, rightX, this.y + 13);
    this.y += 19;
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

  /** A. Navy → Royal Purple gradient header with white logo tile and white left metadata card. */
  private drawHeaderBanner(docData: ExecutiveReportDocument, currencyLabel: string): void {
    const bannerH = 92;
    const steps = 64;
    const bandW = this.pageW / steps + 0.5;
    for (let i = 0; i < steps; i += 1) {
      const t = i / (steps - 1);
      const r = Math.round(26 + (109 - 26) * Math.pow(t, 1.35));
      const g = Math.round(46 + (40 - 46) * Math.pow(t, 1.1));
      const b = Math.round(76 + (217 - 76) * Math.pow(t, 1.2));
      this.fill([r, g, b]);
      this.doc.rect(i * (this.pageW / steps), 0, bandW, bannerH, 'F');
    }

    // Right side: White rounded logo tile + white brand text
    const box = 46;
    const lx = this.rightEdge - box;
    const ly = Math.round((bannerH - box) / 2);
    this.fill(PALETTE.white);
    this.doc.roundedRect(lx, ly, box, box, 10, 10, 'F');
    if (this.logo !== null) {
      try {
        this.doc.addImage(this.logo, 'PNG', lx + 4, ly + 4, box - 8, box - 8);
      } catch {
        // Ignore image decoding failure in headless/test contexts
      }
    }
    const brandRight = lx - 12;
    const minBrandLeft = this.margin + 228;

    this.drawRtl('قيّد • Qayyed', brandRight, 36, 16, PALETTE.white, 'bold', minBrandLeft);
    this.drawRtl(docData.title, brandRight, 54, 10.2, [226, 232, 248], 'bold', minBrandLeft);
    const entityLine = [docData.entityName, docData.phone?.trim() ?? '', docData.activity?.trim() ?? '']
      .filter((s) => s !== '')
      .join(' · ');
    this.drawRtl(entityLine, brandRight, 69, 8.2, [203, 213, 235], 'normal', minBrandLeft);

    // Left side: White rounded metadata pill card
    const metaRows: readonly { readonly label: string; readonly value: string }[] = [
      { label: 'رقم التقرير:', value: docData.reportNumber },
      { label: 'تاريخ الإصدار:', value: docData.issueDateArabic },
      { label: 'الفترة:', value: docData.comparisonLabel },
      { label: 'العملة:', value: currencyLabel },
    ];
    const cardW = 218;
    const cardH = metaRows.length * 14 + 16;
    const cardTop = Math.round((bannerH - cardH) / 2);
    this.fill(PALETTE.white);
    this.doc.roundedRect(this.margin, cardTop, cardW, cardH, 9, 9, 'F');

    let my = cardTop + 15;
    const innerRight = this.margin + cardW - 10;
    const innerLeft = this.margin + 10;
    for (let i = 0; i < metaRows.length; i += 1) {
      const row = metaRows[i]!;
      const size = i === 0 ? 8.4 : 7.9;
      const weight = i === 0 ? 'bold' : 'normal';
      const lblSize = Math.max(7.2, size - 0.3);
      const lblText = `${row.label} `;
      const lblW = this.measureRtl(lblText, lblSize, 'normal');
      const sp = this.spaceWidth(size);
      this.drawRtl(lblText, innerRight, my, lblSize, PALETTE.muted, 'normal', innerLeft);
      this.drawRtl(row.value, innerRight - lblW - sp, my, size, PALETTE.navy, weight, innerLeft);
      my += 14;
    }

    this.y = bannerH + 16;
  }

  /** B. 4 Executive KPI Cards — 3 white with colored bottom accents + 4th Dark Navy hero card. */
  private drawKpiCards(section: ExecutiveCurrencySection): void {
    this.drawSectionHeading('الملخص التنفيذي والمقارنة');
    const gap = 8;
    const count = section.kpis.length;
    const cardW = (this.usableW - gap * (count - 1)) / count;
    const cardH = 66;
    const bottomAccents: readonly Rgb[] = [PALETTE.bottomSlate, PALETTE.bottomBlue, PALETTE.bottomEmerald];

    section.kpis.forEach((kpi, idx) => {
      const isHero = idx === count - 1;
      const x = this.rightEdge - cardW - idx * (cardW + gap);
      const cx = x + cardW / 2;

      if (isHero) {
        this.fill(PALETTE.heroNavy);
        this.stroke(PALETTE.heroBlue);
        this.doc.setLineWidth(1.1);
        this.doc.roundedRect(x, this.y, cardW, cardH, 8, 8, 'FD');

        this.drawRtlCentered(kpi.label, cx, this.y + 16, 7.8, [226, 232, 240], 'normal', cardW - 10);
        this.drawRtlCentered(kpi.amountText, cx, this.y + 34, 11.5, PALETTE.white, 'bold', cardW - 10);
        this.drawRtlCentered(kpi.currencyName, cx, this.y + 45, 7, [203, 213, 235], 'normal', cardW - 10);

        const bText = kpi.badge.text;
        const bTextW = this.measureRtl(bText, 6.8, 'bold');
        const pillW = Math.min(cardW - 16, bTextW + 16);
        this.fill([226, 232, 240]);
        this.doc.roundedRect(cx - pillW / 2, this.y + 50, pillW, 11.5, 5.5, 5.5, 'F');
        this.drawRtlCentered(bText, cx, this.y + 58.2, 6.8, PALETTE.heroNavy, 'bold', pillW - 6);
      } else {
        this.fill(PALETTE.white);
        this.stroke(PALETTE.border);
        this.doc.setLineWidth(0.75);
        this.doc.roundedRect(x, this.y, cardW, cardH, 8, 8, 'FD');
        const barCol = bottomAccents[idx % bottomAccents.length]!;
        this.fill(barCol);
        this.doc.roundedRect(x + 2, this.y + cardH - 3, cardW - 4, 3, 1.5, 1.5, 'F');

        this.drawRtlCentered(kpi.label, cx, this.y + 16, 7.8, PALETTE.muted, 'normal', cardW - 10);
        this.drawRtlCentered(kpi.amountText, cx, this.y + 34, 11, PALETTE.navy, 'bold', cardW - 10);
        this.drawRtlCentered(kpi.currencyName, cx, this.y + 45, 7, PALETTE.muted, 'normal', cardW - 10);

        const bText = kpi.badge.text;
        const bTextW = this.measureRtl(bText, 7, 'bold');
        const hasArrow = kpi.badge.arrow !== 'flat';
        const innerW = bTextW + (hasArrow ? 10 : 0);
        const startRight = cx + Math.min(cardW - 14, innerW) / 2;
        const py = this.y + 56;
        const noteColor = PALETTE.slate700;

        let textRight = startRight;
        if (hasArrow) {
          this.drawDeltaTriangle(
            textRight - 2.5,
            py - 2.4,
            kpi.badge.arrow === 'up' ? 'up' : 'down',
            noteColor,
          );
          textRight -= 8;
        }
        this.drawRtl(bText, textRight, py, 7, noteColor, 'bold', x + 6);
      }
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

      this.fill(PALETTE.navy);
      this.doc.circle(this.pageW / 2, this.y + 16, 2.5, 'F');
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

    this.fill(PALETTE.slate400);
    this.doc.roundedRect(this.margin + 58, legY - 5.5, 7, 7, 1.5, 1.5, 'F');
    this.drawRtl('المصروف', this.margin + 104, legY + 0.5, 7.5, PALETTE.slate700, 'bold');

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
      // Expense bar (Slate)
      if (expH > 0) {
        this.fill(PALETTE.slate400);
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

    const headH = 22;
    this.fill(PALETTE.navy);
    this.doc.rect(this.margin, this.y, this.usableW, headH, 'F');
    const headers = ['الشهر', 'الدخل', 'المصروف', 'الصافي', 'نسبة التغير'];
    boxes.forEach((box, idx) => {
      this.drawRtlCentered(
        headers[idx]!,
        box.center,
        this.y + 14.5,
        7.8,
        PALETTE.white,
        'bold',
        box.width - 6,
      );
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
        row.incomeMinor > 0 ? PALETTE.ok : PALETTE.muted,
        'normal',
        boxes[1]!.width - 6,
      );
      this.drawRtlCentered(
        row.expenseText,
        boxes[2]!.center,
        base,
        7.6,
        row.expenseMinor > 0 ? PALETTE.danger : PALETTE.muted,
        'normal',
        boxes[2]!.width - 6,
      );
      this.drawRtlCentered(
        row.netText,
        boxes[3]!.center,
        base,
        7.6,
        row.netMinor > 0 ? PALETTE.ok : row.netMinor < 0 ? PALETTE.danger : PALETTE.navy,
        'bold',
        boxes[3]!.width - 6,
      );

      // Change column: colored numeric percentage only (no decorative dot)
      const changeClean = row.changeText.replace(/[▲▼]\s*/g, '');
      const chBox = boxes[4]!;
      if (row.changeText === '—') {
        this.drawRtlCentered('—', chBox.center, base, 7.6, PALETTE.muted);
      } else {
        this.drawRtlCentered(
          changeClean,
          chBox.center,
          base,
          7.5,
          toneNumberRgb(row.changeTone),
          'bold',
          chBox.width - 6,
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

    this.fill(PALETTE.navy);
    this.doc.roundedRect(rightCardX + cardW - 13, this.y + 10, 2.5, 9, 1, 1, 'F');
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
    this.doc.roundedRect(leftCardX + cardW - 13, this.y + 10, 2.5, 9, 1, 1, 'F');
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
      this.fill(PALETTE.navy);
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
      this.fill(PALETTE.navy);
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

    this.fill(PALETTE.navy);
    this.doc.roundedRect(this.rightEdge - 13, this.y + 6.5, 2.5, 9, 1, 1, 'F');
    this.drawRtl('قراءة ذكية وتنبيهات', this.rightEdge - 19, this.y + 14.5, 9, PALETTE.navy, 'bold');

    let iy = this.y + 35;
    for (const item of wrapped) {
      this.fill(PALETTE.slate400);
      this.doc.circle(this.rightEdge - 13, iy - 2.6, 2, 'F');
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
      this.stroke(PALETTE.navy);
      this.doc.setLineWidth(0.85);
      this.doc.line(this.margin, sepY, this.rightEdge, sepY);

      if (docData.showQr) {
        const qrSize = 40;
        const qrX = this.rightEdge - qrSize;
        const qrY = sepY + 8;
        this.drawQr(docData.qrPayload, qrX, qrY, qrSize);
        this.drawRtl('التحقق من صحة التقرير', qrX - 8, qrY + 16, 7.8, PALETTE.navy, 'bold');
        this.drawRtl('عبر تطبيق قيّد', qrX - 8, qrY + 28, 7.4, PALETTE.muted, 'normal');
      }

      const footerLine = exportPageFooter(page, totalPages);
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
