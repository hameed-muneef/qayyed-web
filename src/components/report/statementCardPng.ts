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
import { drawText } from './canvasBidi';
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
  readonly watermarkText?: string;
  readonly phone?: string;
  readonly activity?: string;
  readonly registry?: string;
  readonly mode?: 'business' | 'personal';
  readonly showSignature?: boolean;
  readonly showStamp?: boolean;
  readonly ownerName?: string;
  readonly signatureDataUrl?: string | null;
  readonly stampDataUrl?: string | null;
  readonly showBalanceConfirmation?: boolean;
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

/**
 * The amount in words, without the direction marker.
 *
 * The words line already sits beside the KPIs and the rows that carry the direction, so «(لك)» on the end of the
 * sentence is a second, glued-on answer to a question the card has already answered.
 */
function wordsWithoutDirection(text: string): string {
  return text.replace(/\s*\((?:لك|عليك)\)\s*$/u, '').trim();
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

function drawWatermarkOnCanvas(
  ctx: CanvasRenderingContext2D,
  text: string,
  centerX: number,
  centerY: number,
  maxWidth: number,
  font: string,
): void {
  const clean = text.trim();
  if (clean === '') return;
  ctx.save();
  ctx.translate(centerX, centerY);
  ctx.rotate((-28 * Math.PI) / 180);
  let size = 78;
  ctx.font = `900 ${String(size)}px ${font}`;
  const measured = ctx.measureText(clean).width;
  if (measured > maxWidth && measured > 0) {
    size = Math.max(36, Math.floor(size * (maxWidth / measured)));
    ctx.font = `900 ${String(size)}px ${font}`;
  }
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(30, 58, 95, 0.085)';
  drawText(ctx, clean, 0, 0);
  ctx.restore();
}

async function drawCardAuthFooter(
  ctx: CanvasRenderingContext2D,
  opts: {
    readonly pad: number;
    readonly width: number;
    readonly topY: number;
    readonly font: string;
    readonly qrPayload?: string;
    readonly showSignature?: boolean;
    readonly showStamp?: boolean;
    readonly mode?: 'business' | 'personal';
    readonly ownerName?: string;
    readonly signatureDataUrl?: string | null;
    readonly stampDataUrl?: string | null;
    readonly fallbackMeta?: string;
  },
): Promise<void> {
  const hasQr = opts.qrPayload !== undefined && opts.qrPayload !== '';
  const hasSig = opts.showSignature === true;
  const hasStamp = opts.mode === 'business' && opts.showStamp === true;

  if (!hasQr && !hasSig && !hasStamp) {
    if (opts.fallbackMeta !== undefined && opts.fallbackMeta !== '') {
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#94A3B8';
      ctx.font = `500 16px ${opts.font}`;
      drawText(ctx, opts.fallbackMeta, opts.width / 2, opts.topY + 28);
    }
    return;
  }

  // Top separator hairline
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(opts.pad, opts.topY);
  ctx.lineTo(opts.width - opts.pad, opts.topY);
  ctx.stroke();

  if (hasQr) {
    drawQrOnCanvas(ctx, opts.qrPayload!, opts.pad, opts.topY + 18, 108);
  }

  let rightCursor = opts.width - opts.pad;
  if (hasStamp) {
    const stampW = 166;
    const stampH = 96;
    const sx = rightCursor - stampW;
    const sy = opts.topY + 22;
    ctx.save();
    ctx.fillStyle = '#F8FAFC';
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 2;
    ctx.setLineDash([7, 5]);
    roundRect(ctx, sx, sy, stampW, stampH, 12);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    const stampImg = opts.stampDataUrl ? await loadImage(opts.stampDataUrl) : null;
    if (stampImg !== null) {
      ctx.drawImage(stampImg, sx + 38, sy + 8, stampW - 76, stampH - 16);
    } else {
      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#64748B';
      ctx.font = `700 18px ${opts.font}`;
      drawText(ctx, 'ختم المنشأة', sx + stampW / 2, sy + stampH / 2 + 6);
    }
    rightCursor = sx - 24;
  }

  if (hasSig) {
    const sigW = 240;
    const sx = rightCursor - sigW;
    const sy = opts.topY + 20;
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1E3A5F';
    ctx.font = `700 17px ${opts.font}`;
    drawText(ctx, opts.mode === 'personal' ? 'إعداد:' : 'توقيع المالك / المسؤول:', sx + sigW / 2, sy + 18);

    const sigImg = opts.signatureDataUrl ? await loadImage(opts.signatureDataUrl) : null;
    if (sigImg !== null) {
      ctx.drawImage(sigImg, sx + 32, sy + 24, sigW - 64, 52);
    } else if (opts.ownerName !== undefined && opts.ownerName.trim() !== '') {
      ctx.fillStyle = '#475569';
      ctx.font = `600 18px ${opts.font}`;
      drawText(ctx, truncateText(ctx, opts.ownerName.trim(), sigW - 16), sx + sigW / 2, sy + 60);
    }

    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(sx + 16, sy + 84);
    ctx.lineTo(sx + sigW - 16, sy + 84);
    ctx.stroke();
  }
}

async function renderCardCanvas(spec: CardSpec): Promise<Blob> {
  const W = 1080;
  const PAD = 56;
  const INNER = W - PAD * 2;
  const FONT = '"Tajawal", "Noto Sans Arabic", system-ui, -apple-system, sans-serif';

  const hasCounterparty = spec.counterpartyValue !== undefined && spec.counterpartyValue.trim() !== '';
  const tafqeet = spec.tafqeet !== undefined ? wordsWithoutDirection(spec.tafqeet) : '';
  const hasTafqeet = tafqeet !== '';
  const hasRows = spec.rows.length > 0;
  const hasInst = spec.installmentsNote !== undefined && spec.installmentsNote.trim() !== '';
  const hasFooterNote = spec.footerNote !== undefined && spec.footerNote.trim() !== '';
  const hasConfirm = spec.showBalanceConfirmation === true;
  const hasQr = spec.qrPayload !== undefined && spec.qrPayload !== '';
  const hasSig = spec.showSignature === true;
  const hasStamp = spec.mode === 'business' && spec.showStamp === true;
  const hasAuth = hasQr || hasSig || hasStamp;

  const headerContactParts = [
    spec.phone !== undefined && spec.phone.trim() !== '' ? spec.phone.trim() : '',
    spec.mode === 'business' && spec.registry !== undefined && spec.registry.trim() !== ''
      ? `سجل: ${spec.registry.trim()}`
      : '',
    spec.mode === 'business' && spec.activity !== undefined && spec.activity.trim() !== ''
      ? spec.activity.trim()
      : '',
  ].filter((s) => s !== '');
  const headerContactLine = headerContactParts.join('  ·  ');

  const headerH = headerContactLine !== '' ? 236 : 216;
  const counterpartyH = hasCounterparty ? 84 : 0;
  const kpiH = 156;
  const tafqeetH = hasTafqeet ? 68 : 0;
  const tableH = hasRows ? 76 + spec.rows.length * 60 + (spec.extraRowsCount > 0 ? 44 : 0) : 0;
  const instH = hasInst ? 64 : 0;
  const noteH = hasFooterNote ? 68 : 0;
  const confirmH = hasConfirm ? 96 : 0;
  const footerH = hasAuth ? 148 : 34;
  const H = headerH + 32 + counterpartyH + kpiH + tafqeetH + tableH + instH + noteH + confirmH + footerH + 48;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    throw new Error('canvas-unavailable');
  }

  // Outer Pearl Canvas
  ctx.fillStyle = spec.printFriendly ? '#FFFFFF' : '#F8FAFC';
  ctx.fillRect(0, 0, W, H);

  // Main Card Shell
  ctx.fillStyle = '#FFFFFF';
  roundRect(ctx, 24, 24, W - 48, H - 48, 28);
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Navy → Royal Purple gradient header (or clean white header when printFriendly is enabled)
  ctx.save();
  roundRect(ctx, 24, 24, W - 48, headerH, 28);
  ctx.clip();
  if (spec.printFriendly) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(24, 24, W - 48, headerH);
    ctx.fillStyle = '#1E3A5F';
    ctx.fillRect(24, 24, W - 48, 6);
    ctx.fillRect(24, 24 + headerH - 2, W - 48, 2);
  } else {
    const grad = ctx.createLinearGradient(24, 0, W - 24, 0);
    grad.addColorStop(0, '#6D28D9');
    grad.addColorStop(0.5, '#2E3272');
    grad.addColorStop(1, '#1A2E4C');
    ctx.fillStyle = grad;
    ctx.fillRect(24, 24, W - 48, headerH);
  }
  ctx.restore();

  const logoSrc = spec.customLogoUrl ?? '/icons/icon-192.png';
  const logoImg = (await loadImage(logoSrc)) ?? (await loadImage('/icons/icon-192.png'));
  {
    const lx = W - PAD - 96;
    const ly = 24 + Math.round((headerH - 96) / 2);
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, lx, ly, 96, 96, 20);
    ctx.fill();
    if (spec.printFriendly) {
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (logoImg !== null) {
      ctx.save();
      roundRect(ctx, lx + 8, ly + 8, 80, 80, 14);
      ctx.clip();
      ctx.drawImage(logoImg, lx + 8, ly + 8, 80, 80);
      ctx.restore();
    }
  }

  const headInk = spec.printFriendly ? '#1E3A5F' : '#FFFFFF';
  const headSub = spec.printFriendly ? '#64748B' : '#E2E8F8';
  const headSub2 = spec.printFriendly ? '#475569' : '#CBD5E1';

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = headInk;
  ctx.font = `800 34px ${FONT}`;
  drawText(ctx, truncateText(ctx, spec.shopName, 500), W - PAD - 118, 94);

  ctx.fillStyle = headSub;
  ctx.font = `600 21px ${FONT}`;
  drawText(ctx, truncateText(ctx, spec.title, 500), W - PAD - 118, 130);
  if (headerContactLine !== '') {
    ctx.fillStyle = headSub2;
    ctx.font = `500 18px ${FONT}`;
    drawText(ctx, truncateText(ctx, headerContactLine, 500), W - PAD - 118, 164);
  }

  // White rounded metadata pill box on left side of banner
  const metaBoxW = 360;
  const metaBoxH = 128;
  const metaBoxX = PAD;
  const metaBoxY = 24 + Math.round((headerH - metaBoxH) / 2);
  ctx.fillStyle = '#FFFFFF';
  roundRect(ctx, metaBoxX, metaBoxY, metaBoxW, metaBoxH, 18);
  ctx.fill();
  if (spec.printFriendly) {
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#1E3A5F';
  ctx.font = `800 19px ${FONT}`;
  drawText(
    ctx,
    truncateText(ctx, `رقم المستند: ${spec.reference}`, metaBoxW - 32),
    metaBoxX + metaBoxW - 18,
    metaBoxY + 34,
  );
  ctx.fillStyle = '#475569';
  ctx.font = `600 17px ${FONT}`;
  drawText(
    ctx,
    truncateText(ctx, `الفترة: ${spec.period}`, metaBoxW - 32),
    metaBoxX + metaBoxW - 18,
    metaBoxY + 68,
  );
  drawText(
    ctx,
    truncateText(ctx, `العملة: ${spec.currencyLabel}`, metaBoxW - 32),
    metaBoxX + metaBoxW - 18,
    metaBoxY + 102,
  );

  let y = 24 + headerH + 28;

  // Centered pale blue counterparty pill
  if (hasCounterparty) {
    ctx.direction = 'rtl';
    ctx.font = `700 22px ${FONT}`;
    const labelText = `${spec.counterpartyLabel ?? 'العميل'}: ${spec.counterpartyValue ?? ''}`;
    const pillW = Math.min(INNER, Math.max(240, ctx.measureText(labelText).width + 64));
    const pillX = (W - pillW) / 2;
    ctx.fillStyle = '#E8F0FA';
    roundRect(ctx, pillX, y + 6, pillW, 54, 27);
    ctx.fill();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#1E3A5F';
    drawText(ctx, truncateText(ctx, labelText, pillW - 36), W / 2, y + 41);
    y += counterpartyH;
  }

  // KPI Grid — 3 white colored-bottom cards + 4th Dark Navy hero card
  const kpiCount = Math.max(1, Math.min(4, spec.kpis.length));
  const gap = 18;
  const cardW = (INNER - gap * (kpiCount - 1)) / kpiCount;
  const bottomColors = ['#94A3B8', '#3B82F6', '#10B981'];
  spec.kpis.slice(0, kpiCount).forEach((kpi, idx) => {
    const isPrimary = idx === kpiCount - 1;
    const cx = W - PAD - cardW - idx * (cardW + gap);

    if (isPrimary) {
      const borderCol = kpi.accent === 'crimson' ? '#F87171' : kpi.accent === 'teal' ? '#34D399' : '#60A5FA';
      ctx.fillStyle = '#1B2D47';
      roundRect(ctx, cx, y, cardW, 134, 16);
      ctx.fill();
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 2.5;
      ctx.stroke();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#E2E8F0';
      ctx.font = `700 19px ${FONT}`;
      drawText(ctx, truncateText(ctx, kpi.label, cardW - 24), cx + cardW / 2, y + 36);

      ctx.fillStyle = kpi.accent === 'crimson' ? '#FC8181' : kpi.accent === 'teal' ? '#6EE7B7' : '#FFFFFF';
      ctx.font = `800 32px ${FONT}`;
      drawText(ctx, truncateText(ctx, kpi.value, cardW - 20), cx + cardW / 2, y + 82);

      ctx.fillStyle = '#CBD5E1';
      ctx.font = `500 17px ${FONT}`;
      drawText(ctx, truncateText(ctx, kpi.unit, cardW - 24), cx + cardW / 2, y + 114);
    } else {
      ctx.fillStyle = '#FFFFFF';
      roundRect(ctx, cx, y, cardW, 134, 16);
      ctx.fill();
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = bottomColors[idx % bottomColors.length]!;
      roundRect(ctx, cx + 4, y + 128, cardW - 8, 6, 3);
      ctx.fill();

      ctx.textAlign = 'center';
      ctx.fillStyle = '#64748B';
      ctx.font = `700 19px ${FONT}`;
      drawText(ctx, truncateText(ctx, kpi.label, cardW - 24), cx + cardW / 2, y + 36);

      ctx.fillStyle = kpi.accent === 'teal' ? '#0F766E' : kpi.accent === 'crimson' ? '#9F1239' : '#0F172A';
      ctx.font = `800 30px ${FONT}`;
      drawText(ctx, truncateText(ctx, kpi.value, cardW - 20), cx + cardW / 2, y + 82);

      ctx.fillStyle = '#64748B';
      ctx.font = `500 17px ${FONT}`;
      drawText(ctx, truncateText(ctx, kpi.unit, cardW - 24), cx + cardW / 2, y + 112);
    }
  });
  y += kpiH;

  // Arabic Tafqeet bar — white rounded card with purple right accent
  if (hasTafqeet) {
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, PAD, y, INNER, 52, 12);
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = spec.printFriendly ? '#1E3A5F' : '#6D28D9';
    roundRect(ctx, W - PAD - 8, y + 2, 8, 48, 4);
    ctx.fill();

    ctx.textAlign = 'right';
    ctx.fillStyle = '#1E3A5F';
    ctx.font = `700 20px ${FONT}`;
    drawText(ctx, truncateText(ctx, `المبلغ كتابةً: ${tafqeet}`, INNER - 44), W - PAD - 24, y + 33);
    y += tafqeetH;
  }

  // Latest Movements Table
  if (hasRows) {
    if (spec.printFriendly) {
      ctx.fillStyle = '#FFFFFF';
      roundRect(ctx, PAD, y, INNER, 52, 12);
      ctx.fill();
      ctx.strokeStyle = '#1E3A5F';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = '#1E3A5F';
    } else {
      ctx.fillStyle = '#1E3A5F';
      roundRect(ctx, PAD, y, INNER, 52, 12);
      ctx.fill();
      ctx.fillStyle = '#FFFFFF';
    }

    ctx.font = `700 19px ${FONT}`;
    ctx.textAlign = 'right';
    drawText(ctx, 'التاريخ', W - PAD - 20, y + 33);
    drawText(ctx, 'البيان', W - PAD - 170, y + 33);
    ctx.textAlign = 'center';
    drawText(ctx, 'المبلغ', PAD + 260, y + 33);
    drawText(ctx, 'الرصيد', PAD + 95, y + 33);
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
      drawText(ctx, row.date, W - PAD - 18, y + 36);

      ctx.fillStyle = row.tone === 'cancelled' ? '#94A3B8' : '#0F172A';
      ctx.font = `600 19px ${FONT}`;
      drawText(ctx, truncateText(ctx, row.desc, 430), W - PAD - 170, y + 36);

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
      drawText(ctx, row.amount, PAD + 260, y + 36);

      ctx.fillStyle = '#0F172A';
      ctx.font = `700 20px ${FONT}`;
      drawText(ctx, row.balance, PAD + 95, y + 36);
      y += 60;
    });

    if (spec.extraRowsCount > 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#64748B';
      ctx.font = `500 18px ${FONT}`;
      drawText(ctx, `+ ${String(spec.extraRowsCount)} حركة إضافية متوفرة في كشف PDF الكامل`, W / 2, y + 30);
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
    drawText(ctx, truncateText(ctx, spec.installmentsNote ?? '', INNER - 36), W - PAD - 18, y + 31);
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
    drawText(ctx, truncateText(ctx, spec.footerNote ?? '', INNER - 36), W - PAD - 18, y + 33);
    y += noteH;
  }

  // Balance Confirmation strip (statement option)
  if (hasConfirm) {
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, PAD, y, INNER, 78, 12);
    ctx.fill();
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1E3A5F';
    ctx.font = `700 17px ${FONT}`;
    drawText(
      ctx,
      'إقرار مطابقة الرصيد: أقرّ بصحة الرصيد والحركات الموضحة أعلاه حتى تاريخ الإصدار.',
      W - PAD - 18,
      y + 28,
    );
    ctx.fillStyle = '#64748B';
    ctx.font = `500 16px ${FONT}`;
    drawText(ctx, 'توقيع العميل / المستلم:', W - PAD - 18, y + 60);
    ctx.strokeStyle = '#94A3B8';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(W - PAD - 410, y + 62);
    ctx.lineTo(W - PAD - 190, y + 62);
    ctx.moveTo(PAD + 20, y + 62);
    ctx.lineTo(PAD + 190, y + 62);
    ctx.stroke();
    drawText(ctx, 'التاريخ:', PAD + 245, y + 60);
    y += confirmH;
  }

  // Footer authentication block (QR + Signature + Business Stamp)
  await drawCardAuthFooter(ctx, {
    pad: PAD,
    width: W,
    topY: y + 4,
    font: FONT,
    qrPayload: spec.qrPayload,
    showSignature: spec.showSignature,
    showStamp: spec.showStamp,
    mode: spec.mode,
    ownerName: spec.ownerName,
    signatureDataUrl: spec.signatureDataUrl,
    stampDataUrl: spec.stampDataUrl,
  });

  // Diagonal semi-transparent watermark (drawn cleanly over the card shell)
  if (spec.watermarkText !== undefined && spec.watermarkText.trim() !== '') {
    drawWatermarkOnCanvas(ctx, spec.watermarkText, W / 2, H * 0.52, INNER * 0.88, FONT);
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

  const headerContactParts = [
    doc.beneficiary.phone.trim(),
    doc.mode === 'business' && doc.beneficiary.registry.trim() !== ''
      ? `سجل: ${doc.beneficiary.registry.trim()}`
      : '',
    doc.mode === 'business' && doc.beneficiary.activity.trim() !== '' ? doc.beneficiary.activity.trim() : '',
  ].filter((s) => s !== '');
  const headerContactLine = headerContactParts.join('  ·  ');

  const hasTafqeet =
    doc.options.showTafqeet !== false &&
    section.headlineTafqeet !== undefined &&
    section.headlineTafqeet.trim() !== '';
  const hasFooterNote = doc.options.footerNote !== undefined && doc.options.footerNote.trim() !== '';
  const hasAuth =
    doc.options.showQr || doc.options.showSignature || (doc.mode === 'business' && doc.options.showStamp);
  const printFriendly = doc.options.printFriendly === true;

  const headerH = headerContactLine !== '' ? 228 : 204;
  const heroH = 148;
  const tafqeetH = hasTafqeet ? 64 : 0;
  const segCount = Math.min(4, aging.segments.length);
  const agingTableH = 38 + 48 + segCount * 54 + 50;
  const listH = aging.hidePartyNames
    ? 86
    : topRows.length > 0
      ? 56 + topRows.length * 60 + (extraCount > 0 ? 40 : 0)
      : 78;
  const noteH = hasFooterNote ? 68 : 0;
  const footerH = hasAuth ? 148 : 54;
  const H = 24 + headerH + 28 + heroH + tafqeetH + 18 + agingTableH + 34 + listH + noteH + 22 + footerH + 40;

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('canvas-unavailable');

  // Outer backdrop + shell
  ctx.fillStyle = printFriendly ? '#FFFFFF' : '#F8FAFC';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#FFFFFF';
  roundRect(ctx, 24, 24, W - 48, H - 48, 28);
  ctx.fill();
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Navy → Royal Purple gradient header (or calm white header when printFriendly is enabled)
  ctx.save();
  roundRect(ctx, 24, 24, W - 48, headerH, 28);
  ctx.clip();
  if (printFriendly) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(24, 24, W - 48, headerH);
    ctx.fillStyle = '#1E3A5F';
    ctx.fillRect(24, 24, W - 48, 6);
    ctx.fillRect(24, 24 + headerH - 2, W - 48, 2);
  } else {
    const grad = ctx.createLinearGradient(24, 0, W - 24, 0);
    grad.addColorStop(0, '#6D28D9');
    grad.addColorStop(0.5, '#2E3272');
    grad.addColorStop(1, '#1A2E4C');
    ctx.fillStyle = grad;
    ctx.fillRect(24, 24, W - 48, headerH);
  }
  ctx.restore();

  const logoSrc = doc.options.customLogoDataUrl ?? '/icons/icon-192.png';
  const logoImg = (await loadImage(logoSrc)) ?? (await loadImage('/icons/icon-192.png'));
  {
    const lx = W - PAD - 92;
    const ly = 24 + Math.round((headerH - 92) / 2);
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, lx, ly, 92, 92, 20);
    ctx.fill();
    if (printFriendly) {
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    if (logoImg !== null) {
      ctx.save();
      roundRect(ctx, lx + 7, ly + 7, 78, 78, 14);
      ctx.clip();
      ctx.drawImage(logoImg, lx + 7, ly + 7, 78, 78);
      ctx.restore();
    }
  }

  const headInk = printFriendly ? '#1E3A5F' : '#FFFFFF';
  const headSub = printFriendly ? '#64748B' : '#E2E8F8';
  const headSub2 = printFriendly ? '#475569' : '#CBD5E1';
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = headInk;
  ctx.font = `800 32px ${FONT}`;
  drawText(ctx, truncateText(ctx, doc.beneficiary.entityName, 500), W - PAD - 114, 92);
  ctx.fillStyle = headSub;
  ctx.font = `600 22px ${FONT}`;
  drawText(ctx, 'تقرير أعمار الديون', W - PAD - 114, 128);
  if (headerContactLine !== '') {
    ctx.fillStyle = headSub2;
    ctx.font = `500 17px ${FONT}`;
    drawText(ctx, truncateText(ctx, headerContactLine, 500), W - PAD - 114, 162);
  }

  const metaBoxW = 360;
  const metaBoxH = 128;
  const metaBoxX = PAD;
  const metaBoxY = 24 + Math.round((headerH - metaBoxH) / 2);
  ctx.fillStyle = '#FFFFFF';
  roundRect(ctx, metaBoxX, metaBoxY, metaBoxW, metaBoxH, 18);
  ctx.fill();
  if (printFriendly) {
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.stroke();
  }
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#1E3A5F';
  ctx.font = `800 18px ${FONT}`;
  drawText(
    ctx,
    truncateText(ctx, `رقم التقرير: ${doc.reportNumber}`, metaBoxW - 32),
    metaBoxX + metaBoxW - 18,
    metaBoxY + 34,
  );
  ctx.fillStyle = '#475569';
  ctx.font = `600 16px ${FONT}`;
  drawText(
    ctx,
    truncateText(ctx, `الفترة: ${formatReadableArabicPeriod(doc.periodArabic)}`, metaBoxW - 32),
    metaBoxX + metaBoxW - 18,
    metaBoxY + 68,
  );
  drawText(
    ctx,
    truncateText(ctx, `العملة: ${section.currencyHeaderLabel}`, metaBoxW - 32),
    metaBoxX + metaBoxW - 18,
    metaBoxY + 102,
  );

  let y = 24 + headerH + 28;

  // Hero 2-col Summary: Receivable (white w/ emerald bottom bar) vs Payable (Dark Navy hero)
  const colGap = 18;
  const colW = (INNER - colGap) / 2;
  const drawHeroBox = (
    x: number,
    label: string,
    val: string,
    meta: string,
    accent: string,
    isDark: boolean,
  ): void => {
    ctx.fillStyle = isDark ? '#1B2D47' : '#FFFFFF';
    roundRect(ctx, x, y, colW, heroH - 10, 16);
    ctx.fill();
    ctx.strokeStyle = isDark ? '#F87171' : '#E2E8F0';
    ctx.lineWidth = isDark ? 2.5 : 1.5;
    ctx.stroke();
    if (!isDark) {
      ctx.fillStyle = '#10B981';
      roundRect(ctx, x + 4, y + heroH - 16, colW - 8, 6, 3);
      ctx.fill();
    }

    ctx.textAlign = 'center';
    ctx.fillStyle = isDark ? '#E2E8F0' : '#475569';
    ctx.font = `700 20px ${FONT}`;
    drawText(ctx, label, x + colW / 2, y + 38);

    ctx.fillStyle = isDark ? '#FC8181' : accent;
    ctx.font = `800 36px ${FONT}`;
    drawText(ctx, truncateText(ctx, val, colW - 48), x + colW / 2, y + 86);

    ctx.fillStyle = isDark ? '#CBD5E1' : '#64748B';
    ctx.font = `500 18px ${FONT}`;
    drawText(ctx, meta, x + colW / 2, y + 116);
  };

  drawHeroBox(
    PAD + colW + colGap,
    `ديون لك (${section.currencyName})`,
    aging.receivableTotalText,
    formatArabicCount(aging.receivableCount, aging.receivableUnitLabel),
    '#0F766E',
    false,
  );
  drawHeroBox(
    PAD,
    `ديون عليك (${section.currencyName})`,
    aging.payableTotalText,
    formatArabicCount(aging.payableCount, aging.payableUnitLabel),
    '#9F1239',
    true,
  );

  y += heroH;
  if (hasTafqeet) {
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, PAD, y, INNER, 50, 12);
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = printFriendly ? '#1E3A5F' : '#6D28D9';
    roundRect(ctx, W - PAD - 8, y + 2, 8, 46, 4);
    ctx.fill();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1E3A5F';
    ctx.font = `700 19px ${FONT}`;
    drawText(
      ctx,
      truncateText(ctx, `المبلغ كتابةً: ${wordsWithoutDirection(section.headlineTafqeet ?? '')}`, INNER - 44),
      W - PAD - 24,
      y + 32,
    );
    y += tafqeetH;
  }
  y += 18;

  // Structured Monochrome Aging Schedule Table (matches PDF & Preview)
  ctx.textAlign = 'right';
  ctx.fillStyle = '#1E3A5F';
  ctx.font = `700 21px ${FONT}`;
  drawText(ctx, 'جدول أعمار المستحقات', W - PAD, y + 24);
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

  // Unified Deep Navy header (outlined when printFriendly)
  if (printFriendly) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(PAD, y, INNER, headH);
    ctx.strokeStyle = '#1E3A5F';
    ctx.lineWidth = 2;
    ctx.strokeRect(PAD, y, INNER, headH);
    ctx.fillStyle = '#1E3A5F';
  } else {
    ctx.fillStyle = '#1E3A5F';
    ctx.fillRect(PAD, y, INNER, headH);
    ctx.fillStyle = '#FFFFFF';
  }
  ctx.font = `700 17px ${FONT}`;
  ctx.textAlign = 'center';
  drawText(ctx, 'النسبة', colShareLeft + colShareW / 2, y + 31);
  drawText(ctx, `المبلغ (${section.currencyName})`, colAmtLeft + colAmtW / 2, y + 31);
  drawText(ctx, 'الحالة', colTagLeft + colTagW / 2, y + 31);
  ctx.textAlign = 'right';
  drawText(ctx, 'الفئة الزمنية', colRangeLeft + colRangeW - 18, y + 31);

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
    drawText(ctx, `${String(pct)}%`, colShareLeft + colShareW - 14, ry + 34);

    // Amount
    ctx.textAlign = 'center';
    ctx.fillStyle = seg.totalMinor > 0 ? '#1E3A5F' : '#94A3B8';
    ctx.font = `800 19px ${FONT}`;
    drawText(ctx, truncateText(ctx, seg.totalText, colAmtW - 16), colAmtLeft + colAmtW / 2, ry + 34);

    // Status text (no color dot or hue)
    ctx.fillStyle = '#475569';
    ctx.font = `600 17px ${FONT}`;
    drawText(ctx, seg.tag, colTagLeft + colTagW / 2, ry + 34);

    // Range
    ctx.textAlign = 'right';
    ctx.fillStyle = '#0F172A';
    ctx.font = `700 18px ${FONT}`;
    drawText(ctx, seg.label, colRangeLeft + colRangeW - 18, ry + 34);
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
  drawText(ctx, totalMinor > 0 ? '100%' : '0%', colShareLeft + colShareW / 2, fy + 32);
  drawText(
    ctx,
    truncateText(ctx, formatIn(section.currency, minor(totalMinor)), colAmtW - 16),
    colAmtLeft + colAmtW / 2,
    fy + 32,
  );
  drawText(ctx, '—', colTagLeft + colTagW / 2, fy + 32);
  ctx.textAlign = 'right';
  drawText(ctx, 'الإجمالي', colRangeLeft + colRangeW - 18, fy + 32);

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
    drawText(ctx, 'ملخص بالأرقام فقط — تم إخفاء أسماء العملاء للخصوصية', W / 2, y + 42);
    y += 86;
  } else if (topRows.length > 0) {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#1E3A5F';
    ctx.font = `700 20px ${FONT}`;
    drawText(ctx, 'أبرز الحسابات المفتوحة', W - PAD, y + 26);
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
      drawText(ctx, truncateText(ctx, row.partyName, 360), W - PAD - 20, y + 33);

      ctx.fillStyle = '#64748B';
      ctx.font = `500 16px ${FONT}`;
      drawText(ctx, truncateText(ctx, row.bucketLabel, 240), W - PAD - 400, y + 33);

      ctx.textAlign = 'left';
      ctx.fillStyle = '#1E3A5F';
      ctx.font = `800 20px ${FONT}`;
      drawText(ctx, row.remainingText, PAD + 20, y + 33);

      y += 60;
    }
    if (extraCount > 0) {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#64748B';
      ctx.font = `600 16px ${FONT}`;
      drawText(ctx, `+ ${String(extraCount)} حساب إضافي في التقرير التفصيلي PDF`, W / 2, y + 24);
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
    drawText(ctx, 'لا توجد مستحقات مفتوحة بهذه العملة', W / 2, y + 38);
    y += 78;
  }

  if (hasFooterNote) {
    ctx.fillStyle = '#F8FAFC';
    roundRect(ctx, PAD, y, INNER, 52, 12);
    ctx.fill();
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#334155';
    ctx.font = `500 18px ${FONT}`;
    drawText(ctx, truncateText(ctx, doc.options.footerNote ?? '', INNER - 36), W - PAD - 18, y + 33);
    y += noteH;
  }

  // Footer authentication block (QR + Signature + Business Stamp)
  await drawCardAuthFooter(ctx, {
    pad: PAD,
    width: W,
    topY: y + 4,
    font: FONT,
    qrPayload: doc.options.showQr ? doc.qrPayload : undefined,
    showSignature: doc.options.showSignature,
    showStamp: doc.options.showStamp,
    mode: doc.mode,
    ownerName: doc.beneficiary.ownerName,
    signatureDataUrl: doc.options.signatureDataUrl,
    stampDataUrl: doc.options.stampDataUrl,
    fallbackMeta: `صدر بتاريخ: ${doc.issueDateArabic}  ·  ${doc.reportNumber}`,
  });

  // Diagonal semi-transparent watermark
  if (doc.options.showWatermark === true) {
    const wmText =
      section.watermarkText !== undefined && section.watermarkText.trim() !== ''
        ? section.watermarkText.trim()
        : doc.beneficiary.entityName.trim() !== ''
          ? doc.beneficiary.entityName.trim()
          : 'قيّد • Qayyed';
    drawWatermarkOnCanvas(ctx, wmText, W / 2, H * 0.52, INNER * 0.88, FONT);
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
    watermarkText:
      doc.options.showWatermark === true
        ? section.watermarkText !== undefined && section.watermarkText.trim() !== ''
          ? section.watermarkText.trim()
          : doc.beneficiary.entityName.trim() !== ''
            ? doc.beneficiary.entityName.trim()
            : 'قيّد • Qayyed'
        : undefined,
    phone: doc.beneficiary.phone,
    activity: doc.beneficiary.activity,
    registry: doc.beneficiary.registry,
    mode: doc.mode,
    showSignature: doc.options.showSignature,
    showStamp: doc.options.showStamp,
    ownerName: doc.beneficiary.ownerName,
    signatureDataUrl: doc.options.signatureDataUrl ?? null,
    stampDataUrl: doc.options.stampDataUrl ?? null,
    showBalanceConfirmation: doc.options.showBalanceConfirmation === true,
  });
}

/** Generate a high-resolution WhatsApp PNG summary card directly for a Party `StatementFile`. */
export async function generateStatementCardPng(
  file: StatementFile,
  opts?: {
    readonly customLogoUrl?: string | null;
    readonly footerNote?: string;
    readonly watermarkText?: string;
    readonly phone?: string;
    readonly showSignature?: boolean;
    readonly showStamp?: boolean;
    readonly showBalanceConfirmation?: boolean;
    readonly ownerName?: string;
    readonly signatureDataUrl?: string | null;
    readonly stampDataUrl?: string | null;
    readonly mode?: 'business' | 'personal';
  },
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
    watermarkText: opts?.watermarkText,
    phone: opts?.phone,
    mode: opts?.mode,
    showSignature: opts?.showSignature,
    showStamp: opts?.showStamp,
    showBalanceConfirmation: opts?.showBalanceConfirmation,
    ownerName: opts?.ownerName,
    signatureDataUrl: opts?.signatureDataUrl ?? null,
    stampDataUrl: opts?.stampDataUrl ?? null,
  });
}
