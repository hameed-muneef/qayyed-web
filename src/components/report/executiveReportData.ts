/**
 * Offline Executive Analytics Data Engine ("التقرير التحليلي الذكي — Executive PDF").
 *
 * Single Source of Truth:
 *  - Every amount is computed strictly from stored `cashItems` and `budgets` using integer `Minor`
 *    arithmetic (`src/domain/money.ts`) — zero floating-point money math, zero multi-currency mixing.
 *  - Internal transfers (`cash ⇄ bank`) live in `internalTransfersStore` and are strictly excluded
 *    from income/expense aggregations so cashflow and trends are never inflated.
 *  - Auto-Insights Engine runs 100% locally via deterministic financial rules (no cloud AI, no internet).
 */

import { addAmounts, minor, subtractAmounts, type Minor, formatDisplayIn } from '../../domain/money';
import type { Budget, CashItem, Mode } from '../../domain/types';
import { textKey } from '../../features/budgets/rules';
import { fullCurrencyName } from '../../features/cashbook/flags';
import { isDebtCash, totalsFor } from '../../features/cashbook/selectors';
import { formatArabicDate, type IndicatorTone } from './unifiedReportData';

export type ExecutiveComparisonPeriod = 'mom' | 'last3' | 'last6';
export type ExecutiveScope = 'general' | 'cashbook' | 'budget';

export interface ExecutiveDeltaBadge {
  readonly arrow: 'up' | 'down' | 'flat';
  readonly text: string;
  readonly tone: IndicatorTone;
  readonly comparisonLabel: string;
}

export interface ExecutiveKpiMetric {
  readonly id: 'balance' | 'income' | 'expense' | 'netflow';
  readonly label: string;
  readonly amountMinor: Minor;
  readonly amountText: string;
  readonly currencyName: string;
  readonly badge: ExecutiveDeltaBadge;
}

export interface MonthlyTrendRow {
  readonly monthKey: string; // YYYY-MM
  readonly label: string; // ديسمبر 2026
  readonly shortLabel: string; // ديسمبر
  readonly incomeMinor: Minor;
  readonly expenseMinor: Minor;
  readonly netMinor: Minor;
  readonly incomeText: string;
  readonly expenseText: string;
  readonly netText: string;
  readonly changeText: string;
  readonly changeTone: IndicatorTone;
  readonly hasActivity: boolean;
}

export interface TopExpenseSlice {
  readonly category: string;
  readonly amountMinor: Minor;
  readonly amountText: string;
  readonly percent: number;
  readonly percentText: string;
  readonly budgetedMinor: Minor | null;
  readonly overBudget: boolean;
  readonly colorHex: string;
}

export interface DailyLiquidityPoint {
  readonly day: number;
  readonly dateIso: string;
  readonly balanceMinor: Minor;
  readonly dailyIncomeMinor: Minor;
  readonly dailyExpenseMinor: Minor;
}

export interface ExecutiveInsight {
  readonly id: string;
  readonly tone: IndicatorTone; // ok (green), warn (amber), danger (red)
  readonly text: string;
}

export interface ExecutiveCurrencySection {
  readonly currency: string;
  readonly currencyName: string;
  readonly currencyHeaderLabel: string;
  readonly kpis: readonly ExecutiveKpiMetric[];
  readonly hasHistoricalComparison: boolean;
  readonly emptyTrendMessage: string;
  readonly trendMonths: readonly MonthlyTrendRow[];
  readonly topExpenses: readonly TopExpenseSlice[];
  readonly totalExpenseText: string;
  readonly dailySeries: readonly DailyLiquidityPoint[];
  readonly dailySeriesTitle: string;
  readonly dailySeriesSubtitle: string;
  readonly dailyMinText: string;
  readonly dailyMaxText: string;
  readonly insights: readonly ExecutiveInsight[];
}

export interface ExecutiveReportDocument {
  readonly reportNumber: string;
  readonly scope: ExecutiveScope;
  readonly title: string;
  readonly subtitle: string;
  readonly comparisonPeriod: ExecutiveComparisonPeriod;
  readonly comparisonLabel: string;
  readonly issueDateIso: string;
  readonly issueDateArabic: string;
  readonly mode: Mode;
  readonly entityName: string;
  readonly ownerName: string;
  readonly phone?: string;
  readonly activity?: string;
  readonly showQr: boolean;
  readonly qrPayload: string;
  readonly fileStem: string;
  readonly sections: readonly ExecutiveCurrencySection[];
}

export interface BuildExecutiveReportInput {
  readonly currencies: readonly string[];
  readonly comparisonPeriod: ExecutiveComparisonPeriod;
  readonly scope: ExecutiveScope;
  readonly today: string;
  readonly mode: Mode;
  readonly shopName: string;
  readonly ownerName: string;
  readonly phone?: string;
  readonly activity?: string;
  readonly nearPercent: number;
  readonly showQr: boolean;
  readonly cashItems: readonly CashItem[];
  readonly budgets: readonly Budget[];
}

const ARABIC_MONTHS: readonly string[] = [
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
];

const EXPENSE_PALETTE: readonly string[] = ['#1E3A5F', '#6D28D9', '#4F46E5', '#334155', '#64748B'];

export const LOW_HISTORY_MESSAGE = 'تظهر المقارنة التاريخية بعد إتمام شهرين من التسجيل';

function shiftMonthKey(baseMonthKey: string, deltaMonths: number): string {
  const [yStr, mStr] = baseMonthKey.split('-');
  const y = Number(yStr) || 2026;
  const m = (Number(mStr) || 1) - 1;
  const dt = new Date(Date.UTC(y, m + deltaMonths, 1));
  const ny = dt.getUTCFullYear();
  const nm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${String(ny)}-${nm}`;
}

function monthShortArabic(monthKey: string): string {
  const m = Number(monthKey.slice(5, 7)) || 1;
  return ARABIC_MONTHS[m - 1] ?? monthKey.slice(5, 7);
}

function monthFullArabic(monthKey: string): string {
  const y = monthKey.slice(0, 4);
  return `${monthShortArabic(monthKey)} ${y}`;
}

function daysInMonth(monthKey: string): number {
  const y = Number(monthKey.slice(0, 4)) || 2026;
  const m = Number(monthKey.slice(5, 7)) || 1;
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function buildReportCode(today: string, scope: ExecutiveScope, currencies: readonly string[]): string {
  const seed = `EXEC|${today}|${scope}|${currencies.join(',')}`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = String((Math.abs(hash) % 9000) + 1000);
  return `#QYD-EX-${today.slice(0, 4)}-${num}`;
}

function sumMinor(values: readonly Minor[]): Minor {
  let acc = minor(0);
  for (const v of values) acc = addAmounts(acc, v);
  return acc;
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

function computeDeltaBadge(
  current: Minor,
  previous: Minor,
  comparisonLabel: string,
  invertGoodDirection = false,
): ExecutiveDeltaBadge {
  const cur = Number(current);
  const prev = Number(previous);

  if (prev === 0 && cur === 0) {
    return { arrow: 'flat', text: '0%', tone: 'warn', comparisonLabel };
  }
  if (prev === 0) {
    const positive = cur > 0;
    const tone: IndicatorTone = invertGoodDirection ? (positive ? 'warn' : 'ok') : positive ? 'ok' : 'danger';
    return {
      arrow: positive ? 'up' : 'down',
      text: 'جديد',
      tone,
      comparisonLabel,
    };
  }

  const rawPct = Math.round(((cur - prev) / Math.abs(prev)) * 100);
  if (rawPct === 0) {
    return { arrow: 'flat', text: '0%', tone: 'warn', comparisonLabel };
  }

  const isUp = rawPct > 0;
  const text = `${isUp ? '+' : ''}${String(rawPct)}%`;
  let tone: IndicatorTone;
  if (invertGoodDirection) {
    // For expenses: decrease is improvement (green), <=10% rise is caution (amber), >10% rise is critical (red)
    tone = !isUp ? 'ok' : rawPct <= 10 ? 'warn' : 'danger';
  } else {
    // For balance / income / net cashflow: increase is improvement (green), small drop amber, deeper drop red
    tone = isUp ? 'ok' : rawPct >= -10 ? 'warn' : 'danger';
  }
  return { arrow: isUp ? 'up' : 'down', text, tone, comparisonLabel };
}

function comparisonPeriodLabel(period: ExecutiveComparisonPeriod): string {
  switch (period) {
    case 'mom':
      return 'الشهر الحالي مقابل الماضي';
    case 'last3':
      return 'آخر 3 أشهر';
    case 'last6':
      return 'آخر 6 أشهر';
  }
}

function scopeTitle(scope: ExecutiveScope): { readonly title: string; readonly subtitle: string } {
  switch (scope) {
    case 'cashbook':
      return {
        title: 'التقرير التحليلي الذكي للصندوق',
        subtitle: 'تحليل السيولة والتدفقات النقدية ومقارنة الأداء الشهري',
      };
    case 'budget':
      return {
        title: 'التقرير التحليلي الذكي للميزانية',
        subtitle: 'تحليل بنود الإنفاق وتغطية الأيام المتبقية واتجاه المصروفات',
      };
    default:
      return {
        title: 'التقرير التحليلي الذكي',
        subtitle: 'ملخص تنفيذي شامل • اتجاه الدخل والمصروف • قراءة ذكية محلية',
      };
  }
}

function buildCurrencyAnalytics(
  currency: string,
  input: BuildExecutiveReportInput,
): ExecutiveCurrencySection {
  const curName = fullCurrencyName(currency);
  const currentMonth = input.today.slice(0, 7);
  const prevMonth = shiftMonthKey(currentMonth, -1);

  // Filter strictly to active (non-cancelled) real cashbook items for this currency.
  // Internal transfers live in internalTransfersStore and are NEVER included here.
  const activeItems = input.cashItems.filter((item) => !item.cancelled && item.currency === currency);

  // Window sizing for KPI comparison & trend chart
  const windowMonths = input.comparisonPeriod === 'last6' ? 6 : input.comparisonPeriod === 'last3' ? 3 : 1;
  const trendSpan = input.comparisonPeriod === 'last6' ? 6 : 3;

  const currentWindowKeys = new Set<string>();
  const previousWindowKeys = new Set<string>();
  for (let i = 0; i < windowMonths; i += 1) {
    currentWindowKeys.add(shiftMonthKey(currentMonth, -i));
    previousWindowKeys.add(shiftMonthKey(currentMonth, -(windowMonths + i)));
  }

  const prevWindowEndMonth = shiftMonthKey(currentMonth, -windowMonths);
  const prevWindowEndIso = `${prevWindowEndMonth}-${String(daysInMonth(prevWindowEndMonth)).padStart(2, '0')}`;

  // 1. KPI Totals (Current window vs Previous window)
  const currentBalance = totalsFor(activeItems, currency).netMinor;
  const previousBalance = totalsFor(
    activeItems.filter((it) => it.dateIso <= prevWindowEndIso),
    currency,
  ).netMinor;

  const curWindowItems = activeItems.filter((it) => currentWindowKeys.has(it.dateIso.slice(0, 7)));
  const prevWindowItems = activeItems.filter((it) => previousWindowKeys.has(it.dateIso.slice(0, 7)));

  // A collection is cash, not income: the sale was recorded when the debt was created, and the cashbook's own figures
  // leave it out. The report says the same thing the screen says.
  const curIncome = sumMinor(
    curWindowItems.filter((i) => i.kind === 'INCOME' && !isDebtCash(i)).map((i) => i.amountMinor),
  );
  const curExpense = sumMinor(
    curWindowItems.filter((i) => i.kind === 'EXPENSE' && !isDebtCash(i)).map((i) => i.amountMinor),
  );
  const curNetFlow = subtractAmounts(curIncome, curExpense);

  const prevIncome = sumMinor(
    prevWindowItems.filter((i) => i.kind === 'INCOME' && !isDebtCash(i)).map((i) => i.amountMinor),
  );
  const prevExpense = sumMinor(
    prevWindowItems.filter((i) => i.kind === 'EXPENSE' && !isDebtCash(i)).map((i) => i.amountMinor),
  );
  const prevNetFlow = subtractAmounts(prevIncome, prevExpense);

  const badgeRef =
    input.comparisonPeriod === 'mom'
      ? 'عن الشهر الماضي'
      : input.comparisonPeriod === 'last3'
        ? 'عن 3 أشهر سابقة'
        : 'عن 6 أشهر سابقة';

  const kpis: readonly ExecutiveKpiMetric[] = [
    {
      id: 'balance',
      label: 'صافي رصيد الصندوق (نقدي)',
      amountMinor: currentBalance,
      amountText: formatPlain(currentBalance, currency),
      currencyName: curName,
      badge: computeDeltaBadge(currentBalance, previousBalance, badgeRef, false),
    },
    {
      id: 'income',
      label: 'إجمالي الدخل',
      amountMinor: curIncome,
      amountText: formatPlain(curIncome, currency),
      currencyName: curName,
      badge: computeDeltaBadge(curIncome, prevIncome, badgeRef, false),
    },
    {
      id: 'expense',
      label: 'إجمالي المصروف',
      amountMinor: curExpense,
      amountText: formatPlain(curExpense, currency),
      currencyName: curName,
      badge: computeDeltaBadge(curExpense, prevExpense, badgeRef, true),
    },
    {
      id: 'netflow',
      label: 'صافي التدفق النقدي',
      amountMinor: curNetFlow,
      amountText: formatSigned(curNetFlow, currency),
      currencyName: curName,
      badge: computeDeltaBadge(curNetFlow, prevNetFlow, badgeRef, false),
    },
  ];

  // 2. Historical Monthly Trend (chronological oldest -> newest across 3 or 6 months)
  const distinctActiveMonths = new Set(activeItems.map((it) => it.dateIso.slice(0, 7)));
  const hasHistoricalComparison = distinctActiveMonths.size >= 2;

  const monthKeys: string[] = [];
  for (let i = trendSpan - 1; i >= 0; i -= 1) {
    monthKeys.push(shiftMonthKey(currentMonth, -i));
  }

  const trendMonths: MonthlyTrendRow[] = [];
  for (let idx = 0; idx < monthKeys.length; idx += 1) {
    const mk = monthKeys[idx]!;
    const itemsInMonth = activeItems.filter((it) => it.dateIso.slice(0, 7) === mk);
    const inc = sumMinor(
      itemsInMonth.filter((i) => i.kind === 'INCOME' && !isDebtCash(i)).map((i) => i.amountMinor),
    );
    const exp = sumMinor(
      itemsInMonth.filter((i) => i.kind === 'EXPENSE' && !isDebtCash(i)).map((i) => i.amountMinor),
    );
    const net = subtractAmounts(inc, exp);

    let changeText = '—';
    let changeTone: IndicatorTone = 'warn';
    if (idx > 0) {
      const prevRow = trendMonths[idx - 1]!;
      const delta = computeDeltaBadge(net, prevRow.netMinor, '', false);
      changeText =
        delta.text === 'جديد'
          ? 'جديد'
          : delta.arrow === 'up'
            ? `▲ ${delta.text}`
            : delta.arrow === 'down'
              ? `▼ ${delta.text}`
              : '0%';
      changeTone = delta.tone;
    }

    trendMonths.push({
      monthKey: mk,
      label: monthFullArabic(mk),
      shortLabel: monthShortArabic(mk),
      incomeMinor: inc,
      expenseMinor: exp,
      netMinor: net,
      incomeText: formatPlain(inc, currency),
      expenseText: formatPlain(exp, currency),
      netText: formatSigned(net, currency),
      changeText,
      changeTone,
      hasActivity: itemsInMonth.length > 0,
    });
  }

  // 3. Active budget for this currency (most relevant covering today or latest)
  const currencyBudgets = input.budgets.filter((b) => b.currency === currency);
  const activeBudget =
    currencyBudgets.find((b) => b.period.start <= input.today && b.period.end >= input.today) ??
    currencyBudgets[0] ??
    null;

  const budgetByKey = new Map<string, Minor>();
  if (activeBudget !== null) {
    for (const line of activeBudget.lines) {
      budgetByKey.set(textKey(line.category), line.budgetedMinor);
    }
  }

  // 4. Top 5 Expense Categories (from active comparison window)
  const expByCat = new Map<string, { label: string; total: Minor }>();
  for (const item of curWindowItems) {
    if (item.kind !== 'EXPENSE') continue;
    const rawCat = item.category.trim() !== '' ? item.category.trim() : 'مصروفات عامة';
    const key = textKey(rawCat);
    const existing = expByCat.get(key);
    if (existing !== undefined) {
      existing.total = addAmounts(existing.total, item.amountMinor);
    } else {
      expByCat.set(key, { label: rawCat, total: item.amountMinor });
    }
  }

  const totalWindowExpenseNum = Number(curExpense);
  const topExpenses: TopExpenseSlice[] = Array.from(expByCat.entries())
    .sort((a, b) => Number(b[1].total) - Number(a[1].total))
    .slice(0, 5)
    .map(([key, entry], idx) => {
      const pct =
        totalWindowExpenseNum > 0 ? Math.round((Number(entry.total) / totalWindowExpenseNum) * 100) : 0;
      const budgeted = budgetByKey.get(key) ?? null;
      const overBudget = budgeted !== null && Number(entry.total) > Number(budgeted);
      return {
        category: entry.label,
        amountMinor: entry.total,
        amountText: formatPlain(entry.total, currency),
        percent: pct,
        percentText: `${String(pct)}%`,
        budgetedMinor: budgeted,
        overBudget,
        colorHex: EXPENSE_PALETTE[idx % EXPENSE_PALETTE.length]!,
      };
    });

  // 5. Daily Liquidity / Spending Line Series (for current month up to today)
  const monthStartIso = `${currentMonth}-01`;
  const todayDay = Math.max(1, Math.min(daysInMonth(currentMonth), Number(input.today.slice(8, 10)) || 1));
  let runningBalance = totalsFor(
    activeItems.filter((it) => it.dateIso < monthStartIso),
    currency,
  ).netMinor;

  // Two pairs: what the shop earned and spent (the bars), and the cash that actually crossed the drawer (the line). A
  // collection belongs to the second and not the first.
  const dailyByDate = new Map<string, { inc: Minor; exp: Minor; cashIn: Minor; cashOut: Minor }>();
  for (const item of activeItems) {
    if (item.dateIso < monthStartIso || item.dateIso > input.today) continue;
    const slot = dailyByDate.get(item.dateIso) ?? {
      inc: minor(0),
      exp: minor(0),
      cashIn: minor(0),
      cashOut: minor(0),
    };
    if (item.kind === 'INCOME') {
      slot.cashIn = addAmounts(slot.cashIn, item.amountMinor);
      if (!isDebtCash(item)) slot.inc = addAmounts(slot.inc, item.amountMinor);
    } else {
      slot.cashOut = addAmounts(slot.cashOut, item.amountMinor);
      if (!isDebtCash(item)) slot.exp = addAmounts(slot.exp, item.amountMinor);
    }
    dailyByDate.set(item.dateIso, slot);
  }

  const dailySeries: DailyLiquidityPoint[] = [];
  let minVal = Number.POSITIVE_INFINITY;
  let maxVal = Number.NEGATIVE_INFINITY;
  for (let d = 1; d <= todayDay; d += 1) {
    const iso = `${currentMonth}-${String(d).padStart(2, '0')}`;
    const slot = dailyByDate.get(iso) ?? {
      inc: minor(0),
      exp: minor(0),
      cashIn: minor(0),
      cashOut: minor(0),
    };
    runningBalance = subtractAmounts(addAmounts(runningBalance, slot.cashIn), slot.cashOut);
    const val = input.scope === 'budget' ? Number(slot.exp) : Number(runningBalance);
    if (val < minVal) minVal = val;
    if (val > maxVal) maxVal = val;
    dailySeries.push({
      day: d,
      dateIso: iso,
      balanceMinor: runningBalance,
      dailyIncomeMinor: slot.inc,
      dailyExpenseMinor: slot.exp,
    });
  }

  if (!Number.isFinite(minVal)) minVal = 0;
  if (!Number.isFinite(maxVal)) maxVal = 0;

  // 6. Local Rule-Based Auto-Insights Engine (3–5 concise Arabic alerts)
  const insights: ExecutiveInsight[] = [];

  // Rule A: Biggest Category MoM Surge or Drop (current month vs previous month)
  const curMonthExpByCat = new Map<string, { label: string; total: number }>();
  const prevMonthExpByCat = new Map<string, number>();
  for (const item of activeItems) {
    if (item.kind !== 'EXPENSE') continue;
    const mk = item.dateIso.slice(0, 7);
    const label = item.category.trim() !== '' ? item.category.trim() : 'مصروفات عامة';
    const key = textKey(label);
    if (mk === currentMonth) {
      const slot = curMonthExpByCat.get(key) ?? { label, total: 0 };
      slot.total += Number(item.amountMinor);
      curMonthExpByCat.set(key, slot);
    } else if (mk === prevMonth) {
      prevMonthExpByCat.set(key, (prevMonthExpByCat.get(key) ?? 0) + Number(item.amountMinor));
    }
  }

  let topRise: { label: string; pct: number } | null = null;
  let topDrop: { label: string; pct: number } | null = null;
  for (const [key, curSlot] of curMonthExpByCat.entries()) {
    const prevAmt = prevMonthExpByCat.get(key) ?? 0;
    if (prevAmt <= 0) continue;
    const pct = Math.round(((curSlot.total - prevAmt) / prevAmt) * 100);
    if (pct >= 10 && (topRise === null || pct > topRise.pct)) {
      topRise = { label: curSlot.label, pct };
    }
    if (pct <= -10 && (topDrop === null || pct < topDrop.pct)) {
      topDrop = { label: curSlot.label, pct };
    }
  }
  if (topRise !== null) {
    insights.push({
      id: 'cat-rise',
      tone: topRise.pct >= 25 ? 'danger' : 'warn',
      text: `ارتفعت مصروفات بند «${topRise.label}» بنسبة ${String(topRise.pct)}% مقارنة بالشهر الماضي.`,
    });
  } else if (topDrop !== null) {
    insights.push({
      id: 'cat-drop',
      tone: 'ok',
      text: `انخفضت مصروفات بند «${topDrop.label}» بنسبة ${String(Math.abs(topDrop.pct))}% مقارنة بالشهر الماضي.`,
    });
  }

  // Rule B: Budget Overrun / Near-Limit Alerts
  if (activeBudget !== null && activeBudget.lines.length > 0) {
    const spentInBudgetPeriod = new Map<string, number>();
    for (const item of activeItems) {
      if (item.kind !== 'EXPENSE') continue;
      if (item.dateIso < activeBudget.period.start || item.dateIso > activeBudget.period.end) continue;
      const key = textKey(item.category.trim() !== '' ? item.category.trim() : 'مصروفات عامة');
      spentInBudgetPeriod.set(key, (spentInBudgetPeriod.get(key) ?? 0) + Number(item.amountMinor));
    }
    const overLines: string[] = [];
    const nearLines: { name: string; pct: number }[] = [];
    for (const line of activeBudget.lines) {
      const planned = Number(line.budgetedMinor);
      if (planned <= 0) continue;
      const spent = spentInBudgetPeriod.get(textKey(line.category)) ?? 0;
      const pct = Math.round((spent / planned) * 100);
      if (spent > planned) overLines.push(line.category);
      else if (pct >= input.nearPercent) nearLines.push({ name: line.category, pct });
    }
    if (overLines.length > 0) {
      insights.push({
        id: 'budget-over',
        tone: 'danger',
        text:
          overLines.length === 1
            ? `بند «${overLines[0]}» تجاوز المخطط له في الميزانية.`
            : `تجاوزت ${String(overLines.length)} بنود في الميزانية حدّها المخطط، أبرزها «${overLines[0]}».`,
      });
    } else if (nearLines.length > 0) {
      const topNear = nearLines.sort((a, b) => b.pct - a.pct)[0]!;
      insights.push({
        id: 'budget-near',
        tone: 'warn',
        text: `بند «${topNear.name}» اقترب من الحد المخطط له في الميزانية (${String(topNear.pct)}%).`,
      });
    } else {
      insights.push({
        id: 'budget-ok',
        tone: 'ok',
        text: 'جميع بنود الميزانية تسير ضمن الحدود المخططة حتى الآن.',
      });
    }
  }

  // Rule C: Remaining Days Coverage (Synced with Qayyed Budget Pace logic)
  const totalDays = daysInMonth(currentMonth);
  const daysRemaining = Math.max(0, totalDays - todayDay);
  const monthExpenseNum = Array.from(dailyByDate.values()).reduce((acc, s) => acc + Number(s.exp), 0);
  if (monthExpenseNum > 0 && daysRemaining > 0) {
    let availableMinorNum = Number(currentBalance);
    let poolExpenseNum = monthExpenseNum;
    let suffix = '';
    if (input.scope === 'budget' && activeBudget !== null && activeBudget.lines.length > 0) {
      const budgetKeys = new Set(activeBudget.lines.map((l) => textKey(l.category)));
      const totalPlanned = activeBudget.lines.reduce((acc, l) => acc + Number(l.budgetedMinor), 0);
      const budgetedSpent = activeItems
        .filter(
          (it) =>
            it.kind === 'EXPENSE' &&
            it.dateIso >= monthStartIso &&
            it.dateIso <= input.today &&
            budgetKeys.has(textKey(it.category.trim() !== '' ? it.category.trim() : 'مصروفات عامة')),
        )
        .reduce((acc, it) => acc + Number(it.amountMinor), 0);
      if (budgetedSpent > 0) {
        poolExpenseNum = budgetedSpent;
        availableMinorNum = Math.max(0, totalPlanned - budgetedSpent);
        suffix = ' ضمن الميزانية';
      }
    }
    const dailyAvg = Math.round(poolExpenseNum / todayDay);
    const needed = dailyAvg * daysRemaining;
    const covers = availableMinorNum >= needed;
    insights.push({
      id: 'pace-coverage',
      tone: covers ? 'ok' : 'danger',
      text: covers
        ? `متوسط الإنفاق اليومي الحالي (${formatPlain(minor(dailyAvg), currency)} ${curName}) يسمح بتغطية ${String(daysRemaining)} أيام متبقية من الشهر${suffix}.`
        : `متوسط الإنفاق اليومي الحالي (${formatPlain(minor(dailyAvg), currency)} ${curName}) لا يسمح بتغطية ${String(daysRemaining)} أيام متبقية من الشهر${suffix}.`,
    });
  }

  // Rule D: Highest Single-Day Expense or Collection during current window
  const windowDayMap = new Map<string, { inc: number; exp: number }>();
  for (const item of curWindowItems) {
    const slot = windowDayMap.get(item.dateIso) ?? { inc: 0, exp: 0 };
    if (isDebtCash(item)) continue;
    if (item.kind === 'INCOME') slot.inc += Number(item.amountMinor);
    else slot.exp += Number(item.amountMinor);
    windowDayMap.set(item.dateIso, slot);
  }
  let peakExpDay: { date: string; amt: number } | null = null;
  let peakIncDay: { date: string; amt: number } | null = null;
  for (const [date, slot] of windowDayMap.entries()) {
    if (slot.exp > 0 && (peakExpDay === null || slot.exp > peakExpDay.amt)) {
      peakExpDay = { date, amt: slot.exp };
    }
    if (slot.inc > 0 && (peakIncDay === null || slot.inc > peakIncDay.amt)) {
      peakIncDay = { date, amt: slot.inc };
    }
  }
  if (peakExpDay !== null) {
    insights.push({
      id: 'peak-expense-day',
      tone: 'warn',
      text: `أعلى يوم إنفاق خلال الفترة كان ${peakExpDay.date} بإجمالي ${formatPlain(minor(peakExpDay.amt), currency)} ${curName}.`,
    });
  }
  if (peakIncDay !== null && insights.length < 5) {
    insights.push({
      id: 'peak-income-day',
      tone: 'ok',
      text: `أعلى يوم تحصيل خلال الفترة كان ${peakIncDay.date} بإجمالي ${formatPlain(minor(peakIncDay.amt), currency)} ${curName}.`,
    });
  }

  // Rule E: Overall cashflow health fallback so there are always 3–5 clear insights (never empty or fake)
  if (insights.length < 3) {
    if (curWindowItems.length === 0) {
      insights.push({
        id: 'empty-period',
        tone: 'warn',
        text: 'لا توجد عمليات مسجلة خلال الفترة المختارة — ستتحدث القراءة التحليلية تلقائياً مع أول حركة.',
      });
    } else if (Number(curIncome) > 0) {
      const savePct = Math.round((Number(curNetFlow) / Number(curIncome)) * 100);
      insights.push({
        id: 'savings-rate',
        tone: savePct >= 15 ? 'ok' : savePct >= 0 ? 'warn' : 'danger',
        text:
          savePct >= 0
            ? `معدل الفائض النقدي خلال الفترة بلغ ${String(savePct)}% من إجمالي الدخل.`
            : `تجاوزت المصروفات إجمالي الدخل خلال الفترة بفارق ${formatPlain(minor(Math.abs(Number(curNetFlow))), currency)} ${curName}.`,
      });
    }
  }

  if (topExpenses.length > 0 && insights.length < 3) {
    const top1 = topExpenses[0]!;
    insights.push({
      id: 'top-expense-share',
      tone: top1.percent >= 50 ? 'warn' : 'ok',
      text: `يستحوذ بند «${top1.category}» على ${top1.percentText} من إجمالي المصروفات (${top1.amountText} ${curName}).`,
    });
  }

  return {
    currency,
    currencyName: curName,
    currencyHeaderLabel: `${curName} (${currency})`,
    kpis,
    hasHistoricalComparison,
    emptyTrendMessage: LOW_HISTORY_MESSAGE,
    trendMonths,
    topExpenses,
    totalExpenseText: formatPlain(curExpense, currency),
    dailySeries,
    dailySeriesTitle: input.scope === 'budget' ? 'وتيرة الإنفاق اليومي' : 'منحنى السيولة اليومي',
    dailySeriesSubtitle: `${monthFullArabic(currentMonth)} • حركة يومية فعلية`,
    dailyMinText: formatPlain(minor(Math.round(minVal)), currency),
    dailyMaxText: formatPlain(minor(Math.round(maxVal)), currency),
    insights: insights.slice(0, 5),
  };
}

export function buildExecutiveReportDocument(input: BuildExecutiveReportInput): ExecutiveReportDocument {
  const currencies = input.currencies.length > 0 ? input.currencies : ['YER'];
  const reportNumber = buildReportCode(input.today, input.scope, currencies);
  const { title, subtitle } = scopeTitle(input.scope);
  const comparisonLabel = comparisonPeriodLabel(input.comparisonPeriod);
  const entityName =
    input.shopName.trim() !== ''
      ? input.shopName.trim()
      : input.mode === 'business'
        ? 'المنشأة التجارية'
        : 'حساب شخصي';
  const ownerName = input.ownerName.trim() !== '' ? input.ownerName.trim() : entityName;
  const sections = currencies.map((cur) => buildCurrencyAnalytics(cur, input));
  const curPart = currencies.length === 1 ? currencies[0]! : 'MULTI';
  const qrPayload = `QAYYED-EXEC|${reportNumber}|${input.scope.toUpperCase()}|${input.comparisonPeriod}|${curPart}|${input.today}`;

  return {
    reportNumber,
    scope: input.scope,
    title,
    subtitle,
    comparisonPeriod: input.comparisonPeriod,
    comparisonLabel,
    issueDateIso: input.today,
    issueDateArabic: formatArabicDate(input.today),
    mode: input.mode,
    entityName,
    ownerName,
    phone: input.phone?.trim() ?? '',
    activity: input.activity?.trim() ?? '',
    showQr: input.showQr,
    qrPayload,
    fileStem: `تقرير-تنفيذي-${
      input.scope === 'general' ? 'عام' : input.scope === 'cashbook' ? 'الصندوق' : 'الميزانية'
    }-${curPart}-${input.today}`,
    sections,
  };
}

export function buildExecutiveWhatsappSummary(doc: ExecutiveReportDocument): string {
  const lines: string[] = [
    `*قيّد • ${doc.title}*`,
    `الجهة: ${doc.entityName}`,
    `رقم التقرير: ${doc.reportNumber}`,
    `فترة المقارنة: ${doc.comparisonLabel}`,
    `تاريخ الإصدار: ${doc.issueDateArabic}`,
    '',
  ];

  for (const sec of doc.sections) {
    lines.push(`*${sec.currencyHeaderLabel}*`);
    for (const kpi of sec.kpis) {
      const arrow = kpi.badge.arrow === 'up' ? '▲' : kpi.badge.arrow === 'down' ? '▼' : '•';
      lines.push(`• ${kpi.label}: ${kpi.amountText} ${sec.currencyName} (${arrow} ${kpi.badge.text})`);
    }
    if (sec.insights.length > 0) {
      lines.push('*أبرز الملاحظات:*');
      for (const ins of sec.insights.slice(0, 3)) {
        lines.push(`- ${ins.text}`);
      }
    }
    lines.push('');
  }
  return lines.join('\n');
}
