/**
 * High-Resolution WhatsApp Statement Card (PNG) Generator.
 *
 * Renders an instant, crisp 1080px-wide RTL financial summary image (`image/png` Blob) designed
 * for effortless reading inside WhatsApp without requiring the customer to download a PDF viewer.
 * Works offline on HTML5 Canvas using the active book's real data, custom logo or Qayyed mark,
 * Arabic Tafqeet, latest movements snapshot, upcoming installments, payment details, and QR code.
 */

import QRCode from 'qrcode';
import type { StatementFile } from '../../features/debts/statementFiles';
import type { UnifiedReportDocument } from './unifiedReportData';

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

function drawQrOnCanvas(ctx: CanvasRenderingContext2D, payload: string, x: number, y: number, size: number): void {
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
  const footerH = 176;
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

  // Header Banner (Navy->Purple or Print-Friendly clean white)
  ctx.save();
  roundRect(ctx, 24, 24, W - 48, headerH, 28);
  ctx.clip();
  if (spec.printFriendly) {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(24, 24, W - 48, headerH);
    ctx.fillStyle = '#1E3A5F';
    ctx.fillRect(24, 24 + headerH - 4, W - 48, 4);
  } else {
    const grad = ctx.createLinearGradient(W - 24, 24, 24, 24 + headerH);
    grad.addColorStop(0, '#1E3A5F');
    grad.addColorStop(0.55, '#3B2888');
    grad.addColorStop(1, '#6D28D9');
    ctx.fillStyle = grad;
    ctx.fillRect(24, 24, W - 48, headerH);
  }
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

  const headInk = spec.printFriendly ? '#0F172A' : '#FFFFFF';
  const headSub = spec.printFriendly ? '#475569' : '#DDD6FE';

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

  // Reference badge on top-left of header
  ctx.textAlign = 'left';
  ctx.fillStyle = headSub;
  ctx.font = `600 20px ${FONT}`;
  ctx.fillText(spec.reference, PAD, 96);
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

    ctx.fillStyle =
      kpi.accent === 'teal' ? '#0F766E' : kpi.accent === 'crimson' ? '#9F1239' : '#0F172A';
    ctx.font = `700 30px ${FONT}`;
    ctx.fillText(truncateText(ctx, kpi.value, cardW - 20), cx + cardW / 2, y + 84);

    ctx.fillStyle = '#64748B';
    ctx.font = `500 17px ${FONT}`;
    ctx.fillText(truncateText(ctx, kpi.unit, cardW - 24), cx + cardW / 2, y + 114);
  });
  y += kpiH;

  // Arabic Tafqeet bar
  if (hasTafqeet) {
    ctx.fillStyle = '#F5F3FF';
    roundRect(ctx, PAD, y, INNER, 50, 12);
    ctx.fill();
    ctx.strokeStyle = '#DDD6FE';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.fillStyle = '#4C1D95';
    ctx.font = `600 20px ${FONT}`;
    ctx.fillText(truncateText(ctx, `فقط: ${spec.tafqeet ?? ''}`, INNER - 36), W / 2, y + 32);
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
      ctx.fillText(
        `+ ${String(spec.extraRowsCount)} حركة إضافية متوفرة في كشف PDF الكامل`,
        W / 2,
        y + 30,
      );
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

  // Footer Verification Bar with QR
  const qrSize = 112;
  if (spec.qrPayload !== undefined && spec.qrPayload !== '') {
    drawQrOnCanvas(ctx, spec.qrPayload, PAD, y + 14, qrSize);
  }
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 22px ${FONT}`;
  ctx.fillText('التحقق من صحة الكشف عبر تطبيق قيّد', W - PAD, y + 58);
  ctx.fillStyle = '#64748B';
  ctx.font = `500 18px ${FONT}`;
  ctx.fillText('تم التصدير تلقائياً بدون إنترنت · أرقام محسوبة مباشرة من الدفتر', W - PAD, y + 94);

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
    period: doc.periodArabic,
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
