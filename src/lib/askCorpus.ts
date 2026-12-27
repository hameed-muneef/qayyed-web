/**
 * The questions a merchant actually asks his book, in three dialects, with the plan each one needs.
 *
 * This is the ask screen's ground truth, the way voiceCorpus.ts is the entry screen's: what the merchant meant, written
 * down before the code is asked whether it agrees. A question labelled `plan: null` is one the closed vocabulary cannot
 * express today - an average, a share, a projection - and it is in the list on purpose, because a vocabulary that is
 * only measured on what it can already say never shows where it is thin.
 *
 * The scoring is three numbers, not one:
 * - EXPRESSIBLE: the vocabulary can state the question at all (a plan validates and computes an answer);
 * - FREE: the lexicon answers it with no request;
 * - MODEL: neither, so it would cost a request - and that is the only number a key could improve.
 */

import type { AskData } from './ask';
import { askLocally } from './ask';
import { computePlan, parsePlan, type Plan } from './plan';

export type CorpusDialect = 'يمني' | 'مصري' | 'خليجي';

export interface AskCase {
  readonly text: string;
  readonly dialect: CorpusDialect;
  /** The plan that answers it, or null when the vocabulary cannot express the question. */
  readonly plan: Record<string, unknown> | null;
  /** What the merchant means, for a failing row to be readable. */
  readonly means: string;
}

const YEMENI: readonly AskCase[] = [
  {
    text: 'كم صرفت هذا الشهر؟',
    dialect: 'يمني',
    plan: { metric: 'SPENT', period: 'THIS_MONTH' },
    means: 'مصروف الشهر',
  },
  {
    text: 'كم دخل هذا الشهر؟',
    dialect: 'يمني',
    plan: { metric: 'INCOME', period: 'THIS_MONTH' },
    means: 'دخل الشهر',
  },
  {
    text: 'كم في الصندوق؟',
    dialect: 'يمني',
    plan: { metric: 'CASHBOX', period: 'ALL_TIME' },
    means: 'رصيد الصندوق',
  },
  {
    text: 'كم صرفت أمس؟',
    dialect: 'يمني',
    plan: { metric: 'SPENT', period: 'YESTERDAY' },
    means: 'مصروف أمس',
  },
  {
    text: 'كم باقي عند أحمد الحميري؟',
    dialect: 'يمني',
    plan: { metric: 'OWED_TO_ME', entity: 'PARTY', name: 'أحمد الحميري', period: 'ALL_TIME' },
    means: 'دين على عميل',
  },
  {
    text: 'مين عليه دين؟',
    dialect: 'يمني',
    plan: { metric: 'OWED_TO_ME', period: 'ALL_TIME' },
    means: 'كل من عليه دين',
  },
  {
    text: 'كم له عندي أبو أحمد؟',
    dialect: 'يمني',
    plan: { metric: 'OWED_BY_ME', entity: 'PARTY', name: 'أبو أحمد', period: 'ALL_TIME' },
    means: 'دين لمورد',
  },
  {
    text: 'أيش أكثر شيء صرفت عليه؟',
    dialect: 'يمني',
    plan: { metric: 'SPENT', group_by: 'CATEGORY', order: 'DESC', limit: 1 },
    means: 'أكبر بند',
  },
  {
    text: 'كم صرفت على البضاعة؟',
    dialect: 'يمني',
    plan: { metric: 'SPENT', entity: 'CATEGORY', name: 'بضاعة ومخزون' },
    means: 'مصروف بند واحد',
  },
  {
    text: 'قارن لي صرف هذا الشهر بالشهر الماضي',
    dialect: 'يمني',
    plan: { metric: 'SPENT', compare: 'PREVIOUS_PERIOD' },
    means: 'مقارنة شهرين',
  },
  {
    text: 'أي يوم صرفت فيه أكثر هذا الشهر؟',
    dialect: 'يمني',
    plan: { metric: 'SPENT', group_by: 'DAY', order: 'DESC', limit: 1 },
    means: 'أكبر يوم',
  },
  { text: 'كم عدد الحركات هذا الشهر؟', dialect: 'يمني', plan: { metric: 'COUNT' }, means: 'عدد القيود' },
  { text: 'كم صافي هذا الشهر؟', dialect: 'يمني', plan: { metric: 'NET' }, means: 'دخل ناقص مصروف' },
  {
    text: 'أي بند صرفت عليه أقل شيء؟',
    dialect: 'يمني',
    plan: { metric: 'SPENT', group_by: 'CATEGORY', order: 'ASC', limit: 1 },
    means: 'أصغر بند',
  },
  {
    text: 'كم صرفت على البضاعة الشهر الماضي؟',
    dialect: 'يمني',
    plan: { metric: 'SPENT', entity: 'CATEGORY', name: 'بضاعة ومخزون', period: 'LAST_MONTH' },
    means: 'بند في شهر سابق',
  },
  { text: 'كم متوسط مصروفي اليومي؟', dialect: 'يمني', plan: null, means: 'متوسط - لا يوجد في المفردات' },
  { text: 'كم نسبة الربح هذا الشهر؟', dialect: 'يمني', plan: null, means: 'نسبة - لا يوجد في المفردات' },
  { text: 'توقع لي صرف الشهر الجاي', dialect: 'يمني', plan: null, means: 'توقع - لا يوجد في المفردات' },
];

const EGYPTIAN: readonly AskCase[] = [
  {
    text: 'صرفت كام الشهر ده؟',
    dialect: 'مصري',
    plan: { metric: 'SPENT', period: 'THIS_MONTH' },
    means: 'مصروف الشهر',
  },
  {
    text: 'الدخل كام الشهر ده؟',
    dialect: 'مصري',
    plan: { metric: 'INCOME', period: 'THIS_MONTH' },
    means: 'دخل الشهر',
  },
  {
    text: 'كام في الصندوق؟',
    dialect: 'مصري',
    plan: { metric: 'CASHBOX', period: 'ALL_TIME' },
    means: 'رصيد الصندوق',
  },
  {
    text: 'صرفت امبارح كام؟',
    dialect: 'مصري',
    plan: { metric: 'SPENT', period: 'YESTERDAY' },
    means: 'مصروف أمس',
  },
  {
    text: 'مين مديون؟',
    dialect: 'مصري',
    plan: { metric: 'OWED_TO_ME', period: 'ALL_TIME' },
    means: 'كل من عليه دين',
  },
  {
    text: 'أكبر بند صرفت عليه إيه؟',
    dialect: 'مصري',
    plan: { metric: 'SPENT', group_by: 'CATEGORY', order: 'DESC', limit: 1 },
    means: 'أكبر بند',
  },
  {
    text: 'صرفت على البضاعة كام؟',
    dialect: 'مصري',
    plan: { metric: 'SPENT', entity: 'CATEGORY', name: 'بضاعة ومخزون' },
    means: 'مصروف بند واحد',
  },
  {
    text: 'قارن صرف الشهر ده بالشهر اللي فات',
    dialect: 'مصري',
    plan: { metric: 'SPENT', compare: 'PREVIOUS_PERIOD' },
    means: 'مقارنة شهرين',
  },
  { text: 'عدد الحركات الشهر ده كام؟', dialect: 'مصري', plan: { metric: 'COUNT' }, means: 'عدد القيود' },
  { text: 'صافي الشهر ده كام؟', dialect: 'مصري', plan: { metric: 'NET' }, means: 'دخل ناقص مصروف' },
  {
    text: 'أي يوم صرفت أكتر الشهر ده؟',
    dialect: 'مصري',
    plan: { metric: 'SPENT', group_by: 'DAY', order: 'DESC', limit: 1 },
    means: 'أكبر يوم',
  },
  {
    text: 'باقي عند أحمد كام؟',
    dialect: 'مصري',
    plan: { metric: 'OWED_TO_ME', entity: 'PARTY', name: 'أحمد الحميري', period: 'ALL_TIME' },
    means: 'دين على عميل',
  },
  {
    text: 'كام صرفت الشهر اللي فات؟',
    dialect: 'مصري',
    plan: { metric: 'SPENT', period: 'LAST_MONTH' },
    means: 'مصروف الشهر الماضي',
  },
  {
    text: 'إيه أكتر بند صرفت عليه الشهر ده؟',
    dialect: 'مصري',
    plan: { metric: 'SPENT', group_by: 'CATEGORY', order: 'DESC', limit: 1 },
    means: 'أكبر بند',
  },
  { text: 'متوسط الصرف اليومي كام؟', dialect: 'مصري', plan: null, means: 'متوسط - لا يوجد في المفردات' },
  { text: 'نسبة المصروف من الدخل كام؟', dialect: 'مصري', plan: null, means: 'نسبة - لا يوجد في المفردات' },
  {
    text: 'لو صرفت زي الشهر ده، آخر السنة هتوصل كام؟',
    dialect: 'مصري',
    plan: null,
    means: 'توقع - لا يوجد في المفردات',
  },
  {
    text: 'مين أكثر عميل اشترى مني؟',
    dialect: 'مصري',
    plan: { metric: 'INCOME', group_by: 'PARTY', order: 'DESC', limit: 1 },
    means: 'أكبر عميل بالمبيعات',
  },
];

const GULF: readonly AskCase[] = [
  {
    text: 'كم صرفت هالشهر؟',
    dialect: 'خليجي',
    plan: { metric: 'SPENT', period: 'THIS_MONTH' },
    means: 'مصروف الشهر',
  },
  {
    text: 'كم الدخل هالشهر؟',
    dialect: 'خليجي',
    plan: { metric: 'INCOME', period: 'THIS_MONTH' },
    means: 'دخل الشهر',
  },
  {
    text: 'كم بالصندوق؟',
    dialect: 'خليجي',
    plan: { metric: 'CASHBOX', period: 'ALL_TIME' },
    means: 'رصيد الصندوق',
  },
  {
    text: 'كم صرفت امس؟',
    dialect: 'خليجي',
    plan: { metric: 'SPENT', period: 'YESTERDAY' },
    means: 'مصروف أمس',
  },
  {
    text: 'منو عليه دين؟',
    dialect: 'خليجي',
    plan: { metric: 'OWED_TO_ME', period: 'ALL_TIME' },
    means: 'كل من عليه دين',
  },
  {
    text: 'على شنو صرفت أكثر؟',
    dialect: 'خليجي',
    plan: { metric: 'SPENT', group_by: 'CATEGORY', order: 'DESC', limit: 1 },
    means: 'أكبر بند',
  },
  {
    text: 'كم صرفت على البضاعة هالشهر؟',
    dialect: 'خليجي',
    plan: { metric: 'SPENT', entity: 'CATEGORY', name: 'بضاعة ومخزون' },
    means: 'مصروف بند واحد',
  },
  {
    text: 'قارن صرف هالشهر بالشهر اللي طاف',
    dialect: 'خليجي',
    plan: { metric: 'SPENT', compare: 'PREVIOUS_PERIOD' },
    means: 'مقارنة شهرين',
  },
  { text: 'كم عدد الحركات هالشهر؟', dialect: 'خليجي', plan: { metric: 'COUNT' }, means: 'عدد القيود' },
  { text: 'كم الصافي هالشهر؟', dialect: 'خليجي', plan: { metric: 'NET' }, means: 'دخل ناقص مصروف' },
  {
    text: 'أي يوم صرفت أكثر هالشهر؟',
    dialect: 'خليجي',
    plan: { metric: 'SPENT', group_by: 'DAY', order: 'DESC', limit: 1 },
    means: 'أكبر يوم',
  },
  {
    text: 'كم باقي على سالم بن علي؟',
    dialect: 'خليجي',
    plan: { metric: 'OWED_TO_ME', entity: 'PARTY', name: 'سالم بن علي', period: 'ALL_TIME' },
    means: 'دين على عميل',
  },
  {
    text: 'كم صرفت الشهر اللي طاف؟',
    dialect: 'خليجي',
    plan: { metric: 'SPENT', period: 'LAST_MONTH' },
    means: 'مصروف الشهر الماضي',
  },
  {
    text: 'أقل بند صرفت عليه؟',
    dialect: 'خليجي',
    plan: { metric: 'SPENT', group_by: 'CATEGORY', order: 'ASC', limit: 1 },
    means: 'أصغر بند',
  },
  {
    text: 'كم دخلت من أحمد الحميري هالشهر؟',
    dialect: 'خليجي',
    plan: { metric: 'INCOME', group_by: 'PARTY', order: 'DESC', limit: 1 },
    means: 'دخل حسب الشخص',
  },
  { text: 'كم معدل الصرف باليوم؟', dialect: 'خليجي', plan: null, means: 'متوسط - لا يوجد في المفردات' },
  {
    text: 'شكثر الربح هالشهر؟',
    dialect: 'خليجي',
    plan: { metric: 'NET', period: 'THIS_MONTH' },
    means: 'صافي الشهر — الربح هو الدخل ناقص المصروف',
  },
  { text: 'تتوقع صرف الشهر الجاي كم؟', dialect: 'خليجي', plan: null, means: 'توقع - لا يوجد في المفردات' },
];

export const ASK_CORPUS: readonly AskCase[] = [...YEMENI, ...EGYPTIAN, ...GULF];

export interface AskCorpusRow {
  readonly text: string;
  readonly dialect: CorpusDialect;
  readonly means: string;
  /** The vocabulary can state it: a plan validates and computes a figure (or says plainly there is none). */
  readonly expressible: boolean;
  /** The lexicon answered it with no request. */
  readonly free: boolean;
  /** Neither: it would cost a request. */
  readonly needsModel: boolean;
  /** What the app said, for a row that needs reading. */
  readonly said: string;
}

export interface AskCorpusScore {
  readonly total: number;
  readonly expressible: number;
  readonly free: number;
  readonly needsModel: number;
  readonly rows: readonly AskCorpusRow[];
}

/**
 * Scores the corpus against one book: what the vocabulary can express, what the lexicon answers for free, and what is
 * left for a model. A question labelled `plan: null` is never expressible, which is how the thin spots show up.
 */
export function scoreAskCorpus(data: AskData): AskCorpusScore {
  const rows: AskCorpusRow[] = [];
  for (const item of ASK_CORPUS) {
    const local = askLocally(item.text, data);
    const free = local.kind === 'answer';
    let expressible = false;
    let said = local.headline;
    if (item.plan !== null) {
      const plan = parsePlan(item.plan) as Plan | null;
      if (plan !== null) {
        const computed = computePlan(plan, data);
        expressible = computed.kind === 'plan';
        if (!free) said = computed.headline;
      }
    }
    rows.push({
      text: item.text,
      dialect: item.dialect,
      means: item.means,
      expressible,
      free,
      needsModel: !free && !expressible,
      said,
    });
  }
  return {
    total: rows.length,
    expressible: rows.filter((row) => row.expressible).length,
    free: rows.filter((row) => row.free).length,
    needsModel: rows.filter((row) => row.needsModel).length,
    rows,
  };
}

/** The score as a readable table, one line per question. */
export function askCorpusTable(score: AskCorpusScore): string {
  const head = '| السؤال | اللهجة | المعنى | المفردات | مجاناً | يحتاج موديل |';
  const rule = '| --- | --- | --- | --- | --- | --- |';
  const lines = score.rows.map(
    (row) =>
      '| ' +
      [
        row.text,
        row.dialect,
        row.means,
        row.expressible ? 'نعم' : 'لا',
        row.free ? 'نعم' : 'لا',
        row.needsModel ? 'نعم' : 'لا',
      ].join(' | ') +
      ' |',
  );
  return [head, rule, ...lines].join('\n');
}
