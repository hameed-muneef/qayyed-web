/**
 * Multi-dialect Arabic normalization, weighted intent scoring, and complex local plan builder
 * for «بوت قيّد».
 *
 * Covers Gulf, Egyptian, Yemeni, Levantine, Maghrebi, and Modern Standard Arabic phrasings
 * with 100% offline deterministic computation through `src/lib/compute.ts` and `src/lib/plan.ts`.
 * Every number comes strictly from real book rows in integer `Minor` units; currencies are never mixed.
 */

import { addAmounts, minor, type Minor } from '../../domain/money';
import type { AskAnswer, AskData, AskPeriod } from '../../lib/ask';
import { answerAsk, periodIn, resolvePeriod, spanWord, asksDebtAge } from '../../lib/ask';
import { cashboxSums, groupedSums, moneyText, orderedTotals, sideBalances } from '../../lib/compute';
import { computePlan, type Plan, type PlanPeriod } from '../../lib/plan';

/**
 * Normalizes Arabic text across Gulf, Egyptian, Yemeni, Levantine, Maghrebi, and MSA dialects:
 *  - Strips diacritics, punctuation, and letter elongation («ديووون» -> «ديون»).
 *  - Unifies hamzas, taa marbuta, alif maqsura.
 *  - Expands dialect contractions («هالشهر» -> «هذا الشهر», «اللي طاف» -> «الماضي», «امبارح» -> «امس»).
 *  - Removes polite/conversational filler openers («ابغى اعرف», «وريني», «بدي اعرف», «لو سمحت»).
 */
function replaceArabicPhrase(text: string, phrase: string, replacement: string): string {
  const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`(^|\\s)${escaped}(?=\\s|$)`, 'g'), `$1${replacement}`);
}

export function normalizeDialect(raw: string): string {
  let s = raw
    .trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // diacritics & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/([ابتثجحخدذرزسشصضطظعغفقكلمنهوي])\1{2,}/g, '$1') // elongation: كممم -> كم
    .replace(/[؟?!،,.:\-—_()[\]"'«»]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Dialect period & question contractions (Arabic-safe phrase boundaries)
  const replacements: readonly (readonly [string, string])[] = [
    ['هالشهر', 'هذا الشهر'],
    ['ها الشهر', 'هذا الشهر'],
    ['الشهر دا', 'هذا الشهر'],
    ['الشهر ده', 'هذا الشهر'],
    ['الشهر هذا', 'هذا الشهر'],
    ['هالاسبوع', 'هذا الاسبوع'],
    ['الاسبوع دا', 'هذا الاسبوع'],
    ['الاسبوع ده', 'هذا الاسبوع'],
    ['هالسنه', 'هذه السنه'],
    ['السنه دي', 'هذه السنه'],
    ['العام ده', 'هذه السنه'],
    ['هاليوم', 'اليوم'],
    ['النهارده', 'اليوم'],
    ['النهاردة', 'اليوم'],
    ['امبارح', 'امس'],
    ['البارح', 'امس'],
    ['البارحه', 'امس'],
    ['الشهر اللي طاف', 'الشهر الماضي'],
    ['الشهر الي طاف', 'الشهر الماضي'],
    ['الشهر اللي فات', 'الشهر الماضي'],
    ['الشهر الي فات', 'الشهر الماضي'],
    ['الشهر اللي مضي', 'الشهر الماضي'],
    ['الاسبوع اللي طاف', 'الاسبوع الماضي'],
    ['الاسبوع اللي فات', 'الاسبوع الماضي'],
    ['قد ايه', 'كم'],
    ['اد ايه', 'كم'],
    ['قديش', 'كم'],
    ['اديش', 'كم'],
    ['شكثر', 'كم'],
    ['ايش قد', 'كم'],
    ['شحال', 'كم'],
    ['جم', 'كم'],
    ['كام', 'كم'],
    ['شنو', 'ايش'],
    ['شو', 'ايش'],
    ['وش', 'ايش'],
    ['ايه', 'ايش'],
    ['منو', 'مين'],
    ['من هو', 'مين'],
    ['شكون', 'مين'],
    ['الحين', 'الان'],
    ['هالحين', 'الان'],
    ['دلوقتي', 'الان'],
    ['دحين', 'الان'],
    ['هسه', 'الان'],
    ['مصاري', 'فلوس'],
    ['بيزات', 'فلوس'],
    ['دراهم', 'فلوس'],
    ['قروش', 'فلوس'],
    ['زلط', 'فلوس'],
    ['معايا', 'معي'],
    ['معاي', 'معي'],
    ['عليي', 'علي'],
    ['عليا', 'علي'],
    ['اكتر', 'اكثر'],
  ];

  for (const [phrase, target] of replacements) {
    s = replaceArabicPhrase(s, phrase, target);
  }

  // Strip chained polite/filler request prefixes (e.g. «لو سمحت ورّيني ...»)
  const prefixPattern =
    /^(ممكن|لو سمحت|بالله|عفاك|ابغي اعرف|ابي اعرف|بدي اعرف|عايز اعرف|عاوز اعرف|محتاج اعرف|اريد اعرف|اريد ان اعرف|احسب لي|احسبلي|وريني|ورني|فرجيني|قولي|قلي|اعطني|عطني|طلع لي|طلعلي|شوف لي|شوفلي|هات|جيب لي)\s+/;
  let prev = '';
  while (prev !== s) {
    prev = s;
    s = s.replace(prefixPattern, '').trim();
  }

  return s.replace(/\s+/g, ' ').trim();
}

/** Extract AskPeriod after dialect normalization (handles «هالشهر», «الشهر اللي طاف», «امبارح», etc.). */
export function dialectPeriodIn(raw: string): AskPeriod | null {
  const norm = normalizeDialect(raw);
  // Check multi-word spans before single-word «اليوم», and don't confuse «أي يوم» ("which day") with «اليوم»!
  if (norm.includes('الشهر الماضي') || norm.includes('الشهر السابق')) return 'LAST_MONTH';
  if (norm.includes('الاسبوع الماضي') || norm.includes('اخر اسبوع') || norm.includes('اخر 7 ايام'))
    return 'LAST_WEEK';
  if (norm.includes('هذا الاسبوع')) return 'THIS_WEEK';
  if (norm.includes('هذه السنه') || norm.includes('هذا العام')) return 'THIS_YEAR';
  if (norm.includes('هذا الشهر')) return 'THIS_MONTH';
  if (/(^|\s)امس(?=\s|$)/.test(norm)) return 'YESTERDAY';
  if (/(^|\s)اليوم(?=\s|$)/.test(norm)) return 'TODAY';
  if (/(^|\s)الشهر(?=\s|$)/.test(norm)) return 'THIS_MONTH';
  const strippedDayQ = raw.replace(/(أي|اي|أكثر|اكثر|أكبر|اكبر|أعلى|اعلي)\s+يوم/g, '');
  return periodIn(strippedDayQ);
}

function sumPositiveMaps(maps: readonly ReadonlyMap<string, Minor>[]): Map<string, Minor> {
  const out = new Map<string, Minor>();
  for (const m of maps) {
    for (const [currency, amount] of m) {
      if (amount <= 0) continue;
      out.set(currency, addAmounts(out.get(currency) ?? minor(0), amount));
    }
  }
  return out;
}

function formatMap(totals: ReadonlyMap<string, Minor>, displayCurrency: string): readonly string[] {
  return orderedTotals(totals, displayCurrency)
    .filter((t) => t.amountMinor > 0)
    .map((t) => moneyText(t.amountMinor, t.currency));
}

/**
 * Unified debts overview for general queries like «كم عندي ديون», «وضع الديون», «الديون كلها», «كم سلف».
 * Shows BOTH receivables (اللي لك) and payables (اللي عليك) without forcing the user to pick one phrasing.
 */
export function buildAllDebtsOverviewAnswer(data: AskData): AskAnswer {
  const receivables = sideBalances(data, 'RECEIVABLE').filter((item) =>
    orderedTotals(item.sums, data.displayCurrency).some((t) => t.amountMinor > 0),
  );
  const payables = sideBalances(data, 'PAYABLE').filter((item) =>
    orderedTotals(item.sums, data.displayCurrency).some((t) => t.amountMinor > 0),
  );

  if (receivables.length === 0 && payables.length === 0) {
    return {
      kind: 'answer',
      headline: 'ما في أي ديون قائمة لك أو عليك حالياً.',
      period: 'حتى اليوم',
      lines: [],
      understoodAs: 'ملخص الديون',
    };
  }

  const recTotals = formatMap(sumPositiveMaps(receivables.map((r) => r.sums)), data.displayCurrency);
  const payTotals = formatMap(sumPositiveMaps(payables.map((p) => p.sums)), data.displayCurrency);

  const lines: string[] = [];
  if (recTotals.length > 0) {
    lines.push(`لك عند العملاء (${String(receivables.length)}): ${recTotals.join(' · ')}`);
    for (const item of receivables.slice(0, 3)) {
      const amounts = formatMap(item.sums, data.displayCurrency);
      if (amounts.length > 0) lines.push(`  • ${item.name}: ${amounts.join(' · ')}`);
    }
  } else {
    lines.push('لك عند العملاء: لا يوجد');
  }

  if (payTotals.length > 0) {
    lines.push(`عليك للغير (${String(payables.length)}): ${payTotals.join(' · ')}`);
    for (const item of payables.slice(0, 3)) {
      const amounts = formatMap(item.sums, data.displayCurrency);
      if (amounts.length > 0) lines.push(`  • ${item.name}: ${amounts.join(' · ')}`);
    }
  } else {
    lines.push('عليك للغير: لا يوجد');
  }

  const headline =
    recTotals.length > 0 && payTotals.length > 0
      ? `لك ${recTotals[0]!} · عليك ${payTotals[0]!}`
      : recTotals.length > 0
        ? `إجمالي الديون اللي لك: ${recTotals[0]!} (${String(receivables.length)} ${receivables.length === 1 ? 'عميل' : 'عملاء'})`
        : `إجمالي الديون اللي عليك: ${payTotals[0]!} (${String(payables.length)} ${payables.length === 1 ? 'حساب' : 'حسابات'})`;

  return {
    kind: 'answer',
    headline,
    period: 'حتى اليوم',
    lines,
    understoodAs: 'ملخص الديون',
  };
}

export interface DialectMatchResult {
  readonly answer: AskAnswer;
  readonly intentKind:
    | 'all_debts'
    | 'comparison'
    | 'count'
    | 'busiest_day'
    | 'lowest_category'
    | 'top_customer'
    | 'cashbox'
    | 'expenses'
    | 'income'
    | 'top_expense'
    | 'debts_aging';
  readonly period: AskPeriod | null;
}

/**
 * Matches complex analytical queries (comparisons, counts, busiest day, lowest category, top customer)
 * and broad multi-dialect intents (such as «كم عندي ديون», «صرفت كام», «قديش معي», «شكثر بعت»).
 *
 * Returns null for off-domain sentences so unknown guardrails stay strictly intact.
 */
export function matchDialectOrPlanLocally(rawQuestion: string, data: AskData): DialectMatchResult | null {
  const n = normalizeDialect(rawQuestion);
  if (n === '') return null;

  const namedPeriod = dialectPeriodIn(rawQuestion);
  const planPeriod: PlanPeriod = namedPeriod ?? 'THIS_MONTH';

  // 1. Period-on-period Comparison («قارن صرف هذا الشهر بالشهر الماضي», «هل مصروفي زاد عن الشهر اللي فات؟»)
  if (/(قارن|مقارنه|الفرق بين|زاد عن|قل عن|اكثر من الشهر الماضي|اقل من الشهر الماضي)/.test(n)) {
    const isIncome = /(دخل|ايراد|مبيعات|قبض|بعت)/.test(n);
    const isNet = /(صافي|ربح)/.test(n);
    const metric = isNet ? 'NET' : isIncome ? 'INCOME' : 'SPENT';
    const comparePeriod: PlanPeriod =
      namedPeriod === 'TODAY' || namedPeriod === 'THIS_WEEK' || namedPeriod === 'THIS_MONTH'
        ? namedPeriod
        : 'THIS_MONTH';
    const plan: Plan = {
      metric,
      entity: 'BOOK',
      name: null,
      period: comparePeriod,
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
        intentKind: 'comparison',
        period: comparePeriod,
      };
    }
  }

  // 2. Transaction Count («كم عدد الحركات هذا الشهر؟», «كم عملية اليوم؟», «عدد الفواتير»)
  if (/(عدد الحركات|كم حركه|عدد العمليات|كم عمليه|عدد القيود|كم قيد|عدد الفواتير|كم فاتوره)/.test(n)) {
    const plan: Plan = {
      metric: 'COUNT',
      entity: 'BOOK',
      name: null,
      period: planPeriod,
      group_by: 'NONE',
      order: 'DESC',
      limit: 5,
      compare: 'NONE',
    };
    const computed = computePlan(plan, data);
    if (computed.kind === 'plan') {
      return {
        answer: {
          kind: 'answer',
          headline: computed.headline,
          period: computed.period,
          lines: computed.lines,
          understoodAs: computed.understoodAs,
        },
        intentKind: 'count',
        period: namedPeriod ?? 'THIS_MONTH',
      };
    }
  }

  // 3. Busiest / Highest-Spending Day («أي يوم صرفت فيه أكثر؟», «أكثر يوم صرف هذا الشهر»)
  if (/(اي يوم|اكثر يوم|اكبر يوم|اعلي يوم)/.test(n) && /(صرف|مصروف|انفقت|دفعت|دخل|مبيعات)/.test(n)) {
    const isIncome = /(دخل|مبيعات|ايراد)/.test(n);
    const plan: Plan = {
      metric: isIncome ? 'INCOME' : 'SPENT',
      entity: 'BOOK',
      name: null,
      period: planPeriod,
      group_by: 'DAY',
      order: 'DESC',
      limit: 3,
      compare: 'NONE',
    };
    const computed = computePlan(plan, data);
    if (computed.kind === 'plan') {
      return {
        answer: {
          kind: 'answer',
          headline: computed.headline,
          period: computed.period,
          lines: computed.lines,
          understoodAs: computed.understoodAs,
        },
        intentKind: 'busiest_day',
        period: namedPeriod ?? 'THIS_MONTH',
      };
    }
  }

  // 4. Lowest-Spending Category («أقل بند صرفت عليه؟», «أقل مصروف هذا الشهر»)
  if (/(اقل بند|اقل شي|اقل شيء|اصغر بند|اقل فئه|اقل مصروف)/.test(n)) {
    const plan: Plan = {
      metric: 'SPENT',
      entity: 'BOOK',
      name: null,
      period: planPeriod,
      group_by: 'CATEGORY',
      order: 'ASC',
      limit: 3,
      compare: 'NONE',
    };
    const computed = computePlan(plan, data);
    if (computed.kind === 'plan') {
      return {
        answer: {
          kind: 'answer',
          headline: computed.headline,
          period: computed.period,
          lines: computed.lines,
          understoodAs: computed.understoodAs,
        },
        intentKind: 'lowest_category',
        period: namedPeriod ?? 'THIS_MONTH',
      };
    }
  }

  // 5. Top Customer by Sales («مين أكثر عميل اشترى مني؟», «أكبر عميل هذا الشهر»)
  if (/(اكثر عميل|اكبر عميل|اعلي عميل|افضل عميل|مين اكثر زبون)/.test(n)) {
    const plan: Plan = {
      metric: 'INCOME',
      entity: 'BOOK',
      name: null,
      period: planPeriod,
      group_by: 'PARTY',
      order: 'DESC',
      limit: 5,
      compare: 'NONE',
    };
    const computed = computePlan(plan, data);
    if (computed.kind === 'plan') {
      return {
        answer: {
          kind: 'answer',
          headline: computed.headline,
          period: computed.period,
          lines: computed.lines,
          understoodAs: computed.understoodAs,
        },
        intentKind: 'top_customer',
        period: namedPeriod ?? 'THIS_MONTH',
      };
    }
  }

  // 5z. A debts question that names an age or a duration is the aging view, not the totals: «كم دين قديم فوق شهر»,
  // «كم اجمالي الديون فوق الشهر». The totals answer lists who owes what and says nothing about how old it is.
  if (asksDebtAge(n)) {
    return {
      answer: answerAsk({ intent: 'DEBTS_AGING' }, data),
      intentKind: 'debts_aging',
      period: null,
    };
  }

  // 6. General / Ambiguous Debts Summary («كم عندي ديون», «ديوني», «كم الديون», «وضع الديون», «الديون كلها», «كم سلف», «كم آجل»)
  if (
    /(كم عندي ديون|عندي كم دين|عندي ديون|الديون كلها|كل الديون|ملخص الديون|وضع الديون|كشف الديون|تقرير الديون|كم الديون|ديون كم|المديونيه|كم سلف|كم اجل|ايش الديون|ديون المحل|حسابات الديون|قائمه الديون|اللي لي واللي علي)/.test(
      n,
    ) ||
    /^(الديون|ديون|الذمم|السلف|الاجل)$/.test(n)
  ) {
    return {
      answer: buildAllDebtsOverviewAnswer(data),
      intentKind: 'all_debts',
      period: null,
    };
  }

  // 7. Flexible Multi-Dialect Intent Scorer (handles inverted word order like «صرفت كام الشهر ده» or «الدخل كام»)
  const hasQuestionCue = /(كم|ايش|مين|هل|اعرف|تقرير|ملخص|مجموع|اجمالي|رصيد|حساب)/.test(n);
  const words = n.split(' ');

  // 7a. Top Expense in dialect word order («أكبر بند صرفت عليه إيه؟», «إيه أكتر بند صرفت عليه؟»)
  if (/(اكثر|اكبر|اعلي|اغلب)/.test(n) && /(بند|فئه|مصروف|مصاريف|صرف|صرفت|شي|شيء)/.test(n)) {
    const effective = namedPeriod === null || namedPeriod === 'THIS_MONTH' ? undefined : namedPeriod;
    const base = answerAsk({ intent: 'TOP_CATEGORY', period: effective }, data);
    const span = resolvePeriod(effective, data.today);
    const totals = groupedSums(data, span, 'EXPENSE', data.displayCurrency, (row) => row.category);
    const sorted = [...totals.entries()].filter(([, amount]) => amount > 0).sort((a, b) => b[1] - a[1]);
    const extra = sorted
      .slice(1, 4)
      .map(([cat, amt], idx) => `${String(idx + 2)}. ${cat}: ${moneyText(amt, data.displayCurrency)}`);
    return {
      answer: { ...base, lines: extra },
      intentKind: 'top_expense',
      period: namedPeriod ?? 'THIS_MONTH',
    };
  }

  // 7b. Cashbox / Available Money in any dialect («معي كم؟», «عندي كم فلوس؟», «الرصيد المتاح», «كم في الخزنة؟»)
  const isBareCashHave =
    /(معي|عندي)/.test(n) &&
    !/(له عندي|لها عندي|لهم عندي|له علي|لها علي|دين|ديون|صرف|مصروف|دخل|مبيعات)/.test(n) &&
    (/(فلوس|كاش|نقد|مال)/.test(n) ||
      (/(^|\s)كم(?=\s|$)/.test(n) &&
        words.every((w) => /^(كم|عندي|معي|معاي|الان|الحين|هلق|حاليا|باقي|متبقي|اللي)$/.test(w))));

  if (/(صندوق|خزنه|خزينه|درج|سيوله|كاش|رصيد المتاح|الرصيد المتاح|رصيدي)/.test(n) || isBareCashHave) {
    const box = cashboxSums(data);
    void box;
    return {
      answer: answerAsk({ intent: 'CASHBOX' }, data),
      intentKind: 'cashbox',
      period: null,
    };
  }

  // 7c. Expenses in any word order («صرفت كم هذا الشهر؟», «مجموع المصروفات», «اللي صرفته أمس»)
  if (
    /(صرفت|صرفنا|صرفته|اصرفت|مصروف|مصروفات|مصاريف|مصاريفي|نفقات|نفقاتي|انفقت|دفعت|صرفيات|طلعت فلوس)/.test(
      n,
    ) &&
    (hasQuestionCue || namedPeriod !== null || words.length <= 4)
  ) {
    const effective = namedPeriod === null || namedPeriod === 'THIS_MONTH' ? undefined : namedPeriod;
    return {
      answer: answerAsk({ intent: 'MONTH_SPENT', period: effective }, data),
      intentKind: 'expenses',
      period: namedPeriod ?? 'THIS_MONTH',
    };
  }

  // 7d. Income in any word order («الدخل كم؟», «بعت كم اليوم؟», «اللي دخلني أمس», «إجمالي الإيرادات»)
  if (
    /(دخل|دخلي|دخلني|دخلنا|ايراد|ايرادات|مبيعات|مبيعاتي|بعت|قبضت|استلمت|حصلت|تحصيل|مدخول|مدخولي)/.test(n) &&
    (hasQuestionCue || namedPeriod !== null || words.length <= 4)
  ) {
    const effective = namedPeriod === null || namedPeriod === 'THIS_MONTH' ? undefined : namedPeriod;
    return {
      answer: answerAsk({ intent: 'MONTH_INCOME', period: effective }, data),
      intentKind: 'income',
      period: namedPeriod ?? 'THIS_MONTH',
    };
  }

  // 7e. General debts phrasing with dialect verbs («الناس عليها كم؟», «مين بدي منه فلوس؟», «قائمة المدينين»)
  if (
    /(الناس عليها|بدي منه فلوس|لي عند الناس|قائمه المدينين|المدينين|المستحقات الماليه|الديون القائمه)/.test(n)
  ) {
    return {
      answer: buildAllDebtsOverviewAnswer(data),
      intentKind: 'all_debts',
      period: null,
    };
  }

  void spanWord;
  return null;
}
