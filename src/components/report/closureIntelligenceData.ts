/**
 * Offline Cashbox Closure Intelligence Data Engine ("تقرير الجرد والإغلاق التحليلي — Cashbox Closure PDF").
 *
 * Business Mode Only:
 *  - Computes every figure directly from stored `closings`, `cashItems`, and `internalTransfers`
 *    strictly in integer `Minor` units (`src/domain/money.ts`).
 *  - Internal transfers (`cash ⇄ bank`) live in `internalTransfers` and NEVER inflate sales/income
 *    or expenses — they only adjust liquidity distribution between Cash Drawer and Bank channels.
 *  - Compares the current closing against the average of the last 5–10 previous closings of the
 *    same cadence (`daily` or `weekly`) and highlights shortages, notes, last balanced closing,
 *    and recurring monthly shortage patterns.
 */

import { addAmounts, minor, subtractAmounts, type Minor, formatDisplayIn } from '../../domain/money';
import type { CashItem } from '../../domain/types';
import {
  figuresFor,
  statusOf,
  type ClosingRevision,
  type ClosingStatus,
  type DailyClosing,
} from '../../features/cashbook/closing';
import type { InternalTransfer } from '../../features/cashbook/extras';
import type { CurrencyExchange } from '../../features/cashbook/exchange';
import { fullCurrencyName } from '../../features/cashbook/flags';
import { isDebtCash } from '../../features/cashbook/selectors';
import type { ExecutiveDeltaBadge, ExecutiveInsight } from './executiveReportData';
import { formatArabicDate, type IndicatorTone } from './unifiedReportData';

export type ClosureCadence = 'daily' | 'weekly';

export interface ClosureKpiCard {
  readonly id: 'sales' | 'expenses' | 'expected' | 'counted';
  readonly label: string;
  readonly amountText: string;
  readonly currencyName: string;
  readonly badge: ExecutiveDeltaBadge;
}

export interface ClosureComparisonMetric {
  readonly hasComparison: boolean;
  readonly comparedCount: number;
  readonly cadenceLabel: string;
  readonly emptyMessage: string;
  readonly currentSalesMinor: Minor;
  readonly avgSalesMinor: Minor;
  readonly currentSalesText: string;
  readonly avgSalesText: string;
  readonly salesDeltaText: string;
  readonly salesDeltaTone: IndicatorTone;
  readonly currentExpenseMinor: Minor;
  readonly avgExpenseMinor: Minor;
  readonly currentExpenseText: string;
  readonly avgExpenseText: string;
  readonly expenseDeltaText: string;
  readonly expenseDeltaTone: IndicatorTone;
}

export interface LiquidityChannelSlice {
  readonly id: 'cash' | 'bank' | 'wallet';
  readonly label: string;
  readonly amountMinor: Minor;
  readonly amountText: string;
  readonly percent: number;
  readonly percentText: string;
  readonly colorHex: string;
}

export interface ClosureVarianceBanner {
  readonly status: ClosingStatus;
  readonly tone: IndicatorTone;
  readonly headline: string;
  readonly differenceText: string;
  readonly reasonNote: string;
  readonly lastBalancedInfo: string;
}

export interface ClosureIntelligenceSection {
  readonly currency: string;
  readonly currencyName: string;
  readonly currencyHeaderLabel: string;
  readonly closingRef: string;
  readonly closingDateIso: string;
  readonly closingDateArabic: string;
  readonly revisionNumber: number;
  readonly isDraft: boolean;
  readonly status: ClosingStatus;
  readonly kpis: readonly ClosureKpiCard[];
  readonly comparison: ClosureComparisonMetric;
  readonly liquidityChannels: readonly LiquidityChannelSlice[];
  readonly totalLiquidityText: string;
  readonly internalTransfersExcludedCount: number;
  readonly varianceBanner: ClosureVarianceBanner;
  readonly insights: readonly ExecutiveInsight[];
}

export interface ClosureIntelligenceDocument {
  readonly reportNumber: string;
  readonly title: string;
  readonly subtitle: string;
  readonly cadence: ClosureCadence;
  readonly cadenceLabel: string;
  readonly issueDateIso: string;
  readonly issueDateArabic: string;
  readonly entityName: string;
  readonly ownerName: string;
  readonly phone?: string;
  readonly activity?: string;
  readonly showSignature: boolean;
  readonly showStamp: boolean;
  readonly showQr: boolean;
  readonly qrPayload: string;
  readonly fileStem: string;
  readonly sections: readonly ClosureIntelligenceSection[];
}

export interface BuildClosureIntelligenceInput {
  readonly currencies: readonly string[];
  readonly cadence: ClosureCadence;
  /** Optional ISO date of the specific closing to analyze; defaults to latest closing in each currency or `today`. */
  readonly targetClosingDateIso?: string;
  readonly today: string;
  readonly shopName: string;
  readonly ownerName: string;
  readonly phone?: string;
  readonly activity?: string;
  readonly showSignature: boolean;
  readonly showStamp: boolean;
  readonly showQr: boolean;
  readonly cashItems: readonly CashItem[];
  readonly transfers: readonly InternalTransfer[];
  readonly exchanges?: readonly CurrencyExchange[];
  readonly closings: readonly DailyClosing[];
}

function shiftDaysIso(dateIso: string, deltaDays: number): string {
  const [y, m, d] = dateIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + deltaDays));
  return [
    String(dt.getUTCFullYear()),
    String(dt.getUTCMonth() + 1).padStart(2, '0'),
    String(dt.getUTCDate()).padStart(2, '0'),
  ].join('-');
}

function formatPlain(value: Minor, currency: string): string {
  const n = Number(value);
  if (n < 0) return `${formatDisplayIn(currency, minor(Math.abs(n)))} عجز`;
  return formatDisplayIn(currency, value);
}

function formatSigned(value: Minor, currency: string): string {
  const n = Number(value);
  if (n > 0) return `+${formatDisplayIn(currency, value)}`;
  if (n < 0) return `${formatDisplayIn(currency, minor(Math.abs(n)))} عجز`;
  return formatDisplayIn(currency, minor(0));
}

function buildReportCode(dateIso: string, currencies: readonly string[], revision: number): string {
  const seed = `CLOSURE|${dateIso}|${currencies.join(',')}|${String(revision)}`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = String((Math.abs(hash) % 9000) + 1000);
  return `#QYD-CL-${dateIso.slice(0, 4)}-${num}`;
}

/**
 * The last revision of a closing, or null when the closing carries none.
 *
 * A closing is meant to carry at least one revision, but a book saved by an older build can hold one without the list at
 * all, and reading `revisions.length` on it threw: the closure report could not be produced at all, and the screen said
 * only that it had failed. A missing list is treated as a closing with no revision figures, which the section already
 * knows how to render from the day's own cash rows.
 */
function latestRev(closing: DailyClosing): ClosingRevision | null {
  const revisions = closing.revisions ?? [];
  return revisions.length === 0 ? null : revisions[revisions.length - 1]!;
}

/**
 * Computes period Sales/Income and Expenses strictly from active `cashItems` (excluding cancelled rows
 * and strictly separate from `internalTransfers`).
 */
function periodSalesAndExpenses(
  items: readonly CashItem[],
  currency: string,
  startIso: string,
  endIso: string,
): { readonly sales: Minor; readonly expenses: Minor } {
  let sales = minor(0);
  let expenses = minor(0);
  for (const item of items) {
    if (item.cancelled || item.currency !== currency) continue;
    if (item.dateIso < startIso || item.dateIso > endIso) continue;
    // A collection is cash that arrived against a debt, and a settlement is cash that left against one: the sale and the
    // purchase were recorded when the debt was created. The drawer still counts them; these two lines do not.
    if (isDebtCash(item)) continue;
    if (item.kind === 'INCOME') {
      sales = addAmounts(sales, item.amountMinor);
    } else {
      expenses = addAmounts(expenses, item.amountMinor);
    }
  }
  return { sales, expenses };
}

function computeDelta(current: Minor, avg: Minor, invertGood = false): { text: string; tone: IndicatorTone } {
  const c = Number(current);
  const a = Number(avg);
  if (a === 0 && c === 0) return { text: '0%', tone: 'warn' };
  if (a === 0) return { text: 'جديد', tone: invertGood ? 'warn' : 'ok' };
  const pct = Math.round(((c - a) / Math.abs(a)) * 100);
  const text = `${pct > 0 ? '+' : ''}${String(pct)}%`;
  let tone: IndicatorTone;
  if (invertGood) {
    tone = pct <= 0 ? 'ok' : pct <= 10 ? 'warn' : 'danger';
  } else {
    tone = pct >= 0 ? 'ok' : pct >= -10 ? 'warn' : 'danger';
  }
  return { text, tone };
}

function buildCurrencySection(
  currency: string,
  input: BuildClosureIntelligenceInput,
): ClosureIntelligenceSection {
  const curName = fullCurrencyName(currency);
  const curHeader = `${curName} (${currency})`;
  const cadenceLabel = input.cadence === 'weekly' ? 'إغلاق أسبوعي' : 'إغلاق يومي';

  // Closings for this currency sorted newest first
  const currencyClosings = input.closings
    .filter((c) => c.currency === currency)
    .slice()
    .sort((a, b) => (a.dateIso < b.dateIso ? 1 : a.dateIso > b.dateIso ? -1 : 0));

  const selectedClosing =
    input.targetClosingDateIso !== undefined && input.targetClosingDateIso !== ''
      ? (currencyClosings.find((c) => c.dateIso === input.targetClosingDateIso) ?? currencyClosings[0])
      : currencyClosings[0];

  const closingDateIso = selectedClosing?.dateIso ?? input.today;
  const closingDateArabic = formatArabicDate(closingDateIso);
  const isDraft = selectedClosing === undefined;
  const revision = selectedClosing !== undefined ? latestRev(selectedClosing) : null;
  const revisionNumber = revision?.revision ?? 0;

  // Period window: 1 day for daily closure, 7 days ending on closingDateIso for weekly closure
  const periodStartIso = input.cadence === 'weekly' ? shiftDaysIso(closingDateIso, -6) : closingDateIso;

  // Compute sales & expenses strictly from active cashItems (internal transfers NEVER included)
  const periodFlows = periodSalesAndExpenses(input.cashItems, currency, periodStartIso, closingDateIso);
  const dayFigures = figuresFor(
    input.cashItems,
    closingDateIso,
    currency,
    undefined,
    input.transfers,
    input.exchanges,
  );

  // The closing's own figures already keep the two apart (see closing.ts): income is trade, and the collections are
  // cash the drawer gained. Adding them back here is what made this report call a collected debt a sale.
  const salesMinor =
    input.cadence === 'daily' && revision !== null ? revision.incomeMinor : periodFlows.sales;
  const expenseMinor =
    input.cadence === 'daily' && revision !== null ? revision.expenseMinor : periodFlows.expenses;
  const expectedMinor = revision !== null ? revision.expectedMinor : dayFigures.expectedMinor;
  const countedMinor = revision !== null ? revision.countedMinor : dayFigures.expectedMinor;
  const differenceMinor = revision !== null ? revision.differenceMinor : minor(0);
  const status: ClosingStatus = revision !== null ? revision.status : statusOf(differenceMinor);

  const closingRef = isDraft
    ? `مسودة-${closingDateIso}`
    : `#CL-${closingDateIso.replace(/-/g, '')}-R${String(revisionNumber)}`;

  // Previous 5-10 closings (strictly dated BEFORE closingDateIso)
  const priorClosings = currencyClosings.filter((c) => c.dateIso < closingDateIso).slice(0, 10);

  const hasComparison = priorClosings.length >= 1;
  let avgSalesMinor = minor(0);
  let avgExpenseMinor = minor(0);

  if (hasComparison) {
    let totalSalesNum = 0;
    let totalExpNum = 0;
    for (const prev of priorClosings) {
      const r = latestRev(prev);
      if (r === null) continue;
      if (input.cadence === 'weekly') {
        const pStart = shiftDaysIso(prev.dateIso, -6);
        const pf = periodSalesAndExpenses(input.cashItems, currency, pStart, prev.dateIso);
        totalSalesNum += Number(pf.sales);
        totalExpNum += Number(pf.expenses);
      } else {
        totalSalesNum += Number(r.incomeMinor);
        totalExpNum += Number(r.expenseMinor);
      }
    }
    avgSalesMinor = minor(Math.round(totalSalesNum / priorClosings.length));
    avgExpenseMinor = minor(Math.round(totalExpNum / priorClosings.length));
  }

  const salesDelta = computeDelta(salesMinor, avgSalesMinor, false);
  const expDelta = computeDelta(expenseMinor, avgExpenseMinor, true);

  const comparison: ClosureComparisonMetric = {
    hasComparison,
    comparedCount: priorClosings.length,
    cadenceLabel,
    emptyMessage: 'تظهر المقارنة مع متوسط الإغلاقات السابقة بعد تسجيل إغلاقين على الأقل.',
    currentSalesMinor: salesMinor,
    avgSalesMinor,
    currentSalesText: formatPlain(salesMinor, currency),
    avgSalesText: formatPlain(avgSalesMinor, currency),
    salesDeltaText: salesDelta.text,
    salesDeltaTone: salesDelta.tone,
    currentExpenseMinor: expenseMinor,
    avgExpenseMinor,
    currentExpenseText: formatPlain(expenseMinor, currency),
    avgExpenseText: formatPlain(avgExpenseMinor, currency),
    expenseDeltaText: expDelta.text,
    expenseDeltaTone: expDelta.tone,
  };

  // Status badge for actual counted balance
  const statusBadge: ExecutiveDeltaBadge = isDraft
    ? { arrow: 'flat', text: 'قبل الجرد', tone: 'warn', comparisonLabel: 'مسودة حية' }
    : status === 'BALANCED'
      ? { arrow: 'flat', text: 'متطابق', tone: 'ok', comparisonLabel: 'فرق 0' }
      : status === 'SHORTAGE'
        ? {
            arrow: 'down',
            text: `عجز ${formatPlain(minor(Math.abs(Number(differenceMinor))), currency)}`,
            tone: 'danger',
            comparisonLabel: 'عن الدفتري',
          }
        : {
            arrow: 'up',
            text: `فائض ${formatPlain(differenceMinor, currency)}`,
            tone: 'warn',
            comparisonLabel: 'عن الدفتري',
          };

  const kpis: readonly ClosureKpiCard[] = [
    {
      id: 'sales',
      label: 'مبيعات / دخل الفترة',
      amountText: formatPlain(salesMinor, currency),
      currencyName: curName,
      badge: hasComparison
        ? {
            arrow:
              Number(salesMinor) > Number(avgSalesMinor)
                ? 'up'
                : Number(salesMinor) < Number(avgSalesMinor)
                  ? 'down'
                  : 'flat',
            text: salesDelta.text,
            tone: salesDelta.tone,
            comparisonLabel: 'عن المتوسط',
          }
        : { arrow: 'flat', text: cadenceLabel, tone: 'ok', comparisonLabel: 'دخل فعلي' },
    },
    {
      id: 'expenses',
      label: 'مصروفات الفترة',
      amountText: formatPlain(expenseMinor, currency),
      currencyName: curName,
      badge: hasComparison
        ? {
            arrow:
              Number(expenseMinor) > Number(avgExpenseMinor)
                ? 'up'
                : Number(expenseMinor) < Number(avgExpenseMinor)
                  ? 'down'
                  : 'flat',
            text: expDelta.text,
            tone: expDelta.tone,
            comparisonLabel: 'عن المتوسط',
          }
        : { arrow: 'flat', text: cadenceLabel, tone: 'warn', comparisonLabel: 'مصروف فعلي' },
    },
    {
      id: 'expected',
      label: 'الرصيد المتوقع دفترياً',
      amountText: formatPlain(expectedMinor, currency),
      currencyName: curName,
      badge: {
        arrow: 'flat',
        text: 'دفتري',
        tone: 'ok',
        comparisonLabel: 'محسوب تلقائياً',
      },
    },
    {
      id: 'counted',
      label: 'الرصيد الفعلي عند الجرد',
      amountText: formatPlain(countedMinor, currency),
      currencyName: curName,
      badge: statusBadge,
    },
  ];

  // Liquidity Distribution Across Channels (Cash Drawer vs Bank/Transfer vs Electronic Wallets/Cards)
  // Strictly up to closingDateIso, incorporating active internal transfers drawer ⇄ bank
  let cashMinor = minor(0);
  let bankMinor = minor(0);
  let walletMinor = minor(0);

  for (const item of input.cashItems) {
    if (item.cancelled || item.currency !== currency || item.dateIso > closingDateIso) continue;
    const isIncome = item.kind === 'INCOME';
    const apply = (acc: Minor): Minor =>
      isIncome ? addAmounts(acc, item.amountMinor) : subtractAmounts(acc, item.amountMinor);

    if (item.source !== 'MANUAL' || item.transactionType === null || item.transactionType === 'cash') {
      cashMinor = apply(cashMinor);
    } else if (item.transactionType === 'wallet' || item.transactionType === 'card') {
      walletMinor = apply(walletMinor);
    } else {
      bankMinor = apply(bankMinor);
    }
  }

  let internalTransfersExcludedCount = 0;
  for (const tr of input.transfers) {
    if (tr.cancelled || tr.currency !== currency || tr.dateIso > closingDateIso) continue;
    if (tr.dateIso >= periodStartIso && tr.dateIso <= closingDateIso) {
      internalTransfersExcludedCount += 1;
    }
    if (tr.from === 'drawer' && tr.to === 'bank') {
      cashMinor = subtractAmounts(cashMinor, tr.amountMinor);
      bankMinor = addAmounts(bankMinor, tr.amountMinor);
    } else if (tr.from === 'bank' && tr.to === 'drawer') {
      bankMinor = subtractAmounts(bankMinor, tr.amountMinor);
      cashMinor = addAmounts(cashMinor, tr.amountMinor);
    }
  }

  // If an actual physical count was recorded for this closing, adjust the cash drawer figure to reflect actual counted cash
  if (revision !== null && Number(differenceMinor) !== 0) {
    cashMinor = addAmounts(cashMinor, differenceMinor);
  }

  const positiveSum =
    Math.max(0, Number(cashMinor)) + Math.max(0, Number(bankMinor)) + Math.max(0, Number(walletMinor));
  const totalLiquidityMinor = addAmounts(addAmounts(cashMinor, bankMinor), walletMinor);

  const pctOf = (val: Minor): number => {
    const pos = Math.max(0, Number(val));
    if (positiveSum <= 0) return 0;
    return Math.round((pos * 100) / positiveSum);
  };

  const liquidityChannels: readonly LiquidityChannelSlice[] = [
    {
      id: 'cash',
      label: 'كاش (الدرج النقدي)',
      amountMinor: cashMinor,
      amountText: formatPlain(cashMinor, currency),
      percent: pctOf(cashMinor),
      percentText: `${String(pctOf(cashMinor))}%`,
      colorHex: '#1E3A5F',
    },
    {
      id: 'bank',
      label: 'بنك وتحويلات',
      amountMinor: bankMinor,
      amountText: formatPlain(bankMinor, currency),
      percent: pctOf(bankMinor),
      percentText: `${String(pctOf(bankMinor))}%`,
      colorHex: '#6D28D9',
    },
    {
      id: 'wallet',
      label: 'محافظ إلكترونية وبطاقات',
      amountMinor: walletMinor,
      amountText: formatPlain(walletMinor, currency),
      percent: pctOf(walletMinor),
      percentText: `${String(pctOf(walletMinor))}%`,
      colorHex: '#4F46E5',
    },
  ];

  // Find last balanced closing
  const lastBalanced = currencyClosings.find((c) => latestRev(c)?.status === 'BALANCED');
  const lastBalancedRevision = lastBalanced === undefined ? null : latestRev(lastBalanced);
  const lastBalancedInfo =
    lastBalanced !== undefined && lastBalancedRevision !== null
      ? `آخر إغلاق متطابق: ${formatArabicDate(lastBalanced.dateIso)} (#CL-${lastBalanced.dateIso.replace(/-/g, '')}-R${String(lastBalancedRevision.revision)})`
      : 'لا يوجد إغلاق متطابق سابق مسجّل لهذه العملة.';

  const noteParts: string[] = [];
  if (revision?.note !== null && revision?.note !== undefined && revision.note.trim() !== '') {
    noteParts.push(`ملاحظة الإغلاق: ${revision.note.trim()}`);
  }
  if (
    revision?.correctionReason !== null &&
    revision?.correctionReason !== undefined &&
    revision.correctionReason.trim() !== ''
  ) {
    noteParts.push(`سبب التعديل: ${revision.correctionReason.trim()}`);
  }
  const reasonNote =
    noteParts.length > 0
      ? noteParts.join(' • ')
      : isDraft
        ? 'هذا التقرير يعرض أرقام الدفتر الحية قبل اعتماد الجرد الفعلي.'
        : 'لم تُسجّل ملاحظة إضافية عند إتمام هذا الإغلاق.';

  const varianceBanner: ClosureVarianceBanner = {
    status,
    tone: isDraft ? 'warn' : status === 'BALANCED' ? 'ok' : status === 'SHORTAGE' ? 'danger' : 'warn',
    headline: isDraft
      ? 'جرد قيد المراجعة — لم يُعتمد إغلاق رسمي لهذا اليوم بعد'
      : status === 'BALANCED'
        ? 'الصندوق متطابق تماماً بين الرصيد الدفتري والجرد الفعلي'
        : status === 'SHORTAGE'
          ? `تم رصد عجز نقدي بقيمة ${formatPlain(minor(Math.abs(Number(differenceMinor))), currency)} ${curName}`
          : `تم رصد فائض نقدي بقيمة ${formatPlain(differenceMinor, currency)} ${curName}`,
    differenceText: formatSigned(differenceMinor, currency),
    reasonNote,
    lastBalancedInfo,
  };

  // Auto-Insights ("سجل الفروقات والتنبيهات")
  const insights: ExecutiveInsight[] = [];

  // 1. Recurring monthly shortage detection
  const closingMonth = closingDateIso.slice(0, 7);
  const monthlyShortageCount = currencyClosings.filter(
    (c) => c.dateIso.startsWith(closingMonth) && latestRev(c)?.status === 'SHORTAGE',
  ).length;

  if (monthlyShortageCount >= 2) {
    insights.push({
      id: 'recurring-shortage',
      tone: 'danger',
      text: `تنبيه متكرر: تكرر العجز النقدي في ${String(monthlyShortageCount)} إغلاقات خلال هذا الشهر — يُنصح بمراجعة سجل الفواتير والدرج.`,
    });
  } else if (status === 'SHORTAGE') {
    insights.push({
      id: 'single-shortage',
      tone: 'danger',
      text: `وُجد عجز بقيمة ${formatPlain(minor(Math.abs(Number(differenceMinor))), currency)} ${curName}. ${lastBalancedInfo}.`,
    });
  } else if (status === 'SURPLUS') {
    insights.push({
      id: 'single-surplus',
      tone: 'warn',
      text: `وُجد فائض نقدي بقيمة ${formatPlain(differenceMinor, currency)} ${curName} عن الرصيد الدفتري المتوقع.`,
    });
  } else if (!isDraft) {
    insights.push({
      id: 'balanced-ok',
      tone: 'ok',
      text: 'تم اعتماد الجرد بمطابقة 100% دون أي فروقات بين الدفتر والدرج الفعلي.',
    });
  }

  // 2. Performance vs historical closing average
  if (hasComparison && Number(avgSalesMinor) > 0) {
    const pct = Math.round(((Number(salesMinor) - Number(avgSalesMinor)) / Number(avgSalesMinor)) * 100);
    if (pct >= 10) {
      insights.push({
        id: 'sales-above-avg',
        tone: 'ok',
        text: `تجاوزت مبيعات هذا الإغلاق متوسط آخر ${String(priorClosings.length)} إغلاقات بنسبة +${String(pct)}%.`,
      });
    } else if (pct <= -10) {
      insights.push({
        id: 'sales-below-avg',
        tone: 'warn',
        text: `انخفضت مبيعات هذا الإغلاق بنسبة ${String(Math.abs(pct))}% عن متوسط آخر ${String(priorClosings.length)} إغلاقات.`,
      });
    } else {
      insights.push({
        id: 'sales-near-avg',
        tone: 'ok',
        text: `أداء المبيعات في هذا الإغلاق مستقر وقريب من متوسط آخر ${String(priorClosings.length)} إغلاقات.`,
      });
    }
  }

  // 3. Internal transfers separation audit note
  if (internalTransfersExcludedCount > 0) {
    insights.push({
      id: 'transfers-excluded',
      tone: 'ok',
      text: `تم فصل ${String(internalTransfersExcludedCount)} تحويلات داخلية (بين الكاش والبنك) تلقائياً حتى لا تؤثر على أرقام المبيعات أو المصروفات.`,
    });
  }

  // 4. Liquidity distribution insight
  const cashSlice = liquidityChannels[0]!;
  if (positiveSum > 0) {
    if (cashSlice.percent >= 80) {
      insights.push({
        id: 'cash-heavy',
        tone: 'warn',
        text: `تتركز ${cashSlice.percentText} من السيولة نقداً في الدرج (${cashSlice.amountText} ${curName}) — يُفضل توريد فائض الكاش للبنك.`,
      });
    } else {
      insights.push({
        id: 'liquidity-mix',
        tone: 'ok',
        text: `توزيع السيولة متوازن: ${cashSlice.percentText} كاش في الدرج و${String(100 - cashSlice.percent)}% في البنك والمحافظ.`,
      });
    }
  }

  return {
    currency,
    currencyName: curName,
    currencyHeaderLabel: curHeader,
    closingRef,
    closingDateIso,
    closingDateArabic,
    revisionNumber,
    isDraft,
    status,
    kpis,
    comparison,
    liquidityChannels,
    totalLiquidityText: formatPlain(totalLiquidityMinor, currency),
    internalTransfersExcludedCount,
    varianceBanner,
    insights: insights.slice(0, 5),
  };
}

export function buildClosureIntelligenceDocument(
  input: BuildClosureIntelligenceInput,
): ClosureIntelligenceDocument {
  const currencies = input.currencies.length > 0 ? input.currencies : ['YER'];
  const sections = currencies.map((code) => buildCurrencySection(code, input));
  const primarySection = sections[0]!;
  const reportNumber = buildReportCode(
    primarySection.closingDateIso,
    currencies,
    primarySection.revisionNumber,
  );
  const entityName = input.shopName.trim() !== '' ? input.shopName.trim() : 'منشأة تجارية — قيّد';
  const cadenceLabel = input.cadence === 'weekly' ? 'جرد وإغلاق أسبوعي' : 'جرد وإغلاق يومي';

  const qrPayload = [
    'QAYYED',
    reportNumber,
    'CLOSURE_INTELLIGENCE',
    currencies.join('+'),
    primarySection.closingDateIso,
    primarySection.status,
  ].join('|');

  const curSlug = currencies.length === 1 ? currencies[0]! : 'MULTI';
  return {
    reportNumber,
    title: 'تقرير الجرد والإغلاق التحليلي',
    subtitle: `${cadenceLabel} • مطابقة الدرج، توزيع السيولة، ومقارنة الأداء — بدون إنترنت`,
    cadence: input.cadence,
    cadenceLabel,
    issueDateIso: input.today,
    issueDateArabic: formatArabicDate(input.today),
    entityName,
    ownerName: input.ownerName.trim(),
    phone: input.phone?.trim() ?? '',
    activity: input.activity?.trim() ?? '',
    showSignature: input.showSignature,
    showStamp: input.showStamp,
    showQr: input.showQr,
    qrPayload,
    fileStem: `تقرير-الجرد-والإغلاق-${curSlug}-${primarySection.closingDateIso}`,
    sections,
  };
}

export function buildClosureIntelligenceWhatsappSummary(doc: ClosureIntelligenceDocument): string {
  const lines: string[] = [
    `🔐 *${doc.title} — قيّد (Qayyed)*`,
    `رقم الإغلاق: ${doc.reportNumber} (${doc.cadenceLabel})`,
    `المنشأة: ${doc.entityName}`,
    '',
  ];
  for (const sec of doc.sections) {
    lines.push(`*— ${sec.currencyHeaderLabel} (${sec.closingDateArabic}) —*`);
    for (const k of sec.kpis) {
      lines.push(`• ${k.label}: ${k.amountText} ${sec.currencyName}`);
    }
    lines.push(`• الحالة: ${sec.varianceBanner.headline}`);
    lines.push('');
  }
  return lines.join('\n').trim();
}
