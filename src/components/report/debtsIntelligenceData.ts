/**
 * Offline Debts & Aging Intelligence Data Engine ("تقرير الديون وأعمار الديون التحليلي — Debts Intelligence PDF").
 *
 * Single Source of Truth:
 *  - Computes every balance, monthly flow, aging band, and credit-limit ratio directly from stored
 *    `entries`, `allocations`, `parties`, and `creditLimits` using integer `Minor` arithmetic (`src/domain/money.ts`).
 *  - Reversed ledger entries and REVERSAL entries are strictly excluded via `reversedEntryIds`.
 *  - Multi-currency reports isolate each currency in its own independent page/section (never summed across currencies).
 */

import { reversedEntryIds } from '../../domain/ledger';
import { addAmounts, minor, subtractAmounts, type Minor, formatDisplayIn } from '../../domain/money';
import type { LedgerEntry, Mode, Party } from '../../domain/types';
import { fullCurrencyName } from '../../features/cashbook/flags';
import type { OpenDebt } from '../../features/debts/selectors';
import type { CreditLimitMap } from '../../features/debts/whatsapp';
import { LOW_HISTORY_MESSAGE, type ExecutiveDeltaBadge, type ExecutiveInsight } from './executiveReportData';
import { formatArabicDate, type IndicatorTone } from './unifiedReportData';

export type DebtsComparisonPeriod = 'last3' | 'last6';

export interface DebtsKpiCard {
  readonly id: 'receivable' | 'payable' | 'net' | 'collectionRate';
  readonly label: string;
  readonly valueText: string;
  readonly subText: string;
  readonly badge: ExecutiveDeltaBadge;
}

export interface DebtsMonthlyFlowRow {
  readonly monthKey: string; // YYYY-MM
  readonly label: string; // ديسمبر 2026
  readonly shortLabel: string; // ديسمبر
  readonly newDebtsMinor: Minor;
  readonly collectionsMinor: Minor;
  readonly newDebtsText: string;
  readonly collectionsText: string;
  readonly ratePercent: number;
  readonly rateText: string;
  readonly rateTone: IndicatorTone;
  readonly hasActivity: boolean;
}

export interface DebtsAgingBandRow {
  readonly id: 'd0' | 'd30' | 'd60' | 'd90';
  readonly rangeLabel: string; // 0–30 يوم
  readonly statusLabel: string; // طبيعي / تنبيه / متابعة / حرج/متأخر
  readonly fullLabel: string;
  readonly tone: IndicatorTone;
  readonly count: number;
  readonly amountMinor: Minor;
  readonly amountText: string;
  readonly percent: number;
  readonly percentText: string;
}

export interface DebtsFollowUpRow {
  readonly partyId: string;
  readonly partyName: string;
  readonly remainingMinor: Minor;
  readonly remainingText: string;
  readonly limitPercent: number | null;
  readonly limitPercentText: string;
  readonly oldestDateIso: string;
  readonly oldestAgeDays: number;
  readonly statusLabel: string;
  readonly statusTone: IndicatorTone;
  readonly priorityScore: number;
}

export interface DebtsIntelligenceSection {
  readonly currency: string;
  readonly currencyName: string;
  readonly currencyHeaderLabel: string;
  readonly kpis: readonly DebtsKpiCard[];
  readonly hasHistoricalComparison: boolean;
  readonly emptyTrendMessage: string;
  readonly monthlyFlow: readonly DebtsMonthlyFlowRow[];
  readonly agingBands: readonly DebtsAgingBandRow[];
  readonly agingTotalMinor: Minor;
  readonly agingTotalText: string;
  readonly followUpList: readonly DebtsFollowUpRow[];
  readonly insights: readonly ExecutiveInsight[];
}

export interface DebtsIntelligenceDocument {
  readonly reportNumber: string;
  readonly title: string;
  readonly subtitle: string;
  readonly comparisonPeriod: DebtsComparisonPeriod;
  readonly comparisonLabel: string;
  readonly issueDateIso: string;
  readonly issueDateArabic: string;
  readonly mode: Mode;
  readonly entityName: string;
  readonly ownerName: string;
  readonly showQr: boolean;
  readonly qrPayload: string;
  readonly fileStem: string;
  readonly sections: readonly DebtsIntelligenceSection[];
}

export interface BuildDebtsIntelligenceInput {
  readonly currencies: readonly string[];
  readonly comparisonPeriod: DebtsComparisonPeriod;
  readonly today: string;
  readonly mode: Mode;
  readonly shopName: string;
  readonly ownerName: string;
  readonly showQr: boolean;
  readonly parties: readonly Party[];
  readonly entries: readonly LedgerEntry[];
  readonly openDebts: readonly OpenDebt[];
  readonly creditLimits: CreditLimitMap;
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

function shiftMonthKey(baseMonthKey: string, deltaMonths: number): string {
  const [yStr, mStr] = baseMonthKey.split('-');
  const y = Number(yStr) || 2026;
  const m = (Number(mStr) || 1) - 1;
  const dt = new Date(Date.UTC(y, m + deltaMonths, 1));
  return `${String(dt.getUTCFullYear())}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthShortArabic(monthKey: string): string {
  const m = Number(monthKey.slice(5, 7)) || 1;
  return ARABIC_MONTHS[m - 1] ?? monthKey.slice(5, 7);
}

function monthFullArabic(monthKey: string): string {
  return `${monthShortArabic(monthKey)} ${monthKey.slice(0, 4)}`;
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

function buildReportCode(today: string, currencies: readonly string[]): string {
  const seed = `DEBTS_INTEL|${today}|${currencies.join(',')}`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = String((Math.abs(hash) % 9000) + 1000);
  return `#QYD-DB-${today.slice(0, 4)}-${num}`;
}

function sumMinor(values: readonly Minor[]): Minor {
  let acc = minor(0);
  for (const v of values) acc = addAmounts(acc, v);
  return acc;
}

function computeRate(collections: Minor, newDebts: Minor): number {
  const c = Number(collections);
  const d = Number(newDebts);
  if (d <= 0) return c > 0 ? 100 : 0;
  return Math.round((c * 100) / d);
}

function rateToneOf(rate: number): IndicatorTone {
  if (rate >= 70) return 'ok';
  if (rate >= 40) return 'warn';
  return 'danger';
}

function buildCurrencySection(
  currency: string,
  input: BuildDebtsIntelligenceInput,
  reversedIds: ReadonlySet<string>,
  partyMap: ReadonlyMap<string, Party>,
): DebtsIntelligenceSection {
  const curName = fullCurrencyName(currency);
  const curHeader = `${curName} (${currency})`;
  const currentMonth = input.today.slice(0, 7);
  const prevMonth = shiftMonthKey(currentMonth, -1);
  const span = input.comparisonPeriod === 'last6' ? 6 : 3;

  // Live non-reversed ledger entries in this currency
  const liveEntries = input.entries.filter(
    (e) =>
      e.currency === currency &&
      e.type !== 'REVERSAL' &&
      !reversedIds.has(e.id) &&
      e.entryDate <= input.today,
  );

  // Active open debts in this currency
  const curOpenDebts = input.openDebts.filter((d) => d.entry.currency === currency);
  const openReceivables = curOpenDebts.filter((d) => d.entry.side === 'RECEIVABLE');
  const openPayables = curOpenDebts.filter((d) => d.entry.side === 'PAYABLE');

  const totalReceivable = sumMinor(openReceivables.map((d) => d.remaining));
  const totalPayable = sumMinor(openPayables.map((d) => d.remaining));
  const netPosition = subtractAmounts(totalReceivable, totalPayable);

  // Monthly flow (last 3 or 6 months): New Receivable Debts vs Actual Collections
  const activeMonths = new Set<string>();
  for (const e of liveEntries) {
    if (e.side === 'RECEIVABLE') activeMonths.add(e.entryDate.slice(0, 7));
  }
  const hasHistoricalComparison = activeMonths.size >= 2;

  const monthKeys: string[] = [];
  for (let i = span - 1; i >= 0; i -= 1) {
    monthKeys.push(shiftMonthKey(currentMonth, -i));
  }
  const windowSet = new Set(monthKeys);

  let windowNewDebts = minor(0);
  let windowCollections = minor(0);
  const monthlyFlow: DebtsMonthlyFlowRow[] = monthKeys.map((mk) => {
    const mEntries = liveEntries.filter((e) => e.side === 'RECEIVABLE' && e.entryDate.slice(0, 7) === mk);
    const newD = sumMinor(mEntries.filter((e) => e.type === 'DEBT').map((e) => e.amountMinor));
    const coll = sumMinor(mEntries.filter((e) => e.type === 'PAYMENT').map((e) => e.amountMinor));
    if (windowSet.has(mk)) {
      windowNewDebts = addAmounts(windowNewDebts, newD);
      windowCollections = addAmounts(windowCollections, coll);
    }
    const rate = computeRate(coll, newD);
    return {
      monthKey: mk,
      label: monthFullArabic(mk),
      shortLabel: monthShortArabic(mk),
      newDebtsMinor: newD,
      collectionsMinor: coll,
      newDebtsText: formatPlain(newD, currency),
      collectionsText: formatPlain(coll, currency),
      ratePercent: rate,
      rateText: Number(newD) === 0 && Number(coll) === 0 ? '—' : `${String(rate)}%`,
      rateTone: rateToneOf(rate),
      hasActivity: Number(newD) > 0 || Number(coll) > 0,
    };
  });

  // Collection rate for selected window + MoM comparison delta
  const windowRate = computeRate(windowCollections, windowNewDebts);
  const curMonthEntries = liveEntries.filter(
    (e) => e.side === 'RECEIVABLE' && e.entryDate.slice(0, 7) === currentMonth,
  );
  const prevMonthEntries = liveEntries.filter(
    (e) => e.side === 'RECEIVABLE' && e.entryDate.slice(0, 7) === prevMonth,
  );
  const curMonthNew = sumMinor(curMonthEntries.filter((e) => e.type === 'DEBT').map((e) => e.amountMinor));
  const curMonthColl = sumMinor(
    curMonthEntries.filter((e) => e.type === 'PAYMENT').map((e) => e.amountMinor),
  );
  const prevMonthNew = sumMinor(prevMonthEntries.filter((e) => e.type === 'DEBT').map((e) => e.amountMinor));
  const prevMonthColl = sumMinor(
    prevMonthEntries.filter((e) => e.type === 'PAYMENT').map((e) => e.amountMinor),
  );
  const curMonthRate = computeRate(curMonthColl, curMonthNew);
  const prevMonthRate = computeRate(prevMonthColl, prevMonthNew);
  const rateDiff = curMonthRate - prevMonthRate;

  const hasPrevMonthData = Number(prevMonthNew) > 0 || Number(prevMonthColl) > 0;
  const collectionBadge: ExecutiveDeltaBadge = !hasPrevMonthData
    ? {
        arrow: 'flat',
        text: `${String(windowRate)}%`,
        tone: rateToneOf(windowRate),
        comparisonLabel: 'نسبة التحصيل',
      }
    : {
        arrow: rateDiff > 0 ? 'up' : rateDiff < 0 ? 'down' : 'flat',
        text: `${rateDiff > 0 ? '+' : ''}${String(rateDiff)}%`,
        tone: rateDiff > 0 ? 'ok' : rateDiff === 0 ? 'warn' : 'danger',
        comparisonLabel: 'عن الشهر الماضي',
      };

  const overdueRecCount = openReceivables.filter((d) => d.overdue).length;
  const kpis: readonly DebtsKpiCard[] = [
    {
      id: 'receivable',
      label: 'إجمالي ديون لك',
      valueText: formatPlain(totalReceivable, currency),
      subText: curName,
      badge: {
        arrow: 'flat',
        text: overdueRecCount > 0 ? `${String(overdueRecCount)} متأخرة` : 'منتظمة',
        tone: overdueRecCount > 0 ? 'warn' : 'ok',
        comparisonLabel: `${String(openReceivables.length)} ذمم مفتوحة`,
      },
    },
    {
      id: 'payable',
      label: 'إجمالي ديون عليك',
      valueText: formatPlain(totalPayable, currency),
      subText: curName,
      badge: {
        arrow: 'flat',
        text: `${String(openPayables.length)} التزامات`,
        tone:
          Number(totalPayable) === 0
            ? 'ok'
            : Number(totalPayable) > Number(totalReceivable)
              ? 'danger'
              : 'warn',
        comparisonLabel: 'مفتوحة حالياً',
      },
    },
    {
      id: 'net',
      label: 'صافي مركز الديون',
      valueText: formatSigned(netPosition, currency),
      subText: curName,
      badge: {
        arrow: Number(netPosition) > 0 ? 'up' : Number(netPosition) < 0 ? 'down' : 'flat',
        text: Number(netPosition) >= 0 ? 'لصالحك' : 'التزام صافي',
        tone: Number(netPosition) >= 0 ? 'ok' : 'danger',
        comparisonLabel: 'لك − عليك',
      },
    },
    {
      id: 'collectionRate',
      label: 'نسبة التحصيل للفترة',
      valueText: `${String(windowRate)}%`,
      subText: `تحصيل ${formatPlain(windowCollections, currency)}`,
      badge: collectionBadge,
    },
  ];

  // 4-Band Debt Aging Distribution (Receivables)
  const agingDefs: readonly {
    readonly id: 'd0' | 'd30' | 'd60' | 'd90';
    readonly rangeLabel: string;
    readonly statusLabel: string;
    readonly tone: IndicatorTone;
  }[] = [
    { id: 'd0', rangeLabel: '0–30 يوم', statusLabel: 'طبيعي', tone: 'ok' },
    { id: 'd30', rangeLabel: '31–60 يوم', statusLabel: 'تنبيه', tone: 'warn' },
    { id: 'd60', rangeLabel: '61–90 يوم', statusLabel: 'متابعة', tone: 'orange' },
    { id: 'd90', rangeLabel: '+90 يوم', statusLabel: 'حرج / متأخر', tone: 'danger' },
  ];

  const agingAcc: Record<'d0' | 'd30' | 'd60' | 'd90', { count: number; total: Minor }> = {
    d0: { count: 0, total: minor(0) },
    d30: { count: 0, total: minor(0) },
    d60: { count: 0, total: minor(0) },
    d90: { count: 0, total: minor(0) },
  };

  for (const debt of openReceivables) {
    const band = debt.ageDays <= 30 ? 'd0' : debt.ageDays <= 60 ? 'd30' : debt.ageDays <= 90 ? 'd60' : 'd90';
    agingAcc[band].count += 1;
    agingAcc[band].total = addAmounts(agingAcc[band].total, debt.remaining);
  }

  const agingTotalNum = Number(totalReceivable);
  const agingBands: readonly DebtsAgingBandRow[] = agingDefs.map((def) => {
    const slot = agingAcc[def.id];
    const pct = agingTotalNum > 0 ? Math.round((Number(slot.total) * 100) / agingTotalNum) : 0;
    return {
      id: def.id,
      rangeLabel: def.rangeLabel,
      statusLabel: def.statusLabel,
      fullLabel: `${def.rangeLabel} (${def.statusLabel})`,
      tone: def.tone,
      count: slot.count,
      amountMinor: slot.total,
      amountText: formatPlain(slot.total, currency),
      percent: pct,
      percentText: `${String(pct)}%`,
    };
  });

  // Immediate Follow-up List (Top 8 customers sorted by credit limit overrun, delay age, and remaining balance)
  const byParty = new Map<
    string,
    { remaining: Minor; oldestDateIso: string; oldestAgeDays: number; hasOverdue: boolean }
  >();
  for (const debt of openReceivables) {
    const pid = debt.entry.partyId;
    const prev = byParty.get(pid);
    if (prev === undefined) {
      byParty.set(pid, {
        remaining: debt.remaining,
        oldestDateIso: debt.entry.entryDate,
        oldestAgeDays: debt.ageDays,
        hasOverdue: debt.overdue,
      });
    } else {
      byParty.set(pid, {
        remaining: addAmounts(prev.remaining, debt.remaining),
        oldestDateIso: debt.entry.entryDate < prev.oldestDateIso ? debt.entry.entryDate : prev.oldestDateIso,
        oldestAgeDays: Math.max(prev.oldestAgeDays, debt.ageDays),
        hasOverdue: prev.hasOverdue || debt.overdue,
      });
    }
  }

  let exceededLimitCount = 0;
  let nearLimitCount = 0;

  const followUpAll: DebtsFollowUpRow[] = [];
  for (const [partyId, agg] of byParty.entries()) {
    const party = partyMap.get(partyId);
    const partyName = party?.name ?? 'طرف غير مسمى';
    const limit = input.creditLimits[partyId];
    let limitPercent: number | null = null;
    if (limit !== undefined && limit.currency === currency && Number(limit.limitMinor) > 0) {
      limitPercent = Math.round((Number(agg.remaining) * 100) / Number(limit.limitMinor));
    }

    let statusLabel = 'منتظم';
    let statusTone: IndicatorTone = 'ok';
    let priorityScore = agg.oldestAgeDays;

    if (limitPercent !== null && limitPercent >= 100) {
      exceededLimitCount += 1;
      statusLabel = 'تجاوز السقف';
      statusTone = 'danger';
      priorityScore += 1000;
    } else if (agg.oldestAgeDays > 90) {
      statusLabel = 'متأخر (+90ي)';
      statusTone = 'danger';
      priorityScore += 800;
    } else if (limitPercent !== null && limitPercent >= 80) {
      nearLimitCount += 1;
      statusLabel = 'قرب السقف';
      statusTone = 'warn';
      priorityScore += 600;
    } else if (agg.hasOverdue || agg.oldestAgeDays > 30) {
      statusLabel = agg.oldestAgeDays > 60 ? 'متابعة عاجلة' : 'تنبيه سداد';
      statusTone = agg.oldestAgeDays > 60 ? 'orange' : 'warn';
      priorityScore += 400;
    }

    followUpAll.push({
      partyId,
      partyName,
      remainingMinor: agg.remaining,
      remainingText: formatPlain(agg.remaining, currency),
      limitPercent,
      limitPercentText: limitPercent === null ? '—' : `${String(limitPercent)}%`,
      oldestDateIso: agg.oldestDateIso,
      oldestAgeDays: agg.oldestAgeDays,
      statusLabel,
      statusTone,
      priorityScore,
    });
  }

  followUpAll.sort(
    (a, b) => b.priorityScore - a.priorityScore || Number(b.remainingMinor) - Number(a.remainingMinor),
  );
  const followUpList = followUpAll.slice(0, 8);

  // Auto-Insights ("قراءة ذكية وتنبيهات") — 3 to 5 local deterministic Arabic alerts
  const insights: ExecutiveInsight[] = [];

  // 1. Collection rate change vs previous month
  if (hasPrevMonthData && (Number(curMonthNew) > 0 || Number(curMonthColl) > 0)) {
    if (rateDiff >= 5) {
      insights.push({
        id: 'coll-up',
        tone: 'ok',
        text: `ارتفعت نسبة التحصيل هذا الشهر إلى ${String(curMonthRate)}% بزيادة ${String(rateDiff)}% مقارنة بالشهر الماضي.`,
      });
    } else if (rateDiff <= -5) {
      insights.push({
        id: 'coll-down',
        tone: 'danger',
        text: `انخفضت نسبة التحصيل هذا الشهر إلى ${String(curMonthRate)}% بتراجع ${String(Math.abs(rateDiff))}% مقارنة بالشهر الماضي.`,
      });
    } else {
      insights.push({
        id: 'coll-stable',
        tone: 'ok',
        text: `استقرت نسبة التحصيل هذا الشهر عند ${String(curMonthRate)}% مقارنة بـ ${String(prevMonthRate)}% الشهر الماضي.`,
      });
    }
  } else if (Number(windowCollections) > 0 || Number(windowNewDebts) > 0) {
    insights.push({
      id: 'coll-window',
      tone: rateToneOf(windowRate),
      text: `بلغت نسبة التحصيل خلال الفترة المختارة ${String(windowRate)}% بإجمالي تحصيلات ${formatPlain(windowCollections, currency)} ${curName}.`,
    });
  }

  // 2. Credit limit exceedances / near-limits
  if (exceededLimitCount > 0) {
    const unit =
      input.mode === 'business'
        ? exceededLimitCount === 1
          ? 'عميل واحد'
          : `${String(exceededLimitCount)} عملاء`
        : `${String(exceededLimitCount)} أطراف`;
    insights.push({
      id: 'limit-exceeded',
      tone: 'danger',
      text: `تجاوز ${unit} سقف الائتمان المحدد — يُنصح بتحصيل دفعة قبل منح آجل جديد.`,
    });
  } else if (nearLimitCount > 0) {
    const unit =
      input.mode === 'business'
        ? nearLimitCount === 1
          ? 'عميل واحد'
          : `${String(nearLimitCount)} عملاء`
        : `${String(nearLimitCount)} أطراف`;
    insights.push({
      id: 'limit-near',
      tone: 'warn',
      text: `اقترب ${unit} من استنفاد سقف الائتمان (80% فأكثر).`,
    });
  }

  // 3. Critical +90 day aging share
  const band90 = agingBands[3]!;
  const band60 = agingBands[2]!;
  if (Number(band90.amountMinor) > 0) {
    insights.push({
      id: 'aging-90',
      tone: 'danger',
      text: `تمثل الديون الحرجة (+90 يوم) نسبة ${band90.percentText} من إجمالي المستحقات بقيمة ${band90.amountText} ${curName} (${String(band90.count)} ذمم).`,
    });
  } else if (Number(band60.amountMinor) > 0) {
    insights.push({
      id: 'aging-60',
      tone: 'warn',
      text: `توجد مستحقات في شريحة المتابعة (61–90 يوم) بقيمة ${band60.amountText} ${curName} وتحتاج لتذكير مباشر.`,
    });
  } else if (agingTotalNum > 0) {
    insights.push({
      id: 'aging-healthy',
      tone: 'ok',
      text: 'لا توجد أي ديون متأخرة تتجاوز 60 يوماً — جودة المحفظة الائتمانية ممتازة.',
    });
  }

  // 4. Debtor concentration risk
  if (followUpAll.length >= 2 && agingTotalNum > 0) {
    const topByBalance = followUpAll
      .slice()
      .sort((a, b) => Number(b.remainingMinor) - Number(a.remainingMinor))[0]!;
    const share = Math.round((Number(topByBalance.remainingMinor) * 100) / agingTotalNum);
    if (share >= 35) {
      insights.push({
        id: 'concentration',
        tone: share >= 55 ? 'warn' : 'ok',
        text: `يستحوذ «${topByBalance.partyName}» على ${String(share)}% من إجمالي المستحقات القائمة (${topByBalance.remainingText} ${curName}).`,
      });
    }
  }

  // 5. Fallback when no debts exist
  if (insights.length === 0) {
    insights.push({
      id: 'no-debts',
      tone: 'ok',
      text: `لا توجد ذمم مفتوحة بعملة ${curName} حتى تاريخ التقرير.`,
    });
  }

  return {
    currency,
    currencyName: curName,
    currencyHeaderLabel: curHeader,
    kpis,
    hasHistoricalComparison,
    emptyTrendMessage: LOW_HISTORY_MESSAGE,
    monthlyFlow,
    agingBands,
    agingTotalMinor: totalReceivable,
    agingTotalText: formatPlain(totalReceivable, currency),
    followUpList,
    insights: insights.slice(0, 5),
  };
}

export function buildDebtsIntelligenceDocument(
  input: BuildDebtsIntelligenceInput,
): DebtsIntelligenceDocument {
  const currencies = input.currencies.length > 0 ? input.currencies : ['YER'];
  const reportNumber = buildReportCode(input.today, currencies);
  const reversedIds = reversedEntryIds(input.entries);
  const partyMap = new Map<string, Party>();
  for (const p of input.parties) partyMap.set(p.id, p);

  const sections = currencies.map((code) => buildCurrencySection(code, input, reversedIds, partyMap));
  const entityName =
    input.shopName.trim() !== ''
      ? input.shopName.trim()
      : input.mode === 'business'
        ? 'منشأة تجارية — قيّد'
        : 'حساب شخصي — قيّد';

  const comparisonLabel = input.comparisonPeriod === 'last6' ? 'آخر 6 أشهر' : 'آخر 3 أشهر';
  const qrPayload = [
    'QAYYED',
    reportNumber,
    'DEBTS_INTELLIGENCE',
    currencies.join('+'),
    input.comparisonPeriod,
    input.today,
  ].join('|');

  const curSlug = currencies.length === 1 ? currencies[0]! : 'MULTI';
  return {
    reportNumber,
    title: 'تقرير الديون وأعمار الديون التحليلي',
    subtitle: 'تحليل التحصيل، أعمار الذمم، وسقوف الائتمان — محلياً بدون إنترنت',
    comparisonPeriod: input.comparisonPeriod,
    comparisonLabel,
    issueDateIso: input.today,
    issueDateArabic: formatArabicDate(input.today),
    mode: input.mode,
    entityName,
    ownerName: input.ownerName.trim(),
    showQr: input.showQr,
    qrPayload,
    fileStem: `qayyed-debts-intelligence-${curSlug}-${input.today}`,
    sections,
  };
}

export function buildDebtsIntelligenceWhatsappSummary(doc: DebtsIntelligenceDocument): string {
  const lines: string[] = [
    `📊 *${doc.title} — قيّد (Qayyed)*`,
    `رقم التقرير: ${doc.reportNumber}`,
    `الجهة: ${doc.entityName}`,
    `فترة المقارنة: ${doc.comparisonLabel} | تاريخ الإصدار: ${doc.issueDateArabic}`,
    '',
  ];
  for (const sec of doc.sections) {
    lines.push(`*— ${sec.currencyHeaderLabel} —*`);
    for (const k of sec.kpis) {
      lines.push(`• ${k.label}: ${k.valueText}${k.id === 'collectionRate' ? '' : ` ${sec.currencyName}`}`);
    }
    if (sec.insights[0] !== undefined) {
      lines.push(`💡 ${sec.insights[0].text}`);
    }
    lines.push('');
  }
  lines.push('تم التوليد محلياً عبر تطبيق قيّد — بدون إنترنت.');
  return lines.join('\n').trim();
}
