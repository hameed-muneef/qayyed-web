/**
 * Embedded Root-Level Semantic NLU Engine for «بوت قيّد».
 *
 * Acts as a lightweight, zero-latency, 100% offline financial language engine right inside the app:
 *  - Arabic morphological light-stemmer (collapses «مصروفاتي / مصاريفنا / صرفياتي / صرفت» -> SPENT,
 *    «ديوننا / المديونية / ديونهم» -> DEBT, «إيراداتنا / مبيعاتي / قبضنا» -> INCOME, etc.).
 *  - Bounded Levenshtein fuzzy matching for realistic typing typos («صندوف» -> «صندوق», «ديوت» -> «ديون»).
 *  - Multi-language support: Arabic dialects, Modern Standard Arabic, English, and Arabizi.
 *  - 5-slot semantic extractor (Metric × Direction × Aggregation × Period × Entity) so ANY word order works.
 *  - Adds daily average spending, profit/expense ratio, and grounded financial health checks — all computed
 *    strictly from real book rows in integer `Minor` units without ever inventing a number.
 */

import { addAmounts, minor, subtractAmounts } from '../../domain/money';
import type { Party } from '../../domain/types';
import {
  answerAsk,
  resolvePeriod,
  spanWord,
  type AskAnswer,
  type AskData,
  type AskPeriod,
} from '../../lib/ask';
import {
  cashboxSums,
  cashRowsOf,
  currencyNameOf,
  groupedSums,
  moneyText,
  orderedTotals,
  partyAccountSums,
  sideBalances,
  sumsOf,
} from '../../lib/compute';
import { computePlan, type Plan } from '../../lib/plan';
import { buildAllDebtsOverviewAnswer, dialectPeriodIn, normalizeDialect } from './dialectEngine';

export type SemanticTopic =
  | 'cashbox'
  | 'expenses'
  | 'income'
  | 'net_summary'
  | 'top_expense'
  | 'debts'
  | 'payables'
  | 'overdue'
  | 'party'
  | 'category'
  | 'last';

export interface SemanticNluMatch {
  readonly answer: AskAnswer;
  readonly topic: SemanticTopic;
  readonly matchedParty: Party | null;
  readonly period: AskPeriod | null;
}

/** Fast bounded Levenshtein edit distance (returns maxDist + 1 early when exceeded). */
export function editDistance(a: string, b: string, maxDist = 1): number {
  if (a === b) return 0;
  const lenA = a.length;
  const lenB = b.length;
  if (Math.abs(lenA - lenB) > maxDist) return maxDist + 1;
  if (lenA === 0) return lenB;
  if (lenB === 0) return lenA;

  // For maxDist === 1 (typo tolerance), check single substitution/insertion/deletion in O(n)
  if (maxDist === 1) {
    let i = 0;
    let j = 0;
    let diffs = 0;
    while (i < lenA && j < lenB) {
      if (a[i] === b[j]) {
        i += 1;
        j += 1;
      } else {
        diffs += 1;
        if (diffs > 1) return 2;
        if (lenA > lenB) i += 1;
        else if (lenB > lenA) j += 1;
        else {
          i += 1;
          j += 1;
        }
      }
    }
    if (i < lenA || j < lenB) diffs += 1;
    return diffs;
  }

  return maxDist + 1;
}

/**
 * Light Arabic morphological stemmer: strips common prefixes & possessive/plural suffixes
 * so any inflection maps to its core financial root while keeping short particles intact.
 */
export function stemArabicWord(raw: string): string {
  let w = raw
    .trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي');

  if (w.length <= 3) return w;

  // Strip common Arabic prefixes (longest first), preserving at least 3 root letters
  const prefixes = ['وال', 'بال', 'فال', 'كال', 'لل', 'ال'];
  for (const pre of prefixes) {
    if (w.startsWith(pre) && w.length - pre.length >= 3) {
      w = w.slice(pre.length);
      break;
    }
  }
  if (w.length > 4 && (w.startsWith('و') || w.startsWith('ب') || w.startsWith('ف'))) {
    const candidate = w.slice(1);
    if (candidate.length >= 3) w = candidate;
  }

  // Strip common suffixes (possessive & plural endings)
  const suffixes = [
    'ياتنا',
    'ياتكم',
    'ياتهم',
    'ياتي',
    'اتنا',
    'اتكم',
    'اتهم',
    'اتي',
    'يات',
    'ون',
    'ين',
    'ات',
    'نا',
    'هم',
    'كم',
    'ها',
    'تي',
    'ني',
    'ي',
    'ه',
  ];
  for (const suf of suffixes) {
    if (w.endsWith(suf) && w.length - suf.length >= 3) {
      w = w.slice(0, w.length - suf.length);
      break;
    }
  }

  return w;
}

/** Normalizes Arabizi and English queries into clean lowercase tokens alongside Arabic stems. */
function tokenizeForNlu(raw: string): {
  readonly normArabicText: string;
  readonly rawTokens: readonly string[];
  readonly stems: readonly string[];
  readonly lowerLatin: string;
} {
  const normArabicText = normalizeDialect(raw);
  const rawTokens = normArabicText === '' ? [] : normArabicText.split(' ').filter((t) => t !== '');
  const stems = rawTokens.map(stemArabicWord);
  const lowerLatin = raw
    .toLowerCase()
    .replace(/[?!.,'":;()\-—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return { normArabicText, rawTokens, stems, lowerLatin };
}

/** True when any token or stem matches a concept root (exact for <=3 chars, fuzzy dist<=1 for >=4 chars). */
function matchesConcept(
  rawTokens: readonly string[],
  stems: readonly string[],
  roots: readonly string[],
  allowFuzzy = true,
): boolean {
  for (const root of roots) {
    for (let i = 0; i < rawTokens.length; i += 1) {
      const tok = rawTokens[i]!;
      const st = stems[i]!;
      if (tok === root || st === root) return true;
      if (root.length >= 4 && (tok.includes(root) || st.includes(root))) return true;
      if (allowFuzzy && root.length >= 4) {
        if (tok.length >= 4 && editDistance(tok, root, 1) <= 1) return true;
        if (st.length >= 4 && editDistance(st, root, 1) <= 1) return true;
      }
    }
  }
  return false;
}

/** Extract period across Arabic dialects, English, and Arabizi. */
function detectSemanticPeriod(raw: string, lowerLatin: string): AskPeriod | null {
  const ar = dialectPeriodIn(raw);
  if (ar !== null) return ar;
  if (/\b(last month|previous month|shahr li fat|shahr eli fat)\b/.test(lowerLatin)) return 'LAST_MONTH';
  if (/\b(this month|current month|hal shahr|el shahr)\b/.test(lowerLatin)) return 'THIS_MONTH';
  if (/\b(last week|past week|last 7 days)\b/.test(lowerLatin)) return 'LAST_WEEK';
  if (/\b(this week)\b/.test(lowerLatin)) return 'THIS_WEEK';
  if (/\b(this year|current year)\b/.test(lowerLatin)) return 'THIS_YEAR';
  if (/\b(yesterday|embareh|ams)\b/.test(lowerLatin)) return 'YESTERDAY';
  if (/\b(today|el yom|elyoum)\b/.test(lowerLatin)) return 'TODAY';
  return null;
}

const SPENT_ROOTS = [
  'صرف',
  'صرفت',
  'مصروف',
  'مصاريف',
  'مصرف',
  'انفق',
  'نفق',
  'دفع',
  'دفعت',
  'خرج',
  'خرجت',
  'مشتري',
  'تكلف',
  'تكاليف',
];

const INCOME_ROOTS = [
  'دخل',
  'دخلي',
  'ايراد',
  'مبيع',
  'بعت',
  'بيع',
  'قبض',
  'قبضت',
  'استلم',
  'حصل',
  'تحصيل',
  'مدخول',
  'عائد',
];

const CASHBOX_ROOTS = ['صندوق', 'خزين', 'خزن', 'درج', 'سيول', 'كاش', 'رصيد', 'متاح'];

const DEBT_ROOTS = [
  'دين',
  'ديون',
  'ذمم',
  'ذمه',
  'سلف',
  'اجل',
  'مستحق',
  'مديون',
  'مدين',
  'مورد',
  'عميل',
  'عملاء',
];

const NET_ROOTS = ['صافي', 'ربح', 'ارباح', 'فائض', 'خسار', 'عجز', 'ملخص', 'وضع', 'اداء', 'نتيج'];

const OVERDUE_ROOTS = ['متاخر', 'تاخر', 'متعثر', 'استحقاق', 'موعد'];

const AVERAGE_ROOTS = ['متوسط', 'معدل'];

const RATIO_ROOTS = ['نسب', 'بالمي', 'مئوي'];

const LAST_ROOTS = ['اخر'];

const MOVEMENT_ROOTS = ['حرك', 'عملي', 'قيد', 'فاتور', 'معامل'];

const TOP_ROOTS = ['اكثر', 'اكبر', 'اعلي', 'اغلب', 'اهم'];

const LOW_ROOTS = ['اقل', 'اصغر', 'ادني'];

const COMPARE_ROOTS = ['قارن', 'مقارن', 'فرق', 'مقابل', 'مقارنه'];

const HEALTH_CUES = ['كويس', 'ممتاز', 'جيد', 'زين', 'تمام', 'بخير', 'صحي', 'مربح', 'خسران', 'ربحان'];

/** Days elapsed between start and end (inclusive, minimum 1). */
function inclusiveDayCount(startIso: string, endIso: string): number {
  const s = Date.parse(startIso + 'T00:00:00Z');
  const e = Date.parse(endIso + 'T00:00:00Z');
  if (!Number.isFinite(s) || !Number.isFinite(e) || e < s) return 1;
  return Math.max(1, Math.floor((e - s) / 86_400_000) + 1);
}

/** Computes real daily average spending or income using integer Minor division (no floats on money!). */
function buildDailyAverageAnswer(
  kind: 'EXPENSE' | 'INCOME',
  period: AskPeriod | undefined,
  data: AskData,
): AskAnswer {
  const span = resolvePeriod(period, data.today);
  // For ongoing periods (this month / this week / this year), divide by days elapsed up to today
  const effectiveEnd = span.end > data.today ? data.today : span.end;
  const days = inclusiveDayCount(span.start, effectiveEnd);
  const rows = cashRowsOf(data, { kind, span });
  const totals = sumsOf(rows);
  const ordered = orderedTotals(totals, data.displayCurrency);
  const word = spanWord(period);
  const kindLabel = kind === 'INCOME' ? 'الدخل اليومي' : 'الصرف اليومي';

  if (ordered.length === 0) {
    return {
      kind: 'answer',
      headline: `متوسط ${kindLabel} ${word}: ما في حركة مسجّلة.`,
      period: span.label,
      lines: [],
      understoodAs: `متوسط ${kindLabel} ${word}`,
    };
  }

  const lines: string[] = [];
  // The book's own currency is named even when nothing was spent in it this span. A merchant who thinks in riyals reads
  // an answer with only the dollar average as if his riyals had been left out of the count.
  if (!ordered.some((total) => total.currency === data.displayCurrency)) {
    lines.push(
      `ما في ${kind === 'INCOME' ? 'دخل' : 'صرف'} مسجّل ${word} بال${currencyNameOf(data.displayCurrency)} — الحركة كلها بعملة ثانية.`,
    );
  }
  const primary = ordered[0]!;
  const primaryAvg = minor(Math.round(primary.amountMinor / days));
  lines.push(
    `الإجمالي خلال ${String(days)} ${days === 1 ? 'يوم' : 'أيام'}: ${moneyText(primary.amountMinor, primary.currency)}`,
  );

  for (const extra of ordered.slice(1)) {
    const avg = minor(Math.round(extra.amountMinor / days));
    lines.push(
      `عملة أخرى: ${moneyText(avg, extra.currency)} / يوم (الإجمالي ${moneyText(extra.amountMinor, extra.currency)})`,
    );
  }

  return {
    kind: 'answer',
    headline: `متوسط ${kindLabel} ${word}: ${moneyText(primaryAvg, primary.currency)} / يوم`,
    period: span.label,
    lines,
    understoodAs: `متوسط ${kindLabel} ${word}`,
  };
}

/** Computes real expense-to-income or profit margin percentage for the display currency. */
function buildRatioAnswer(
  period: AskPeriod | undefined,
  data: AskData,
  wantExpenseRatio: boolean,
): AskAnswer {
  const span = resolvePeriod(period, data.today);
  const word = spanWord(period);
  const rows = cashRowsOf(data, { span, currency: data.displayCurrency });
  const inc = sumsOf(rows.filter((r) => r.kind === 'INCOME')).get(data.displayCurrency) ?? minor(0);
  const exp = sumsOf(rows.filter((r) => r.kind === 'EXPENSE')).get(data.displayCurrency) ?? minor(0);

  if (inc === 0 && exp === 0) {
    return {
      kind: 'answer',
      headline: `ما في دخل أو مصروف مسجّل ${word} لحساب النسبة.`,
      period: span.label,
      lines: [],
      understoodAs: wantExpenseRatio ? `نسبة المصروف من الدخل ${word}` : `نسبة الربح ${word}`,
    };
  }

  if (inc === 0) {
    return {
      kind: 'answer',
      headline: `ما في دخل مسجّل ${word} (المصاريف ${moneyText(exp, data.displayCurrency)}).`,
      period: span.label,
      lines: [],
      understoodAs: wantExpenseRatio ? `نسبة المصروف من الدخل ${word}` : `نسبة الربح ${word}`,
    };
  }

  const net = subtractAmounts(inc, exp);
  const pctTimes10 = wantExpenseRatio ? Math.round((exp * 1000) / inc) : Math.round((net * 1000) / inc);
  const absPct = Math.abs(pctTimes10) / 10;
  const pctStr = Number.isInteger(absPct) ? `${String(absPct)}%` : `${absPct.toFixed(1)}%`;

  const headline = wantExpenseRatio
    ? `نسبة المصروف من الدخل ${word}: ${pctStr}`
    : net < 0
      ? `نسبة العجز ${word}: ${pctStr} عجز`
      : `نسبة الربح ${word}: ${pctStr}`;

  return {
    kind: 'answer',
    headline,
    period: span.label,
    lines: [
      `الدخل: ${moneyText(inc, data.displayCurrency)}`,
      `المصاريف: ${moneyText(exp, data.displayCurrency)}`,
      `الصافي: ${moneyText(net, data.displayCurrency, true)}`,
    ],
    understoodAs: wantExpenseRatio ? `نسبة المصروف من الدخل ${word}` : `نسبة الربح ${word}`,
  };
}

/** Grounded financial health check (e.g. «وضعي كويس هذا الشهر؟», «هل عندي عجز؟»). */
function buildFinancialHealthAnswer(period: AskPeriod | undefined, data: AskData): AskAnswer {
  const span = resolvePeriod(period, data.today);
  const word = spanWord(period);
  const rows = cashRowsOf(data, { span, currency: data.displayCurrency });
  const inc = sumsOf(rows.filter((r) => r.kind === 'INCOME')).get(data.displayCurrency) ?? minor(0);
  const exp = sumsOf(rows.filter((r) => r.kind === 'EXPENSE')).get(data.displayCurrency) ?? minor(0);
  const net = subtractAmounts(inc, exp);
  const box = cashboxSums(data).get(data.displayCurrency) ?? minor(0);

  let headline: string;
  if (inc === 0 && exp === 0) {
    headline = `ما في حركات مسجّلة ${word} لتقييم الوضع بعد.`;
  } else if (net > 0) {
    headline = `وضعك إيجابي ${word}: فائض ${moneyText(net, data.displayCurrency)}`;
  } else if (net === 0) {
    headline = `وضعك متعادل ${word}: الدخل يساوي المصاريف تماماً.`;
  } else {
    headline = `تنبيه: عندك عجز ${word} بمقدار ${moneyText(net, data.displayCurrency, true)}`;
  }

  const lines: string[] = [
    `الدخل: ${moneyText(inc, data.displayCurrency)} · المصاريف: ${moneyText(exp, data.displayCurrency)}`,
    `رصيد الصندوق الكلي: ${moneyText(box, data.displayCurrency, true)}`,
  ];

  // Count positive receivables cleanly
  const recCount = sideBalances(data, 'RECEIVABLE').filter((item) =>
    orderedTotals(item.sums, data.displayCurrency).some((t) => t.amountMinor > 0),
  ).length;
  if (recCount > 0) {
    lines.push(`عندك ديون قائمة لدى ${String(recCount)} ${recCount === 1 ? 'عميل' : 'عملاء'}`);
  }

  return {
    kind: 'answer',
    headline,
    period: span.label,
    lines,
    understoodAs: `تقييم الوضع المالي ${word}`,
  };
}

/** Computes overdue receivable debts strictly from un-reversed entries past dueDate. */
function buildOverdueAnswer(data: AskData): AskAnswer {
  const reversedIds = new Set<string>();
  for (const e of data.entries) if (e.reversesEntryId !== null) reversedIds.add(e.reversesEntryId);
  const overdueParties: string[] = [];
  let grand = minor(0);
  for (const p of data.parties) {
    const hasDue = data.entries.some(
      (e) =>
        e.partyId === p.id &&
        e.side === 'RECEIVABLE' &&
        e.type === 'DEBT' &&
        e.reversesEntryId === null &&
        !reversedIds.has(e.id) &&
        e.dueDate !== null &&
        e.dueDate <= data.today,
    );
    if (!hasDue) continue;
    const sums = partyAccountSums(data, p.id, 'RECEIVABLE');
    const primary = sums.get(data.displayCurrency) ?? minor(0);
    if (primary <= 0) continue;
    grand = addAmounts(grand, primary);
    overdueParties.push(`• ${p.name}: ${moneyText(primary, data.displayCurrency)}`);
  }
  return overdueParties.length === 0
    ? {
        kind: 'answer',
        headline: 'ممتاز! ما في ديون متأخرة عن موعد سدادها.',
        period: `حتى ${data.today}`,
        lines: [],
        understoodAs: 'الديون المتأخرة',
      }
    : {
        kind: 'answer',
        headline: `ديون متأخرة (${String(overdueParties.length)}): ${moneyText(grand, data.displayCurrency)}`,
        period: `حتى ${data.today}`,
        lines: overdueParties.slice(0, 6),
        understoodAs: 'الديون المتأخرة',
      };
}

/** Fuzzy party match for typos (e.g. «احممد» -> «أحمد», «سالمم» -> «سالم العتيبي»). */
function fuzzyMatchParty(rawTokens: readonly string[], parties: readonly Party[]): Party | null {
  const active = parties.filter((p) => p.archivedAt === null);
  const matches: Party[] = [];

  for (const party of active) {
    const pTokens = normalizeDialect(party.name)
      .split(' ')
      .filter((t) => t.length >= 4);
    if (pTokens.length === 0) continue;

    const hit = rawTokens.some((qt) => qt.length >= 4 && pTokens.some((pt) => editDistance(qt, pt, 1) <= 1));
    if (hit) matches.push(party);
  }

  return matches.length === 1 ? matches[0]! : null;
}

/** Fuzzy dynamic category match for typos in user's own cashbook categories. */
function fuzzyMatchCategory(
  rawTokens: readonly string[],
  stems: readonly string[],
  data: AskData,
): string | null {
  const distinct = [
    ...new Set(data.cashRows.filter((r) => !r.cancelled).map((r) => r.category.trim())),
  ].filter((c) => c !== '');
  for (const cat of distinct) {
    const catWords = normalizeDialect(cat)
      .split(' ')
      .map(stemArabicWord)
      .filter((w) => w.length >= 3);
    if (catWords.length === 0) continue;
    if (matchesConcept(rawTokens, stems, catWords, true)) {
      return cat;
    }
  }
  return null;
}

/**
 * Root-level semantic NLU fallback executed ONLY after exact/dialect rules didn't match.
 * Handles typos, morphological inflections, creative Arabic phrasing, English, and Arabizi.
 */
export function runSemanticNlu(rawQuestion: string, data: AskData): SemanticNluMatch | null {
  const trimmed = rawQuestion.trim();
  if (trimmed === '') return null;

  const { normArabicText, rawTokens, stems, lowerLatin } = tokenizeForNlu(trimmed);
  const period = detectSemanticPeriod(trimmed, lowerLatin);
  const effectivePeriod = period === null || period === 'THIS_MONTH' ? undefined : period;

  // Hard guard: never guess when user asks about a non-existent person after «عند <name>»
  const unknownAfterEnd =
    /(^|\s)عند\s+(?!الناس(?:\s|$)|العملاء(?:\s|$)|الموردين(?:\s|$)|الغير(?:\s|$)|مين(?:\s|$))/.test(
      normArabicText,
    );

  // Hard guard: bare pronoun payable «كم له عندي» without context stays refused
  if (/(^|\s)(له عندي|لها عندي|لهم عندي)(?=\s|$)/.test(normArabicText) && !/(مين|من)/.test(normArabicText)) {
    return null;
  }

  // 1. English & Arabizi direct semantic detection
  if (/[a-z]/.test(lowerLatin)) {
    if (/\b(overdue|late debt|late debts|unpaid due)\b/.test(lowerLatin)) {
      return {
        answer: buildOverdueAnswer(data),
        topic: 'overdue',
        matchedParty: null,
        period: null,
      };
    }
    if (
      /\b(cashbox|cash box|balance|sando2|sandok|sandouk|flous|floos|flos)\b/.test(lowerLatin) &&
      !/\b(debt|doyon|den|deyn)\b/.test(lowerLatin)
    ) {
      return {
        answer: answerAsk({ intent: 'CASHBOX' }, data),
        topic: 'cashbox',
        matchedParty: null,
        period: null,
      };
    }
    if (
      /\b(average|avg|daily)\b/.test(lowerLatin) &&
      /\b(spend|spent|expense|expenses|income|sales|sarf|saraft)\b/.test(lowerLatin)
    ) {
      const kind =
        /\b(income|sales)\b/.test(lowerLatin) &&
        !/\b(spend|spent|expense|expenses|sarf|saraft)\b/.test(lowerLatin)
          ? 'INCOME'
          : 'EXPENSE';
      return {
        answer: buildDailyAverageAnswer(kind, effectivePeriod, data),
        topic: kind === 'INCOME' ? 'income' : 'expenses',
        matchedParty: null,
        period: period ?? 'THIS_MONTH',
      };
    }
    if (
      /\b(margin|ratio|percentage)\b/.test(lowerLatin) &&
      /\b(profit|net|expense|expenses|spend|income)\b/.test(lowerLatin)
    ) {
      const wantExpenseRatio =
        /\b(expense|expenses|spend)\b/.test(lowerLatin) && !/\b(profit|net)\b/.test(lowerLatin);
      return {
        answer: buildRatioAnswer(effectivePeriod, data, wantExpenseRatio),
        topic: 'net_summary',
        matchedParty: null,
        period: period ?? 'THIS_MONTH',
      };
    }
    if (
      /\b(compare|vs|versus)\b/.test(lowerLatin) &&
      /\b(spend|spent|expense|income|sales|profit)\b/.test(lowerLatin)
    ) {
      const metric = /\b(income|sales)\b/.test(lowerLatin)
        ? 'INCOME'
        : /\b(profit|net)\b/.test(lowerLatin)
          ? 'NET'
          : 'SPENT';
      const plan: Plan = {
        metric,
        entity: 'BOOK',
        name: null,
        period:
          period === 'TODAY' || period === 'THIS_WEEK' || period === 'THIS_MONTH' ? period : 'THIS_MONTH',
        group_by: 'NONE',
        order: 'DESC',
        limit: 5,
        compare: 'PREVIOUS_PERIOD',
      };
      const computed = computePlan(plan, data);
      if (computed.kind === 'plan') {
        return {
          answer: {
            kind: 'answer',
            headline: computed.headline,
            period: computed.period,
            lines: [...computed.lines, ...computed.compare],
            understoodAs: computed.understoodAs,
          },
          topic: metric === 'INCOME' ? 'income' : 'expenses',
          matchedParty: null,
          period: period ?? 'THIS_MONTH',
        };
      }
    }
    if (/\b(top expense|most spent|biggest expense)\b/.test(lowerLatin)) {
      return {
        answer: answerAsk({ intent: 'TOP_CATEGORY', period: effectivePeriod }, data),
        topic: 'top_expense',
        matchedParty: null,
        period: period ?? 'THIS_MONTH',
      };
    }
    if (/\b(last transaction|last movement|latest entry|a5er 7araka)\b/.test(lowerLatin)) {
      return {
        answer: answerAsk({ intent: 'LAST_MOVEMENT' }, data),
        topic: 'last',
        matchedParty: null,
        period: null,
      };
    }
    if (/\b(who owes|debts|debt|doyon|deyon|doyoun|den|deyn)\b/.test(lowerLatin)) {
      return {
        answer: buildAllDebtsOverviewAnswer(data),
        topic: 'debts',
        matchedParty: null,
        period: null,
      };
    }
    if (/\b(profit|net|summary|report)\b/.test(lowerLatin)) {
      return {
        answer: buildFinancialHealthAnswer(effectivePeriod, data),
        topic: 'net_summary',
        matchedParty: null,
        period: period ?? 'THIS_MONTH',
      };
    }
    if (/\b(spend|spent|expense|expenses|saraft|masroof|masarif)\b/.test(lowerLatin)) {
      return {
        answer: answerAsk({ intent: 'MONTH_SPENT', period: effectivePeriod }, data),
        topic: 'expenses',
        matchedParty: null,
        period: period ?? 'THIS_MONTH',
      };
    }
    if (/\b(income|sales|revenue|earned|da5l|dakhl|dakhli|mabi3at)\b/.test(lowerLatin)) {
      return {
        answer: answerAsk({ intent: 'MONTH_INCOME', period: effectivePeriod }, data),
        topic: 'income',
        matchedParty: null,
        period: period ?? 'THIS_MONTH',
      };
    }
  }

  // 2. Fuzzy Party Match (handles typos like «كم باقي عند احممد؟» or «حساب سالمم»)
  const fuzzyParty = fuzzyMatchParty(rawTokens, data.parties);
  if (fuzzyParty !== null) {
    const isPayable = /(له عندي|لها عندي|كم له|باقي له)/.test(normArabicText);
    const ans = answerAsk(
      {
        intent: 'PARTY_BALANCE',
        direction: isPayable ? 'OWED_BY_ME' : 'OWED_TO_ME',
        partyName: fuzzyParty.name,
      },
      data,
    );
    return { answer: ans, topic: 'party', matchedParty: fuzzyParty, period: null };
  }

  if (unknownAfterEnd) return null;

  // 3. Semantic Slot Detection via Arabic Light-Stemmer + Fuzzy Tolerance
  const hasSpent = matchesConcept(rawTokens, stems, SPENT_ROOTS);
  const hasIncome = matchesConcept(rawTokens, stems, INCOME_ROOTS);
  const hasCashbox = matchesConcept(rawTokens, stems, CASHBOX_ROOTS);
  const hasDebt = matchesConcept(rawTokens, stems, DEBT_ROOTS);
  const hasNet = matchesConcept(rawTokens, stems, NET_ROOTS);
  const hasOverdue = matchesConcept(rawTokens, stems, OVERDUE_ROOTS);
  const hasAverage = matchesConcept(rawTokens, stems, AVERAGE_ROOTS);
  const hasRatio = matchesConcept(rawTokens, stems, RATIO_ROOTS);
  const hasTop = matchesConcept(rawTokens, stems, TOP_ROOTS);
  const hasLow = matchesConcept(rawTokens, stems, LOW_ROOTS);
  const hasCompare = matchesConcept(rawTokens, stems, COMPARE_ROOTS);
  const hasLast =
    matchesConcept(rawTokens, stems, LAST_ROOTS, false) && matchesConcept(rawTokens, stems, MOVEMENT_ROOTS);
  const hasHealth = matchesConcept(rawTokens, stems, HEALTH_CUES);

  // 3a. Daily Average («كم متوسط مصروفي اليومي؟», «معدل الصرف باليوم», «متوسط الدخل»)
  if (hasAverage && (hasSpent || hasIncome)) {
    const kind = hasIncome && !hasSpent ? 'INCOME' : 'EXPENSE';
    return {
      answer: buildDailyAverageAnswer(kind, effectivePeriod, data),
      topic: kind === 'INCOME' ? 'income' : 'expenses',
      matchedParty: null,
      period: period ?? 'THIS_MONTH',
    };
  }

  // 3b. Ratios («كم نسبة الربح هذا الشهر؟», «نسبة المصروف من الدخل»)
  if (hasRatio && (hasSpent || hasIncome || hasNet)) {
    const wantExpenseRatio = hasSpent && !hasNet;
    return {
      answer: buildRatioAnswer(effectivePeriod, data, wantExpenseRatio),
      topic: 'net_summary',
      matchedParty: null,
      period: period ?? 'THIS_MONTH',
    };
  }

  // 3c. Grounded Financial Health Check («وضعي كويس الشهر ده؟», «هل عندي عجز؟», «أدائي هذا الشهر»)
  // «ايش وضع الميزانية» is the budget, not how the shop is doing: a sentence that names the budget is never the health
  // check, or a book with no budget is answered with a figure about something else.
  const namesTheBudget = /(الميزانيه|الميزانية|ميزانيه|ميزانية|البودجت|بودجت)/.test(normArabicText);
  if (
    !namesTheBudget &&
    ((hasHealth && (hasNet || period !== null || /(وضعي|اموري|حالي|الشغل|المحل)/.test(normArabicText))) ||
      (hasNet && !hasCompare))
  ) {
    return {
      answer: buildFinancialHealthAnswer(effectivePeriod, data),
      topic: 'net_summary',
      matchedParty: null,
      period: period ?? 'THIS_MONTH',
    };
  }

  // 3d. Comparison via stems («مقارنة مصروفاتي», «الفرق في دخلي»)
  if (hasCompare && (hasSpent || hasIncome || hasNet)) {
    const metric = hasNet ? 'NET' : hasIncome && !hasSpent ? 'INCOME' : 'SPENT';
    const plan: Plan = {
      metric,
      entity: 'BOOK',
      name: null,
      period: period === 'TODAY' || period === 'THIS_WEEK' || period === 'THIS_MONTH' ? period : 'THIS_MONTH',
      group_by: 'NONE',
      order: 'DESC',
      limit: 5,
      compare: 'PREVIOUS_PERIOD',
    };
    const computed = computePlan(plan, data);
    if (computed.kind === 'plan') {
      return {
        answer: {
          kind: 'answer',
          headline: computed.headline,
          period: computed.period,
          lines: [...computed.lines, ...computed.compare],
          understoodAs: computed.understoodAs,
        },
        topic: metric === 'INCOME' ? 'income' : 'expenses',
        matchedParty: null,
        period: period ?? 'THIS_MONTH',
      };
    }
  }

  // 3e. Last movement via stems
  if (hasLast) {
    return {
      answer: answerAsk({ intent: 'LAST_MOVEMENT' }, data),
      topic: 'last',
      matchedParty: null,
      period: null,
    };
  }

  // 3f. Overdue via stems/typos
  if (hasOverdue) {
    return {
      answer: buildOverdueAnswer(data),
      topic: 'overdue',
      matchedParty: null,
      period: null,
    };
  }

  // 3g. Fuzzy / Stemmed Category Spending («مصاريف الصيانه», «تكلفة المواصلات»)
  if (hasSpent) {
    const fuzzyCat = fuzzyMatchCategory(rawTokens, stems, data);
    if (fuzzyCat !== null) {
      return {
        answer: answerAsk({ intent: 'MONTH_SPENT', category: fuzzyCat, period: effectivePeriod }, data),
        topic: 'category',
        matchedParty: null,
        period: period ?? 'THIS_MONTH',
      };
    }
    if (hasTop) {
      const base = answerAsk({ intent: 'TOP_CATEGORY', period: effectivePeriod }, data);
      const span = resolvePeriod(effectivePeriod, data.today);
      const totals = groupedSums(data, span, 'EXPENSE', data.displayCurrency, (r) => r.category);
      const sorted = [...totals.entries()].filter(([, a]) => a > 0).sort((a, b) => b[1] - a[1]);
      return {
        answer: {
          ...base,
          lines: sorted
            .slice(1, 4)
            .map(([c, a], i) => `${String(i + 2)}. ${c}: ${moneyText(a, data.displayCurrency)}`),
        },
        topic: 'top_expense',
        matchedParty: null,
        period: period ?? 'THIS_MONTH',
      };
    }
    if (hasLow) {
      const computed = computePlan(
        {
          metric: 'SPENT',
          entity: 'BOOK',
          name: null,
          period: period ?? 'THIS_MONTH',
          group_by: 'CATEGORY',
          order: 'ASC',
          limit: 3,
          compare: 'NONE',
        },
        data,
      );
      if (computed.kind === 'plan') {
        return {
          answer: {
            kind: 'answer',
            headline: computed.headline,
            period: computed.period,
            lines: computed.lines,
            understoodAs: computed.understoodAs,
          },
          topic: 'top_expense',
          matchedParty: null,
          period: period ?? 'THIS_MONTH',
        };
      }
    }
    return {
      answer: answerAsk({ intent: 'MONTH_SPENT', period: effectivePeriod }, data),
      topic: 'expenses',
      matchedParty: null,
      period: period ?? 'THIS_MONTH',
    };
  }

  // 3h. Stemmed / Fuzzy Income («إيراداتنا», «مبيعت اليوم», «عوائد الشهر»)
  if (hasIncome) {
    return {
      answer: answerAsk({ intent: 'MONTH_INCOME', period: effectivePeriod }, data),
      topic: 'income',
      matchedParty: null,
      period: period ?? 'THIS_MONTH',
    };
  }

  // 3i. Stemmed / Fuzzy Cashbox («صندوف», «خزنتي», «السيوله المتاحه»)
  if (hasCashbox && !hasDebt) {
    return {
      answer: answerAsk({ intent: 'CASHBOX' }, data),
      topic: 'cashbox',
      matchedParty: null,
      period: null,
    };
  }

  // 3j. Stemmed / Fuzzy Debts («ديوت», «مديونياتنا», «سلفنا», «ذممي»)
  if (hasDebt) {
    return {
      answer: buildAllDebtsOverviewAnswer(data),
      topic: 'debts',
      matchedParty: null,
      period: null,
    };
  }

  return null;
}
