/**
 * Offline Mini Receipt Card PNG Generator ("سند قبض / صرف مصغّر").
 *
 * Renders a crisp RTL Arabic receipt card using HTML5 Canvas 2D with zero external dependencies,
 * matching Qayyed's visual identity (#1E3A5F -> #6D28D9 banner, clean white body, dark #1E3A5F numbers).
 */

import { currencyOf } from '../../domain/currencies';
import { formatIn, type Minor } from '../../domain/money';

export interface ReceiptCardData {
  readonly receiptType: 'receipt' | 'voucher'; // سند قبض | سند صرف
  readonly businessName: string;
  readonly partyName: string;
  readonly reference: string;
  readonly dateIso: string;
  readonly paidMinor: Minor;
  readonly remainingMinor?: Minor | null;
  readonly currency: string;
  readonly note?: string | null;
  readonly methodLabel?: string | null;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function formatArabicDate(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

/**
 * Generates an offline high-DPI PNG Blob of the Mini Receipt Card ("سند قبض / صرف").
 */
export async function renderReceiptCardPng(data: ReceiptCardData): Promise<{
  readonly blob: Blob;
  readonly dataUrl: string;
  readonly fileName: string;
}> {
  if (typeof document !== 'undefined' && typeof document.fonts?.ready?.then === 'function') {
    try {
      await document.fonts.ready;
    } catch {
      // proceed with fallback font
    }
  }

  const width = 760;
  const hasRemaining = data.remainingMinor !== undefined && data.remainingMinor !== null;
  const hasNote = Boolean(data.note && data.note.trim() !== '');
  const height = 740 + (hasRemaining ? 74 : 0) + (hasNote ? 60 : 0);
  const scale = 2;

  const canvas = document.createElement('canvas');
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    throw new Error('Canvas 2D context unavailable');
  }
  ctx.scale(scale, scale);

  const fontStack = 'Tajawal, "Segoe UI", Tahoma, sans-serif';
  const curName = currencyOf(data.currency)?.nameAr ?? data.currency;
  const isReceipt = data.receiptType === 'receipt';
  const titleText = isReceipt ? 'سند قبض' : 'سند صرف';
  const shopName = data.businessName.trim() !== '' ? data.businessName.trim() : 'تطبيق قيّد';

  // Outer light background
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, width, height);

  // Main card container
  const pad = 28;
  const cardW = width - pad * 2;
  const cardH = height - pad * 2;

  ctx.save();
  roundRectPath(ctx, pad, pad, cardW, cardH, 28);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();
  ctx.clip();

  // Top Header Gradient (#1E3A5F -> #6D28D9)
  const headerH = 190;
  const grad = ctx.createLinearGradient(pad + cardW, pad, pad, pad + headerH);
  grad.addColorStop(0, '#1E3A5F');
  grad.addColorStop(1, '#6D28D9');
  ctx.fillStyle = grad;
  ctx.fillRect(pad, pad, cardW, headerH);

  // Decorative subtle circles in banner
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.beginPath();
  ctx.arc(pad + 90, pad + 35, 95, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(pad + cardW - 40, pad + headerH + 20, 110, 0, Math.PI * 2);
  ctx.fill();

  // Right side: Brand & Shop Name
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 32px ${fontStack}`;
  ctx.fillText('قيّد · Qayyed', pad + cardW - 34, pad + 66);

  ctx.fillStyle = 'rgba(255,255,255,0.88)';
  ctx.font = `600 22px ${fontStack}`;
  ctx.fillText(shopName, pad + cardW - 34, pad + 106);

  // Receipt type badge on left of banner
  const badgeW = 166;
  const badgeH = 48;
  const badgeX = pad + 34;
  const badgeY = pad + 44;
  roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 24);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.38)';
  ctx.stroke();

  // Small semantic indicator dot inside badge
  ctx.beginPath();
  ctx.arc(badgeX + badgeW - 26, badgeY + badgeH / 2, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = isReceipt ? '#6EE7B7' : '#FCA5A5';
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 22px ${fontStack}`;
  ctx.fillText(titleText, badgeX + badgeW / 2 - 10, badgeY + 31);

  // Reference & Date strip inside bottom of banner
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.font = `600 17px ${fontStack}`;
  ctx.fillText(`رقم السند: ${data.reference}`, pad + cardW - 34, pad + 158);

  ctx.textAlign = 'left';
  ctx.fillText(`التاريخ: ${formatArabicDate(data.dateIso)}`, pad + 34, pad + 158);

  // Amount highlight box
  let y = pad + headerH + 34;
  const boxX = pad + 34;
  const boxW = cardW - 68;
  const boxH = 148;
  roundRectPath(ctx, boxX, y, boxW, boxH, 20);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#E2E8F0';
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748B';
  ctx.font = `700 19px ${fontStack}`;
  ctx.fillText(isReceipt ? 'المبلغ المستلم' : 'المبلغ المدفوع', pad + cardW / 2, y + 40);

  ctx.fillStyle = '#1E3A5F';
  ctx.font = `800 50px ${fontStack}`;
  ctx.fillText(formatIn(data.currency, data.paidMinor), pad + cardW / 2, y + 98);

  ctx.fillStyle = '#6D28D9';
  ctx.font = `700 20px ${fontStack}`;
  ctx.fillText(curName, pad + cardW / 2, y + 130);

  // Detail rows
  y += boxH + 30;
  const drawDetailRow = (label: string, val: string, accentDot?: string): void => {
    ctx.textAlign = 'right';
    ctx.fillStyle = '#64748B';
    ctx.font = `600 20px ${fontStack}`;
    let labelX = pad + cardW - 36;
    if (accentDot) {
      ctx.beginPath();
      ctx.arc(labelX - 5, y - 6, 5, 0, Math.PI * 2);
      ctx.fillStyle = accentDot;
      ctx.fill();
      labelX -= 18;
      ctx.fillStyle = '#64748B';
    }
    ctx.fillText(label, labelX, y);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#1E3A5F';
    ctx.font = `800 21px ${fontStack}`;
    ctx.fillText(val, pad + 36, y);

    // Subtle hairline separator
    ctx.beginPath();
    ctx.moveTo(pad + 36, y + 22);
    ctx.lineTo(pad + cardW - 36, y + 22);
    ctx.strokeStyle = '#F1F5F9';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    y += 62;
  };

  drawDetailRow(isReceipt ? 'استُلم من' : 'صُرف إلى', data.partyName);
  if (data.methodLabel && data.methodLabel.trim() !== '') {
    drawDetailRow('طريقة الدفع', data.methodLabel);
  }
  drawDetailRow('العملة', `${curName} (${data.currency})`);

  if (hasRemaining && data.remainingMinor !== undefined && data.remainingMinor !== null) {
    const remAbs = Math.abs(data.remainingMinor) as Minor;
    const remText =
      data.remainingMinor === 0
        ? '0 (مسدّد بالكامل)'
        : `${formatIn(data.currency, remAbs)} ${curName}`;
    drawDetailRow(
      'الرصيد المتبقي حالياً',
      remText,
      data.remainingMinor === 0 ? '#10B981' : '#F59E0B',
    );
  }

  if (hasNote && data.note) {
    const cleanNote = data.note.trim().slice(0, 64);
    drawDetailRow('البيان', cleanNote);
  }

  // Footer verification band
  const footerY = pad + cardH - 64;
  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(pad, footerY, cardW, 64);
  ctx.beginPath();
  ctx.moveTo(pad, footerY);
  ctx.lineTo(pad + cardW, footerY);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#64748B';
  ctx.font = `600 16px ${fontStack}`;
  ctx.fillText('تم الإصدار محلياً عبر تطبيق قيّد (Qayyed) — بدون إنترنت', pad + cardW / 2, footerY + 38);

  ctx.restore();

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b !== null) resolve(b);
      else reject(new Error('Failed to export PNG blob'));
    }, 'image/png');
  });

  const safeRef = data.reference.replace(/[^a-zA-Z0-9_-]/g, '');
  const fileName = `qayyed-receipt-${safeRef || Date.now()}.png`;
  return { blob, dataUrl, fileName };
}
