/**
 * Unified Report Export Hub for the Dashboard:
 * Supports 5 report types ("كشف حساب", "الصندوق", "الميزانية", "أعمار الديون", and Business-only "الجرد والإغلاق"),
 * period presets (today, week, month, custom range), and both formatted RTL PDF (`Sheet`) + Excel/CSV (UTF-8 BOM).
 */

import { csvCell } from '../../components/report/files';
import { Sheet, type SheetBand, type SheetCard, type SheetColumn } from '../../components/report/sheet';
import { minor, addAmounts, formatDisplayIn } from '../../domain/money';
import type { Budget, CashItem, LedgerEntry, Mode, Party } from '../../domain/types';
import { buildBudgetCsvBlob, buildBudgetSummaryText } from '../budgets/helpers';
import { budgetReport } from '../budgets/report';
import { budgetReportPdf } from '../budgets/reportFiles';
import { budgetProgress, type SpendingRow } from '../budgets/rules';
import { fullCurrencyName } from '../cashbook/flags';
import { isDebtCash, totalsFor } from '../cashbook/selectors';
import { liquidityFor, type InternalTransfer } from '../cashbook/extras';
import type { CurrencyExchange } from '../cashbook/exchange';
import {
  buildCashbookCsvBlob,
  buildCashbookPdfBlob,
  buildCashbookSummaryText,
  type ExportFormat,
} from '../cashbook/exportFiles';
import type { DailyClosing } from '../cashbook/closing';
import type { OpenDebt } from '../debts/selectors';
import { agingBucketsForCurrency } from './dashboardHelpers';

export type UnifiedReportKind = 'statement' | 'cashbook' | 'budget' | 'aging' | 'closing';
export type ExportPeriodPreset = 'today' | 'week' | 'month' | 'custom';

export interface PeriodRange {
  readonly start: string;
  readonly end: string;
  readonly label: string;
}

function shiftDays(iso: string, delta: number): string {
  const dt = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

export function resolvePeriodRange(
  preset: ExportPeriodPreset,
  today: string,
  customStart: string,
  customEnd: string,
): PeriodRange {
  if (preset === 'today') {
    return { start: today, end: today, label: 'اليوم (' + today + ')' };
  }
  if (preset === 'week') {
    const start = shiftDays(today, -6);
    return { start, end: today, label: 'آخر 7 أيام (' + start + ' — ' + today + ')' };
  }
  if (preset === 'month') {
    const start = today.slice(0, 8) + '01';
    return { start, end: today, label: 'هذا الشهر (' + start + ' — ' + today + ')' };
  }
  const s = customStart !== '' ? customStart : today.slice(0, 8) + '01';
  const e = customEnd !== '' ? customEnd : today;
  const start = s <= e ? s : e;
  const end = s <= e ? e : s;
  return { start, end, label: start + ' — ' + end };
}

export interface UnifiedExportInput {
  readonly kind: UnifiedReportKind;
  readonly format: ExportFormat;
  readonly currency: string;
  readonly period: PeriodRange;
  readonly today: string;
  readonly mode: Mode;
  readonly shopName: string;
  readonly registry: string | null;
  readonly partyId: string; // '' means all parties (for statement)
  readonly parties: readonly Party[];
  readonly entries: readonly LedgerEntry[];
  readonly openDebts: readonly OpenDebt[];
  readonly cashItems: readonly CashItem[];
  readonly transfers: readonly InternalTransfer[];
  readonly exchanges?: readonly CurrencyExchange[];
  readonly budgets: readonly Budget[];
  readonly closings: readonly DailyClosing[];
}

export interface UnifiedExportAsset {
  readonly blob: Blob;
  readonly fileName: string;
  readonly title: string;
  readonly summaryText: string;
}

function csvBlob(headers: readonly string[], rows: readonly (readonly string[])[]): Blob {
  const lines = [headers.map(csvCell).join(','), ...rows.map((r) => r.map(csvCell).join(','))];
  return new Blob(['\uFEFF' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
}

export async function buildUnifiedExportAsset(input: UnifiedExportInput): Promise<UnifiedExportAsset> {
  const curName = fullCurrencyName(input.currency);
  const brand = input.shopName.trim() !== '' ? input.shopName.trim() : 'قيّد';

  if (input.kind === 'cashbook') {
    const scoped = input.cashItems.filter(
      (item) =>
        item.currency === input.currency &&
        item.dateIso >= input.period.start &&
        item.dateIso <= input.period.end,
    );
    const scopedTransfers = input.transfers.filter(
      (tr) => tr.dateIso >= input.period.start && tr.dateIso <= input.period.end,
    );
    const scopedExchanges = (input.exchanges ?? []).filter(
      (ex) => ex.dateIso >= input.period.start && ex.dateIso <= input.period.end,
    );
    const t = totalsFor(scoped, input.currency);
    const liq = liquidityFor(scoped, input.currency, scopedTransfers, scopedExchanges);
    const summaryText = buildCashbookSummaryText({
      currency: input.currency,
      today: input.period.label,
      netMinor: t.netMinor,
      inMinor: t.inMinor,
      outMinor: t.outMinor,
      collectedMinor: t.collectedMinor,
      settledMinor: t.settledMinor,
      drawerMinor: liq.drawerMinor,
      nonCashMinor: liq.nonCashMinor,
    });
    if (input.format === 'csv') {
      return {
        blob: buildCashbookCsvBlob(scoped),
        fileName: `دفتر-الصندوق-${input.currency}-${input.period.start}.csv`,
        title: 'تقرير الصندوق',
        summaryText,
      };
    }
    const blob = await buildCashbookPdfBlob({
      items: scoped,
      currency: input.currency,
      today: input.today,
      netMinor: t.netMinor,
      inMinor: t.inMinor,
      outMinor: t.outMinor,
      collectedMinor: t.collectedMinor,
      settledMinor: t.settledMinor,
      drawerMinor: liq.drawerMinor,
      nonCashMinor: liq.nonCashMinor,
      activeCount: t.count,
      shopName: brand,
      registry: input.registry,
    });
    return {
      blob,
      fileName: `دفتر-الصندوق-${input.currency}-${input.period.start}.pdf`,
      title: 'تقرير الصندوق',
      summaryText,
    };
  }

  if (input.kind === 'budget') {
    const budget =
      input.budgets.find(
        (b) =>
          b.currency === input.currency &&
          b.period.start <= input.period.end &&
          b.period.end >= input.period.start,
      ) ?? input.budgets.find((b) => b.currency === input.currency);

    if (budget !== undefined) {
      const spendingRows: readonly SpendingRow[] = input.cashItems
        .filter(
          (item) =>
            !item.cancelled &&
            item.kind === 'EXPENSE' &&
            !isDebtCash(item) &&
            item.currency === budget.currency &&
            item.dateIso >= budget.period.start &&
            item.dateIso <= budget.period.end,
        )
        .map((item) => ({
          category: item.category,
          currency: item.currency,
          amountMinor: item.amountMinor,
          dateIso: item.dateIso,
        }));
      const progress = budgetProgress(budget, spendingRows, input.today);
      const report = budgetReport(budget, progress, input.today);
      const isBusiness = input.mode === 'business';
      const summaryText = buildBudgetSummaryText(budget, progress, isBusiness);
      if (input.format === 'csv') {
        return {
          blob: buildBudgetCsvBlob(report, isBusiness),
          fileName: `تقرير-الميزانية-${input.currency}-${input.today}.csv`,
          title: 'تقرير الميزانية',
          summaryText,
        };
      }
      const bytes = await budgetReportPdf(report, brand, input.registry);
      return {
        blob: new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
        fileName: `تقرير-الميزانية-${input.currency}-${input.today}.pdf`,
        title: 'تقرير الميزانية',
        summaryText,
      };
    }
    // No budget exists for this currency — emit an honest empty report.
    const emptyText = `تقرير الميزانية (${curName}) — ${input.period.label}\nلا توجد ميزانية مسجلة بهذه العملة حالياً.`;
    if (input.format === 'csv') {
      return {
        blob: csvBlob(['البند', 'المخطط', 'المصروف', 'المتبقي'], []),
        fileName: `تقرير-الميزانية-${input.currency}-${input.today}.csv`,
        title: 'تقرير الميزانية',
        summaryText: emptyText,
      };
    }
    const sheet = await Sheet.create(
      {
        brand,
        brandLine: input.registry,
        title: 'تقرير الميزانية',
        subtitle: curName,
        design: 'a4',
        headings: { summary: 'حالة الميزانية', table: 'بنود الميزانية' },
        facts: [
          { label: 'الفترة', value: input.period.label },
          { label: 'العملة', value: curName },
        ],
      },
      { pageLabel: 'صفحة', signature: brand, issue: input.today },
    );
    sheet.start([{ label: 'الحالة', value: 'لا توجد ميزانية', unit: curName, accent: 'ink' }]);
    const bytes = sheet.finish();
    return {
      blob: new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
      fileName: `تقرير-الميزانية-${input.currency}-${input.today}.pdf`,
      title: 'تقرير الميزانية',
      summaryText: emptyText,
    };
  }

  if (input.kind === 'aging') {
    const buckets = agingBucketsForCurrency(input.openDebts, input.parties, input.currency, input.today);
    let totalAll = minor(0);
    for (const b of buckets) totalAll = addAmounts(totalAll, b.totalMinor);
    const summaryLines = [
      `تقرير أعمار الديون (${curName}) — ${input.today}`,
      ...buckets.map((b) => `• ${b.label}: ${formatDisplayIn(input.currency, b.totalMinor)} ${curName}`),
      `الإجمالي: ${formatDisplayIn(input.currency, totalAll)} ${curName}`,
    ];
    const summaryText = summaryLines.join('\n');

    const tableRows: string[][] = [];
    for (const b of buckets) {
      for (const p of b.parties) {
        tableRows.push([
          b.label,
          p.partyName,
          p.phone ?? '—',
          String(p.debtCount),
          formatDisplayIn(input.currency, p.remainingMinor),
        ]);
      }
    }

    if (input.format === 'csv') {
      return {
        blob: csvBlob(['الفئة الزمنية', 'الاسم', 'الهاتف', 'عدد الديون', `المتبقي (${curName})`], tableRows),
        fileName: `أعمار-الديون-${input.currency}-${input.today}.csv`,
        title: 'تقرير أعمار الديون',
        summaryText,
      };
    }

    const sheet = await Sheet.create(
      {
        brand,
        brandLine: input.registry,
        title: 'تقرير أعمار الديون',
        subtitle: curName,
        design: 'a4',
        headings: { summary: 'توزيع الأعمار', table: 'تفاصيل الأطراف' },
        facts: [
          { label: 'التاريخ', value: input.today },
          { label: 'العملة', value: curName },
        ],
      },
      { pageLabel: 'صفحة', signature: brand, issue: input.today },
    );
    const cards: SheetCard[] = buckets.map((b) => ({
      label: b.label,
      value: formatDisplayIn(input.currency, b.totalMinor),
      unit: curName,
      accent: 'ink',
    }));
    sheet.start(cards);
    const columns: SheetColumn[] = [
      { title: 'الفئة', width: 88 },
      { title: 'الاسم', width: 170, align: 'right' },
      { title: 'الهاتف', width: 110 },
      { title: 'الديون', width: 62, numeric: true },
      { title: 'المتبقي', unit: curName, width: 110, numeric: true },
    ];
    sheet.table(
      columns,
      tableRows,
      tableRows.map(() => null),
      100,
    );
    const bands: SheetBand[] = [
      { label: 'الإجمالي', cells: { 4: `${formatDisplayIn(input.currency, totalAll)} ${curName}` } },
    ];
    sheet.bands(bands);
    const bytes = sheet.finish();
    return {
      blob: new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
      fileName: `أعمار-الديون-${input.currency}-${input.today}.pdf`,
      title: 'تقرير أعمار الديون',
      summaryText,
    };
  }

  if (input.kind === 'closing') {
    const scoped = input.closings.filter(
      (c) =>
        c.currency === input.currency && c.dateIso >= input.period.start && c.dateIso <= input.period.end,
    );
    const statusAr = (s: 'BALANCED' | 'SHORTAGE' | 'SURPLUS'): string =>
      s === 'BALANCED' ? 'مطابق' : s === 'SHORTAGE' ? 'عجز' : 'فائض';

    const rows = scoped.map((c) => {
      const last = c.revisions[c.revisions.length - 1];
      return [
        c.dateIso,
        last ? formatDisplayIn(c.currency, last.expectedMinor) : '0',
        last ? formatDisplayIn(c.currency, last.countedMinor) : '0',
        last ? formatDisplayIn(c.currency, last.differenceMinor) : '0',
        last ? statusAr(last.status) : '—',
        last?.note ?? '—',
      ];
    });
    const summaryText = [
      `تقرير الجرد والإغلاق (${curName}) — ${input.period.label}`,
      `عدد أيام الجرد: ${String(scoped.length)}`,
    ].join('\n');

    if (input.format === 'csv') {
      return {
        blob: csvBlob(['التاريخ', 'المتوقع', 'المعدود', 'الفرق', 'الحالة', 'ملاحظة'], rows),
        fileName: `تقرير-الجرد-والإغلاق-${input.currency}-${input.period.start}.csv`,
        title: 'تقرير الجرد والإغلاق',
        summaryText,
      };
    }

    const sheet = await Sheet.create(
      {
        brand,
        brandLine: input.registry,
        title: 'تقرير الجرد والإغلاق',
        subtitle: curName,
        design: 'a4',
        headings: { summary: 'ملخص الجرد', table: 'سجل الإغلاقات' },
        facts: [
          { label: 'الفترة', value: input.period.label },
          { label: 'العملة', value: curName },
          { label: 'أيام الجرد', value: String(scoped.length) },
        ],
      },
      { pageLabel: 'صفحة', signature: brand, issue: input.today },
    );
    sheet.start([{ label: 'أيام الجرد', value: String(scoped.length), unit: curName, accent: 'ink' }]);
    const columns: SheetColumn[] = [
      { title: 'التاريخ', width: 78 },
      { title: 'المتوقع', width: 92, numeric: true },
      { title: 'المعدود', width: 92, numeric: true },
      { title: 'الفرق', width: 84, numeric: true },
      { title: 'الحالة', width: 64 },
      { title: 'ملاحظة', width: 130, align: 'right' },
    ];
    sheet.table(
      columns,
      rows,
      rows.map(() => null),
      100,
    );
    const bytes = sheet.finish();
    return {
      blob: new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
      fileName: `تقرير-الجرد-والإغلاق-${input.currency}-${input.period.start}.pdf`,
      title: 'تقرير الجرد والإغلاق',
      summaryText,
    };
  }

  // Default: 'statement' ("كشف حساب")
  const partyById = new Map<string, Party>();
  for (const p of input.parties) partyById.set(p.id, p);
  const selectedParty = input.partyId !== '' ? (partyById.get(input.partyId) ?? null) : null;

  const scopedEntries = input.entries
    .filter(
      (e) =>
        e.currency === input.currency &&
        e.entryDate >= input.period.start &&
        e.entryDate <= input.period.end &&
        (selectedParty === null || e.partyId === selectedParty.id),
    )
    .slice()
    .sort((a, b) =>
      a.entryDate < b.entryDate ? -1 : a.entryDate > b.entryDate ? 1 : a.createdAt - b.createdAt,
    );

  const reversedIds = new Set<string>();
  for (const e of input.entries) {
    if (e.reversesEntryId !== null) reversedIds.add(e.reversesEntryId);
  }
  let totalDebt = minor(0);
  let totalReceivable = minor(0);
  let totalPayable = minor(0);
  let totalPaid = minor(0);
  const typeAr = (e: LedgerEntry): string =>
    e.type === 'REVERSAL'
      ? 'إلغاء'
      : e.type === 'PAYMENT'
        ? 'سداد'
        : e.side === 'RECEIVABLE'
          ? 'دين لك'
          : 'دين عليك';

  const rows = scopedEntries.map((e) => {
    const isCancelled = e.type === 'REVERSAL' || reversedIds.has(e.id);
    if (!isCancelled && e.type === 'DEBT') {
      totalDebt = addAmounts(totalDebt, e.amountMinor);
      if (e.side === 'RECEIVABLE') totalReceivable = addAmounts(totalReceivable, e.amountMinor);
      else totalPayable = addAmounts(totalPayable, e.amountMinor);
    }
    if (!isCancelled && e.type === 'PAYMENT') totalPaid = addAmounts(totalPaid, e.amountMinor);
    return [
      e.entryDate,
      partyById.get(e.partyId)?.name ?? '—',
      reversedIds.has(e.id) ? `${typeAr(e)} (ملغى)` : typeAr(e),
      e.description ?? e.reference,
      formatDisplayIn(e.currency, e.amountMinor),
    ];
  });

  const hasMixedSides = totalReceivable > 0 && totalPayable > 0;
  const subject = selectedParty !== null ? selectedParty.name : 'جميع الأطراف';
  const summaryText = [
    `كشف حساب — ${subject} (${curName})`,
    `الفترة: ${input.period.label}`,
    ...(hasMixedSides
      ? [
          `ديون لك: ${formatDisplayIn(input.currency, totalReceivable)} ${curName}`,
          `ديون عليك: ${formatDisplayIn(input.currency, totalPayable)} ${curName}`,
        ]
      : [`إجمالي الديون: ${formatDisplayIn(input.currency, totalDebt)} ${curName}`]),
    `إجمالي السداد: ${formatDisplayIn(input.currency, totalPaid)} ${curName}`,
  ].join('\n');

  if (input.format === 'csv') {
    return {
      blob: csvBlob(['التاريخ', 'الطرف', 'النوع', 'البيان', `المبلغ (${curName})`], rows),
      fileName: `كشف-حساب-${input.currency}-${input.period.start}.csv`,
      title: 'كشف حساب',
      summaryText,
    };
  }

  const sheet = await Sheet.create(
    {
      brand,
      brandLine: input.registry,
      title: 'كشف حساب',
      subtitle: `${subject} · ${curName}`,
      design: 'a4',
      headings: { summary: 'ملخص الحساب', table: 'الحركات' },
      facts: [
        { label: 'الفترة', value: input.period.label },
        { label: 'العملة', value: curName },
        { label: 'الحركات', value: String(scopedEntries.length) },
      ],
    },
    { pageLabel: 'صفحة', signature: brand, issue: input.today },
  );
  sheet.start([
    { label: 'الديون', value: formatDisplayIn(input.currency, totalDebt), unit: curName, accent: 'ink' },
    { label: 'السداد', value: formatDisplayIn(input.currency, totalPaid), unit: curName, accent: 'ink' },
  ]);
  const columns: SheetColumn[] = [
    { title: 'التاريخ', width: 78 },
    { title: 'الطرف', width: 130, align: 'right' },
    { title: 'النوع', width: 72 },
    { title: 'البيان', width: 150, align: 'right' },
    { title: 'المبلغ', unit: curName, width: 110, numeric: true },
  ];
  sheet.table(
    columns,
    rows,
    rows.map(() => null),
    100,
  );
  const bytes = sheet.finish();
  return {
    blob: new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' }),
    fileName: `كشف-حساب-${input.currency}-${input.period.start}.pdf`,
    title: 'كشف حساب',
    summaryText,
  };
}
