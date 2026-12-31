/**
 * Offline Mini Receipt Card PNG Generator ("سند قبض / صرف مصغّر").
 *
 * Renders a crisp RTL Arabic receipt card using HTML5 Canvas 2D with zero external dependencies,
 * matching Qayyed's visual identity (#1E3A5F -> #6D28D9 banner, clean white body, dark #1E3A5F numbers).
 */

import { currencyOf } from '../../domain/currencies';
import { formatIn, type Minor } from '../../domain/money';

export interface ReceiptCardData {
  readonly receiptType: 'receipt' | 'voucher' | 'debt_receivable' | 'debt_payable';
  readonly businessName: string;
  readonly partyName: string;
  readonly partyPhone?: string | null;
  readonly reference: string;
  readonly dateIso: string;
  readonly dueDateIso?: string | null;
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

/** The slice of the 2D context this file needs, so the drawing can be checked without a canvas. */
export interface TextContext {
  measureText(text: string): { width: number };
  fillText(text: string, x: number, y: number): void;
  textAlign: CanvasTextAlign;
  direction: CanvasDirection;
}

/** One stretch of a string in a single script: Arabic reads right to left, everything else left to right. */
export interface ScriptRun {
  readonly text: string;
  readonly ltr: boolean;
}

const ARABIC_LETTER = /[\u0621-\u064A]/;

/**
 * Split a string into the runs that must each keep their own direction: «50,000 ريال يمني» is a Latin run and an Arabic
 * run, and «D-000002» is one Latin run.
 */
export function splitScriptRuns(text: string): readonly ScriptRun[] {
  const runs: ScriptRun[] = [];
  let current = '';
  let currentLtr = false;
  for (const character of text) {
    const arabic = ARABIC_LETTER.test(character);
    const latin = /[A-Za-z0-9]/.test(character);
    // Spaces and punctuation belong to the run they sit in: a space between two Arabic words must not split them.
    if (arabic || latin) {
      const ltr = latin;
      if (current !== '' && ltr !== currentLtr) {
        runs.push({ text: current, ltr: currentLtr });
        current = '';
      }
      currentLtr = ltr;
    }
    current += character;
  }
  if (current !== '') runs.push({ text: current, ltr: currentLtr });
  return runs;
}

/**
 * Draw a left-to-right run character by character, so the canvas cannot reorder it.
 *
 * This WebView's canvas reverses any run carrying Latin letters or hyphens while the context direction is rtl, and it
 * does not honour the LTR isolate characters: a receipt for 2026-12-31 came out «6202-12-13» and a reference D-000002
 * came out «200000-D», and both were baked into the PNG a customer receives. Placing the characters at measured
 * positions makes the order on the paper the order given here, whatever the canvas thinks about direction.
 */
export function drawLtrRun(ctx: TextContext, text: string, x: number, y: number): number {
  const previousAlign = ctx.textAlign;
  const previousDirection = ctx.direction;
  ctx.textAlign = 'left';
  ctx.direction = 'ltr';
  let cursor = x;
  for (const character of text) {
    ctx.fillText(character, cursor, y);
    cursor += ctx.measureText(character).width;
  }
  ctx.textAlign = previousAlign;
  ctx.direction = previousDirection;
  return cursor - x;
}

/** The width a string takes when it is drawn run by run. */
export function measureMixed(ctx: TextContext, text: string): number {
  return splitScriptRuns(text).reduce((total, run) => total + ctx.measureText(run.text).width, 0);
}

/**
 * Draw a string that mixes Arabic with Latin letters, digits or hyphens, keeping each run in its own direction.
 *
 * `x` is the left edge of the whole string. The runs are laid out left to right physically, and the Arabic runs are
 * right-aligned inside their own slot, which is the order an Arabic reader expects: «ريال يمني» then its figure.
 */
export function drawMixedText(
  ctx: TextContext,
  text: string,
  x: number,
  y: number,
): { readonly width: number } {
  const runs = splitScriptRuns(text);
  const widths = runs.map((run) => ctx.measureText(run.text).width);
  const total = widths.reduce((sum, width) => sum + width, 0);
  const previousAlign = ctx.textAlign;
  const previousDirection = ctx.direction;
  let cursor = x;
  runs.forEach((run, index) => {
    const width = widths[index] ?? 0;
    if (run.ltr) {
      drawLtrRun(ctx, run.text, cursor, y);
    } else {
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillText(run.text, cursor + width, y);
    }
    cursor += width;
  });
  ctx.textAlign = previousAlign;
  ctx.direction = previousDirection;
  return { width: total };
}

/**
 * A date as it must read: day-month-year, in that order, with no bidi isolate characters.
 *
 * The isolates were there to make the run read left to right, and this WebView's canvas ignored them - so the run was
 * drawn reversed instead. The order is now the drawer's job (drawLtrRun), not the string's.
 */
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
  const hasDueDate = Boolean(data.dueDateIso && data.dueDateIso.trim() !== '');
  const hasMethod = Boolean(data.methodLabel && data.methodLabel.trim() !== '');
  const hasRemaining = data.remainingMinor !== undefined && data.remainingMinor !== null;
  const hasNote = Boolean(data.note && data.note.trim() !== '');
  const extraRows = (hasDueDate ? 1 : 0) + (hasMethod ? 1 : 0) + (hasRemaining ? 1 : 0) + (hasNote ? 1 : 0);
  const height = 650 + extraRows * 64;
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
  const isDebt = data.receiptType === 'debt_receivable' || data.receiptType === 'debt_payable';
  const isPositive = data.receiptType === 'receipt' || data.receiptType === 'debt_receivable';
  const titleText =
    data.receiptType === 'receipt'
      ? 'سند قبض'
      : data.receiptType === 'voucher'
        ? 'سند صرف'
        : data.receiptType === 'debt_receivable'
          ? 'إيصال دين'
          : 'إشعار دين';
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

  // Calm Executive White Header with thin navy top accent
  const headerH = 190;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(pad, pad, cardW, headerH);
  ctx.fillStyle = '#1E3A5F';
  ctx.fillRect(pad, pad, cardW, 8);
  ctx.fillStyle = '#E2E8F0';
  ctx.fillRect(pad, pad + headerH - 2, cardW, 2);

  // Right side: Brand & Shop Name
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#1E3A5F';
  ctx.font = `800 32px ${fontStack}`;
  {
    const brand = 'قيّد · Qayyed';
    const brandWidth = measureMixed(ctx, brand);
    drawMixedText(ctx, brand, pad + cardW - 34 - brandWidth, pad + 66);
  }

  ctx.fillStyle = '#475569';
  ctx.font = `600 22px ${fontStack}`;
  ctx.fillText(shopName, pad + cardW - 34, pad + 106);

  // Receipt type badge on left of banner
  const badgeW = isDebt ? 182 : 166;
  const badgeH = 48;
  const badgeX = pad + 34;
  const badgeY = pad + 44;
  roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 24);
  ctx.fillStyle = '#F8FAFC';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#CBD5E1';
  ctx.stroke();

  // Small semantic indicator dot inside badge
  ctx.beginPath();
  ctx.arc(badgeX + badgeW - 26, badgeY + badgeH / 2, 5.5, 0, Math.PI * 2);
  ctx.fillStyle = isDebt ? (isPositive ? '#1D4ED8' : '#9F1239') : isPositive ? '#0F766E' : '#9F1239';
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#1E3A5F';
  ctx.font = `800 22px ${fontStack}`;
  ctx.fillText(titleText, badgeX + badgeW / 2 - 10, badgeY + 31);

  // Reference & Date strip inside bottom of header
  ctx.textAlign = 'right';
  ctx.fillStyle = '#64748B';
  ctx.font = `600 17px ${fontStack}`;
  const referenceLabel = `${isDebt ? 'رقم الإيصال' : 'رقم السند'}:`;
  const referenceRight = pad + cardW - 34;
  ctx.fillText(referenceLabel, referenceRight, pad + 158);
  // The reference is a Latin run: placed to the left of its label, one character at a time.
  const referenceWidth = ctx.measureText(data.reference).width;
  drawLtrRun(
    ctx,
    data.reference,
    referenceRight - ctx.measureText(referenceLabel).width - 10 - referenceWidth,
    pad + 158,
  );

  // The date, left of its own label, in the order it must appear.
  const dateText = formatArabicDate(data.dateIso);
  const dateWidth = drawLtrRun(ctx, dateText, pad + 34, pad + 158);
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillText('التاريخ:', pad + 34 + dateWidth + 8 + ctx.measureText('التاريخ:').width, pad + 158);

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
  ctx.fillText(
    isDebt ? 'قيمة الدين' : isPositive ? 'المبلغ المستلم' : 'المبلغ المدفوع',
    pad + cardW / 2,
    y + 40,
  );

  ctx.fillStyle = '#1E3A5F';
  ctx.font = `800 50px ${fontStack}`;
  ctx.fillText(formatIn(data.currency, data.paidMinor), pad + cardW / 2, y + 98);

  ctx.fillStyle = '#6D28D9';
  ctx.font = `700 20px ${fontStack}`;
  {
    const currencyLine = `${curName} (${data.currency})`;
    const lineWidth = measureMixed(ctx, currencyLine);
    drawMixedText(ctx, currencyLine, pad + cardW / 2 - lineWidth / 2, y + 130);
  }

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

    ctx.fillStyle = '#1E3A5F';
    ctx.font = `800 21px ${fontStack}`;
    drawMixedText(ctx, val, pad + 36, y);

    // Subtle hairline separator
    ctx.beginPath();
    ctx.moveTo(pad + 36, y + 22);
    ctx.lineTo(pad + cardW - 36, y + 22);
    ctx.strokeStyle = '#F1F5F9';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    y += 62;
  };

  drawDetailRow(
    isDebt ? (isPositive ? 'مسجّل على' : 'مسجّل لصالح') : isPositive ? 'استُلم من' : 'صُرف إلى',
    data.partyName,
  );
  if (hasMethod && data.methodLabel) {
    drawDetailRow('طريقة الدفع', data.methodLabel);
  }
  drawDetailRow('العملة', `${curName} (${data.currency})`);
  if (hasDueDate && data.dueDateIso) {
    drawDetailRow('تاريخ الاستحقاق', formatArabicDate(data.dueDateIso.trim()), '#D97706');
  }

  if (hasRemaining && data.remainingMinor !== undefined && data.remainingMinor !== null) {
    const remAbs = Math.abs(data.remainingMinor) as Minor;
    const remText =
      data.remainingMinor === 0 ? '0 (مسدّد بالكامل)' : `${formatIn(data.currency, remAbs)} ${curName}`;
    drawDetailRow(
      isDebt ? 'إجمالي الرصيد الحالي' : 'الرصيد المتبقي حالياً',
      remText,
      data.remainingMinor === 0 ? '#10B981' : isDebt ? '#1D4ED8' : '#F59E0B',
    );
  }

  if (hasNote && data.note) {
    const cleanNote = data.note.trim().slice(0, 64);
    drawDetailRow('البيان', cleanNote);
  }

  ctx.restore();

  const dataUrl = canvas.toDataURL('image/png');
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b !== null) resolve(b);
      else reject(new Error('Failed to export PNG blob'));
    }, 'image/png');
  });

  const safeRef = data.reference.replace(/[^a-zA-Z0-9_-]/g, '');
  // Arabic on the phone, same reason as the PDF: the merchant searches for the file by the name he recognises.
  const filePrefix = isDebt ? 'إيصال-دين' : 'صورة-سند';
  const fileName = `${filePrefix}-${safeRef || String(Date.now())}.png`;
  return { blob, dataUrl, fileName };
}
