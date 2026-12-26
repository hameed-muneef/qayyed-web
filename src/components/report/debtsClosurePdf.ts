/**
 * Offline Vector A4 Portrait RTL PDF Generators for:
 *  1. Debts & Aging Intelligence Report ("تقرير الديون وأعمار الديون التحليلي — Debts Intelligence PDF")
 *  2. Cashbox Closure Intelligence Report ("تقرير الجرد والإغلاق التحليلي — Cashbox Closure PDF" — Business Only)
 *
 * Uses pure jsPDF vector primitives + embedded NotoArabic/Tajawal fonts (zero internet, zero cloud rendering).
 */

import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { formatIn, minor } from '../../domain/money';
import type { ClosureIntelligenceDocument, ClosureIntelligenceSection } from './closureIntelligenceData';
import type { DebtsIntelligenceDocument, DebtsIntelligenceSection } from './debtsIntelligenceData';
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
  gridLine: [238, 242, 246] as Rgb,
  slateBg: [248, 250, 252] as Rgb,
  headBg: [244, 246, 250] as Rgb,
  white: [255, 255, 255] as Rgb,
  // Calm restrained semantic palette (harmonized with Qayyed Navy & Purple)
  ok: [15, 118, 110] as Rgb,
  okDark: [15, 118, 110] as Rgb,
  okSoft: [240, 253, 250] as Rgb,
  warn: [139, 92, 246] as Rgb,
  warnDark: [91, 33, 182] as Rgb,
  warnSoft: [245, 243, 255] as Rgb,
  orange: [109, 40, 217] as Rgb,
  orangeDark: [76, 29, 149] as Rgb,
  orangeSoft: [237, 233, 254] as Rgb,
  danger: [159, 18, 57] as Rgb,
  dangerDark: [159, 18, 57] as Rgb,
  dangerSoft: [255, 241, 242] as Rgb,
} as const;

const AGING_BAND_RGB: Readonly<Record<'d0' | 'd30' | 'd60' | 'd90', Rgb>> = {
  d0: [196, 181, 253], // #C4B5FD
  d30: [139, 92, 246], // #8B5CF6
  d60: [109, 40, 217], // #6D28D9
  d90: [30, 58, 95], // #1E3A5F
};

function toneDotRgb(tone: IndicatorTone): Rgb {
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
      return PALETTE.warnDark;
    case 'orange':
      return PALETTE.orangeDark;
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

function hexToRgb(hex: string): Rgb {
  const clean = hex.replace('#', '');
  const n = Number.parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

class IntelligencePdfBase {
  protected readonly doc: jsPDF;
  protected readonly hasNotoArabic: boolean;
  protected readonly hasTajawal: boolean;
  protected readonly hasBold: boolean;
  protected readonly logo: string | null;
  protected readonly margin = 26;
  protected readonly pageW: number;
  protected readonly pageH: number;
  protected readonly usableW: number;
  protected readonly rightEdge: number;
  protected y = 0;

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

  protected setRunFont(kind: 'arabic' | 'latin', weight: 'normal' | 'bold', size: number): void {
    if (kind === 'arabic' && this.hasNotoArabic) {
      this.doc.setFont('NotoArabic', 'normal');
    } else if (this.hasTajawal) {
      this.doc.setFont('Tajawal', weight === 'bold' && this.hasBold ? 'bold' : 'normal');
    } else {
      this.doc.setFont('helvetica', weight);
    }
    this.doc.setFontSize(size);
  }

  protected fill(c: Rgb): void {
    this.doc.setFillColor(c[0], c[1], c[2]);
  }

  protected stroke(c: Rgb): void {
    this.doc.setDrawColor(c[0], c[1], c[2]);
  }

  protected ink(c: Rgb): void {
    this.doc.setTextColor(c[0], c[1], c[2]);
  }

  protected spaceWidth(size: number): number {
    return size * 0.26;
  }

  protected measureRtl(text: string, size: number, weight: 'normal' | 'bold' = 'normal'): number {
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

  protected drawRtl(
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

  protected drawRtlCentered(
    text: string,
    centerX: number,
    baselineY: number,
    size: number,
    colour: Rgb = PALETTE.ink,
    weight: 'normal' | 'bold' = 'normal',
  ): void {
    const width = this.measureRtl(text, size, weight);
    this.drawRtl(text, centerX + width / 2, baselineY, size, colour, weight);
  }

  protected drawRtlWrapped(
    text: string,
    rightX: number,
    startY: number,
    maxWidth: number,
    size: number,
    lineHeight: number,
    colour: Rgb = PALETTE.ink,
    weight: 'normal' | 'bold' = 'normal',
  ): number {
    const words = text.split(/\s+/).filter((w) => w.length > 0);
    if (words.length === 0) return 0;
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const candidate = current === '' ? word : `${current} ${word}`;
      if (this.measureRtl(candidate, size, weight) <= maxWidth || current === '') {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current !== '') lines.push(current);

    let cy = startY;
    for (const line of lines) {
      this.drawRtl(line, rightX, cy, size, colour, weight);
      cy += lineHeight;
    }
    return lines.length * lineHeight;
  }

  protected drawDot(cx: number, cy: number, r: number, c: Rgb): void {
    this.fill(c);
    this.doc.circle(cx, cy, r, 'F');
  }

  protected drawTriangleArrow(cx: number, cy: number, dir: 'up' | 'down', c: Rgb): void {
    this.fill(c);
    if (dir === 'up') {
      this.doc.triangle(cx, cy - 3.2, cx - 3, cy + 2.2, cx + 3, cy + 2.2, 'F');
    } else {
      this.doc.triangle(cx, cy + 3.2, cx - 3, cy - 2.2, cx + 3, cy - 2.2, 'F');
    }
  }

  protected drawSectionHeading(title: string, barColor: Rgb = PALETTE.purple): void {
    this.y += 4;
    this.fill(barColor);
    this.doc.roundedRect(this.rightEdge - 3, this.y - 9, 3, 12, 1.2, 1.2, 'F');
    this.drawRtl(title, this.rightEdge - 10, this.y, 10.2, PALETTE.navy, 'bold');
    this.stroke(PALETTE.gridLine);
    this.doc.setLineWidth(0.65);
    this.doc.line(this.margin, this.y + 5.5, this.rightEdge, this.y + 5.5);
    this.y += 12;
  }

  protected drawHeaderBanner(reportTitle: string, entityName: string, metaLines: readonly string[]): void {
    const bannerH = 82;
    const steps = 40;
    const sliceW = this.pageW / steps;
    for (let i = 0; i < steps; i += 1) {
      const t = i / (steps - 1);
      const r = Math.round(PALETTE.purple[0] + (PALETTE.navy[0] - PALETTE.purple[0]) * t);
      const g = Math.round(PALETTE.purple[1] + (PALETTE.navy[1] - PALETTE.purple[1]) * t);
      const b = Math.round(PALETTE.purple[2] + (PALETTE.navy[2] - PALETTE.purple[2]) * t);
      this.doc.setFillColor(r, g, b);
      this.doc.rect(i * sliceW, 0, sliceW + 0.8, bannerH, 'F');
    }
    this.fill([139, 92, 246]);
    this.doc.rect(0, bannerH, this.pageW, 2.5, 'F');

    const logoBox = 42;
    const logoX = this.rightEdge - logoBox;
    const logoY = 19;
    if (this.logo !== null) {
      try {
        this.doc.addImage(this.logo, 'PNG', logoX, logoY, logoBox, logoBox);
      } catch {
        this.fill([72, 65, 138]);
        this.doc.roundedRect(logoX, logoY, logoBox, logoBox, 9, 9, 'F');
      }
    } else {
      this.fill([72, 65, 138]);
      this.doc.roundedRect(logoX, logoY, logoBox, logoBox, 9, 9, 'F');
    }

    const brandRight = logoX - 11;
    this.drawRtl('قيّد • Qayyed', brandRight, 31, 16, PALETTE.white, 'bold');
    this.drawRtl(reportTitle, brandRight, 48, 10.5, PALETTE.white, 'bold');
    this.drawRtl(entityName, brandRight, 64, 8.8, [224, 231, 255], 'normal', this.margin + 215);

    const metaRight = this.margin + 205;
    metaLines.forEach((line, idx) => {
      this.drawRtl(
        line,
        metaRight,
        24 + idx * 14,
        idx === 0 ? 8.8 : 8.2,
        idx === 0 ? PALETTE.white : [224, 231, 255],
        idx === 0 ? 'bold' : 'normal',
      );
    });

    this.y = bannerH + 16;
  }

  protected drawInsightsCard(
    title: string,
    insights: readonly { readonly tone: IndicatorTone; readonly text: string }[],
  ): void {
    if (insights.length === 0) return;
    this.drawSectionHeading(title, PALETTE.purple);

    const padX = 12;
    const textMaxW = this.usableW - padX * 2 - 14;
    const lineH = 12.2;

    let totalH = 14;
    const heights: number[] = [];
    for (const item of insights) {
      const words = item.text.split(/\s+/).filter((w) => w.length > 0);
      let cur = '';
      let lineCount = 0;
      for (const w of words) {
        const cand = cur === '' ? w : `${cur} ${w}`;
        if (this.measureRtl(cand, 8.4, 'normal') <= textMaxW || cur === '') {
          cur = cand;
        } else {
          lineCount += 1;
          cur = w;
        }
      }
      if (cur !== '') lineCount += 1;
      const h = Math.max(1, lineCount) * lineH + 4;
      heights.push(h);
      totalH += h;
    }

    const cardTop = this.y;
    this.fill(PALETTE.white);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.7);
    this.doc.roundedRect(this.margin, cardTop, this.usableW, totalH, 8, 8, 'FD');

    let curY = cardTop + 15;
    insights.forEach((item, idx) => {
      this.drawDot(this.rightEdge - padX - 2, curY - 3, 2.8, toneDotRgb(item.tone));
      this.drawRtlWrapped(
        item.text,
        this.rightEdge - padX - 11,
        curY,
        textMaxW,
        8.4,
        lineH,
        PALETTE.slate700,
        'normal',
      );
      curY += heights[idx]!;
    });

    this.y = cardTop + totalH + 10;
  }

  protected async drawFooter(options: {
    readonly showQr: boolean;
    readonly qrPayload: string;
    readonly showSignature: boolean;
    readonly showStamp: boolean;
    readonly ownerName: string;
    readonly pageIndex: number;
    readonly totalPages: number;
  }): Promise<void> {
    const footerTop = this.pageH - 70;
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.6);
    this.doc.line(this.margin, footerTop, this.rightEdge, footerTop);

    const qrSize = 36;
    if (options.showQr) {
      try {
        const qrUrl = await QRCode.toDataURL(options.qrPayload, {
          width: 144,
          margin: 1,
          color: { dark: '#0F172A', light: '#FFFFFF' },
        });
        const qrX = this.rightEdge - qrSize;
        const qrY = footerTop + 6;
        this.doc.addImage(qrUrl, 'PNG', qrX, qrY, qrSize, qrSize);
        this.drawRtl('التحقق من صحة التقرير', qrX - 8, qrY + 14, 7.6, PALETTE.navy, 'bold');
        this.drawRtl('عبر تطبيق قيّد', qrX - 8, qrY + 25, 7, PALETTE.muted, 'normal');
      } catch {
        // Offline QR fallback
      }
    }

    // Optional Business Approval Block (Stamp + Signature) for Cashbox Closure PDF
    if (options.showStamp) {
      const stampW = 76;
      const stampH = 34;
      const stampX = this.margin + 132;
      const stampY = footerTop + 7;
      this.fill(PALETTE.slateBg);
      this.stroke([148, 163, 184]);
      this.doc.setLineWidth(0.75);
      this.doc.setLineDashPattern([2.5, 2.5], 0);
      this.doc.roundedRect(stampX, stampY, stampW, stampH, 6, 6, 'FD');
      this.doc.setLineDashPattern([], 0);
      this.drawRtlCentered('ختم المنشأة', stampX + stampW / 2, stampY + 20, 7.6, PALETTE.muted, 'normal');
    }

    if (options.showSignature) {
      const sigLeft = this.margin;
      const sigRight = this.margin + 116;
      this.drawRtl('توقيع المسؤول / المالك:', sigRight, footerTop + 16, 7.6, PALETTE.slate700, 'bold');
      if (options.ownerName !== '') {
        this.drawRtl(options.ownerName, sigRight, footerTop + 28, 7.4, PALETTE.navy, 'normal', sigLeft);
      }
      this.stroke([148, 163, 184]);
      this.doc.setLineWidth(0.6);
      this.doc.setLineDashPattern([2, 2], 0);
      this.doc.line(sigLeft, footerTop + 39, sigRight, footerTop + 39);
      this.doc.setLineDashPattern([], 0);
    }

    const pageLine = `تم التوليد محلياً عبر تطبيق قيّد (Qayyed) - بدون إنترنت - مشفّر وآمن • صفحة ${String(options.pageIndex)} من ${String(options.totalPages)}`;
    this.drawRtlCentered(pageLine, this.pageW / 2, this.pageH - 14, 7.2, PALETTE.muted, 'normal');
  }

  public toBlob(): Blob {
    return this.doc.output('blob');
  }
}

/* ============================================================================================
 * 1. DEBTS & AGING INTELLIGENCE PDF WRITER
 * ============================================================================================ */

class DebtsIntelligencePdfWriter extends IntelligencePdfBase {
  public async renderDocument(report: DebtsIntelligenceDocument): Promise<void> {
    const totalPages = report.sections.length;
    for (let i = 0; i < report.sections.length; i += 1) {
      if (i > 0) this.doc.addPage();
      const section = report.sections[i]!;
      this.drawHeaderBanner(report.title, report.entityName, [
        `رقم التقرير: ${report.reportNumber}`,
        `تاريخ الإصدار: ${report.issueDateArabic}`,
        `فترة المقارنة: ${report.comparisonLabel}`,
        `العملة: ${section.currencyHeaderLabel}`,
      ]);
      this.drawKpiCards(section);
      this.drawMonthlyFlowChart(section);
      this.drawAgingSection(section);
      this.drawFollowUpTable(section);
      this.drawInsightsCard('قراءة ذكية وتنبيهات', section.insights);
      await this.drawFooter({
        showQr: report.showQr,
        qrPayload: report.qrPayload,
        showSignature: false,
        showStamp: false,
        ownerName: report.ownerName,
        pageIndex: i + 1,
        totalPages,
      });
    }
  }

  private drawKpiCards(section: DebtsIntelligenceSection): void {
    this.drawSectionHeading('الملخص التنفيذي للديون', PALETTE.purple);
    const gap = 8;
    const cardW = (this.usableW - gap * 3) / 4;
    const cardH = 58;
    const topY = this.y;

    section.kpis.forEach((kpi, idx) => {
      const cardX = this.rightEdge - cardW - idx * (cardW + gap);
      this.fill(PALETTE.slateBg);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.75);
      this.doc.roundedRect(cardX, topY, cardW, cardH, 7, 7, 'FD');

      const cx = cardX + cardW / 2;
      this.drawRtlCentered(kpi.label, cx, topY + 14, 7.6, PALETTE.muted, 'normal');

      const mainLine = kpi.id === 'collectionRate' ? kpi.valueText : `${kpi.valueText} ${kpi.subText}`;
      const mainSize = this.measureRtl(mainLine, 10.5, 'bold') > cardW - 10 ? 9 : 10.5;
      this.drawRtlCentered(mainLine, cx, topY + 31, mainSize, PALETTE.navy, 'bold');

      // Delta / Status pill
      const badge = kpi.badge;
      const badgeW = Math.min(
        cardW - 12,
        this.measureRtl(badge.text, 7.2, 'bold') + (badge.arrow === 'flat' ? 16 : 24),
      );
      const badgeH = 13.5;
      const badgeX = cx - badgeW / 2;
      const badgeY = topY + 39;

      this.fill(toneSoftRgb(badge.tone));
      this.doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 6.5, 6.5, 'F');
      this.drawDot(badgeX + badgeW - 6.5, badgeY + badgeH / 2, 2.2, toneDotRgb(badge.tone));
      let textRight = badgeX + badgeW - 12;
      if (badge.arrow !== 'flat') {
        this.drawTriangleArrow(textRight - 2.5, badgeY + badgeH / 2, badge.arrow, toneTextRgb(badge.tone));
        textRight -= 8;
      }
      this.drawRtl(badge.text, textRight, badgeY + 9.4, 7.2, toneTextRgb(badge.tone), 'bold');
    });

    this.y = topY + cardH + 12;
  }

  private drawMonthlyFlowChart(section: DebtsIntelligenceSection): void {
    this.drawSectionHeading('مقارنة السيولة: الديون الجديدة مقابل التحصيل الفعلي', PALETTE.purple);

    if (!section.hasHistoricalComparison) {
      const boxH = 44;
      this.fill(PALETTE.slateBg);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.75);
      this.doc.roundedRect(this.margin, this.y, this.usableW, boxH, 8, 8, 'FD');
      this.drawRtlCentered(
        section.emptyTrendMessage,
        this.pageW / 2,
        this.y + 25,
        9,
        PALETTE.slate700,
        'bold',
      );
      this.y += boxH + 12;
      return;
    }

    const boxH = 112;
    const boxTop = this.y;
    this.fill(PALETTE.white);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.7);
    this.doc.roundedRect(this.margin, boxTop, this.usableW, boxH, 8, 8, 'FD');

    // Legend (left side)
    this.fill(PALETTE.navy);
    this.doc.roundedRect(this.margin + 12, boxTop + 9, 7, 7, 1.5, 1.5, 'F');
    this.drawRtl('ديون جديدة', this.margin + 60, boxTop + 15.5, 7.6, PALETTE.navy, 'bold');
    this.fill(PALETTE.purple);
    this.doc.roundedRect(this.margin + 72, boxTop + 9, 7, 7, 1.5, 1.5, 'F');
    this.drawRtl('تحصيل فعلي', this.margin + 124, boxTop + 15.5, 7.6, PALETTE.purple, 'bold');

    this.drawRtl(
      'مقارنة شهرية بالعملة المختارة',
      this.rightEdge - 10,
      boxTop + 15.5,
      8,
      PALETTE.slate700,
      'bold',
    );

    const chartLeft = this.margin + 46;
    const chartRight = this.rightEdge - 14;
    const chartW = chartRight - chartLeft;
    const chartTop = boxTop + 26;
    const chartBottom = boxTop + boxH - 22;
    const chartH = chartBottom - chartTop;

    const maxVal = Math.max(
      1,
      ...section.monthlyFlow.map((m) => Math.max(Number(m.newDebtsMinor), Number(m.collectionsMinor))),
    );

    // Gridlines
    this.stroke(PALETTE.gridLine);
    this.doc.setLineWidth(0.5);
    for (let i = 0; i <= 2; i += 1) {
      const gy = chartBottom - (chartH * i) / 2;
      this.doc.line(chartLeft, gy, chartRight, gy);
      const tickVal = Math.round((maxVal * i) / 2);
      const label = i === 0 ? '0' : formatIn(section.currency, minor(tickVal));
      this.drawRtl(label, chartLeft - 6, gy + 2.5, 6.8, PALETTE.muted, 'normal');
    }

    const n = section.monthlyFlow.length;
    const slotW = chartW / n;
    const barW = Math.min(18, Math.max(9, slotW * 0.25));
    const barGap = 3.5;

    section.monthlyFlow.forEach((m, idx) => {
      const centerX = chartLeft + slotW * idx + slotW / 2;
      const debtH = (Number(m.newDebtsMinor) / maxVal) * chartH;
      const collH = (Number(m.collectionsMinor) / maxVal) * chartH;

      this.fill(PALETTE.navy);
      if (debtH > 0.5) {
        this.doc.roundedRect(centerX - barW - barGap / 2, chartBottom - debtH, barW, debtH, 2.5, 2.5, 'F');
      }
      this.fill(PALETTE.purple);
      if (collH > 0.5) {
        this.doc.roundedRect(centerX + barGap / 2, chartBottom - collH, barW, collH, 2.5, 2.5, 'F');
      }

      this.drawRtlCentered(m.shortLabel, centerX, chartBottom + 13, 7.6, PALETTE.slate700, 'bold');
    });

    this.y = boxTop + boxH + 12;
  }

  private drawAgingSection(section: DebtsIntelligenceSection): void {
    this.drawSectionHeading('توزيع أعمار الديون', PALETTE.purple);

    const cardTop = this.y;
    const cardH = 122;
    this.fill(PALETTE.white);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.7);
    this.doc.roundedRect(this.margin, cardTop, this.usableW, cardH, 8, 8, 'FD');

    // Segmented Horizontal Bar
    const barX = this.margin + 12;
    const barW = this.usableW - 24;
    const barY = cardTop + 12;
    const barH = 10;
    this.fill(PALETTE.headBg);
    this.doc.roundedRect(barX, barY, barW, barH, 4, 4, 'F');

    let curRight = barX + barW;
    for (const band of section.agingBands) {
      if (band.percent <= 0) continue;
      const segW = Math.max(4, (barW * band.percent) / 100);
      const drawW = Math.min(segW, curRight - barX);
      if (drawW <= 0) continue;
      this.fill(AGING_BAND_RGB[band.id]);
      this.doc.rect(curRight - drawW, barY, drawW, barH, 'F');
      curRight -= drawW;
    }

    // 4-Row Compact Aging Table
    const tblTop = barY + barH + 8;
    const rowH = 16.5;
    const colSplits = [
      this.margin + 12,
      this.margin + 130,
      this.margin + 250,
      this.margin + 360,
      this.rightEdge - 12,
    ];

    // Mini header
    this.fill(PALETTE.headBg);
    this.doc.rect(this.margin + 12, tblTop, barW, 15, 'F');
    this.drawRtlCentered(
      'النسبة',
      (colSplits[0]! + colSplits[1]!) / 2,
      tblTop + 10.5,
      7.4,
      PALETTE.navy,
      'bold',
    );
    this.drawRtlCentered(
      'المبلغ',
      (colSplits[1]! + colSplits[2]!) / 2,
      tblTop + 10.5,
      7.4,
      PALETTE.navy,
      'bold',
    );
    this.drawRtlCentered(
      'عدد الذمم',
      (colSplits[2]! + colSplits[3]!) / 2,
      tblTop + 10.5,
      7.4,
      PALETTE.navy,
      'bold',
    );
    this.drawRtl('الشريحة والحالة', colSplits[4]! - 6, tblTop + 10.5, 7.4, PALETTE.navy, 'bold');

    section.agingBands.forEach((band, idx) => {
      const ry = tblTop + 15 + idx * rowH;
      if (idx > 0) {
        this.stroke(PALETTE.gridLine);
        this.doc.setLineWidth(0.45);
        this.doc.line(this.margin + 12, ry, this.rightEdge - 12, ry);
      }
      const midY = ry + 11.5;
      this.drawRtlCentered(
        band.percentText,
        (colSplits[0]! + colSplits[1]!) / 2,
        midY,
        7.8,
        PALETTE.slate700,
        'bold',
      );
      this.drawRtlCentered(
        `${band.amountText} ${section.currencyName}`,
        (colSplits[1]! + colSplits[2]!) / 2,
        midY,
        7.8,
        PALETTE.navy,
        'bold',
      );
      this.drawRtlCentered(
        String(band.count),
        (colSplits[2]! + colSplits[3]!) / 2,
        midY,
        7.8,
        PALETTE.slate700,
        'normal',
      );

      this.fill(AGING_BAND_RGB[band.id]);
      this.doc.roundedRect(colSplits[4]! - 11, midY - 6, 6, 6, 1.2, 1.2, 'F');
      this.drawRtl(band.fullLabel, colSplits[4]! - 16, midY, 7.8, PALETTE.ink, 'bold');
    });

    this.y = cardTop + cardH + 12;
  }

  private drawFollowUpTable(section: DebtsIntelligenceSection): void {
    this.drawSectionHeading('قائمة المتابعة الفورية (أعلى العملاء تأخراً أو قرباً من السقف)', PALETTE.purple);

    if (section.followUpList.length === 0) {
      const h = 34;
      this.fill(PALETTE.slateBg);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.7);
      this.doc.roundedRect(this.margin, this.y, this.usableW, h, 8, 8, 'FD');
      this.drawRtlCentered(
        'لا توجد ذمم مفتوحة تتطلب متابعة حالياً.',
        this.pageW / 2,
        this.y + 20,
        8.6,
        PALETTE.muted,
        'normal',
      );
      this.y += h + 12;
      return;
    }

    const rows = section.followUpList.slice(0, 6);
    const headerH = 19;
    const rowH = 18;
    const totalH = headerH + rows.length * rowH;
    const topY = this.y;

    // 5 columns RTL (left -> right): Status | Oldest Invoice | Limit % | Remaining | Name
    const colW = [
      this.usableW * 0.19,
      this.usableW * 0.17,
      this.usableW * 0.14,
      this.usableW * 0.22,
      this.usableW * 0.28,
    ];
    const colX: number[] = [this.margin];
    for (let i = 0; i < colW.length; i += 1) colX.push(colX[i]! + colW[i]!);

    this.fill(PALETTE.headBg);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.6);
    this.doc.rect(this.margin, topY, this.usableW, headerH, 'FD');

    const headers = ['الحالة', 'أقدم فاتورة', 'نسبة السقف', 'المبلغ المتبقي', 'الاسم'];
    headers.forEach((h, i) => {
      if (i === 4) {
        this.drawRtl(h, colX[5]! - 8, topY + 13, 7.6, PALETTE.navy, 'bold');
      } else {
        this.drawRtlCentered(h, colX[i]! + colW[i]! / 2, topY + 13, 7.6, PALETTE.navy, 'bold');
      }
    });

    rows.forEach((row, idx) => {
      const ry = topY + headerH + idx * rowH;
      this.fill(idx % 2 === 1 ? PALETTE.slateBg : PALETTE.white);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.45);
      this.doc.rect(this.margin, ry, this.usableW, rowH, 'FD');

      const midY = ry + 12;
      // Col 0: Status with colored dot
      const stW = this.measureRtl(row.statusLabel, 7.4, 'bold');
      const stCenter = colX[0]! + colW[0]! / 2;
      this.drawDot(stCenter + stW / 2 + 4, midY - 2.6, 2.3, toneDotRgb(row.statusTone));
      this.drawRtl(row.statusLabel, stCenter + stW / 2 - 1, midY, 7.4, toneTextRgb(row.statusTone), 'bold');

      // Col 1: Oldest invoice date
      this.drawRtlCentered(row.oldestDateIso, colX[1]! + colW[1]! / 2, midY, 7.4, PALETTE.slate700, 'normal');

      // Col 2: Limit %
      this.drawRtlCentered(row.limitPercentText, colX[2]! + colW[2]! / 2, midY, 7.6, PALETTE.navy, 'bold');

      // Col 3: Remaining amount (Deep Navy uncolored)
      this.drawRtlCentered(row.remainingText, colX[3]! + colW[3]! / 2, midY, 7.8, PALETTE.navy, 'bold');

      // Col 4: Customer Name
      this.drawRtl(row.partyName, colX[5]! - 8, midY, 7.8, PALETTE.ink, 'bold', colX[4]! + 6);
    });

    this.y = topY + totalH + 12;
  }
}

/* ============================================================================================
 * 2. CASHBOX CLOSURE INTELLIGENCE PDF WRITER (BUSINESS MODE ONLY)
 * ============================================================================================ */

class ClosureIntelligencePdfWriter extends IntelligencePdfBase {
  public async renderDocument(report: ClosureIntelligenceDocument): Promise<void> {
    const totalPages = report.sections.length;
    for (let i = 0; i < report.sections.length; i += 1) {
      if (i > 0) this.doc.addPage();
      const section = report.sections[i]!;
      this.drawHeaderBanner(report.title, report.entityName, [
        `رقم الإغلاق: ${section.closingRef}`,
        `تاريخ الإغلاق: ${section.closingDateArabic}`,
        `النوع: ${report.cadenceLabel}`,
        `العملة: ${section.currencyHeaderLabel}`,
      ]);
      this.drawKpiCards(section);
      this.drawDualAnalyticsRow(section);
      this.drawVarianceBanner(section);
      this.drawInsightsCard('سجل الفروقات والتنبيهات', section.insights);
      await this.drawFooter({
        showQr: report.showQr,
        qrPayload: report.qrPayload,
        showSignature: report.showSignature,
        showStamp: report.showStamp,
        ownerName: report.ownerName,
        pageIndex: i + 1,
        totalPages,
      });
    }
  }

  private drawKpiCards(section: ClosureIntelligenceSection): void {
    this.drawSectionHeading('ملخص الجرد والإغلاق', PALETTE.purple);
    const gap = 8;
    const cardW = (this.usableW - gap * 3) / 4;
    const cardH = 60;
    const topY = this.y;

    section.kpis.forEach((kpi, idx) => {
      const cardX = this.rightEdge - cardW - idx * (cardW + gap);
      this.fill(PALETTE.slateBg);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.75);
      this.doc.roundedRect(cardX, topY, cardW, cardH, 7, 7, 'FD');

      const cx = cardX + cardW / 2;
      this.drawRtlCentered(kpi.label, cx, topY + 14, 7.5, PALETTE.muted, 'normal');

      const mainLine = `${kpi.amountText} ${kpi.currencyName}`;
      const mainSize = this.measureRtl(mainLine, 10.5, 'bold') > cardW - 10 ? 8.8 : 10.5;
      this.drawRtlCentered(mainLine, cx, topY + 32, mainSize, PALETTE.navy, 'bold');

      const badge = kpi.badge;
      const badgeW = Math.min(
        cardW - 10,
        this.measureRtl(badge.text, 7.1, 'bold') + (badge.arrow === 'flat' ? 16 : 24),
      );
      const badgeH = 14;
      const badgeX = cx - badgeW / 2;
      const badgeY = topY + 40;

      this.fill(toneSoftRgb(badge.tone));
      this.doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 7, 7, 'F');
      this.drawDot(badgeX + badgeW - 6.5, badgeY + badgeH / 2, 2.2, toneDotRgb(badge.tone));
      let textRight = badgeX + badgeW - 12;
      if (badge.arrow !== 'flat') {
        this.drawTriangleArrow(textRight - 2.5, badgeY + badgeH / 2, badge.arrow, toneTextRgb(badge.tone));
        textRight -= 8;
      }
      this.drawRtl(badge.text, textRight, badgeY + 9.6, 7.1, toneTextRgb(badge.tone), 'bold');
    });

    this.y = topY + cardH + 14;
  }

  private drawDualAnalyticsRow(section: ClosureIntelligenceSection): void {
    const gap = 10;
    const halfW = (this.usableW - gap) / 2;
    const cardH = 166;
    const topY = this.y;

    const rightX = this.margin + halfW + gap;
    const leftX = this.margin;

    // RIGHT CARD: Comparison vs Average of Last 5-10 Previous Closings
    this.fill(PALETTE.white);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.7);
    this.doc.roundedRect(rightX, topY, halfW, cardH, 8, 8, 'FD');

    this.drawDot(rightX + halfW - 12, topY + 15, 2.5, PALETTE.purple);
    this.drawRtl(
      'مقارنة بمتوسط الإغلاقات السابقة',
      rightX + halfW - 20,
      topY + 18,
      8.8,
      PALETTE.navy,
      'bold',
    );

    const cmp = section.comparison;
    if (!cmp.hasComparison) {
      this.drawRtlWrapped(
        cmp.emptyMessage,
        rightX + halfW - 14,
        topY + 74,
        halfW - 28,
        8.4,
        13,
        PALETTE.muted,
        'normal',
      );
    } else {
      this.drawRtl(
        `مقارنة بمتوسط آخر ${String(cmp.comparedCount)} إغلاقات`,
        rightX + halfW - 12,
        topY + 30,
        7.2,
        PALETTE.muted,
        'normal',
      );

      // Legend
      this.fill(PALETTE.navy);
      this.doc.roundedRect(rightX + 12, topY + 38, 6.5, 6.5, 1.5, 1.5, 'F');
      this.drawRtl('الإغلاق الحالي', rightX + 62, topY + 44, 7, PALETTE.navy, 'bold');
      this.fill(PALETTE.purple);
      this.doc.roundedRect(rightX + 74, topY + 38, 6.5, 6.5, 1.5, 1.5, 'F');
      this.drawRtl('المتوسط السابق', rightX + 132, topY + 44, 7, PALETTE.purple, 'bold');

      const cLeft = rightX + 42;
      const cRight = rightX + halfW - 14;
      const cTop = topY + 56;
      const cBottom = topY + cardH - 36;
      const cH = cBottom - cTop;
      const maxV = Math.max(
        1,
        Number(cmp.currentSalesMinor),
        Number(cmp.avgSalesMinor),
        Number(cmp.currentExpenseMinor),
        Number(cmp.avgExpenseMinor),
      );

      this.stroke(PALETTE.gridLine);
      this.doc.setLineWidth(0.5);
      for (let g = 0; g <= 2; g += 1) {
        const gy = cBottom - (cH * g) / 2;
        this.doc.line(cLeft, gy, cRight, gy);
        const tick = g === 0 ? '0' : formatIn(section.currency, minor(Math.round((maxV * g) / 2)));
        this.drawRtl(tick, cLeft - 5, gy + 2.5, 6.5, PALETTE.muted, 'normal');
      }

      const groups = [
        {
          label: 'المبيعات',
          cur: Number(cmp.currentSalesMinor),
          avg: Number(cmp.avgSalesMinor),
          delta: cmp.salesDeltaText,
          tone: cmp.salesDeltaTone,
        },
        {
          label: 'المصروفات',
          cur: Number(cmp.currentExpenseMinor),
          avg: Number(cmp.avgExpenseMinor),
          delta: cmp.expenseDeltaText,
          tone: cmp.expenseDeltaTone,
        },
      ];
      const slotW = (cRight - cLeft) / 2;
      const barW = 18;
      groups.forEach((grp, idx) => {
        const cx = cLeft + slotW * idx + slotW / 2;
        const hCur = (grp.cur / maxV) * cH;
        const hAvg = (grp.avg / maxV) * cH;

        this.fill(PALETTE.navy);
        if (hCur > 0.5) this.doc.roundedRect(cx - barW - 2, cBottom - hCur, barW, hCur, 2.5, 2.5, 'F');
        this.fill(PALETTE.purple);
        if (hAvg > 0.5) this.doc.roundedRect(cx + 2, cBottom - hAvg, barW, hAvg, 2.5, 2.5, 'F');

        this.drawRtlCentered(grp.label, cx, cBottom + 13, 7.6, PALETTE.slate700, 'bold');
        this.drawRtlCentered(grp.delta, cx, cBottom + 25, 7.2, toneTextRgb(grp.tone), 'bold');
      });
    }

    // LEFT CARD: Liquidity Distribution Across Wallets & Safes
    this.fill(PALETTE.white);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.7);
    this.doc.roundedRect(leftX, topY, halfW, cardH, 8, 8, 'FD');

    this.drawDot(leftX + halfW - 12, topY + 15, 2.5, PALETTE.navy);
    this.drawRtl(
      'توزيع السيولة بين المحافظ والصناديق',
      leftX + halfW - 20,
      topY + 18,
      8.8,
      PALETTE.navy,
      'bold',
    );
    this.drawRtl(
      `الإجمالي: ${section.totalLiquidityText} ${section.currencyName}`,
      leftX + halfW - 12,
      topY + 30,
      7.4,
      PALETTE.muted,
      'normal',
    );

    // Segmented distribution bar
    const sBarX = leftX + 12;
    const sBarW = halfW - 24;
    const sBarY = topY + 40;
    const sBarH = 11;
    this.fill(PALETTE.headBg);
    this.doc.roundedRect(sBarX, sBarY, sBarW, sBarH, 4, 4, 'F');

    let segRight = sBarX + sBarW;
    for (const ch of section.liquidityChannels) {
      if (ch.percent <= 0) continue;
      const w = Math.min(Math.max(4, (sBarW * ch.percent) / 100), segRight - sBarX);
      if (w <= 0) continue;
      this.fill(hexToRgb(ch.colorHex));
      this.doc.rect(segRight - w, sBarY, w, sBarH, 'F');
      segRight -= w;
    }

    // Channel rows
    let chY = sBarY + 28;
    for (const ch of section.liquidityChannels) {
      const rgb = hexToRgb(ch.colorHex);
      this.drawDot(leftX + halfW - 14, chY - 3, 3, rgb);
      this.drawRtl(ch.label, leftX + halfW - 22, chY, 8, PALETTE.ink, 'bold');
      this.drawRtl(`${ch.amountText} (${ch.percentText})`, leftX + 94, chY, 7.8, PALETTE.navy, 'bold');

      // Individual mini bar
      const trackY = chY + 5;
      this.fill(PALETTE.headBg);
      this.doc.roundedRect(sBarX, trackY, sBarW, 5.5, 2.5, 2.5, 'F');
      const fillW = Math.max(ch.percent > 0 ? 5 : 0, (sBarW * ch.percent) / 100);
      if (fillW > 0) {
        this.fill(rgb);
        this.doc.roundedRect(sBarX + sBarW - fillW, trackY, fillW, 5.5, 2.5, 2.5, 'F');
      }
      chY += 28;
    }

    this.drawRtl(
      'التحويلات الداخلية (كاش / بنك) مفصولة عن المبيعات والمصروفات',
      leftX + halfW - 12,
      topY + cardH - 10,
      6.7,
      PALETTE.muted,
      'normal',
    );

    this.y = topY + cardH + 14;
  }

  private drawVarianceBanner(section: ClosureIntelligenceSection): void {
    const vb = section.varianceBanner;
    const boxH = 56;
    const topY = this.y;

    this.fill(toneSoftRgb(vb.tone));
    this.stroke(toneDotRgb(vb.tone));
    this.doc.setLineWidth(0.75);
    this.doc.roundedRect(this.margin, topY, this.usableW, boxH, 8, 8, 'FD');

    this.drawDot(this.rightEdge - 14, topY + 16, 3.2, toneDotRgb(vb.tone));
    this.drawRtl(vb.headline, this.rightEdge - 24, topY + 19, 9.4, toneTextRgb(vb.tone), 'bold');
    this.drawRtl(
      vb.reasonNote,
      this.rightEdge - 14,
      topY + 34,
      8,
      PALETTE.slate700,
      'normal',
      this.margin + 12,
    );
    this.drawRtl(
      vb.lastBalancedInfo,
      this.rightEdge - 14,
      topY + 47,
      7.6,
      PALETTE.muted,
      'normal',
      this.margin + 12,
    );

    this.y = topY + boxH + 14;
  }
}

export async function generateDebtsIntelligencePdf(report: DebtsIntelligenceDocument): Promise<Blob> {
  const assets = await loadPdfAssets();
  const writer = new DebtsIntelligencePdfWriter(assets);
  await writer.renderDocument(report);
  return writer.toBlob();
}

export async function generateClosureIntelligencePdf(report: ClosureIntelligenceDocument): Promise<Blob> {
  const assets = await loadPdfAssets();
  const writer = new ClosureIntelligencePdfWriter(assets);
  await writer.renderDocument(report);
  return writer.toBlob();
}
