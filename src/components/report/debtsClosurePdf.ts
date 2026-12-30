/**
 * Offline Vector A4 Portrait RTL PDF Generators for:
 *  1. Debts & Aging Intelligence Report ("تقرير الديون وأعمار الديون التحليلي — Debts Intelligence PDF")
 *  2. Cashbox Closure Intelligence Report ("تقرير الجرد والإغلاق التحليلي — Cashbox Closure PDF" — Business Only)
 *
 * Uses pure jsPDF vector primitives + embedded Tajawal Regular/Bold Arabic fonts (zero internet, zero cloud rendering).
 */

import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { formatIn, minor } from '../../domain/money';
import type { ClosureIntelligenceDocument, ClosureIntelligenceSection } from './closureIntelligenceData';
import type { DebtsIntelligenceDocument, DebtsIntelligenceSection } from './debtsIntelligenceData';
import { loadPdfAssets, tokenizeRtlPdfLine, type CachedAssets } from './unifiedPdf';
import type { IndicatorTone } from './unifiedReportData';
import { exportPageFooter } from './exportFooter';

type Rgb = readonly [number, number, number];

const PALETTE = {
  navy: [30, 58, 95] as Rgb,
  ink: [15, 23, 42] as Rgb,
  slate700: [51, 65, 85] as Rgb,
  slate400: [148, 163, 184] as Rgb,
  muted: [100, 116, 139] as Rgb,
  border: [226, 232, 240] as Rgb,
  gridLine: [238, 242, 246] as Rgb,
  slateBg: [248, 250, 252] as Rgb,
  headBg: [241, 245, 249] as Rgb,
  barTrack: [226, 232, 240] as Rgb,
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

const MONO_CHANNEL_RGB: readonly Rgb[] = [
  [30, 58, 95],
  [71, 85, 105],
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
    return size * 0.25;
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
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.65);
    this.doc.line(this.margin, this.y + 5.5, this.rightEdge, this.y + 5.5);
    this.y += 12;
  }

  protected drawHeaderBanner(reportTitle: string, entityName: string, metaLines: readonly string[]): void {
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

    const logoBox = 46;
    const logoX = this.rightEdge - logoBox;
    const logoY = Math.round((bannerH - logoBox) / 2);
    this.fill(PALETTE.white);
    this.doc.roundedRect(logoX, logoY, logoBox, logoBox, 10, 10, 'F');
    if (this.logo !== null) {
      try {
        this.doc.addImage(this.logo, 'PNG', logoX + 4, logoY + 4, logoBox - 8, logoBox - 8);
      } catch {
        // Ignore decode failure
      }
    }

    const brandRight = logoX - 12;
    const minBrandLeft = this.margin + 228;
    this.drawRtl('قيّد • Qayyed', brandRight, 36, 16, PALETTE.white, 'bold', minBrandLeft);
    this.drawRtl(reportTitle, brandRight, 54, 10.2, [226, 232, 248], 'bold', minBrandLeft);
    this.drawRtl(entityName, brandRight, 69, 8.2, [203, 213, 235], 'normal', minBrandLeft);

    const cardW = 218;
    const cardH = metaLines.length * 14 + 16;
    const cardTop = Math.round((bannerH - cardH) / 2);
    this.fill(PALETTE.white);
    this.doc.roundedRect(this.margin, cardTop, cardW, cardH, 9, 9, 'F');

    const innerRight = this.margin + cardW - 10;
    const innerLeft = this.margin + 10;
    metaLines.forEach((line, idx) => {
      const size = idx === 0 ? 8.4 : 7.9;
      const weight = idx === 0 ? 'bold' : 'normal';
      const baseY = cardTop + 15 + idx * 14;
      const colonIdx = line.indexOf(':');
      if (colonIdx > 0) {
        const lblText = `${line.slice(0, colonIdx + 1)} `;
        const valText = line.slice(colonIdx + 1).trim();
        const lblSize = Math.max(7.2, size - 0.3);
        const lblW = this.measureRtl(lblText, lblSize, 'normal');
        const sp = this.spaceWidth(size);
        this.drawRtl(lblText, innerRight, baseY, lblSize, PALETTE.muted, 'normal', innerLeft);
        this.drawRtl(valText, innerRight - lblW - sp, baseY, size, PALETTE.navy, weight, innerLeft);
      } else {
        this.drawRtl(line, innerRight, baseY, size, PALETTE.navy, weight, innerLeft);
      }
    });

    this.y = bannerH + 16;
  }

  protected drawInsightsCard(
    title: string,
    insights: readonly { readonly tone: IndicatorTone; readonly text: string }[],
  ): void {
    if (insights.length === 0) return;
    this.drawSectionHeading(title);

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
      this.drawDot(this.rightEdge - padX - 2, curY - 3, 2, PALETTE.slate400);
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
    this.stroke(PALETTE.navy);
    this.doc.setLineWidth(0.85);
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

    const pageLine = exportPageFooter(options.pageIndex, options.totalPages);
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
      const entityLine = [report.entityName, report.phone?.trim() ?? '', report.activity?.trim() ?? '']
        .filter((s) => s !== '')
        .join(' · ');
      this.drawHeaderBanner(report.title, entityLine, [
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
    this.drawSectionHeading('الملخص التنفيذي للديون');
    const gap = 8;
    const cardW = (this.usableW - gap * 3) / 4;
    const cardH = 64;
    const topY = this.y;
    const bottomAccents: readonly Rgb[] = [PALETTE.bottomSlate, PALETTE.bottomBlue, PALETTE.bottomEmerald];

    section.kpis.forEach((kpi, idx) => {
      const isHero = idx === section.kpis.length - 1;
      const cardX = this.rightEdge - cardW - idx * (cardW + gap);
      const cx = cardX + cardW / 2;
      const badge = kpi.badge;

      if (isHero) {
        this.fill(PALETTE.heroNavy);
        this.stroke(PALETTE.heroBlue);
        this.doc.setLineWidth(1.1);
        this.doc.roundedRect(cardX, topY, cardW, cardH, 8, 8, 'FD');

        this.drawRtlCentered(kpi.label, cx, topY + 15, 7.6, [226, 232, 240], 'normal');
        const mainLine = kpi.id === 'collectionRate' ? kpi.valueText : kpi.valueText;
        const mainSize = this.measureRtl(mainLine, 11.2, 'bold') > cardW - 10 ? 9.5 : 11.2;
        this.drawRtlCentered(mainLine, cx, topY + 32, mainSize, PALETTE.white, 'bold');
        if (kpi.id !== 'collectionRate') {
          this.drawRtlCentered(kpi.subText, cx, topY + 43, 6.8, [203, 213, 235], 'normal');
        }
        const bW = this.measureRtl(badge.text, 6.7, 'bold');
        const pillW = Math.min(cardW - 14, bW + 14);
        this.fill([226, 232, 240]);
        this.doc.roundedRect(cx - pillW / 2, topY + 48, pillW, 11.5, 5.5, 5.5, 'F');
        this.drawRtlCentered(badge.text, cx, topY + 56.2, 6.7, PALETTE.heroNavy, 'bold');
      } else {
        this.fill(PALETTE.white);
        this.stroke(PALETTE.border);
        this.doc.setLineWidth(0.75);
        this.doc.roundedRect(cardX, topY, cardW, cardH, 8, 8, 'FD');
        this.fill(bottomAccents[idx % bottomAccents.length]!);
        this.doc.roundedRect(cardX + 2, topY + cardH - 3, cardW - 4, 3, 1.5, 1.5, 'F');

        this.drawRtlCentered(kpi.label, cx, topY + 15, 7.6, PALETTE.muted, 'normal');
        const mainLine = kpi.id === 'collectionRate' ? kpi.valueText : kpi.valueText;
        const mainSize = this.measureRtl(mainLine, 11, 'bold') > cardW - 10 ? 9.2 : 11;
        this.drawRtlCentered(mainLine, cx, topY + 32, mainSize, PALETTE.navy, 'bold');
        if (kpi.id !== 'collectionRate') {
          this.drawRtlCentered(kpi.subText, cx, topY + 43, 6.8, PALETTE.muted, 'normal');
        }

        const bW = this.measureRtl(badge.text, 7, 'bold');
        const totalW = Math.min(cardW - 12, bW + (badge.arrow === 'flat' ? 0 : 9));
        let textRight = cx + totalW / 2;
        const badgeY = topY + 55;
        if (badge.arrow !== 'flat') {
          this.drawTriangleArrow(textRight - 2.5, badgeY - 2.5, badge.arrow, PALETTE.slate700);
          textRight -= 8;
        }
        this.drawRtl(badge.text, textRight, badgeY, 7, PALETTE.slate700, 'bold', cardX + 5);
      }
    });

    this.y = topY + cardH + 12;
  }

  private drawMonthlyFlowChart(section: DebtsIntelligenceSection): void {
    this.drawSectionHeading('مقارنة السيولة: الديون الجديدة مقابل التحصيل الفعلي');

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
    this.fill(PALETTE.slate400);
    this.doc.roundedRect(this.margin + 72, boxTop + 9, 7, 7, 1.5, 1.5, 'F');
    this.drawRtl('تحصيل فعلي', this.margin + 124, boxTop + 15.5, 7.6, PALETTE.slate700, 'bold');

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
      this.fill(PALETTE.slate400);
      if (collH > 0.5) {
        this.doc.roundedRect(centerX + barGap / 2, chartBottom - collH, barW, collH, 2.5, 2.5, 'F');
      }

      this.drawRtlCentered(m.shortLabel, centerX, chartBottom + 13, 7.6, PALETTE.slate700, 'bold');
    });

    this.y = boxTop + boxH + 12;
  }

  private drawAgingSection(section: DebtsIntelligenceSection): void {
    this.drawSectionHeading('جدول أعمار الديون');

    const topY = this.y;
    const headH = 22;
    const rowH = 21;
    const footH = 22;
    const totalCount = section.agingBands.reduce((acc, b) => acc + b.count, 0);
    const totalMinor = section.agingBands.reduce((acc, b) => acc + b.amountMinor, 0);
    const totalAmountText = formatIn(section.currency, minor(totalMinor));

    // Columns (left -> right in PDF coordinates, displayed RTL): Share | Amount | Count | Band & Status
    const colW = [this.usableW * 0.25, this.usableW * 0.23, this.usableW * 0.14, this.usableW * 0.38];
    const colX: number[] = [this.margin];
    for (let i = 0; i < colW.length; i += 1) colX.push(colX[i]! + colW[i]!);

    // Unified Deep Navy table header
    this.fill(PALETTE.navy);
    this.doc.rect(this.margin, topY, this.usableW, headH, 'F');
    this.drawRtlCentered(
      'النسبة من الإجمالي',
      colX[0]! + colW[0]! / 2,
      topY + 14.5,
      7.6,
      PALETTE.white,
      'bold',
    );
    this.drawRtlCentered(
      `المبلغ (${section.currencyName})`,
      colX[1]! + colW[1]! / 2,
      topY + 14.5,
      7.6,
      PALETTE.white,
      'bold',
    );
    this.drawRtlCentered('عدد الذمم', colX[2]! + colW[2]! / 2, topY + 14.5, 7.6, PALETTE.white, 'bold');
    this.drawRtl('الفئة الزمنية والحالة', colX[4]! - 8, topY + 14.5, 7.6, PALETTE.white, 'bold');

    section.agingBands.forEach((band, idx) => {
      const ry = topY + headH + idx * rowH;
      this.fill(idx % 2 === 1 ? PALETTE.slateBg : PALETTE.white);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.45);
      this.doc.rect(this.margin, ry, this.usableW, rowH, 'FD');

      const midY = ry + 13.5;
      // Col 0: Monochrome Navy-on-slate share bar + percentage (length only, no color coding)
      const pctLeft = colX[0]! + 8;
      const trackW = colW[0]! - 48;
      const trackY = midY - 4.5;
      this.fill(PALETTE.barTrack);
      this.doc.roundedRect(pctLeft, trackY, trackW, 4.5, 2, 2, 'F');
      if (band.percent > 0) {
        const fillW = Math.max(3, (trackW * Math.min(100, band.percent)) / 100);
        this.fill(PALETTE.navy);
        this.doc.roundedRect(pctLeft + trackW - fillW, trackY, fillW, 4.5, 2, 2, 'F');
      }
      this.drawRtl(band.percentText, colX[1]! - 7, midY, 7.6, PALETTE.slate700, 'bold', colX[0]! + 2);

      // Col 1: Amount (strict Deep Navy / Slate)
      this.drawRtlCentered(
        band.amountText,
        colX[1]! + colW[1]! / 2,
        midY,
        8.2,
        band.amountMinor > 0 ? PALETTE.navy : PALETTE.muted,
        'bold',
      );

      // Col 2: Count
      this.drawRtlCentered(
        String(band.count),
        colX[2]! + colW[2]! / 2,
        midY,
        7.8,
        PALETTE.slate700,
        'normal',
      );

      // Col 3: Band & explicit text status (no color swatch!)
      this.drawRtl(band.fullLabel, colX[4]! - 8, midY, 8, PALETTE.ink, 'bold', colX[3]! + 6);
    });

    // Totals row
    const fy = topY + headH + section.agingBands.length * rowH;
    this.fill([238, 242, 247]);
    this.doc.rect(this.margin, fy, this.usableW, footH, 'F');
    this.stroke(PALETTE.navy);
    this.doc.setLineWidth(1.8);
    this.doc.line(this.margin, fy, this.rightEdge, fy);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.5);
    this.doc.line(this.margin, fy + footH, this.rightEdge, fy + footH);

    const fMid = fy + 14.5;
    this.drawRtlCentered(
      totalMinor > 0 ? '100%' : '0%',
      colX[0]! + colW[0]! / 2,
      fMid,
      7.8,
      PALETTE.navy,
      'bold',
    );
    this.drawRtlCentered(totalAmountText, colX[1]! + colW[1]! / 2, fMid, 8.2, PALETTE.navy, 'bold');
    this.drawRtlCentered(String(totalCount), colX[2]! + colW[2]! / 2, fMid, 8, PALETTE.navy, 'bold');
    this.drawRtl('الإجمالي', colX[4]! - 8, fMid, 8.2, PALETTE.navy, 'bold');

    this.y = fy + footH + 12;
  }

  private drawFollowUpTable(section: DebtsIntelligenceSection): void {
    this.drawSectionHeading('قائمة المتابعة الفورية (أعلى العملاء تأخراً أو قرباً من السقف)');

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
    const headerH = 22;
    const rowH = 19;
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

    // Unified Deep Navy header
    this.fill(PALETTE.navy);
    this.doc.rect(this.margin, topY, this.usableW, headerH, 'F');

    const headers = ['الحالة', 'أقدم فاتورة', 'نسبة السقف', 'المبلغ المتبقي', 'الاسم'];
    headers.forEach((h, i) => {
      if (i === 4) {
        this.drawRtl(h, colX[5]! - 8, topY + 14.5, 7.6, PALETTE.white, 'bold');
      } else {
        this.drawRtlCentered(h, colX[i]! + colW[i]! / 2, topY + 14.5, 7.6, PALETTE.white, 'bold');
      }
    });

    rows.forEach((row, idx) => {
      const ry = topY + headerH + idx * rowH;
      this.fill(idx % 2 === 1 ? PALETTE.slateBg : PALETTE.white);
      this.stroke(PALETTE.border);
      this.doc.setLineWidth(0.45);
      this.doc.rect(this.margin, ry, this.usableW, rowH, 'FD');

      const midY = ry + 12.5;
      // Col 0: Plain neutral status text (no colored dot)
      this.drawRtlCentered(row.statusLabel, colX[0]! + colW[0]! / 2, midY, 7.5, PALETTE.slate700, 'bold');

      // Col 1: Oldest invoice date
      this.drawRtlCentered(row.oldestDateIso, colX[1]! + colW[1]! / 2, midY, 7.4, PALETTE.slate700, 'normal');

      // Col 2: Limit %
      this.drawRtlCentered(row.limitPercentText, colX[2]! + colW[2]! / 2, midY, 7.6, PALETTE.navy, 'bold');

      // Col 3: Remaining amount (Deep Navy / crimson for overdue balance)
      this.drawRtlCentered(
        row.remainingText,
        colX[3]! + colW[3]! / 2,
        midY,
        7.8,
        toneNumberRgb(row.statusTone),
        'bold',
      );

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
      const entityLine = [report.entityName, report.phone?.trim() ?? '', report.activity?.trim() ?? '']
        .filter((s) => s !== '')
        .join(' · ');
      this.drawHeaderBanner(report.title, entityLine, [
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
    this.drawSectionHeading('ملخص الجرد والإغلاق');
    const gap = 8;
    const cardW = (this.usableW - gap * 3) / 4;
    const cardH = 66;
    const topY = this.y;
    const bottomAccents: readonly Rgb[] = [PALETTE.bottomSlate, PALETTE.bottomBlue, PALETTE.bottomEmerald];

    section.kpis.forEach((kpi, idx) => {
      const isHero = idx === section.kpis.length - 1;
      const cardX = this.rightEdge - cardW - idx * (cardW + gap);
      const cx = cardX + cardW / 2;
      const badge = kpi.badge;

      if (isHero) {
        this.fill(PALETTE.heroNavy);
        this.stroke(PALETTE.heroBlue);
        this.doc.setLineWidth(1.1);
        this.doc.roundedRect(cardX, topY, cardW, cardH, 8, 8, 'FD');

        this.drawRtlCentered(kpi.label, cx, topY + 15, 7.5, [226, 232, 240], 'normal');
        const mainSize = this.measureRtl(kpi.amountText, 11.2, 'bold') > cardW - 10 ? 9.5 : 11.2;
        this.drawRtlCentered(kpi.amountText, cx, topY + 32, mainSize, PALETTE.white, 'bold');
        this.drawRtlCentered(kpi.currencyName, cx, topY + 43, 6.8, [203, 213, 235], 'normal');

        const bW = this.measureRtl(badge.text, 6.7, 'bold');
        const pillW = Math.min(cardW - 14, bW + 14);
        this.fill([226, 232, 240]);
        this.doc.roundedRect(cx - pillW / 2, topY + 49, pillW, 11.5, 5.5, 5.5, 'F');
        this.drawRtlCentered(badge.text, cx, topY + 57.2, 6.7, PALETTE.heroNavy, 'bold');
      } else {
        this.fill(PALETTE.white);
        this.stroke(PALETTE.border);
        this.doc.setLineWidth(0.75);
        this.doc.roundedRect(cardX, topY, cardW, cardH, 8, 8, 'FD');
        this.fill(bottomAccents[idx % bottomAccents.length]!);
        this.doc.roundedRect(cardX + 2, topY + cardH - 3, cardW - 4, 3, 1.5, 1.5, 'F');

        this.drawRtlCentered(kpi.label, cx, topY + 15, 7.5, PALETTE.muted, 'normal');
        const mainSize = this.measureRtl(kpi.amountText, 11, 'bold') > cardW - 10 ? 9.2 : 11;
        this.drawRtlCentered(kpi.amountText, cx, topY + 32, mainSize, PALETTE.navy, 'bold');
        this.drawRtlCentered(kpi.currencyName, cx, topY + 43, 6.8, PALETTE.muted, 'normal');

        const bW = this.measureRtl(badge.text, 7, 'bold');
        const totalW = Math.min(cardW - 10, bW + (badge.arrow === 'flat' ? 0 : 9));
        let textRight = cx + totalW / 2;
        const badgeY = topY + 56;
        if (badge.arrow !== 'flat') {
          this.drawTriangleArrow(textRight - 2.5, badgeY - 2.5, badge.arrow, PALETTE.slate700);
          textRight -= 8;
        }
        this.drawRtl(badge.text, textRight, badgeY, 7, PALETTE.slate700, 'bold', cardX + 5);
      }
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

    this.fill(PALETTE.navy);
    this.doc.roundedRect(rightX + halfW - 13, topY + 10, 2.5, 9, 1, 1, 'F');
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
      this.fill(PALETTE.slate400);
      this.doc.roundedRect(rightX + 74, topY + 38, 6.5, 6.5, 1.5, 1.5, 'F');
      this.drawRtl('المتوسط السابق', rightX + 132, topY + 44, 7, PALETTE.slate700, 'bold');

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
        this.fill(PALETTE.slate400);
        if (hAvg > 0.5) this.doc.roundedRect(cx + 2, cBottom - hAvg, barW, hAvg, 2.5, 2.5, 'F');

        this.drawRtlCentered(grp.label, cx, cBottom + 13, 7.6, PALETTE.slate700, 'bold');
        this.drawRtlCentered(grp.delta, cx, cBottom + 25, 7.2, toneNumberRgb(grp.tone), 'bold');
      });
    }

    // LEFT CARD: Liquidity Distribution Across Wallets & Safes
    this.fill(PALETTE.white);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.7);
    this.doc.roundedRect(leftX, topY, halfW, cardH, 8, 8, 'FD');

    this.fill(PALETTE.navy);
    this.doc.roundedRect(leftX + halfW - 13, topY + 10, 2.5, 9, 1, 1, 'F');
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
    section.liquidityChannels.forEach((ch, idx) => {
      if (ch.percent <= 0) return;
      const w = Math.min(Math.max(4, (sBarW * ch.percent) / 100), segRight - sBarX);
      if (w <= 0) return;
      this.fill(MONO_CHANNEL_RGB[idx % MONO_CHANNEL_RGB.length]!);
      this.doc.rect(segRight - w, sBarY, w, sBarH, 'F');
      segRight -= w;
    });

    // Channel rows
    let chY = sBarY + 28;
    section.liquidityChannels.forEach((ch, idx) => {
      const rgb = MONO_CHANNEL_RGB[idx % MONO_CHANNEL_RGB.length]!;
      this.fill(rgb);
      this.doc.roundedRect(leftX + halfW - 17, chY - 6, 5.5, 5.5, 1, 1, 'F');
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
    });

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

    this.fill(PALETTE.slateBg);
    this.stroke(PALETTE.border);
    this.doc.setLineWidth(0.75);
    this.doc.roundedRect(this.margin, topY, this.usableW, boxH, 8, 8, 'FD');
    this.fill(PALETTE.navy);
    this.doc.rect(this.rightEdge - 3.5, topY + 6, 3.5, boxH - 12, 'F');

    this.drawRtl(vb.headline, this.rightEdge - 14, topY + 19, 9.4, toneNumberRgb(vb.tone), 'bold');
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
