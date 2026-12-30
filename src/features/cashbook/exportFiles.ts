/**
 * Cashbook export builders and multi-channel delivery (download + native OS file share for WhatsApp,
 * Bluetooth, Nearby Share, AirDrop, etc.).
 *
 * Uses the app's shared RTL Arabic PDF engine (`Sheet`) so PDF exports render shaped Arabic text,
 * full Arabic currency names, summary cards, and transaction tables cleanly without external dependencies.
 */

import { saveBytes, type SaveOutcome } from '../../lib/download';
import {
  Sheet,
  type SheetBand,
  type SheetCard,
  type SheetColumn,
  type Tone,
} from '../../components/report/sheet';
import { type Minor, formatDisplayIn, formatMarkedIn } from '../../domain/money';
import type { CashItem } from '../../domain/types';
import { toCsv } from './export';
import { fullCurrencyName } from './flags';
import { feedOf } from './selectors';
import { isCashMethod, type CashMethod } from './store';
import { canShareFilesNatively, shareFileNatively } from '../../lib/nativeShare';
import { asciiFileName } from '../../lib/fileNames';

export type ExportFormat = 'pdf' | 'csv';
export type ShareOutcome = 'shared' | 'cancelled' | 'unsupported' | 'failed';

export interface CashbookPdfInput {
  readonly items: readonly CashItem[];
  readonly currency: string;
  readonly today: string;
  readonly netMinor: Minor;
  readonly inMinor: Minor;
  readonly outMinor: Minor;
  /** Debt collections in the window: cash that arrived, and not income. */
  readonly collectedMinor: Minor;
  /** Debt settlements in the window: cash that left, and not an expense. */
  readonly settledMinor: Minor;
  readonly drawerMinor: Minor;
  readonly nonCashMinor: Minor;
  readonly activeCount: number;
  readonly shopName: string;
  readonly registry: string | null;
}

const KIND_AR: Readonly<Record<CashItem['kind'], string>> = {
  INCOME: 'دخل',
  EXPENSE: 'مصروف',
};

const METHOD_AR: Readonly<Record<CashMethod, string>> = {
  cash: 'نقداً',
  transfer: 'تحويل بنكي',
  card: 'بطاقة',
  cheque: 'شيك',
  wallet: 'محفظة',
};

function methodLabel(item: CashItem): string {
  if (item.source === 'AUTO_CUSTOMER') return 'تحصيل عميل';
  if (item.source === 'AUTO_SUPPLIER') return 'سداد مورد';
  if (item.transactionType !== null && isCashMethod(item.transactionType)) {
    return METHOD_AR[item.transactionType];
  }
  return '—';
}

export function pdfFileName(today: string): string {
  return 'دفتر-الصندوق-' + today + '.pdf';
}

export function buildCashbookCsvBlob(items: readonly CashItem[]): Blob {
  return new Blob([toCsv(items)], { type: 'text/csv;charset=utf-8' });
}

export function buildCashbookSummaryText(input: {
  readonly currency: string;
  readonly today: string;
  readonly netMinor: Minor;
  readonly inMinor: Minor;
  readonly outMinor: Minor;
  readonly collectedMinor: Minor;
  readonly settledMinor: Minor;
  readonly drawerMinor: Minor;
  readonly nonCashMinor: Minor;
}): string {
  const curName = fullCurrencyName(input.currency);
  const lines = [
    `ملخص الصندوق (${curName}) — ${input.today}`,
    `الصافي: ${formatMarkedIn(input.currency, input.netMinor)} ${curName}`,
    `الدخل: ${formatDisplayIn(input.currency, input.inMinor)} ${curName}`,
    `المصروف: ${formatDisplayIn(input.currency, input.outMinor)} ${curName}`,
  ];
  // The drawer moved by this much without the shop earning or spending it: said next to the two figures it is missing
  // from, so the summary adds up for whoever reads it.
  if (input.collectedMinor > 0) {
    lines.push(
      `تحصيل ديون: ${formatDisplayIn(input.currency, input.collectedMinor)} ${curName} (ما تُحتسب دخل)`,
    );
  }
  if (input.settledMinor > 0) {
    lines.push(
      `سداد ديون: ${formatDisplayIn(input.currency, input.settledMinor)} ${curName} (ما تُحتسب مصروف)`,
    );
  }
  lines.push(`نقداً: ${formatDisplayIn(input.currency, input.drawerMinor)} ${curName}`);
  lines.push(`بنك: ${formatDisplayIn(input.currency, input.nonCashMinor)} ${curName}`);
  return lines.join('\n');
}

export async function buildCashbookPdfBlob(input: CashbookPdfInput): Promise<Blob> {
  const curName = fullCurrencyName(input.currency);
  const brand = input.shopName.trim() !== '' ? input.shopName.trim() : 'قيّد';
  const brandLine = input.registry !== null && input.registry.trim() !== '' ? input.registry.trim() : null;

  const sheet = await Sheet.create(
    {
      brand,
      brandLine,
      title: 'تقرير الصندوق',
      subtitle: curName,
      design: 'a4',
      headings: { summary: 'ملخص الصندوق', table: 'سجل الحركات' },
      facts: [
        { label: 'التاريخ', value: input.today },
        { label: 'العملة', value: curName },
        { label: 'عدد الحركات', value: String(input.activeCount) },
        // The header grows for these two: a collection is not income, and the sheet says so where the figures are.
        ...(input.collectedMinor > 0
          ? [{ label: 'تحصيل ديون', value: formatDisplayIn(input.currency, input.collectedMinor) }]
          : []),
        ...(input.settledMinor > 0
          ? [{ label: 'سداد ديون', value: formatDisplayIn(input.currency, input.settledMinor) }]
          : []),
      ],
    },
    {
      pageLabel: 'صفحة',
      signature: brand,
      issue: input.today,
    },
  );

  const cards: SheetCard[] = [
    {
      label: 'الدخل',
      value: formatDisplayIn(input.currency, input.inMinor),
      unit: curName,
      accent: 'ink',
    },
    {
      label: 'المصروف',
      value: formatDisplayIn(input.currency, input.outMinor),
      unit: curName,
      accent: 'ink',
    },
    {
      label: 'الصافي',
      value: formatMarkedIn(input.currency, input.netMinor),
      unit: curName,
      accent: 'ink',
    },
  ];
  sheet.start(cards);

  const lines = feedOf(input.items);
  const columns: SheetColumn[] = [
    { title: 'التاريخ', width: 76 },
    { title: 'النوع', width: 56 },
    { title: 'التصنيف', width: 146, align: 'right' },
    { title: 'الطريقة', width: 84 },
    { title: 'المبلغ', unit: curName, width: 108, numeric: true },
    { title: 'الحالة', width: 70 },
  ];

  const rows = lines.map((line) => {
    const item = line.item;
    const categoryText =
      item.partyName !== null && item.partyName.trim() !== ''
        ? `${item.category} — ${item.partyName}`
        : item.category;
    return [
      item.dateIso,
      KIND_AR[item.kind],
      categoryText,
      methodLabel(item),
      formatDisplayIn(item.currency, item.amountMinor),
      item.cancelled ? 'ملغاة' : 'نشطة',
    ];
  });

  const tones: (Tone | null)[] = lines.map((line) => (line.item.cancelled ? 'due' : null));
  const struck = lines.map((line) => line.item.cancelled);

  sheet.table(columns, rows, tones, 110, struck, [1, 2, 4]);

  const bands: SheetBand[] = [
    {
      label: 'صافي الصندوق',
      cells: {
        4: `${formatMarkedIn(input.currency, input.netMinor)} ${curName}`,
      },
    },
  ];
  sheet.bands(bands);

  sheet.block(
    'توزيع الرصيد:',
    [
      { label: 'نقداً', value: `${formatDisplayIn(input.currency, input.drawerMinor)} ${curName}` },
      { label: 'بنك', value: `${formatDisplayIn(input.currency, input.nonCashMinor)} ${curName}` },
    ],
    { label: 2, value: 4 },
  );

  const bytes = sheet.finish();
  return new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
}

export async function downloadBlobWithReason(blob: Blob, fileName: string): Promise<SaveOutcome> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return saveBytes(bytes, fileName, blob.type === '' ? 'application/octet-stream' : blob.type);
}

export async function downloadBlob(blob: Blob, fileName: string): Promise<boolean> {
  // This used to be a download anchor, which the Android WebView accepts and then writes nowhere: the screen said the
  // file was saved and the merchant found nothing. Every save in the app now goes through the one shared saver, which
  // knows the device's own filesystem and reports back where the file went.
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const outcome = await saveBytes(bytes, fileName, blob.type === '' ? 'application/octet-stream' : blob.type);
  return outcome.ok;
}

/**
 * Shares an exported PDF or CSV file directly using the device's native share sheet
 * (WhatsApp, Bluetooth, AirDrop, Nearby Share, Email, etc.).
 */
export async function shareExportFile(input: {
  readonly blob: Blob;
  readonly fileName: string;
  readonly title: string;
  readonly text: string;
}): Promise<ShareOutcome> {
  // On a phone the browser's share call does not exist at all, so the file goes through the system chooser instead.
  // Without this the statement arrived as a WhatsApp message with no document attached.
  if (canShareFilesNatively()) {
    const native = await shareFileNatively(input);
    if (native !== 'unsupported') return native;
  }
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.share !== 'function' ||
    typeof File === 'undefined'
  ) {
    return 'unsupported';
  }
  const cleanMime = input.blob.type.split(';')[0]?.trim() || 'application/octet-stream';
  const file = new File([input.blob], asciiFileName(input.fileName, 'document'), { type: cleanMime });
  const canShareFiles =
    typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;

  if (!canShareFiles) {
    return 'unsupported';
  }

  try {
    await navigator.share({
      files: [file],
      title: input.title,
      text: input.text,
    });
    return 'shared';
  } catch (err) {
    if (err instanceof Error) {
      if (err.name === 'AbortError') return 'cancelled';
      // Inside iframes or restricted desktop browsers, navigator.canShare returns true
      // while navigator.share throws NotAllowedError or TypeError.
      if (err.name === 'NotAllowedError' || err.name === 'TypeError') return 'unsupported';
    }
    return 'failed';
  }
}
