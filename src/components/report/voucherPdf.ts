/**
 * Instant Offline A5 Payment / Receipt Voucher PDF Engine ("سند قبض / سند صرف").
 *
 * Reuses Qayyed's embedded Arabic fonts (Noto Sans Arabic + Tajawal) and deterministic RTL
 * tokenizer from `unifiedPdf.ts`, producing a crisp print-ready A5 Portrait RTL voucher with:
 *  - Deep Navy (#1E3A5F) -> Primary Purple (#6D28D9) header banner with Qayyed mark & voucher number
 *  - Highlighted amount box in exact Minor-formatted currency
 *  - Structured detail rows (Party, Date, Method, Currency, Remaining Balance, Note)
 *  - Verification QR code, Receiver / Accountant signature lines, and dotted Business Stamp frame
 */

import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { currencyOf } from '../../domain/currencies';
import { formatIn, type Minor } from '../../domain/money';
import type { ReceiptCardData } from './receiptCard';
import { loadPdfAssets, tokenizeRtlPdfLine } from './unifiedPdf';

type Rgb = readonly [number, number, number];

const C = {
  navy: [30, 58, 95] as Rgb,
  ink: [15, 23, 42] as Rgb,
  slate700: [51, 65, 85] as Rgb,
  muted: [100, 116, 139] as Rgb,
  border: [226, 232, 240] as Rgb,
  slateBg: [248, 250, 252] as Rgb,
  white: [255, 255, 255] as Rgb,
  // Color strictly reserved for monetary figures (receipt positive vs payment negative)
  ok: [15, 118, 110] as Rgb,
  danger: [159, 18, 57] as Rgb,
} as const;

function formatArabicDate(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}-${parts[1]}-${parts[0]}`;
}

export interface VoucherPdfResult {
  readonly bytes: Uint8Array;
  readonly fileName: string;
}

export async function generateVoucherPdf(data: ReceiptCardData): Promise<VoucherPdfResult> {
  const assets = await loadPdfAssets();
  const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a5', compress: true });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 24;
  const usableW = pageW - margin * 2;
  const rightEdge = pageW - margin;

  let hasNoto = false;
  let hasTajawal = false;
  let hasBold = false;

  if (assets.notoArabicB64 !== null) {
    doc.addFileToVFS('noto_arabic_regular.ttf', assets.notoArabicB64);
    doc.addFont('noto_arabic_regular.ttf', 'NotoArabic', 'normal');
    hasNoto = true;
  }
  if (assets.regularFontB64 !== null) {
    doc.addFileToVFS('tajawal_regular.ttf', assets.regularFontB64);
    doc.addFont('tajawal_regular.ttf', 'Tajawal', 'normal');
    hasTajawal = true;
  }
  if (assets.boldFontB64 !== null) {
    doc.addFileToVFS('tajawal_bold.ttf', assets.boldFontB64);
    doc.addFont('tajawal_bold.ttf', 'Tajawal', 'bold');
    hasBold = true;
  }

  const setRunFont = (kind: 'arabic' | 'latin', weight: 'normal' | 'bold', size: number): void => {
    if (kind === 'arabic' && hasNoto) {
      doc.setFont('NotoArabic', 'normal');
    } else if (hasTajawal) {
      doc.setFont('Tajawal', weight === 'bold' && hasBold ? 'bold' : 'normal');
    } else {
      doc.setFont('helvetica', weight);
    }
    doc.setFontSize(size);
  };

  const measureLine = (text: string, size: number, weight: 'normal' | 'bold'): number => {
    const tokens = tokenizeRtlPdfLine(text);
    let total = 0;
    for (const tok of tokens) {
      if (tok.kind === 'space') {
        setRunFont('latin', weight, size);
        total += doc.getTextWidth(' ');
      } else {
        setRunFont(tok.kind, weight, size);
        total += doc.getTextWidth(tok.text);
      }
    }
    return total;
  };

  const drawRtl = (
    text: string,
    x: number,
    y: number,
    size: number,
    weight: 'normal' | 'bold',
    color: Rgb,
    align: 'right' | 'center' | 'left' = 'right',
  ): void => {
    const tokens = tokenizeRtlPdfLine(text);
    if (tokens.length === 0) return;
    doc.setTextColor(color[0], color[1], color[2]);
    const totalW = measureLine(text, size, weight);
    let cursor = align === 'right' ? x : align === 'center' ? x + totalW / 2 : x + totalW;
    for (const tok of tokens) {
      if (tok.kind === 'space') {
        setRunFont('latin', weight, size);
        cursor -= doc.getTextWidth(' ');
        continue;
      }
      setRunFont(tok.kind, weight, size);
      const w = doc.getTextWidth(tok.text);
      cursor -= w;
      if (tok.kind === 'arabic' && weight === 'bold' && hasNoto) {
        doc.setDrawColor(color[0], color[1], color[2]);
        doc.setLineWidth(size * 0.014);
        if (typeof doc.setLineJoin === 'function') {
          doc.setLineJoin('round');
        }
        doc.text(tok.text, cursor, y, { renderingMode: 'fillThenStroke' });
      } else {
        doc.text(tok.text, cursor, y);
      }
    }
  };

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
  const curName = currencyOf(data.currency)?.nameAr ?? data.currency;
  const shopName = data.businessName.trim() !== '' ? data.businessName.trim() : 'تطبيق قيّد';

  // Full white page canvas with subtle frame
  doc.setFillColor(C.white[0], C.white[1], C.white[2]);
  doc.rect(0, 0, pageW, pageH, 'F');

  // Calm Executive White Header with thin navy top strip
  const bannerH = 92;
  doc.setFillColor(C.white[0], C.white[1], C.white[2]);
  doc.rect(0, 0, pageW, bannerH, 'F');
  doc.setFillColor(C.navy[0], C.navy[1], C.navy[2]);
  doc.rect(0, 0, pageW, 4, 'F');
  doc.setDrawColor(C.border[0], C.border[1], C.border[2]);
  doc.setLineWidth(1);
  doc.line(margin, bannerH, rightEdge, bannerH);

  // Logo mark if available
  let brandRightX = rightEdge;
  if (assets.logoDataUrl !== null) {
    try {
      doc.addImage(assets.logoDataUrl, 'PNG', rightEdge - 36, 18, 36, 36);
      brandRightX = rightEdge - 46;
    } catch {
      // skip logo if unavailable in test env
    }
  }

  drawRtl('قيّد · Qayyed', brandRightX, 34, 15, 'bold', C.navy, 'right');
  drawRtl(shopName, brandRightX, 52, 10, 'normal', C.muted, 'right');

  // Clean neutral voucher type badge on left side of header
  const badgeW = 88;
  const badgeH = 26;
  doc.setFillColor(C.navy[0], C.navy[1], C.navy[2]);
  doc.roundedRect(margin, 20, badgeW, badgeH, 6, 6, 'F');
  drawRtl(titleText, margin + badgeW / 2, 37, 11, 'bold', C.white, 'center');

  // Reference & Date strip inside bottom of header
  drawRtl(
    `${isDebt ? 'رقم الإيصال' : 'رقم السند'}: ${data.reference}`,
    rightEdge,
    78,
    8.5,
    'normal',
    C.muted,
    'right',
  );
  drawRtl(`التاريخ: ${formatArabicDate(data.dateIso)}`, margin, 78, 8.5, 'normal', C.muted, 'left');

  // Highlighted Amount Box
  let y = bannerH + 22;
  const amtBoxH = 74;
  doc.setFillColor(C.slateBg[0], C.slateBg[1], C.slateBg[2]);
  doc.setDrawColor(C.border[0], C.border[1], C.border[2]);
  doc.setLineWidth(1);
  doc.roundedRect(margin, y, usableW, amtBoxH, 10, 10, 'FD');

  drawRtl(
    isDebt ? 'قيمة الدين' : isPositive ? 'المبلغ المستلم' : 'المبلغ المدفوع',
    pageW / 2,
    y + 20,
    9.5,
    'bold',
    C.muted,
    'center',
  );
  drawRtl(
    formatIn(data.currency, data.paidMinor),
    pageW / 2,
    y + 48,
    22,
    'bold',
    isPositive ? C.ok : C.danger,
    'center',
  );
  drawRtl(`${curName} (${data.currency})`, pageW / 2, y + 64, 9.5, 'normal', C.muted, 'center');

  // Detail rows table
  y += amtBoxH + 20;
  const drawDetailRow = (label: string, value: string, valueColor: Rgb = C.navy): void => {
    drawRtl(label, rightEdge - 6, y, 9.5, 'normal', C.muted, 'right');
    drawRtl(value, margin + 6, y, 10, 'bold', valueColor, 'left');

    doc.setDrawColor(241, 245, 249);
    doc.setLineWidth(0.8);
    doc.line(margin, y + 11, rightEdge, y + 11);
    y += 28;
  };

  drawDetailRow(
    isDebt ? (isPositive ? 'مسجّل على' : 'مسجّل لصالح') : isPositive ? 'استُلم من' : 'صُرف إلى',
    data.partyName,
  );
  if (data.methodLabel && data.methodLabel.trim() !== '') {
    drawDetailRow('طريقة الدفع', data.methodLabel.trim());
  }
  drawDetailRow('العملة', `${curName} (${data.currency})`);
  if (data.dueDateIso && data.dueDateIso.trim() !== '') {
    drawDetailRow('تاريخ الاستحقاق', formatArabicDate(data.dueDateIso.trim()), C.navy);
  }

  if (data.remainingMinor !== undefined && data.remainingMinor !== null) {
    const remAbs = Math.abs(data.remainingMinor) as Minor;
    const remText =
      data.remainingMinor === 0 ? '0 (مسدّد بالكامل)' : `${formatIn(data.currency, remAbs)} ${curName}`;
    drawDetailRow(
      isDebt ? 'إجمالي الرصيد الحالي' : 'الرصيد المتبقي',
      remText,
      data.remainingMinor === 0 ? C.ok : C.navy,
    );
  }

  if (data.note && data.note.trim() !== '') {
    drawDetailRow('البيان', data.note.trim().slice(0, 68));
  }

  // Footer verification block (QR + Signature + Dotted Stamp Box)
  const footerY = pageH - 122;
  doc.setDrawColor(C.border[0], C.border[1], C.border[2]);
  doc.setLineWidth(0.8);
  doc.line(margin, footerY, rightEdge, footerY);

  // QR Code (Left side)
  try {
    const qrPayload = `QAYYED|${data.receiptType.toUpperCase()}|${data.reference}|${data.dateIso}|${data.currency}|${String(data.paidMinor)}`;
    const qrDataUrl = await QRCode.toDataURL(qrPayload, {
      margin: 1,
      width: 96,
      color: { dark: '#1E3A5F', light: '#FFFFFF' },
    });
    doc.addImage(qrDataUrl, 'PNG', margin, footerY + 12, 58, 58);
    drawRtl('رمز التحقق', margin + 29, footerY + 80, 7.5, 'normal', C.muted, 'center');
  } catch {
    // ignore QR in environments without canvas
  }

  // Stamp Box (Center)
  const stampX = pageW / 2 - 44;
  doc.setDrawColor(148, 163, 184);
  doc.setLineDashPattern([3, 3], 0);
  doc.roundedRect(stampX, footerY + 16, 88, 52, 6, 6, 'S');
  doc.setLineDashPattern([], 0);
  drawRtl('ختم المنشأة', pageW / 2, footerY + 45, 8.5, 'normal', C.muted, 'center');

  // Signature line (Right side)
  drawRtl('توقيع المسؤول / المستلم', rightEdge, footerY + 26, 8.5, 'bold', C.navy, 'right');
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.7);
  doc.line(rightEdge - 108, footerY + 64, rightEdge, footerY + 64);

  const out = doc.output('arraybuffer');
  const safeRef = data.reference.replace(/[^a-zA-Z0-9_-]/g, '');
  // Arabic on the phone: the name he reads in his file manager, next to the statement and the report.
  const pdfPrefix =
    data.receiptType === 'receipt'
      ? 'سند-قبض'
      : data.receiptType === 'voucher'
        ? 'سند-صرف'
        : data.receiptType === 'debt_receivable'
          ? 'إيصال-دين'
          : 'إشعار-دين';
  const fileName = `${pdfPrefix}-${safeRef || String(Date.now())}.pdf`;
  return { bytes: new Uint8Array(out), fileName };
}
