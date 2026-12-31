/**
 * Unified Report Data Engine ("نظام تصدير التقارير وكشوفات الحساب الموحد").
 *
 * Single Source of Truth:
 *  - Every amount is computed from real stored books (`cashItems`, `entries`, `openDebts`, `budgets`, `closings`)
 *    strictly using integer `Minor` arithmetic (`src/domain/money.ts`).
 *  - Multi-currency reports keep each currency in its own independent `UnifiedCurrencySection` — currencies
 *    are NEVER added together.
 *  - Adapts automatically to `business` vs `personal` mode (beneficiary metadata & stamp visibility).
 */

import { reversedEntryIds } from '../../domain/ledger';
import { addAmounts, minor, subtractAmounts, type Minor, formatDisplayIn } from '../../domain/money';
import type { Budget, CashItem, LedgerEntry, Mode, Party } from '../../domain/types';
import { budgetProgress, type SpendingRow } from '../../features/budgets/rules';
import type { DailyClosing } from '../../features/cashbook/closing';
import { liquidityFor, type InternalTransfer } from '../../features/cashbook/extras';
import type { CurrencyExchange } from '../../features/cashbook/exchange';
import { fullCurrencyName } from '../../features/cashbook/flags';
import { isDebtCash, totalsFor } from '../../features/cashbook/selectors';
import type { DebtInstallment } from '../../features/debts/installments';
import type { OpenDebt } from '../../features/debts/selectors';
import { agingBucketsForCurrency } from '../../features/home/dashboardHelpers';
import { amountInArabicWords } from './arabicTafqeet';
import { csvCell } from './files';

export type UnifiedReportKind =
  | 'statement'
  | 'cashbook'
  | 'budget'
  | 'aging'
  | 'closing'
  | 'comprehensive'
  | 'executive'
  | 'debts_intelligence'
  | 'closure_intelligence';

export type ExportPeriodPreset = 'today' | 'week' | 'month' | 'custom';
export type ExportFileFormat = 'pdf' | 'xlsx' | 'png' | 'csv';
export type IndicatorTone = 'ok' | 'warn' | 'orange' | 'danger';

export interface UnifiedExportOptions {
  readonly showSignature: boolean;
  readonly showStamp: boolean;
  readonly showQr: boolean;
  readonly printFriendly?: boolean;
  readonly showWatermark?: boolean;
  readonly showTafqeet?: boolean;
  readonly includeCancelled?: boolean;
  readonly showBalanceConfirmation?: boolean;
  readonly hidePartyNames?: boolean;
  readonly footerNote?: string;
  readonly customLogoDataUrl?: string | null;
  readonly stampDataUrl?: string | null;
  readonly signatureDataUrl?: string | null;
}

export interface PeriodRange {
  readonly start: string;
  readonly end: string;
  readonly label: string;
}

export interface BeneficiaryInfo {
  readonly mode: Mode;
  readonly heading: string;
  readonly entityName: string;
  readonly ownerName: string;
  readonly activity: string;
  readonly phone: string;
  readonly registry: string;
  readonly accountTypeLabel: string;
  readonly statusLabel: string;
}

export interface ExecutiveKpiCard {
  readonly id: 'balance' | 'income' | 'expense' | 'netflow';
  readonly label: string;
  readonly amountText: string;
  readonly currencyName: string;
  readonly sign: 'plus' | 'minus' | 'neutral';
  readonly badge?: { readonly label: string; readonly tone: IndicatorTone };
}

export interface BudgetTableRow {
  readonly category: string;
  readonly budgetedMinor: Minor;
  readonly spentMinor: Minor;
  readonly remainingMinor: Minor;
  readonly budgetedText: string;
  readonly spentText: string;
  readonly remainingText: string;
  readonly percentText: string;
  readonly statusLabel: string;
  readonly statusTone: IndicatorTone;
}

export interface BudgetSectionData {
  readonly budgetName: string | null;
  readonly periodLabel: string | null;
  readonly rows: readonly BudgetTableRow[];
  readonly totalBudgetedText: string;
  readonly totalSpentText: string;
  readonly totalRemainingText: string;
  readonly totalPercentText: string;
  readonly totalStatusLabel: string;
  readonly totalStatusTone: IndicatorTone;
}

export interface AgingSegmentData {
  readonly id: 'd0' | 'd30' | 'd60' | 'd90';
  readonly label: string;
  readonly tag: string;
  readonly totalMinor: Minor;
  readonly totalText: string;
  readonly tone: IndicatorTone;
  readonly partyCount: number;
}

export interface AgingPartyRow {
  readonly bucketLabel: string;
  readonly partyName: string;
  readonly phone: string;
  readonly debtCount: number;
  readonly remainingText: string;
  readonly tone: IndicatorTone;
}

export interface AgingSectionData {
  readonly segments: readonly AgingSegmentData[];
  readonly receivableTotalText: string;
  readonly receivableCount: number;
  readonly payableTotalText: string;
  readonly payableCount: number;
  readonly receivableUnitLabel: string;
  readonly payableUnitLabel: string;
  readonly partyRows: readonly AgingPartyRow[];
  readonly hidePartyNames?: boolean;
}

export interface MovementTableRow {
  readonly dateIso: string;
  readonly refCode: string;
  readonly description: string;
  readonly accountOrCategory: string;
  readonly amountText: string;
  readonly sign: 'plus' | 'minus' | 'neutral';
  readonly runningBalanceText: string;
  readonly cancelled: boolean;
}

export interface ClosingTableRow {
  readonly dateIso: string;
  readonly expectedText: string;
  readonly countedText: string;
  readonly differenceText: string;
  readonly statusLabel: string;
  readonly statusTone: IndicatorTone;
  readonly note: string;
}

export interface PartySummaryRow {
  readonly partyId: string;
  readonly partyName: string;
  readonly totalDebtsText: string;
  readonly totalPaidText: string;
  readonly netBalanceText: string;
  readonly directionLabel: string;
  readonly tone: IndicatorTone;
}

export interface PartySummaryTotal {
  readonly totalDebtsText: string;
  readonly totalPaidText: string;
  readonly netBalanceText: string;
  readonly directionLabel: string;
  readonly tone: IndicatorTone;
}

export interface ExpenseCategoryRow {
  readonly category: string;
  readonly count: number;
  readonly amountText: string;
  readonly percentText: string;
}

export interface InstallmentReportRow {
  readonly label: string;
  readonly dueDateIso: string;
  readonly amountText: string;
  readonly statusLabel: string;
  readonly tone: IndicatorTone;
  readonly note: string;
}

export interface UnifiedCurrencySection {
  readonly currency: string;
  readonly currencyName: string;
  readonly currencyHeaderLabel: string;
  readonly kpisHeading: string;
  readonly kpis: readonly ExecutiveKpiCard[];
  /**
   * The debt cash the period carried, named on its own line under the cash figures. «إجمالي الدخل» no longer holds it
   * (the sale was recorded when the debt was created), so a reader adding up the money that came in would be short by
   * exactly this amount unless the report says where it went.
   */
  readonly debtCashText: string | null;
  readonly headlineTafqeet?: string;
  readonly watermarkText?: string;
  readonly cashDrawerText: string;
  readonly cashBankText: string;
  readonly expenseBreakdown: readonly ExpenseCategoryRow[] | null;
  readonly budgetSection: BudgetSectionData | null;
  readonly agingSection: AgingSectionData | null;
  readonly partySummariesHeading: string | null;
  readonly partySummaries: readonly PartySummaryRow[] | null;
  readonly partySummariesTotal?: PartySummaryTotal | null;
  readonly installments?: readonly InstallmentReportRow[];
  readonly movementsHeading: string;
  readonly balanceColumnHeader: string;
  readonly movements: readonly MovementTableRow[];
  readonly closingRows: readonly ClosingTableRow[] | null;
}

export interface UnifiedReportDocument {
  readonly reportNumber: string;
  readonly kind: UnifiedReportKind;
  readonly title: string;
  readonly subtitle: string;
  readonly issueDateIso: string;
  readonly issueDateArabic: string;
  readonly periodStart: string;
  readonly periodEnd: string;
  readonly periodArabic: string;
  readonly mode: Mode;
  readonly beneficiary: BeneficiaryInfo;
  readonly options: UnifiedExportOptions;
  readonly qrPayload: string;
  readonly primaryCurrencyLabel: string;
  readonly sections: readonly UnifiedCurrencySection[];
  readonly fileStem: string;
}

export interface BuildUnifiedReportInput {
  readonly kind: UnifiedReportKind;
  readonly currencies: readonly string[];
  readonly period: PeriodRange;
  readonly today: string;
  readonly mode: Mode;
  readonly shopName: string;
  readonly ownerName: string;
  readonly activity: string;
  readonly phone: string;
  readonly registry: string;
  readonly partyId: string;
  readonly nearPercent: number;
  readonly options: UnifiedExportOptions;
  readonly parties: readonly Party[];
  readonly entries: readonly LedgerEntry[];
  readonly openDebts: readonly OpenDebt[];
  readonly cashItems: readonly CashItem[];
  readonly transfers: readonly InternalTransfer[];
  readonly exchanges?: readonly CurrencyExchange[];
  readonly budgets: readonly Budget[];
  readonly closings: readonly DailyClosing[];
  readonly installments?: readonly DebtInstallment[];
}

const MONTHS_AR = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
] as const;

export function formatArabicDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (match === null) return iso;
  const year = match[1] ?? '';
  const monthIdx = Number(match[2]) - 1;
  const day = match[3] ?? '';
  const monthName = MONTHS_AR[monthIdx] ?? match[2] ?? '';
  return `${day} ${monthName} ${year}`;
}

export function formatArabicPeriod(start: string, end: string): string {
  if (start === end) return formatArabicDate(start);
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(start);
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(end);
  if (m1 !== null && m2 !== null && m1[1] === m2[1] && m1[2] === m2[2]) {
    const monthName = MONTHS_AR[Number(m2[2]) - 1] ?? m2[2] ?? '';
    return `${m1[3]} - ${m2[3]} ${monthName} ${m2[1]}`;
  }
  return `${formatArabicDate(start)} — ${formatArabicDate(end)}`;
}

/** Natural Arabic count phrase for report badges and aging summaries (handles 0, 1, 2, 3–10, 11+). */
export function formatArabicCount(count: number, unit: string): string {
  const n = Math.max(0, Math.trunc(count));
  const forms: Readonly<
    Record<
      string,
      { readonly one: string; readonly two: string; readonly many: string; readonly sing: string }
    >
  > = {
    أشخاص: { one: 'شخص واحد', two: 'شخصان', many: 'أشخاص', sing: 'شخصاً' },
    عملاء: { one: 'عميل واحد', two: 'عميلان', many: 'عملاء', sing: 'عميلاً' },
    موردين: { one: 'مورد واحد', two: 'موردان', many: 'موردين', sing: 'مورداً' },
    أطراف: { one: 'طرف واحد', two: 'طرفان', many: 'أطراف', sing: 'طرفاً' },
    ذمم: { one: 'ذمة واحدة', two: 'ذمتان', many: 'ذمم', sing: 'ذمة' },
  };
  const f = forms[unit];
  if (f === undefined) return `${String(n)} ${unit}`;
  if (n === 0) return `0 ${f.many}`;
  if (n === 1) return f.one;
  if (n === 2) return f.two;
  const mod100 = n % 100;
  if (mod100 >= 3 && mod100 <= 10) return `${String(n)} ${f.many}`;
  return `${String(n)} ${f.sing}`;
}

/** Render a same-month range (`01 - 28 ديسمبر 2026`) as natural Arabic (`من 1 إلى 28 ديسمبر 2026`) to avoid BiDi ambiguity. */
export function formatReadableArabicPeriod(periodArabic: string): string {
  const sameMonth = /^0?(\d{1,2})\s*[-–]\s*0?(\d{1,2})\s+(.+)$/.exec(periodArabic.trim());
  if (sameMonth !== null) {
    return `من ${sameMonth[1]} إلى ${sameMonth[2]} ${sameMonth[3]}`;
  }
  return periodArabic;
}

function shiftDays(iso: string, delta: number): string {
  const dt = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

export function resolveExportPeriod(
  preset: ExportPeriodPreset,
  today: string,
  customStart: string,
  customEnd: string,
): PeriodRange {
  if (preset === 'today') {
    return { start: today, end: today, label: formatArabicDate(today) };
  }
  if (preset === 'week') {
    const start = shiftDays(today, -6);
    return { start, end: today, label: formatArabicPeriod(start, today) };
  }
  if (preset === 'month') {
    const start = today.slice(0, 8) + '01';
    return { start, end: today, label: formatArabicPeriod(start, today) };
  }
  const s = customStart !== '' ? customStart : today.slice(0, 8) + '01';
  const e = customEnd !== '' ? customEnd : today;
  const start = s <= e ? s : e;
  const end = s <= e ? e : s;
  return { start, end, label: formatArabicPeriod(start, end) };
}

/** Deterministic report serial number: `#QYD-YYYY-XXXX`. */
/**
 * The amount in words without the balance direction marker.
 *
 * The marker (« (لك)» / « (عليك)») is appended to the sentence here, and every artifact that shows the sentence already
 * carries the direction beside it in its KPIs and its rows: a document should say it once, not twice, and never glued
 * onto the end of the words.
 */
export function wordsWithoutDirection(text: string): string {
  return text.replace(/\s*\((?:لك|عليك)\)\s*$/u, '').trim();
}

export function generateReportNumber(seed: string, today: string): string {
  const year = /^\d{4}/.test(today) ? today.slice(0, 4) : '2026';
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = 1000 + (Math.abs(hash) % 9000);
  return `#QYD-${year}-${String(num)}`;
}

function reportTitleAndSubtitle(
  kind: UnifiedReportKind,
  selectedParty: Party | null,
): { readonly title: string; readonly subtitle: string } {
  switch (kind) {
    case 'comprehensive':
      return {
        title: 'التقرير المالي الموحد وكشف الحساب الشامل',
        subtitle: 'ملخص الصندوق • الميزانية الشهرية • أعمار الديون • كشف الحركات',
      };
    case 'statement':
      return {
        title:
          selectedParty !== null ? `كشف حساب — ${selectedParty.name}` : 'كشف الحساب التفصيلي للذمم والديون',
        subtitle:
          selectedParty !== null
            ? `ملخص حساب ${selectedParty.name} • كشف الحركات والرصيد التراكمي`
            : 'ملخص الديون حسب كل شخص • أعمار الديون • سجل الحركات',
      };
    case 'cashbook':
      return {
        title: 'تقرير الصندوق والتدفقات النقدية',
        subtitle: 'ملخص السيولة (نقداً وبنك) • الدخل والمصروف • سجل الحركات',
      };
    case 'budget':
      return {
        title: 'تقرير الميزانية ومراجعة بنود الإنفاق',
        subtitle: 'المخطط مقابل المصروف فعلياً • المتبقي • نسب الإنجاز والحالة',
      };
    case 'aging':
      return {
        title: 'تقرير تحليل أعمار الديون والذمم المستحقة',
        subtitle: 'التوزيع الزمني (0–30 / 31–60 / 61–90 / +90 يوم) • المستحقات والالتزامات',
      };
    case 'closing':
      return {
        title: 'تقرير الجرد والإغلاق اليومي للصندوق',
        subtitle: 'المتوقع مقابل المعدود • الفروقات • حالة المطابقة اليومية',
      };
    case 'executive':
      return {
        title: 'التقرير التحليلي الذكي',
        subtitle: 'ملخص تنفيذي شامل • اتجاه الدخل والمصروف • قراءة ذكية محلية',
      };
    case 'debts_intelligence':
      return {
        title: 'تقرير الديون وأعمار الديون التحليلي',
        subtitle: 'تحليل التحصيل • أعمار الذمم • قائمة المتابعة وسقوف الائتمان',
      };
    case 'closure_intelligence':
      return {
        title: 'تقرير الجرد والإغلاق التحليلي',
        subtitle: 'مطابقة الدرج • توزيع السيولة • مقارنة الإغلاقات وسجل الفروقات',
      };
  }
}

/** A row's figure: the magnitude, nothing else. What the row is, its own label says (دفعة، تحصيل، فاتورة). */
function formatSignedAmount(
  currency: string,
  amountMinor: Minor,
  sign: 'plus' | 'minus' | 'neutral',
): string {
  void sign;
  return formatDisplayIn(currency, amountMinor < 0 ? minor(-amountMinor) : amountMinor);
}

/** A balance or a net: the magnitude, and «عجز» beside it when it went the other way. Never a sign. */
function formatBalanceAmount(currency: string, amountMinor: Minor): string {
  const magnitude = formatDisplayIn(currency, amountMinor < 0 ? minor(-amountMinor) : amountMinor);
  return amountMinor < 0 ? magnitude + ' عجز' : magnitude;
}

/** A debt balance for a party: magnitude + plain Arabic direction («لك» / «عليك»), never «عجز». */
function formatDebtDirectionBalance(currency: string, netMinor: Minor): string {
  if (netMinor === 0) return formatDisplayIn(currency, minor(0));
  const magnitude = formatDisplayIn(currency, netMinor < 0 ? minor(-netMinor) : netMinor);
  return netMinor > 0 ? `${magnitude} لك` : `${magnitude} عليك`;
}

function ledgerEntrySignedDelta(e: LedgerEntry): Minor {
  const isReceivable = e.side === 'RECEIVABLE';
  if (e.type === 'DEBT') {
    return isReceivable ? e.amountMinor : minor(-e.amountMinor);
  }
  if (e.type === 'PAYMENT') {
    return isReceivable ? minor(-e.amountMinor) : e.amountMinor;
  }
  return minor(0);
}

function buildCurrencySection(
  currency: string,
  input: BuildUnifiedReportInput,
  selectedParty: Party | null,
  partyById: ReadonlyMap<string, Party>,
): UnifiedCurrencySection {
  const curName = fullCurrencyName(currency);
  const currencyHeaderLabel = `${curName} (${currency})`;

  // 1. Cashbook calculations (all-time actual balance + period cash flow)
  const allCurrencyCash = input.cashItems.filter((item) => item.currency === currency);
  const periodCash = allCurrencyCash.filter(
    (item) => item.dateIso >= input.period.start && item.dateIso <= input.period.end,
  );
  const allCashTotals = totalsFor(allCurrencyCash, currency);
  const periodTotals = totalsFor(periodCash, currency);
  const debtCashParts: string[] = [];
  if (periodTotals.collectedMinor > 0) {
    debtCashParts.push(`تحصيل ديون ${formatDisplayIn(currency, periodTotals.collectedMinor)} (ما تُحتسب دخل)`);
  }
  if (periodTotals.settledMinor > 0) {
    debtCashParts.push(`سداد ديون ${formatDisplayIn(currency, periodTotals.settledMinor)} (ما تُحتسب مصروف)`);
  }
  // A party statement is about that party's debt: its payments are already its own «المدفوعات» line.
  const debtCashText =
    input.kind === 'statement' || debtCashParts.length === 0 ? null : debtCashParts.join(' · ');
  const liq = liquidityFor(allCurrencyCash, currency, input.transfers, input.exchanges);

  // 2. Open debts & aging for this currency
  const agingBuckets = agingBucketsForCurrency(input.openDebts, input.parties, currency, input.today);
  const overdueInCurrency = input.openDebts.filter((row) => row.entry.currency === currency && row.overdue);

  let receivableMinor = minor(0);
  let payableMinor = minor(0);
  const receivableParties = new Set<string>();
  const payableParties = new Set<string>();
  for (const row of input.openDebts) {
    if (row.entry.currency !== currency) continue;
    if (row.entry.side === 'RECEIVABLE') {
      receivableMinor = addAmounts(receivableMinor, row.remaining);
      receivableParties.add(row.entry.partyId);
    } else {
      payableMinor = addAmounts(payableMinor, row.remaining);
      payableParties.add(row.entry.partyId);
    }
  }

  // 3. Budget summary & table for this currency
  const matchingBudget =
    input.budgets.find(
      (b) =>
        b.currency === currency && b.period.start <= input.period.end && b.period.end >= input.period.start,
    ) ??
    input.budgets.find((b) => b.currency === currency) ??
    null;

  let budgetSection: BudgetSectionData | null = null;
  let budgetStatusTone: IndicatorTone = 'ok';
  let budgetStatusLabel = 'مستقر ومطابق';

  if (matchingBudget !== null) {
    const spendingRows: readonly SpendingRow[] = input.cashItems
      .filter(
        (item) =>
          !item.cancelled &&
          item.kind === 'EXPENSE' &&
          !isDebtCash(item) &&
          item.currency === matchingBudget.currency &&
          item.dateIso >= matchingBudget.period.start &&
          item.dateIso <= matchingBudget.period.end,
      )
      .map((item) => ({
        category: item.category,
        currency: item.currency,
        amountMinor: item.amountMinor,
        dateIso: item.dateIso,
      }));
    const progress = budgetProgress(matchingBudget, spendingRows, input.today);

    const rows: BudgetTableRow[] = progress.lines.map((entry) => {
      const budgeted = entry.line.budgetedMinor;
      const spent = entry.spent ?? minor(0);
      const remaining = entry.remaining ?? subtractAmounts(budgeted, spent);
      const pct = budgeted > 0 ? Math.round((spent / budgeted) * 100) : 0;
      const isOver = spent > budgeted;
      const isNear = !isOver && pct >= input.nearPercent;
      const tone: IndicatorTone = isOver ? 'danger' : isNear ? 'warn' : 'ok';
      const statusLabel = isOver ? 'متجاوز' : isNear ? 'قريب من الحد' : 'على المسار';
      const remAbs = remaining < 0 ? minor(-remaining) : remaining;
      return {
        category: entry.line.category,
        budgetedMinor: budgeted,
        spentMinor: spent,
        remainingMinor: remaining,
        budgetedText: formatDisplayIn(currency, budgeted),
        spentText: formatDisplayIn(currency, spent),
        remainingText:
          remaining < 0 ? formatDisplayIn(currency, remAbs) + ' عجز' : formatDisplayIn(currency, remAbs),
        percentText: `${String(pct)}%`,
        statusLabel,
        statusTone: tone,
      };
    });

    const totalPlanned = progress.planned;
    const totalSpent = progress.spent ?? minor(0);
    const totalRemaining = progress.remaining ?? subtractAmounts(totalPlanned, totalSpent);
    const totalPctRaw = totalPlanned > 0 ? (totalSpent / totalPlanned) * 100 : 0;
    const totalPctFormatted =
      totalPctRaw === Math.round(totalPctRaw)
        ? `${String(Math.round(totalPctRaw))}%`
        : `${totalPctRaw.toFixed(1)}%`;
    const totalOver = totalSpent > totalPlanned;
    const totalNear = !totalOver && totalPctRaw >= input.nearPercent;
    const totalTone: IndicatorTone = totalOver ? 'danger' : totalNear ? 'warn' : 'ok';
    const totalStatus = totalOver ? 'متجاوز' : totalNear ? 'قريب من الحد' : 'مستقر';
    const totalRemAbs = totalRemaining < 0 ? minor(-totalRemaining) : totalRemaining;

    budgetStatusTone = totalTone;
    budgetStatusLabel = totalOver ? 'تجاوز الميزانية' : totalNear ? 'قريب من الحد' : 'مستقر ومطابق';

    if (input.kind === 'budget' || input.kind === 'comprehensive') {
      budgetSection = {
        budgetName: matchingBudget.name,
        periodLabel: formatArabicPeriod(matchingBudget.period.start, matchingBudget.period.end),
        rows,
        totalBudgetedText: formatDisplayIn(currency, totalPlanned),
        totalSpentText: formatDisplayIn(currency, totalSpent),
        totalRemainingText:
          totalRemaining < 0
            ? `${formatDisplayIn(currency, totalRemAbs)} عجز`
            : formatDisplayIn(currency, totalRemAbs),
        totalPercentText: totalPctFormatted,
        totalStatusLabel: totalStatus,
        totalStatusTone: totalTone,
      };
    }
  } else if (input.kind === 'budget') {
    budgetSection = {
      budgetName: null,
      periodLabel: null,
      rows: [],
      totalBudgetedText: formatDisplayIn(currency, minor(0)),
      totalSpentText: formatDisplayIn(currency, minor(0)),
      totalRemainingText: formatDisplayIn(currency, minor(0)),
      totalPercentText: '0%',
      totalStatusLabel: 'لا توجد ميزانية',
      totalStatusTone: 'ok',
    };
  }

  // Determine overall executive badge on card 1
  let balanceBadge: { readonly label: string; readonly tone: IndicatorTone } = {
    label: budgetStatusLabel,
    tone: budgetStatusTone,
  };
  if (allCashTotals.netMinor < 0) {
    balanceBadge = { label: 'رصيد عجز', tone: 'danger' };
  } else if (overdueInCurrency.length > 0 && budgetStatusTone === 'ok') {
    balanceBadge = { label: 'ديون متأخرة', tone: 'warn' };
  }

  // 4. Executive / Debt Summary (4 KPI Cards)
  const reversedIds = reversedEntryIds(input.entries);
  const netFlowMinor = periodTotals.netMinor;
  const netFlowSign: 'plus' | 'minus' | 'neutral' =
    netFlowMinor > 0 ? 'plus' : netFlowMinor < 0 ? 'minus' : 'neutral';
  const netBalanceSign: 'plus' | 'minus' | 'neutral' = allCashTotals.netMinor < 0 ? 'minus' : 'neutral';

  let kpisHeading = input.kind === 'comprehensive' ? 'ملخص الصندوق والتدفق النقدي' : 'الملخص المالي التنفيذي';
  const kpis: ExecutiveKpiCard[] = [
    {
      id: 'balance',
      label: 'صافي رصيد الصندوق (نقدي)',
      amountText: formatBalanceAmount(currency, allCashTotals.netMinor),
      currencyName: curName,
      sign: netBalanceSign,
      badge: balanceBadge,
    },
    {
      id: 'income',
      label: 'إجمالي الدخل',
      amountText: formatDisplayIn(currency, periodTotals.inMinor),
      currencyName: curName,
      sign: 'neutral',
    },
    {
      id: 'expense',
      label: 'إجمالي المصروف',
      amountText: formatDisplayIn(currency, periodTotals.outMinor),
      currencyName: curName,
      sign: 'minus',
    },
    {
      id: 'netflow',
      label: 'صافي التدفق النقدي',
      amountText: formatBalanceAmount(currency, netFlowMinor),
      currencyName: curName,
      sign: netFlowSign,
    },
  ];

  // A statement is about debts — NEVER mix the shop's/user's cash expenses or cash balance into it.
  const partyStatement = input.kind === 'statement' && selectedParty !== null;
  const generalDebtReport = (input.kind === 'statement' && selectedParty === null) || input.kind === 'aging';

  let headlineTafqeet = amountInArabicWords(allCashTotals.netMinor, currency);
  let watermarkText = input.shopName.trim() !== '' ? input.shopName.trim() : 'قيّد • Qayyed';

  if (partyStatement && selectedParty !== null) {
    kpisHeading = `ملخص حساب ${selectedParty.name}`;
    const own = input.entries.filter((e) => e.partyId === selectedParty.id && e.currency === currency);
    let opening = minor(0);
    let periodDelta = minor(0);
    let charged = minor(0);
    let paid = minor(0);
    for (const e of own) {
      if (e.type === 'REVERSAL' || reversedIds.has(e.id)) continue;
      const delta = ledgerEntrySignedDelta(e);
      if (e.entryDate < input.period.start) {
        opening = addAmounts(opening, delta);
        continue;
      }
      if (e.entryDate > input.period.end) continue;
      periodDelta = addAmounts(periodDelta, delta);
      if (e.type === 'DEBT') charged = addAmounts(charged, e.amountMinor);
      else paid = addAmounts(paid, e.amountMinor);
    }
    const closing = addAmounts(opening, periodDelta);
    const openingMag = opening < 0 ? minor(-opening) : opening;
    const closingMag = closing < 0 ? minor(-closing) : closing;
    const directionWord = closing > 0 ? ' (لك)' : closing < 0 ? ' (عليك)' : '';
    headlineTafqeet = amountInArabicWords(closingMag, currency) + directionWord;
    watermarkText = closing === 0 ? 'مسدّد بالكامل' : 'مستحق السداد';
    kpis.length = 0;
    kpis.push(
      {
        id: 'balance',
        label: 'رصيد سابق',
        amountText: formatDisplayIn(currency, openingMag),
        currencyName: curName,
        sign: opening < 0 ? 'minus' : opening > 0 ? 'plus' : 'neutral',
        badge:
          opening > 0
            ? { label: 'لك', tone: 'ok' }
            : opening < 0
              ? { label: 'عليك', tone: 'danger' }
              : undefined,
      },
      {
        id: 'income',
        label: 'إجمالي الديون',
        amountText: formatDisplayIn(currency, charged),
        currencyName: curName,
        sign: 'neutral',
      },
      {
        id: 'expense',
        label: 'المدفوعات',
        amountText: formatDisplayIn(currency, paid),
        currencyName: curName,
        sign: 'neutral',
      },
      {
        id: 'netflow',
        label: 'الصافي',
        amountText: formatDisplayIn(currency, closingMag),
        currencyName: curName,
        sign: closing < 0 ? 'minus' : closing > 0 ? 'plus' : 'neutral',
        badge:
          closing > 0
            ? { label: 'لك', tone: 'ok' }
            : closing < 0
              ? { label: 'عليك', tone: 'danger' }
              : { label: 'مسدّد', tone: 'ok' },
      },
    );
  } else if (generalDebtReport) {
    kpisHeading = 'ملخص الديون والذمم';
    const receivableUnit = input.mode === 'business' ? 'عملاء' : 'أشخاص';
    const payableUnit = input.mode === 'business' ? 'موردين' : 'أشخاص';
    const netDebtMinor = subtractAmounts(receivableMinor, payableMinor);
    const netDebtMag = netDebtMinor < 0 ? minor(-netDebtMinor) : netDebtMinor;
    headlineTafqeet = amountInArabicWords(netDebtMag, currency);
    let overdueMinor = minor(0);
    for (const row of overdueInCurrency) {
      overdueMinor = addAmounts(overdueMinor, row.remaining);
    }

    kpis.length = 0;
    kpis.push(
      {
        id: 'income',
        label: 'إجمالي ديون لك',
        amountText: formatDisplayIn(currency, receivableMinor),
        currencyName: curName,
        sign: receivableMinor > 0 ? 'plus' : 'neutral',
        badge: {
          label: formatArabicCount(receivableParties.size, receivableUnit),
          tone: 'ok',
        },
      },
      {
        id: 'expense',
        label: 'إجمالي ديون عليك',
        amountText: formatDisplayIn(currency, payableMinor),
        currencyName: curName,
        sign: payableMinor > 0 ? 'minus' : 'neutral',
        badge: {
          label: formatArabicCount(payableParties.size, payableUnit),
          tone: payableMinor > 0 ? 'danger' : 'ok',
        },
      },
      {
        id: 'balance',
        label: 'صافي الديون',
        amountText: formatDisplayIn(currency, netDebtMag),
        currencyName: curName,
        sign: netDebtMinor > 0 ? 'plus' : netDebtMinor < 0 ? 'minus' : 'neutral',
        badge:
          netDebtMinor > 0
            ? { label: 'لصالحك', tone: 'ok' }
            : netDebtMinor < 0
              ? { label: 'عليك', tone: 'danger' }
              : { label: 'متوازن', tone: 'ok' },
      },
      {
        id: 'netflow',
        label: 'ديون متأخرة',
        amountText: formatDisplayIn(currency, overdueMinor),
        currencyName: curName,
        sign: overdueMinor > 0 ? 'minus' : 'neutral',
        badge:
          overdueInCurrency.length > 0
            ? { label: `${String(overdueInCurrency.length)} متأخر`, tone: 'danger' }
            : { label: 'لا يوجد تأخير', tone: 'ok' },
      },
    );
  }

  // 4b. Expense Breakdown by Category (Comprehensive report — shows where money went at a glance)
  let expenseBreakdown: ExpenseCategoryRow[] | null = null;
  if (input.kind === 'comprehensive') {
    const byCat = new Map<string, { amount: Minor; count: number }>();
    let totalExp = minor(0);
    for (const item of periodCash) {
      // A settlement is not a spending category: it moves cash against a debt the book already recorded.
      if (item.cancelled || item.kind !== 'EXPENSE' || isDebtCash(item)) continue;
      const cat = item.category.trim() !== '' ? item.category.trim() : 'غير مصنّف';
      const cur = byCat.get(cat) ?? { amount: minor(0), count: 0 };
      byCat.set(cat, { amount: addAmounts(cur.amount, item.amountMinor), count: cur.count + 1 });
      totalExp = addAmounts(totalExp, item.amountMinor);
    }
    if (byCat.size > 0 && totalExp > 0) {
      expenseBreakdown = Array.from(byCat.entries())
        .sort((a, b) => b[1].amount - a[1].amount)
        .map(([category, agg]) => ({
          category,
          count: agg.count,
          amountText: formatDisplayIn(currency, agg.amount),
          percentText: `${String(Math.round((agg.amount / totalExp) * 100))}%`,
        }));
    }
  }

  // 5. Aging section (included in aging, statement, comprehensive). Never on a party statement.
  // In comprehensive reports, hide the aging block if there are zero open debts so the page stays clean.
  const hasOpenDebtsInCurrency = receivableMinor > 0 || payableMinor > 0;
  let agingSection: AgingSectionData | null = null;
  if (
    !partyStatement &&
    (input.kind === 'aging' ||
      input.kind === 'statement' ||
      (input.kind === 'comprehensive' && hasOpenDebtsInCurrency))
  ) {
    const tagByBand: Record<'d0' | 'd30' | 'd60' | 'd90', string> = {
      d0: 'طبيعي',
      d30: 'تنبيه',
      d60: 'متابعة',
      d90: 'متأخر',
    };
    const segments: AgingSegmentData[] = agingBuckets.map((b) => ({
      id: b.id,
      label: b.label,
      tag: tagByBand[b.id],
      totalMinor: b.totalMinor,
      totalText: formatDisplayIn(currency, b.totalMinor),
      tone: b.dotTone,
      partyCount: b.parties.length,
    }));

    const hideNames = input.kind === 'aging' && input.options.hidePartyNames === true;
    const partyRows: AgingPartyRow[] = [];
    if (!hideNames) {
      for (const b of agingBuckets) {
        for (const p of b.parties) {
          partyRows.push({
            bucketLabel: `${b.label} (${tagByBand[b.id]})`,
            partyName: p.partyName,
            phone: p.phone !== null && p.phone.trim() !== '' ? p.phone : '—',
            debtCount: p.debtCount,
            remainingText: formatDisplayIn(currency, p.remainingMinor),
            tone: b.dotTone,
          });
        }
      }
    }

    agingSection = {
      segments,
      receivableTotalText: formatDisplayIn(currency, receivableMinor),
      receivableCount: receivableParties.size,
      payableTotalText: formatDisplayIn(currency, payableMinor),
      payableCount: payableParties.size,
      receivableUnitLabel: input.mode === 'business' ? 'عملاء' : 'أشخاص',
      payableUnitLabel: input.mode === 'business' ? 'موردين' : 'أشخاص',
      partyRows,
      hidePartyNames: hideNames,
    };
  }

  // 5b. Per-Party Balance Summary Table (for general debt statements AND comprehensive reports!)
  let partySummariesHeading: string | null = null;
  let partySummaries: PartySummaryRow[] | null = null;
  let partySummariesTotal: PartySummaryTotal | null = null;
  if ((input.kind === 'statement' && selectedParty === null) || input.kind === 'comprehensive') {
    const byParty = new Map<string, { debts: Minor; paid: Minor; net: Minor; partyName: string }>();
    for (const e of input.entries) {
      if (e.currency !== currency || e.entryDate > input.period.end) continue;
      if (e.type === 'REVERSAL' || reversedIds.has(e.id)) continue;
      const partyName = partyById.get(e.partyId)?.name ?? 'طرف';
      const cur = byParty.get(e.partyId) ?? {
        debts: minor(0),
        paid: minor(0),
        net: minor(0),
        partyName,
      };
      const delta = ledgerEntrySignedDelta(e);
      byParty.set(e.partyId, {
        debts: e.type === 'DEBT' ? addAmounts(cur.debts, e.amountMinor) : cur.debts,
        paid: e.type === 'PAYMENT' ? addAmounts(cur.paid, e.amountMinor) : cur.paid,
        net: addAmounts(cur.net, delta),
        partyName: cur.partyName,
      });
    }
    let sumDebts = minor(0);
    let sumPaid = minor(0);
    let sumNet = minor(0);
    for (const agg of byParty.values()) {
      sumDebts = addAmounts(sumDebts, agg.debts);
      sumPaid = addAmounts(sumPaid, agg.paid);
      sumNet = addAmounts(sumNet, agg.net);
    }
    const rows = Array.from(byParty.entries())
      .sort((a, b) => {
        const magA = a[1].net < 0 ? -a[1].net : a[1].net;
        const magB = b[1].net < 0 ? -b[1].net : b[1].net;
        if (magA !== magB) return magB - magA;
        return a[1].partyName.localeCompare(b[1].partyName, 'ar');
      })
      .map(([pId, agg]) => {
        const mag = agg.net < 0 ? minor(-agg.net) : agg.net;
        const directionLabel = agg.net > 0 ? 'لك' : agg.net < 0 ? 'عليك' : 'مسدّد';
        const tone: IndicatorTone = agg.net > 0 ? 'ok' : agg.net < 0 ? 'danger' : 'warn';
        return {
          partyId: pId,
          partyName: agg.partyName,
          totalDebtsText: formatDisplayIn(currency, agg.debts),
          totalPaidText: formatDisplayIn(currency, agg.paid),
          netBalanceText: formatDisplayIn(currency, mag),
          directionLabel,
          tone,
        };
      });

    // Always include for general debt statements; for comprehensive, show only when there are debt entries
    if (input.kind === 'statement' || rows.length > 0) {
      partySummariesHeading =
        input.kind === 'comprehensive'
          ? input.mode === 'business'
            ? 'ملخص الديون حسب العميل / المورد'
            : 'ملخص الديون حسب الشخص'
          : input.mode === 'business'
            ? 'ملخص الأرصدة حسب العميل / المورد'
            : 'ملخص الأرصدة حسب الشخص';
      partySummaries = rows;
      if (rows.length > 0) {
        const netMag = sumNet < 0 ? minor(-sumNet) : sumNet;
        partySummariesTotal = {
          totalDebtsText: formatDisplayIn(currency, sumDebts),
          totalPaidText: formatDisplayIn(currency, sumPaid),
          netBalanceText: formatDisplayIn(currency, netMag),
          directionLabel: sumNet > 0 ? 'لك' : sumNet < 0 ? 'عليك' : 'متوازن',
          tone: sumNet > 0 ? 'ok' : sumNet < 0 ? 'danger' : 'ok',
        };
      }
    }
  }

  // 6. Detailed Movements / Statement Table (running balance computed chronologically in Minor)
  let movementsHeading = 'كشف الحساب التفصيلي (أبرز الحركات)';
  let balanceColumnHeader = 'الرصيد التراكمي';
  const movements: MovementTableRow[] = [];

  if (input.kind === 'statement') {
    movementsHeading =
      selectedParty !== null ? `كشف الحساب التفصيلي — ${selectedParty.name}` : 'سجل حركات الديون التفصيلي';
    balanceColumnHeader =
      selectedParty !== null ? 'الرصيد التراكمي' : input.mode === 'business' ? 'رصيد الطرف' : 'رصيد الشخص';

    const scopedLedger = input.entries
      .filter(
        (e) =>
          e.currency === currency &&
          e.entryDate >= input.period.start &&
          e.entryDate <= input.period.end &&
          (selectedParty === null || e.partyId === selectedParty.id),
      )
      .slice()
      .sort((a, b) =>
        a.entryDate < b.entryDate ? -1 : a.entryDate > b.entryDate ? 1 : a.createdAt - b.createdAt,
      );

    // Track running balance PER PARTY so two unrelated people are never merged into one running balance
    const runningByParty = new Map<string, Minor>();
    for (const e of input.entries) {
      if (e.currency !== currency || e.entryDate >= input.period.start) continue;
      if (selectedParty !== null && e.partyId !== selectedParty.id) continue;
      if (e.type === 'REVERSAL' || reversedIds.has(e.id)) continue;
      const prev = runningByParty.get(e.partyId) ?? minor(0);
      runningByParty.set(e.partyId, addAmounts(prev, ledgerEntrySignedDelta(e)));
    }

    for (const e of scopedLedger) {
      const partyName = partyById.get(e.partyId)?.name ?? 'طرف';
      const isReceivable = e.side === 'RECEIVABLE';
      const isCancelled = e.type === 'REVERSAL' || reversedIds.has(e.id);
      let sign: 'plus' | 'minus' | 'neutral' = 'neutral';
      let accountLabel = isReceivable ? 'ديون لك' : 'ديون عليك';
      let partyRunning = runningByParty.get(e.partyId) ?? minor(0);

      if (e.type === 'REVERSAL') {
        accountLabel = 'عكس / إلغاء قيد';
      } else if (e.type === 'DEBT') {
        sign = isReceivable ? 'plus' : 'minus';
        if (!isCancelled) {
          partyRunning = addAmounts(partyRunning, ledgerEntrySignedDelta(e));
          runningByParty.set(e.partyId, partyRunning);
        }
      } else {
        accountLabel = isReceivable ? 'تحصيل دفعة' : 'سداد ذمة';
        sign = isReceivable ? 'minus' : 'plus';
        if (!isCancelled) {
          partyRunning = addAmounts(partyRunning, ledgerEntrySignedDelta(e));
          runningByParty.set(e.partyId, partyRunning);
        }
      }
      const rawDesc = e.description !== null ? e.description.trim() : '';
      const trimmedParty = partyName.trim();
      const alreadyHasParty =
        rawDesc !== '' && trimmedParty !== '' && rawDesc.toLowerCase().includes(trimmedParty.toLowerCase());
      const desc =
        rawDesc !== ''
          ? selectedParty !== null || alreadyHasParty
            ? rawDesc
            : `${rawDesc} — ${partyName}`
          : selectedParty !== null
            ? accountLabel
            : `${accountLabel} — ${partyName}`;
      movements.push({
        dateIso: e.entryDate,
        refCode: e.reference,
        description: desc,
        accountOrCategory: accountLabel,
        amountText: formatSignedAmount(currency, e.amountMinor, sign),
        sign,
        runningBalanceText: formatDebtDirectionBalance(currency, partyRunning),
        cancelled: isCancelled,
      });
    }
  } else if (input.kind === 'cashbook' || input.kind === 'comprehensive') {
    movementsHeading = input.kind === 'cashbook' ? 'سجل حركات الصندوق التفصيلي' : 'سجل حركات الصندوق';

    // Opening balance before period.start from all active cash items
    let running = minor(0);
    for (const item of allCurrencyCash) {
      if (item.cancelled || item.dateIso >= input.period.start) continue;
      running =
        item.kind === 'INCOME'
          ? addAmounts(running, item.amountMinor)
          : subtractAmounts(running, item.amountMinor);
    }

    const sortedPeriodCash = periodCash
      .slice()
      .sort((a, b) => (a.dateIso < b.dateIso ? -1 : a.dateIso > b.dateIso ? 1 : a.id.localeCompare(b.id)));

    const chronological: MovementTableRow[] = [];
    sortedPeriodCash.forEach((item, idx) => {
      const sign: 'plus' | 'minus' | 'neutral' = item.cancelled
        ? 'neutral'
        : item.kind === 'INCOME'
          ? 'plus'
          : 'minus';
      if (!item.cancelled) {
        running =
          item.kind === 'INCOME'
            ? addAmounts(running, item.amountMinor)
            : subtractAmounts(running, item.amountMinor);
      }
      const refCode =
        item.reference !== null && item.reference.trim() !== '' ? item.reference : `#${String(1001 + idx)}`;
      const descParts = [
        item.note !== null && item.note.trim() !== '' ? item.note.trim() : item.category,
        item.partyName !== null && item.partyName.trim() !== '' ? item.partyName.trim() : '',
      ].filter((s) => s !== '');
      const accountLabel =
        item.source === 'AUTO_CUSTOMER'
          ? 'ديون لك (تحصيل)'
          : item.source === 'AUTO_SUPPLIER'
            ? 'ديون عليك (سداد)'
            : item.category;
      chronological.push({
        dateIso: item.dateIso,
        refCode,
        description: descParts.join(' — '),
        accountOrCategory: accountLabel,
        amountText: formatSignedAmount(currency, item.amountMinor, sign),
        sign,
        runningBalanceText: formatBalanceAmount(currency, running),
        cancelled: item.cancelled,
      });
    });

    // Display newest first (matching the reference report!) while keeping accurate cumulative running balance
    chronological.reverse();
    movements.push(...chronological);
  }

  // 7. Closing rows (Business mode daily closings)
  let closingRows: ClosingTableRow[] | null = null;
  if (input.kind === 'closing') {
    const scopedClosings = input.closings
      .filter(
        (c) => c.currency === currency && c.dateIso >= input.period.start && c.dateIso <= input.period.end,
      )
      .slice()
      .sort((a, b) => (a.dateIso < b.dateIso ? 1 : a.dateIso > b.dateIso ? -1 : 0));

    closingRows = scopedClosings.map((c) => {
      const last = c.revisions[c.revisions.length - 1];
      if (!last) {
        return {
          dateIso: c.dateIso,
          expectedText: formatDisplayIn(currency, minor(0)),
          countedText: formatDisplayIn(currency, minor(0)),
          differenceText: formatDisplayIn(currency, minor(0)),
          statusLabel: '—',
          statusTone: 'ok',
          note: '—',
        };
      }
      const statusLabel = last.status === 'BALANCED' ? 'مطابق' : last.status === 'SHORTAGE' ? 'عجز' : 'فائض';
      const statusTone: IndicatorTone =
        last.status === 'BALANCED' ? 'ok' : last.status === 'SHORTAGE' ? 'danger' : 'warn';
      return {
        dateIso: c.dateIso,
        expectedText: formatDisplayIn(currency, last.expectedMinor),
        countedText: formatDisplayIn(currency, last.countedMinor),
        differenceText: formatBalanceAmount(currency, last.differenceMinor),
        statusLabel,
        statusTone,
        note: last.note !== null && last.note.trim() !== '' ? last.note.trim() : '—',
      };
    });
  }

  const includeCancelled = input.options.includeCancelled !== false;
  const finalMovements = includeCancelled ? movements : movements.filter((row) => !row.cancelled);

  // Scheduled installments for selected party statement
  let installments: InstallmentReportRow[] | undefined;
  if (partyStatement && selectedParty !== null && input.installments !== undefined) {
    const scopedInst = input.installments
      .filter((inst) => inst.partyId === selectedParty.id && inst.currency === currency)
      .slice()
      .sort((a, b) =>
        a.dueDateIso < b.dueDateIso ? -1 : a.dueDateIso > b.dueDateIso ? 1 : a.index - b.index,
      );
    if (scopedInst.length > 0) {
      installments = scopedInst.map((inst) => {
        let statusLabel = 'قادم';
        let tone: IndicatorTone = 'warn';
        if (inst.paidAtIso !== null) {
          statusLabel = 'مسدّد';
          tone = 'ok';
        } else if (inst.dueDateIso < input.today) {
          statusLabel = 'متأخر';
          tone = 'danger';
        } else if (inst.dueDateIso === input.today) {
          statusLabel = 'مستحق اليوم';
          tone = 'orange';
        }
        return {
          label: `قسط ${String(inst.index)} من ${String(inst.totalCount)}`,
          dueDateIso: inst.dueDateIso,
          amountText: formatDisplayIn(currency, inst.amountMinor),
          statusLabel,
          tone,
          note: inst.note ?? '',
        };
      });
    }
  }

  return {
    currency,
    currencyName: curName,
    currencyHeaderLabel,
    kpisHeading,
    kpis,
    headlineTafqeet,
    watermarkText,
    cashDrawerText: formatDisplayIn(currency, liq.drawerMinor),
    cashBankText: formatDisplayIn(currency, liq.nonCashMinor),
    expenseBreakdown,
    debtCashText,
    budgetSection,
    agingSection,
    partySummariesHeading,
    partySummaries,
    partySummariesTotal,
    installments,
    movementsHeading,
    balanceColumnHeader,
    movements: finalMovements,
    closingRows,
  };
}

export function buildUnifiedReportDocument(input: BuildUnifiedReportInput): UnifiedReportDocument {
  const partyById = new Map<string, Party>();
  for (const p of input.parties) partyById.set(p.id, p);
  const selectedParty = input.partyId !== '' ? (partyById.get(input.partyId) ?? null) : null;

  const uniqueCurrencies = Array.from(new Set(input.currencies.filter((c) => c.trim() !== '')));
  const targetCurrencies = uniqueCurrencies.length > 0 ? uniqueCurrencies : ['YER'];

  const { title, subtitle } = reportTitleAndSubtitle(input.kind, selectedParty);
  const issueDateArabic = formatArabicDate(input.today);
  const periodArabic = formatArabicPeriod(input.period.start, input.period.end);

  const entityName =
    input.shopName.trim() !== ''
      ? input.shopName.trim()
      : input.mode === 'business'
        ? 'منشأة قيّد'
        : 'حساب شخصي';
  const ownerName = input.ownerName.trim() !== '' ? input.ownerName.trim() : entityName;
  const activity =
    input.activity.trim() !== ''
      ? input.activity.trim()
      : input.registry.trim() !== ''
        ? `سجل رقم ${input.registry.trim()}`
        : 'تجارة عامة وتجزئة';

  const beneficiary: BeneficiaryInfo =
    input.mode === 'business'
      ? {
          mode: 'business',
          heading: 'المستفيد / المنشأة',
          entityName,
          ownerName,
          activity,
          phone: input.phone.trim(),
          registry: input.registry.trim(),
          accountTypeLabel: 'تجاري (لوحة التحكم الشاملة)',
          statusLabel: '',
        }
      : {
          mode: 'personal',
          heading: 'بيانات المستخدم',
          entityName,
          ownerName,
          activity: '',
          phone: input.phone.trim(),
          registry: '',
          accountTypeLabel: 'شخصي',
          statusLabel: '',
        };

  // Enforce Personal-mode rule: company stamp is NEVER shown in personal mode
  const normalizedOptions: UnifiedExportOptions = {
    showSignature: input.options.showSignature,
    showStamp: input.mode === 'business' && input.options.showStamp,
    showQr: input.options.showQr,
    printFriendly: input.options.printFriendly === true,
    showWatermark: input.options.showWatermark === true,
    showTafqeet: input.options.showTafqeet !== false,
    includeCancelled: input.options.includeCancelled !== false,
    showBalanceConfirmation: input.options.showBalanceConfirmation === true,
    footerNote: (input.options.footerNote ?? '').trim(),
    customLogoDataUrl: input.mode === 'business' ? (input.options.customLogoDataUrl ?? null) : null,
    stampDataUrl: input.mode === 'business' ? (input.options.stampDataUrl ?? null) : null,
    signatureDataUrl: input.options.signatureDataUrl ?? null,
  };

  const seed = `${input.kind}|${targetCurrencies.join(',')}|${input.period.start}|${input.period.end}|${input.today}|${input.cashItems.length}|${input.entries.length}|${input.partyId}`;
  const reportNumber = generateReportNumber(seed, input.today);
  const qrPayload = `QAYYED|${reportNumber}|${input.today}|${input.kind}|${targetCurrencies.join('+')}`;

  const sections = targetCurrencies.map((code) =>
    buildCurrencySection(code, input, selectedParty, partyById),
  );

  const primaryCurrencyLabel =
    sections.length === 1
      ? sections[0]!.currencyHeaderLabel
      : `متعدد العملات (${targetCurrencies.join(' · ')})`;

  // Arabic on the phone, because that is the name the merchant reads in his own file manager.
  const kindStem =
    input.kind === 'comprehensive'
      ? 'كشف-حساب-شامل'
      : input.kind === 'statement'
        ? 'كشف-حساب'
        : input.kind === 'cashbook'
          ? 'دفتر-الصندوق'
          : input.kind === 'budget'
            ? 'تقرير-الميزانية'
            : input.kind === 'aging'
              ? 'أعمار-الديون'
              : 'تقرير';
  const fileStem = `${kindStem}-${targetCurrencies.length === 1 ? targetCurrencies[0] : 'MULTI'}-${input.today}`;

  return {
    reportNumber,
    kind: input.kind,
    title,
    subtitle,
    issueDateIso: input.today,
    issueDateArabic,
    periodStart: input.period.start,
    periodEnd: input.period.end,
    periodArabic,
    mode: input.mode,
    beneficiary,
    options: normalizedOptions,
    qrPayload,
    primaryCurrencyLabel,
    sections,
    fileStem,
  };
}

/** Build a clean UTF-8 BOM Excel-friendly CSV keeping each currency strictly separated. */
export function buildUnifiedCsvBlob(doc: UnifiedReportDocument): Blob {
  const lines: string[] = [];
  const pushRow = (cells: readonly string[]): void => {
    lines.push(cells.map(csvCell).join(','));
  };

  pushRow(['تطبيق قيّد (Qayyed)', doc.title]);
  pushRow(['رقم التقرير', doc.reportNumber, 'تاريخ الإصدار', doc.issueDateArabic]);
  pushRow(['الفترة', doc.periodArabic, 'نوع الحساب', doc.beneficiary.accountTypeLabel]);
  pushRow([
    doc.mode === 'business' ? 'الجهة / المحل' : 'اسم المستخدم',
    doc.beneficiary.entityName,
    ...(doc.beneficiary.phone !== '' ? ['الهاتف', doc.beneficiary.phone] : []),
  ]);
  lines.push('');

  const includeCashLiquidity =
    doc.kind === 'cashbook' || doc.kind === 'comprehensive' || doc.kind === 'closing';

  for (const section of doc.sections) {
    pushRow([`=== العملة: ${section.currencyHeaderLabel} ===`]);
    pushRow([section.kpisHeading]);
    pushRow(['البند', 'المبلغ', 'العملة']);
    for (const kpi of section.kpis) {
      pushRow([kpi.label, kpi.amountText, kpi.currencyName]);
    }
    if (includeCashLiquidity) {
      pushRow(['السيولة نقداً', section.cashDrawerText, section.currencyName]);
      pushRow(['السيولة بنك / محفظة', section.cashBankText, section.currencyName]);
    }
    lines.push('');

    if (section.expenseBreakdown !== null && section.expenseBreakdown.length > 0) {
      pushRow(['توزيع المصروفات حسب التصنيف']);
      pushRow(['التصنيف', 'عدد العمليات', `المبلغ (${section.currencyName})`, 'النسبة']);
      for (const row of section.expenseBreakdown) {
        pushRow([row.category, String(row.count), row.amountText, row.percentText]);
      }
      lines.push('');
    }

    if (section.budgetSection !== null && section.budgetSection.rows.length > 0) {
      pushRow([
        `مراجعة الميزانية${section.budgetSection.budgetName ? ` — ${section.budgetSection.budgetName}` : ''}`,
      ]);
      pushRow(['البند / الفئة', 'المخطط', 'المصروف فعلياً', 'المتبقي', 'النسبة', 'الحالة']);
      for (const row of section.budgetSection.rows) {
        pushRow([
          row.category,
          row.budgetedText,
          row.spentText,
          row.remainingText,
          row.percentText,
          row.statusLabel,
        ]);
      }
      pushRow([
        'المجموع الكلي',
        section.budgetSection.totalBudgetedText,
        section.budgetSection.totalSpentText,
        section.budgetSection.totalRemainingText,
        section.budgetSection.totalPercentText,
        section.budgetSection.totalStatusLabel,
      ]);
      lines.push('');
    }

    if (section.partySummaries !== null && section.partySummaries.length > 0) {
      pushRow([section.partySummariesHeading ?? 'ملخص الأرصدة حسب الشخص']);
      pushRow([
        doc.mode === 'business' ? 'العميل / المورد' : 'الشخص',
        'إجمالي الديون',
        'المدفوعات',
        `الرصيد الصافي (${section.currencyName})`,
        'الحالة',
      ]);
      for (const p of section.partySummaries) {
        pushRow([p.partyName, p.totalDebtsText, p.totalPaidText, p.netBalanceText, p.directionLabel]);
      }
      if (section.partySummariesTotal !== undefined && section.partySummariesTotal !== null) {
        pushRow([
          'الإجمالي',
          section.partySummariesTotal.totalDebtsText,
          section.partySummariesTotal.totalPaidText,
          section.partySummariesTotal.netBalanceText,
          section.partySummariesTotal.directionLabel,
        ]);
      }
      lines.push('');
    }

    if (section.agingSection !== null) {
      pushRow(['أعمار الديون المستحقة لك']);
      pushRow(['الفئة الزمنية', 'التصنيف', 'المبلغ', 'عدد الأطراف']);
      for (const seg of section.agingSection.segments) {
        pushRow([seg.label, seg.tag, seg.totalText, String(seg.partyCount)]);
      }
      pushRow([
        'إجمالي ديون لك (مستحقات)',
        section.agingSection.receivableTotalText,
        formatArabicCount(section.agingSection.receivableCount, section.agingSection.receivableUnitLabel),
      ]);
      pushRow([
        'إجمالي ديون عليك (التزامات)',
        section.agingSection.payableTotalText,
        formatArabicCount(section.agingSection.payableCount, section.agingSection.payableUnitLabel),
      ]);
      if (section.agingSection.partyRows.length > 0 && doc.kind === 'aging') {
        lines.push('');
        pushRow(['تفاصيل الذمم المفتوحة حسب الفئة']);
        pushRow(['الفئة الزمنية', 'الاسم', 'الهاتف', 'عدد الديون', `المتبقي (${section.currencyName})`]);
        for (const p of section.agingSection.partyRows) {
          pushRow([p.bucketLabel, p.partyName, p.phone, String(p.debtCount), p.remainingText]);
        }
      }
      lines.push('');
    }

    if (section.closingRows !== null) {
      pushRow(['تقرير الجرد والإغلاق اليومي']);
      pushRow(['التاريخ', 'المتوقع', 'المعدود', 'الفرق', 'الحالة', 'ملاحظة']);
      for (const row of section.closingRows) {
        pushRow([
          row.dateIso,
          row.expectedText,
          row.countedText,
          row.differenceText,
          row.statusLabel,
          row.note,
        ]);
      }
      lines.push('');
    }

    if (section.movements.length > 0) {
      pushRow([section.movementsHeading]);
      pushRow([
        'التاريخ',
        'رقم القيد',
        'البيان / الوصف',
        'الحساب / الفئة',
        `المبلغ (${section.currencyName})`,
        section.balanceColumnHeader,
      ]);
      for (const row of section.movements) {
        pushRow([
          row.dateIso,
          row.refCode,
          row.description,
          row.accountOrCategory,
          row.amountText,
          row.runningBalanceText,
        ]);
      }
      lines.push('');
    }
  }

  return new Blob(['\uFEFF' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' });
}

/** Crisp Arabic text summary for WhatsApp sharing alongside the PDF/CSV file. */
export function buildUnifiedWhatsappSummary(doc: UnifiedReportDocument): string {
  const lines: string[] = [
    `*قيّد • ${doc.title}*`,
    `رقم التقرير: ${doc.reportNumber}`,
    `الفترة: ${doc.periodArabic}`,
    `${doc.mode === 'business' ? 'المنشأة' : 'المستخدم'}: ${doc.beneficiary.entityName}`,
    '',
  ];
  for (const section of doc.sections) {
    lines.push(`— ${section.currencyHeaderLabel} —`);
    for (const kpi of section.kpis) {
      lines.push(`• ${kpi.label}: ${kpi.amountText} ${kpi.currencyName}`);
    }
    // Said once, right under cash figures only: debts are not part of a cash balance.
    if (doc.kind !== 'statement' && doc.kind !== 'aging' && doc.kind !== 'debts_intelligence') {
      lines.push('• الديون لا تدخل في هذا الرصيد.');
    }
    if (section.debtCashText !== null) lines.push(`• ${section.debtCashText}`);
    if (section.agingSection !== null) {
      lines.push(
        `• ديون لك: ${section.agingSection.receivableTotalText} ${section.currencyName} | ديون عليك: ${section.agingSection.payableTotalText} ${section.currencyName}`,
      );
    }
    lines.push('');
  }
  return lines.join('\n');
}
