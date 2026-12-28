/**
 * High-Resolution WhatsApp Statement Card (PNG) Generator.
 *
 * Renders an instant, crisp 1080px-wide RTL financial summary image (`image/png` Blob) designed
 * for effortless reading inside WhatsApp without requiring the customer to download a PDF viewer.
 * Works offline on HTML5 Canvas using the active book's real data, custom logo or Qayyed mark,
 * Arabic Tafqeet, latest movements snapshot, upcoming installments, payment details, and QR code.
 */

import QRCode from 'qrcode';
import { formatIn, minor } from '../../domain/money';
import type { StatementFile } from '../../features/debts/statementFiles';
import {
  formatArabicCount,
  formatReadableArabicPeriod,
  type UnifiedReportDocument,
} from './unifiedReportData';

interface CardKpi {
  readonly label: string;
  readonly value: string;
  readonly unit: string;
  readonly accent: 'navy' | 'teal' | 'crimson';
}

interface CardRow {
  readonly date: string;
  readonly desc: string;
  readonly amount: string;
  readonly balance: string;
  readonly tone: 'plus' | 'minus' | 'neutral' | 'cancelled';
}

interface CardSpec {
  readonly shopName: string;
  readonly subtitle: string;
  readonly title: string;
  readonly reference: string;
  readonly period: string;
  readonly currencyLabel: string;
  readonly counterpartyLabel?: string;
  readonly counterpartyValue?: string;
  readonly kpis: readonly CardKpi[];
  readonly tafqeet?: string;
  readonly rows: readonly CardRow[];
  readonly extraRowsCount: number;
  readonly installmentsNote?: string;
  readonly footerNote?: string;
  readonly qrPayload?: string;
  readonly customLogoUrl?: string | null;
  readonly printFriendly?: boolean;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 3 && ctx.measureText(out + '…').width > maxWidth) {
    out = out.slice(0, -1);
  }
  return out + '…';
}

function drawQrOnCanvas(
  ctx: CanvasRenderingContext2D,
  payload: string,
  x: number,
  y: number,
  size: number,
): void {
  try {
    const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
    const modules = qr.modules;
    const quiet = 2;
    const cell = size / (modules.size + quiet * 2);
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, x, y, size, size, 10);
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#0F172A';
    for (let r = 0; r < modules.size; r += 1) {
      for (let c = 0; c < modules.size; c += 1) {
        if (modules.get(r, c) === 1) {
          ctx.fillRect(x + (c + quiet) * cell, y + (r + quiet) * cell, Math.ceil(cell), Math.ceil(cell));
        }
      }
    }
  } catch {
    // Skip QR on encoding error
  }
}

async function renderCardCanvas(spec: CardSpec): Promise<Blob> {
  const W = 1080;
  const PAD = 56;
  const INNER = W - PAD * 2;
  const FONT = '"Tajawal", "Noto Sans Arabic", system-ui, -apple-system, sans-serif';

  const hasCounterparty = spec.counterpartyValue !== undefined && spec.counterpartyValue.trim() !== '';
  const hasTafqeet = spec.tafqeet !== undefined && spec.tafqeet.trim() !== '';
  const hasRows = spec.rows.length > 0;
  const hasInst = spec.installmentsNote !== undefined && spec.installmentsNote.trim() !== '';
  const hasFooterNote = spec.footerNote !== undefined && spec.footerNote.trim() !== '';

  const headerH = 216;
  const counterpartyH = hasCounterparty ? 84 : 0;
  const kpiH = 156;
  const tafqeetH = hasTafqeet ? 68 : 0;
  const tableH = hasRows ? 76 + spec.rows.length * 60 + (spec.extraRowsCount > 0 ? 44 : 0) : 0;
  const instH = hasInst ? 64 : 0;
  const noteH = hasFooterNote ? 68 : 0;
  const footerH = 150;
  const H = headerH + 32 + counterpartyH + kpiH + tafqeetH + tableH + instH + noteH + footerH + 48;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    throw new Error('canvas-unavailable');
  }

  // Outer Pearl Canvas
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, W, H);

  // Main Card Shell
  ctx.fillStyle = '#FFFFFF';
  roundRect(ctx, 24, 24, W - 48, H - 48, 28);
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Calm Executive White Header with thin navy top accent
  ctx.save();
  roundRect(ctx, 24, 24, W - 48, headerH, 28);
  ctx.clip();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(24, 24, W - 48, headerH);
  ctx.fillStyle = '#1E3A5F';
  ctx.fillRect(24, 24, W - 48, 8);
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(24, 24 + headerH - 2, W - 48, 2);
  ctx.restore();

  const logoSrc = spec.customLogoUrl ?? '/icons/icon-192.png';
  const logoImg = (await loadImage(logoSrc)) ?? (await loadImage('/icons/icon-192.png'));
  if (logoImg !== null) {
    const lx = W - PAD - 92;
    const ly = 64;
    ctx.save();
    roundRect(ctx, lx, ly, 92, 92, 20);
    ctx.clip();
    ctx.drawImage(logoImg, lx, ly, 92, 92);
    ctx.restore();
  }

  const headInk = '#1E3A5F';
  const headSub = '#64748B';

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = headInk;
  ctx.font = `700 34px ${FONT}`;
  ctx.fillText(truncateText(ctx, spec.shopName, 540), W - PAD - 114, 102);

  ctx.fillStyle = headSub;
  ctx.font = `500 22px ${FONT}`;
  ctx.fillText(truncateText(ctx, spec.title, 560), W - PAD - 114, 140);
  ctx.font = `400 19px ${FONT}`;
  ctx.fillText(truncateText(ctx, `${spec.period}  ·  ${spec.currencyLabel}`, 560), W - PAD - 114, 174);

  // Reference badge on top-left of header (drawn LTR so leading `#` never jumps right)
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.fillStyle = headSub;
  ctx.font = `600 20px ${FONT}`;
  ctx.fillText(spec.reference, PAD, 96);
  ctx.direction = 'rtl';
  ctx.font = `400 18px ${FONT}`;
  ctx.fillText('قيّد • Qayyed', PAD, 128);

  let y = 24 + headerH + 28;

  // Counterparty strip
  if (hasCounterparty) {
    ctx.fillStyle = '#F8FAFC';
    roundRect(ctx, PAD, y, INNER, 64, 14);
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748B';
    ctx.font = `600 20px ${FONT}`;
    ctx.fillText(`${spec.counterpartyLabel ?? 'الطرف'}:`, W - PAD - 22, y + 40);

    ctx.fillStyle = '#0F172A';
    ctx.font = `700 24px ${FONT}`;
    ctx.fillText(truncateText(ctx, spec.counterpartyValue ?? '', INNER - 180), W - PAD - 130, y + 40);
    y += counterpartyH;
  }

  // KPI Grid
  const kpiCount = Math.max(1, Math.min(4, spec.kpis.length));
  const gap = 18;
  const cardW = (INNER - gap * (kpiCount - 1)) / kpiCount;
  spec.kpis.slice(0, kpiCount).forEach((kpi, idx) => {
    const cx = W - PAD - cardW - idx * (cardW + gap);
    ctx.fillStyle = '#F8FAFC';
    roundRect(ctx, cx, y, cardW, 134, 16);
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748B';
    ctx.font = `600 19px ${FONT}`;
    ctx.fillText(truncateText(ctx, kpi.label, cardW - 24), cx + cardW / 2, y + 38);

    ctx.fillStyle = kpi.accent === 'teal' ? '#0F766E' : kpi.accent === 'crimson' ? '#9F1239' : '#0F172A';
    ctx.font = `700 30px ${FONT}`;
    ctx.fillText(truncateText(ctx, kpi.value, cardW - 20), cx + cardW / 2, y + 84);

    ctx.fillStyle = '#64748B';
    ctx.font = `500 17px ${FONT}`;
    ctx.fillText(truncateText(ctx, kpi.unit, cardW - 24), cx + cardW / 2, y + 114);
  });
  y += kpiH;

  // Arabic Tafqeet bar (calm neutral executive bar matching white header)
  if (hasTafqeet) {
    ctx.fillStyle = '#F8FAFC';
    roundRect(ctx, PAD, y, INNER, 50, 12);
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#1E3A5F';
    ctx.fillRect(W - PAD - 6, y + 10, 6, 30);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#1E3A5F';
    ctx.font = `600 20px ${FONT}`;
    ctx.fillText(truncateText(ctx, `المبلغ كتابةً: ${spec.tafqeet ?? ''}`, INNER - 44), W / 2, y + 32);
    y += tafqeetH;
  }

  // Latest Movements Table
  if (hasRows) {
    ctx.fillStyle = '#1E3A5F';
    roundRect(ctx, PAD, y, INNER, 52, 12);
    ctx.fill();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 19px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillText('التاريخ', W - PAD - 20, y + 33);
    ctx.fillText('البيان', W - PAD - 170, y + 33);
    ctx.textAlign = 'center';
    ctx.fillText('المبلغ', PAD + 260, y + 33);
    ctx.fillText('الرصيد', PAD + 95, y + 33);
    y += 58;

    spec.rows.forEach((row, idx) => {
      if (idx % 2 === 1) {
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(PAD, y, INNER, 58);
      }
      ctx.strokeStyle = '#EEF2F6';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(PAD, y + 58);
      ctx.lineTo(W - PAD, y + 58);
      ctx.stroke();

      ctx.textAlign = 'right';
      ctx.fillStyle = row.tone === 'cancelled' ? '#94A3B8' : '#475569';
      ctx.font = `500 18px ${FONT}`;
      ctx.fillText(row.date, W - PAD - 18, y + 36);

      ctx.fillStyle = row.tone === 'cancelled' ? '#94A3B8' : '#0F172A';
      ctx.font = `600 19px ${FONT}`;
      ctx.fillText(truncateText(ctx, row.desc, 430), W - PAD - 170, y + 36);

      ctx.textAlign = 'center';
      ctx.fillStyle =
        row.tone === 'cancelled'
          ? '#94A3B8'
          : row.tone === 'plus'
            ? '#0F766E'
            : row.tone === 'minus'
              ? '#9F1239'
              : '#0F172A';
      ctx.font = `700 20px ${FONT}`;
      ctx.fillText(row.amount, PAD + 260, y + 36);

      ctx.fillStyle = '#0F172A';
      ctx.font = `700 20px ${FONT}`;
      ctx.fillText(row.balance, PAD + 95, y + 36);
      y += 60;
    });

    if (spec.extraRowsCount > 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#64748B';
      ctx.font = `500 18px ${FONT}`;
      ctx.fillText(`+ ${String(spec.extraRowsCount)} حركة إضافية متوفرة في كشف PDF الكامل`, W / 2, y + 30);
      y += 44;
    }
    y += 18;
  }

  // Installments highlight
  if (hasInst) {
    ctx.fillStyle = '#EFF6FF';
    roundRect(ctx, PAD, y, INNER, 48, 12);
    ctx.fill();
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1E3A5F';
    ctx.font = `600 19px ${FONT}`;
    ctx.fillText(truncateText(ctx, spec.installmentsNote ?? '', INNER - 36), W - PAD - 18, y + 31);
    y += instH;
  }

  // Footer note / Payment details
  if (hasFooterNote) {
    ctx.fillStyle = '#F8FAFC';
    roundRect(ctx, PAD, y, INNER, 52, 12);
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.textAlign = 'right';
    ctx.fillStyle = '#334155';
    ctx.font = `500 18px ${FONT}`;
    ctx.fillText(truncateText(ctx, spec.footerNote ?? '', INNER - 36), W - PAD - 18, y + 33);
    y += noteH;
  }

  // The QR alone. The two lines that used to sit beside it (the verification caption and the automatic-export note) are
  // not printed on a statement the merchant hands a customer, so the band is only as tall as the code.
  const qrSize = 112;
  if (spec.qrPayload !== undefined && spec.qrPayload !== '') {
    drawQrOnCanvas(ctx, spec.qrPayload, PAD, y + 14, qrSize);
  }

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob !== null) resolve(blob);
      else reject(new Error('png-encode-failed'));
    }, 'image/png');
  });
}

/** Dedicated crisp 1080px WhatsApp Aging Summary Card (PNG) with proportional bar, 2x2 bands & top follow-ups. */
async function renderAgingCardCanvas(doc: UnifiedReportDocument, sectionIndex: number): Promise<Blob> {
  const section = doc.sections[sectionIndex] ?? doc.sections[0];
  if (section === undefined || section.agingSection === null) {
    throw new Error('empty-aging');
  }
  const aging = section.agingSection;
  const W = 1080;
  const PAD = 56;
  const INNER = W - PAD * 2;
  const FONT = '"Tajawal", "Noto Sans Arabic", system-ui, -apple-system, sans-serif';

  const totalMinor = aging.segments.reduce((sum, s) => sum + s.totalMinor, 0);
  const topRows = aging.hidePartyNames ? [] : aging.partyRows.slice(0, 6);
  const extraCount = aging.hidePartyNames ? 0 : Math.max(0, aging.partyRows.length - topRows.length);

  const headerH = 204;
  const heroH = 148;
  const segCount = Math.min(4, aging.segments.length);
  const agingTableH = 38 + 48 + segCount * 54 + 50;
  const listH = aging.hidePartyNames
    ? 86
    : topRows.length > 0
      ? 56 + topRows.length * 60 + (extraCount > 0 ? 40 : 0)
      : 78;
  const footerH = doc.options.showQr ? 148 : 54;
  const H = 24 + headerH + 28 + heroH + 18 + agingTableH + 34 + listH + 22 + footerH + 40;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('canvas-unavailable');

  // Outer backdrop + shell
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#FFFFFF';
  roundRect(ctx, 24, 24, W - 48, H - 48, 28);
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Calm Executive White Header with thin navy top accent
  ctx.save();
  roundRect(ctx, 24, 24, W - 48, headerH, 28);
  ctx.clip();
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(24, 24, W - 48, headerH);
  ctx.fillStyle = '#1E3A5F';
  ctx.fillRect(24, 24, W - 48, 8);
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(24, 24 + headerH - 2, W - 48, 2);
  ctx.restore();

  const logoSrc = doc.options.customLogoDataUrl ?? '/icons/icon-192.png';
  const logoImg = (await loadImage(logoSrc)) ?? (await loadImage('/icons/icon-192.png'));
  if (logoImg !== null) {
    const lx = W - PAD - 88;
    const ly = 60;
    ctx.save();
    roundRect(ctx, lx, ly, 88, 88, 20);
    ctx.clip();
    ctx.drawImage(logoImg, lx, ly, 88, 88);
    ctx.restore();
  }

  const headInk = '#1E3A5F';
  const headSub = '#64748B';
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = headInk;
  ctx.font = `700 32px ${FONT}`;
  ctx.fillText(truncateText(ctx, doc.beneficiary.entityName, 540), W - PAD - 110, 96);
  ctx.fillStyle = headSub;
  ctx.font = `600 22px ${FONT}`;
  ctx.fillText('تقرير أعمار الديون', W - PAD - 110, 134);
  ctx.font = `400 18px ${FONT}`;
  ctx.fillText(
    truncateText(
      ctx,
      `${formatReadableArabicPeriod(doc.periodArabic)}  ·  ${section.currencyHeaderLabel}`,
      540,
    ),
    W - PAD - 110,
    166,
  );

  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.fillStyle = headSub;
  ctx.font = `600 19px ${FONT}`;
  ctx.fillText(doc.reportNumber, PAD, 94);
  ctx.direction = 'rtl';
  ctx.font = `400 17px ${FONT}`;
  ctx.fillText('قيّد • Qayyed', PAD, 126);

  let y = 24 + headerH + 28;

  // Hero 2-col Summary: Receivable vs Payable
  const colGap = 18;
  const colW = (INNER - colGap) / 2;
  const drawHeroBox = (
    x: number,
    label: string,
    val: string,
    meta: string,
    accent: string,
    tint: string,
  ): void => {
    ctx.fillStyle = tint;
    roundRect(ctx, x, y, colW, heroH - 10, 18);
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'right';
    ctx.fillStyle = '#475569';
    ctx.font = `600 20px ${FONT}`;
    ctx.fillText(label, x + colW - 24, y + 40);

    ctx.fillStyle = accent;
    ctx.font = `800 36px ${FONT}`;
    ctx.fillText(truncateText(ctx, val, colW - 48), x + colW - 24, y + 88);

    ctx.fillStyle = '#64748B';
    ctx.font = `500 18px ${FONT}`;
    ctx.fillText(meta, x + colW - 24, y + 118);
  };

  drawHeroBox(
    PAD + colW + colGap,
    `ديون لك (${section.currencyName})`,
    aging.receivableTotalText,
    formatArabicCount(aging.receivableCount, aging.receivableUnitLabel),
    '#0F766E',
    '#F8FAFC',
  );
  drawHeroBox(
    PAD,
    `ديون عليك (${section.currencyName})`,
    aging.payableTotalText,
    formatArabicCount(aging.payableCount, aging.payableUnitLabel),
    '#9F1239',
    '#F8FAFC',
  );

  y += heroH + 18;

  // Structured Monochrome Aging Schedule Table (matches PDF & Preview)
  ctx.textAlign = 'right';
  ctx.fillStyle = '#1E3A5F';
  ctx.font = `700 21px ${FONT}`;
  ctx.fillText('جدول أعمار المستحقات', W - PAD, y + 24);
  y += 38;

  const headH = 48;
  const rowH = 54;
  const footH = 50;
  const segs = aging.segments.slice(0, 4);

  // Columns (left -> right): Share | Amount | Status | Range
  const colShareLeft = PAD;
  const colShareW = INNER * 0.27;
  const colAmtLeft = colShareLeft + colShareW;
  const colAmtW = INNER * 0.24;
  const colTagLeft = colAmtLeft + colAmtW;
  const colTagW = INNER * 0.24;
  const colRangeLeft = colTagLeft + colTagW;
  const colRangeW = INNER * 0.25;

  // Table border wrapper
  const tblTotalH = headH + segs.length * rowH + footH;
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(PAD, y, INNER, tblTotalH);

  // Unified Deep Navy header
  ctx.fillStyle = '#1E3A5F';
  ctx.fillRect(PAD, y, INNER, headH);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 17px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillText('النسبة', colShareLeft + colShareW / 2, y + 31);
  ctx.fillText(`المبلغ (${section.currencyName})`, colAmtLeft + colAmtW / 2, y + 31);
  ctx.fillText('الحالة', colTagLeft + colTagW / 2, y + 31);
  ctx.textAlign = 'right';
  ctx.fillText('الفئة الزمنية', colRangeLeft + colRangeW - 18, y + 31);

  segs.forEach((seg, idx) => {
    const ry = y + headH + idx * rowH;
    const pct = totalMinor > 0 ? Math.round((seg.totalMinor / totalMinor) * 100) : 0;

    ctx.fillStyle = idx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
    ctx.fillRect(PAD, ry, INNER, rowH);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(PAD, ry + rowH);
    ctx.lineTo(PAD + INNER, ry + rowH);
    ctx.stroke();

    // Monochrome Navy-on-slate share bar + percentage
    const barTrackX = colShareLeft + 18;
    const barTrackW = colShareW - 92;
    const barTrackY = ry + rowH / 2 - 5;
    ctx.fillStyle = '#E2E8F0';
    roundRect(ctx, barTrackX, barTrackY, barTrackW, 10, 5);
    ctx.fill();
    if (pct > 0) {
      const fillW = Math.max(8, (barTrackW * Math.min(100, pct)) / 100);
      ctx.fillStyle = '#1E3A5F';
      roundRect(ctx, barTrackX + barTrackW - fillW, barTrackY, fillW, 10, 5);
      ctx.fill();
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = '#334155';
    ctx.font = `700 17px ${FONT}`;
    ctx.fillText(`${String(pct)}%`, colShareLeft + colShareW - 14, ry + 34);

    // Amount
    ctx.textAlign = 'center';
    ctx.fillStyle = seg.totalMinor > 0 ? '#1E3A5F' : '#94A3B8';
    ctx.font = `800 19px ${FONT}`;
    ctx.fillText(truncateText(ctx, seg.totalText, colAmtW - 16), colAmtLeft + colAmtW / 2, ry + 34);

    // Status text (no color dot or hue)
    ctx.fillStyle = '#475569';
    ctx.font = `600 17px ${FONT}`;
    ctx.fillText(seg.tag, colTagLeft + colTagW / 2, ry + 34);

    // Range
    ctx.textAlign = 'right';
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 18px ${FONT}`;
    ctx.fillText(seg.label, colRangeLeft + colRangeW - 18, ry + 34);
  });

  // Totals row
  const fy = y + headH + segs.length * rowH;
  ctx.fillStyle = '#F1F5F9';
  ctx.fillRect(PAD, fy, INNER, footH);
  ctx.strokeStyle = '#1E3A5F';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(PAD, fy);
  ctx.lineTo(PAD + INNER, fy);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#1E3A5F';
  ctx.font = `800 18px ${FONT}`;
  ctx.fillText(totalMinor > 0 ? '100%' : '0%', colShareLeft + colShareW / 2, fy + 32);
  ctx.fillText(
    truncateText(ctx, formatIn(section.currency, minor(totalMinor)), colAmtW - 16),
    colAmtLeft + colAmtW / 2,
    fy + 32,
  );
  ctx.fillText('—', colTagLeft + colTagW / 2, fy + 32);
  ctx.textAlign = 'right';
  ctx.fillText('الإجمالي', colRangeLeft + colRangeW - 18, fy + 32);

  y = fy + footH + 34;

  // Priority Follow-Up List or Privacy Notice
  if (aging.hidePartyNames) {
    ctx.fillStyle = '#F8FAFC';
    roundRect(ctx, PAD, y, INNER, 68, 14);
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#475569';
    ctx.font = `600 19px ${FONT}`;
    ctx.fillText('ملخص بالأرقام فقط — تم إخفاء أسماء العملاء للخصوصية', W / 2, y + 42);
    y += 86;
  } else if (topRows.length > 0) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1E3A5F';
    ctx.font = `700 20px ${FONT}`;
    ctx.fillText('أبرز الحسابات المفتوحة', W - PAD, y + 26);
    y += 42;

    for (const row of topRows) {
      ctx.fillStyle = '#F8FAFC';
      roundRect(ctx, PAD, y, INNER, 52, 12);
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.textAlign = 'right';
      ctx.fillStyle = '#0F172A';
      ctx.font = `700 19px ${FONT}`;
      ctx.fillText(truncateText(ctx, row.partyName, 360), W - PAD - 20, y + 33);

      ctx.fillStyle = '#64748B';
      ctx.font = `500 16px ${FONT}`;
      ctx.fillText(truncateText(ctx, row.bucketLabel, 240), W - PAD - 400, y + 33);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#1E3A5F';
      ctx.font = `800 20px ${FONT}`;
      ctx.fillText(row.remainingText, PAD + 20, y + 33);

      y += 60;
    }
    if (extraCount > 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#64748B';
      ctx.font = `600 16px ${FONT}`;
      ctx.fillText(`+ ${String(extraCount)} حساب إضافي في التقرير التفصيلي PDF`, W / 2, y + 24);
      y += 40;
    }
    y += 14;
  } else {
    ctx.fillStyle = '#F8FAFC';
    roundRect(ctx, PAD, y, INNER, 60, 14);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#64748B';
    ctx.font = `600 19px ${FONT}`;
    ctx.fillText('لا توجد مستحقات مفتوحة بهذه العملة', W / 2, y + 38);
    y += 78;
  }

  // QR Code
  if (doc.options.showQr && doc.qrPayload !== '') {
    drawQrOnCanvas(ctx, doc.qrPayload, PAD, y + 12, 112);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748B';
    ctx.font = `500 16px ${FONT}`;
    ctx.fillText(`صدر بتاريخ: ${doc.issueDateArabic}`, W - PAD, y + 60);
    ctx.fillText(`المرجع: ${doc.reportNumber}`, W - PAD, y + 88);
  } else {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#94A3B8';
    ctx.font = `500 16px ${FONT}`;
    ctx.fillText(`صدر بتاريخ: ${doc.issueDateArabic}  ·  ${doc.reportNumber}`, W / 2, y + 30);
  }

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob !== null) resolve(blob);
      else reject(new Error('png-encode-failed'));
    }, 'image/png');
  });
}

/** Generate a high-resolution WhatsApp PNG summary card for a `UnifiedReportDocument`. */
export async function generateUnifiedCardPng(doc: UnifiedReportDocument, sectionIndex = 0): Promise<Blob> {
  const section = doc.sections[sectionIndex] ?? doc.sections[0];
  if (section === undefined) throw new Error('empty-report');

  if (doc.kind === 'aging' && section.agingSection !== null) {
    return renderAgingCardCanvas(doc, sectionIndex);
  }

  const maxRows = 7;
  const visible = section.movements.slice(-maxRows);
  const extra = Math.max(0, section.movements.length - visible.length);

  const openInst = (section.installments ?? []).filter((i) => i.tone !== 'ok');
  const instNote =
    openInst.length > 0
      ? `الأقساط المتبقية: ${String(openInst.length)} قسط — أقرب استحقاق ${openInst[0]!.dueDateIso} (${openInst[0]!.amountText} ${section.currencyName})`
      : undefined;

  return renderCardCanvas({
    shopName: doc.beneficiary.entityName,
    subtitle: doc.subtitle,
    title: doc.title,
    reference: doc.reportNumber,
    period: formatReadableArabicPeriod(doc.periodArabic),
    currencyLabel: section.currencyHeaderLabel,
    counterpartyLabel: doc.mode === 'business' ? 'المسؤول' : undefined,
    counterpartyValue:
      doc.mode === 'business' && doc.beneficiary.ownerName !== doc.beneficiary.entityName
        ? doc.beneficiary.ownerName
        : undefined,
    kpis: section.kpis.slice(0, 4).map((k) => ({
      label: k.label,
      value: k.amountText,
      unit: k.currencyName,
      accent: k.sign === 'plus' ? 'teal' : k.sign === 'minus' ? 'crimson' : 'navy',
    })),
    tafqeet: doc.options.showTafqeet !== false ? section.headlineTafqeet : undefined,
    rows: visible.map((m) => ({
      date: m.dateIso,
      desc: m.description,
      amount: m.amountText,
      balance: m.runningBalanceText,
      tone: m.cancelled ? 'cancelled' : m.sign,
    })),
    extraRowsCount: extra,
    installmentsNote: instNote,
    footerNote: doc.options.footerNote,
    qrPayload: doc.options.showQr ? doc.qrPayload : undefined,
    customLogoUrl: doc.options.customLogoDataUrl ?? null,
    printFriendly: doc.options.printFriendly === true,
  });
}

/** Generate a high-resolution WhatsApp PNG summary card directly for a Party `StatementFile`. */
export async function generateStatementCardPng(
  file: StatementFile,
  opts?: { readonly customLogoUrl?: string | null; readonly footerNote?: string },
): Promise<Blob> {
  const movementRows = file.rows.filter((r) => (r[0] ?? '') !== '');
  const maxRows = 7;
  const visible = movementRows.slice(-maxRows);
  const extra = Math.max(0, movementRows.length - visible.length);
  const currency = file.totals[0]?.currency ?? 'YER';

  return renderCardCanvas({
    shopName: file.shopName !== '' ? file.shopName : 'قيّد • Qayyed',
    subtitle: file.heading,
    title: file.heading,
    reference: file.reference,
    period: file.period,
    currencyLabel: currency,
    counterpartyLabel: file.customerLabel,
    counterpartyValue:
      file.partyPhone !== null && file.partyPhone.trim() !== ''
        ? `${file.partyName}  ·  ${file.partyPhone}`
        : file.partyName,
    kpis: [
      { label: file.summaryLabels[0], value: file.summary.debt, unit: currency, accent: 'crimson' },
      { label: file.summaryLabels[1], value: file.summary.paid, unit: currency, accent: 'teal' },
      {
        label: file.summaryLabels[2],
        value: file.summary.balance,
        unit: file.summary.state,
        accent: file.summary.settled ? 'teal' : 'navy',
      },
    ],
    tafqeet: file.balanceInWords,
    rows: visible.map((r) => {
      const debt = r[2] ?? '—';
      const paid = r[3] ?? '—';
      const isCancelled = r[5] === file.cancelledWord || r[5] === file.reversalWord;
      const isDebt = debt !== '—';
      return {
        date: r[0] ?? '',
        desc: r[1] ?? '',
        amount: isDebt ? debt : paid,
        balance: r[4] ?? '',
        tone: isCancelled ? 'cancelled' : isDebt ? 'minus' : 'plus',
      };
    }),
    extraRowsCount: extra,
    installmentsNote:
      file.installments !== undefined && file.installments.length > 0
        ? `الأقساط المجدولة: ${String(file.installments.length)} قسط`
        : undefined,
    footerNote: opts?.footerNote ?? file.footerNote,
    qrPayload: `QAYYED|${file.reference}|${file.issued}|${file.partyName}`,
    customLogoUrl: opts?.customLogoUrl ?? file.customLogoDataUrl ?? null,
  });
}
