/**
 * A plan: the small JSON the model may return, and the computation that answers it from the book.
 *
 * The model does not compute anything and never sees a figure. It fills seven fields from a closed vocabulary -
 * metric, entity, period, group_by, order, limit, compare - and every field is checked against that vocabulary before
 * a single row is read. A field outside it, a party the book does not hold, a category nobody spent on: the plan is
 * refused in words rather than repaired, because a repaired plan is a different question answered confidently.
 *
 * The arithmetic is not here: compute.ts sums, orders and reads the ledger, and the named questions call the same
 * functions. That is what keeps «كم صرفت الشهر ده؟» and a plan the model proposed from ever disagreeing.
 */

import type { Minor } from '../domain/money';
import type { AskData, AskPeriod } from './ask';
import { resolvePeriod, spanWord } from './ask';
import {
  cashboxSums,
  cashRowsOf,
  groupedSums,
  moneyText,
  netOf,
  orderedTotals,
  partyAccountSums,
  previousSpan,
  ranked,
  sumsOf,
  type DaySpan,
} from './compute';
import { normalizeSpeech } from './voiceLexicon';

export type PlanMetric = 'SPENT' | 'INCOME' | 'NET' | 'CASHBOX' | 'COUNT' | 'OWED_TO_ME' | 'OWED_BY_ME';
export type PlanEntity = 'BOOK' | 'CATEGORY' | 'PARTY';
export type PlanPeriod = AskPeriod | 'ALL_TIME';
export type PlanGroupBy = 'NONE' | 'CATEGORY' | 'PARTY' | 'CURRENCY' | 'DAY';
export type PlanOrder = 'DESC' | 'ASC';
export type PlanCompare = 'NONE' | 'PREVIOUS_PERIOD';

/** The vocabulary, in the order the model is shown it. Nothing outside these lists is a plan. */
export const PLAN_METRICS: readonly PlanMetric[] = [
  'SPENT',
  'INCOME',
  'NET',
  'CASHBOX',
  'COUNT',
  'OWED_TO_ME',
  'OWED_BY_ME',
];
export const PLAN_ENTITIES: readonly PlanEntity[] = ['BOOK', 'CATEGORY', 'PARTY'];
export const PLAN_PERIODS: readonly PlanPeriod[] = [
  'TODAY',
  'YESTERDAY',
  'THIS_WEEK',
  'LAST_WEEK',
  'THIS_MONTH',
  'LAST_MONTH',
  'THIS_YEAR',
  'ALL_TIME',
];
export const PLAN_GROUPS: readonly PlanGroupBy[] = ['NONE', 'CATEGORY', 'PARTY', 'CURRENCY', 'DAY'];
export const PLAN_ORDERS: readonly PlanOrder[] = ['DESC', 'ASC'];
export const PLAN_COMPARES: readonly PlanCompare[] = ['NONE', 'PREVIOUS_PERIOD'];

export interface Plan {
  readonly metric: PlanMetric;
  readonly entity: PlanEntity;
  /** The category or the party the question named, as the book spells it, when the entity needs one. */
  readonly name: string | null;
  readonly period: PlanPeriod;
  readonly group_by: PlanGroupBy;
  readonly order: PlanOrder;
  /** How many rows of a grouped answer to show, 1 to 20. */
  readonly limit: number;
  readonly compare: PlanCompare;
}

export interface PlanAnswer {
  readonly kind: 'plan' | 'refused';
  readonly headline: string;
  /** The span, always present: no figure is shown without the days it covers. */
  readonly period: string;
  readonly lines: readonly string[];
  /** The plan in the app's own words, for the «فهمتها: …» line under the answer. */
  readonly understoodAs: string;
  /** The period-on-period lines, when the plan asked for them. */
  readonly compare: readonly string[];
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  if (typeof value !== 'string') return null;
  const upper = value.trim().toUpperCase();
  return (allowed as readonly string[]).includes(upper) ? (upper as T) : null;
}

/**
 * The plan the model proposed, checked field by field, or null.
 *
 * Absent fields take the plan's own defaults (this month, no grouping, largest first, five rows); a field that is
 * present and outside the vocabulary is not a default, it is a question the app cannot answer, so it is refused.
 */
export function parsePlan(raw: unknown): Plan | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;

  const metric = oneOf(r.metric, PLAN_METRICS);
  if (metric === null) return null;

  const entity = r.entity === undefined || r.entity === null ? 'BOOK' : oneOf(r.entity, PLAN_ENTITIES);
  if (entity === null) return null;

  const period = r.period === undefined || r.period === null ? 'THIS_MONTH' : oneOf(r.period, PLAN_PERIODS);
  if (period === null) return null;

  const groupBy = r.group_by === undefined || r.group_by === null ? 'NONE' : oneOf(r.group_by, PLAN_GROUPS);
  if (groupBy === null) return null;

  const order = r.order === undefined || r.order === null ? 'DESC' : oneOf(r.order, PLAN_ORDERS);
  if (order === null) return null;

  const compare = r.compare === undefined || r.compare === null ? 'NONE' : oneOf(r.compare, PLAN_COMPARES);
  if (compare === null) return null;

  const limitRaw = r.limit === undefined || r.limit === null ? 5 : r.limit;
  if (typeof limitRaw !== 'number' || !Number.isInteger(limitRaw) || limitRaw < 1 || limitRaw > 20)
    return null;

  const nameRaw = r.name === undefined || r.name === null ? null : r.name;
  if (nameRaw !== null && typeof nameRaw !== 'string') return null;
  const name = nameRaw === null ? null : nameRaw.trim();
  if (name !== null && name === '') return null;

  const plan: Plan = { metric, entity, name, period, group_by: groupBy, order, limit: limitRaw, compare };

  // The matrix: which entity and grouping each metric can honestly be asked with. Anything else is refused here,
  // before a row is read, rather than answered with a figure that means nothing.
  if (entity === 'CATEGORY' && metric !== 'SPENT' && metric !== 'INCOME') return null;
  if ((entity === 'CATEGORY' || entity === 'PARTY') && name === null) return null;
  if (metric === 'CASHBOX' && (entity !== 'BOOK' || plan.group_by !== 'NONE' || plan.period !== 'ALL_TIME')) {
    return null;
  }
  if (metric === 'COUNT' && (entity !== 'BOOK' || plan.group_by !== 'NONE')) return null;
  if (metric === 'NET' && plan.group_by !== 'NONE') return null;
  if ((metric === 'OWED_TO_ME' || metric === 'OWED_BY_ME') && plan.period !== 'ALL_TIME') return null;
  if (
    (metric === 'OWED_TO_ME' || metric === 'OWED_BY_ME') &&
    plan.group_by !== 'NONE' &&
    plan.group_by !== 'PARTY'
  ) {
    return null;
  }
  if (metric === 'CASHBOX' && plan.compare !== 'NONE') return null;
  return plan;
}

/** The span a plan's period covers, and the words the answer prints for it. */
function spanOf(plan: Plan, data: AskData): { span: DaySpan | undefined; label: string } {
  if (plan.period === 'ALL_TIME') return { span: undefined, label: 'من البداية حتى اليوم' };
  const resolved = resolvePeriod(plan.period, data.today);
  return { span: { start: resolved.start, end: resolved.end }, label: resolved.label };
}

/** The key a grouped answer sums under, for the grouping the plan named. */
function keyFor(
  groupBy: PlanGroupBy,
): (row: { category: string; party: string | null; dateIso: string }) => string {
  switch (groupBy) {
    case 'CATEGORY':
      return (row) => row.category;
    case 'PARTY':
      return (row) => row.party ?? '';
    case 'DAY':
      return (row) => row.dateIso;
    default:
      return () => '';
  }
}

/** The book's categories, as it spells them: what a plan naming a category is checked against. */
function knownCategories(data: AskData): readonly string[] {
  const seen = new Set<string>();
  for (const row of data.cashRows) {
    if (row.cancelled) continue;
    seen.add(row.category);
  }
  return [...seen];
}

/** The party the plan named, matched the way the named questions match one: on the book's own spelling. */
function findParty(data: AskData, name: string) {
  const wanted = normalizeSpeech(name);
  return data.parties.find((party) => normalizeSpeech(party.name) === wanted) ?? null;
}

function refused(headline: string, understoodAs: string, period: string): PlanAnswer {
  return { kind: 'refused', headline, period, lines: [], understoodAs, compare: [] };
}

function joinLabels(rows: readonly { label: string; text: string }[]): string {
  // A row with no label is a figure that already carries its own currency name, as a per-currency grouping does.
  return rows.map((row) => (row.label === '' ? row.text : row.label + ' ' + row.text)).join(' · ');
}

/**
 * The answer a plan asks for, computed from the book, or the sentence that says why it cannot be answered.
 *
 * Every figure comes back through compute.ts; the words here only put a label beside a number the book already holds.
 */
export function computePlan(plan: Plan, data: AskData): PlanAnswer {
  const { span, label } = spanOf(plan, data);
  const word = plan.period === 'ALL_TIME' ? '' : ' ' + spanWord(plan.period);
  const understoodAs = describePlan(plan);

  // A plan that names something the book does not hold is refused, not answered with a zero.
  if (plan.entity === 'CATEGORY') {
    const named = knownCategories(data).find(
      (category) => normalizeSpeech(category) === normalizeSpeech(plan.name ?? ''),
    );
    if (named === undefined) {
      return refused('ما في بند اسمه «' + (plan.name ?? '') + '» في دفترك.', understoodAs, label);
    }
    return answerSpentOrIncome(plan, data, span, label, word, named, understoodAs);
  }
  if (plan.entity === 'PARTY') {
    const party = findParty(data, plan.name ?? '');
    if (party === null) {
      return refused('ما لقيت حساباً باسم ' + (plan.name ?? '') + '.', understoodAs, label);
    }
    return answerParty(plan, data, label, party.id, party.name, understoodAs);
  }

  switch (plan.metric) {
    case 'CASHBOX': {
      const rows = orderedTotals(cashboxSums(data), data.displayCurrency);
      if (rows.length === 0) {
        return {
          kind: 'plan',
          headline: 'الصندوق صفر.',
          period: label,
          lines: [],
          understoodAs,
          compare: [],
        };
      }
      return {
        kind: 'plan',
        headline: 'في الصندوق ' + moneyText(rows[0]!.amountMinor, rows[0]!.currency, true),
        period: label,
        lines: rows.slice(1).map((row) => moneyText(row.amountMinor, row.currency, true)),
        understoodAs,
        compare: [],
      };
    }
    case 'COUNT': {
      const rows = cashRowsOf(data, { span });
      return {
        kind: 'plan',
        headline: 'عدد الحركات' + word + ': ' + String(rows.length),
        period: label,
        lines: [],
        understoodAs,
        compare: [],
      };
    }
    case 'OWED_TO_ME':
    case 'OWED_BY_ME': {
      const side = plan.metric === 'OWED_TO_ME' ? 'RECEIVABLE' : 'PAYABLE';
      const names: { label: string; text: string }[] = [];
      for (const party of data.parties) {
        const rows = orderedTotals(partyAccountSums(data, party.id, side), data.displayCurrency);
        if (rows.length === 0) continue;
        names.push({ label: party.name, text: moneyText(rows[0]!.amountMinor, rows[0]!.currency) });
      }
      if (names.length === 0) {
        return {
          kind: 'plan',
          headline: plan.metric === 'OWED_TO_ME' ? 'ما في أحد عليه دين.' : 'ما عليك دين لأحد.',
          period: label,
          lines: [],
          understoodAs,
          compare: [],
        };
      }
      return {
        kind: 'plan',
        headline: (plan.metric === 'OWED_TO_ME' ? 'عليهم دين: ' : 'عليك لهم: ') + joinLabels(names),
        period: label,
        lines: [],
        understoodAs,
        compare: [],
      };
    }
    case 'NET':
    case 'SPENT':
    case 'INCOME':
    default:
      return answerSpentOrIncome(plan, data, span, label, word, null, understoodAs);
  }
}

/** The period totals of spending, income or the net between them: one currency per line, never added together. */
function answerSpentOrIncome(
  plan: Plan,
  data: AskData,
  span: DaySpan | undefined,
  label: string,
  word: string,
  category: string | null,
  understoodAs: string,
): PlanAnswer {
  const display = data.displayCurrency;
  const kind = plan.metric === 'INCOME' ? 'INCOME' : 'EXPENSE';

  // A grouping is answered as ranked rows, each in its own currency: a dollar is never printed as a riyal.
  if (plan.group_by !== 'NONE') {
    const named =
      plan.group_by === 'CURRENCY'
        ? orderedTotals(sumsOf(cashRowsOf(data, { kind, span, category: category ?? undefined })), display)
            .slice(0, plan.limit)
            .map((row) => ({ label: '', text: moneyText(row.amountMinor, row.currency) }))
        : ranked(groupedSums(data, span, kind, display, keyFor(plan.group_by)), plan.order)
            .slice(0, plan.limit)
            .map((row) => ({ label: row.label, text: moneyText(row.amountMinor, display) }));
    if (named.length === 0) {
      // A grouping by person that matches nothing is not the same as a month with no movement: the book has rows, they
      // simply do not name anyone, and saying «ما في حركة» would hide the takings that are there.
      const empty =
        plan.group_by === 'PARTY'
          ? 'ما في حركة مسجّلة باسم شخص' + word + '.'
          : 'ما في حركة مسجّلة' + word + '.';
      return { kind: 'plan', headline: empty, period: label, lines: [], understoodAs, compare: [] };
    }
    return {
      kind: 'plan',
      headline: (plan.metric === 'INCOME' ? 'دخل' : 'صرفت') + word + ': ' + joinLabels(named),
      period: label,
      lines: [],
      understoodAs,
      compare: compareLines(plan, data, span, kind, category),
    };
  }

  const totals =
    plan.metric === 'NET'
      ? netOf(cashRowsOf(data, { span, category: category ?? undefined }))
      : sumsOf(cashRowsOf(data, { kind, span, category: category ?? undefined }));
  const rows = orderedTotals(totals, display);
  if (rows.length === 0) {
    return {
      kind: 'plan',
      headline: 'ما في حركة مسجّلة' + word + '.',
      period: label,
      lines: [],
      understoodAs,
      compare: [],
    };
  }
  const marked = plan.metric === 'NET';
  const lead =
    plan.metric === 'INCOME'
      ? category === null
        ? 'دخل' + word
        : 'دخل «' + category + '»' + word
      : plan.metric === 'NET'
        ? 'صافي' + word
        : category === null
          ? 'صرفت' + word
          : 'صرفت على «' + category + '»' + word;
  return {
    kind: 'plan',
    headline: lead + ' ' + moneyText(rows[0]!.amountMinor, rows[0]!.currency, marked),
    period: label,
    lines: rows.slice(1).map((row) => moneyText(row.amountMinor, row.currency, marked)),
    understoodAs,
    compare: compareLines(plan, data, span, kind, category),
  };
}

/** One party's balance in the direction the plan asked for, per currency. */
function answerParty(
  plan: Plan,
  data: AskData,
  label: string,
  partyId: string,
  name: string,
  understoodAs: string,
): PlanAnswer {
  const side = plan.metric === 'OWED_BY_ME' ? 'PAYABLE' : 'RECEIVABLE';
  const rows = orderedTotals(partyAccountSums(data, partyId, side), data.displayCurrency);
  if (rows.length === 0) {
    return {
      kind: 'plan',
      headline: side === 'PAYABLE' ? 'ما له عندك شيء.' : 'ما بقي على ' + name + ' شيء.',
      period: label,
      lines: [],
      understoodAs,
      compare: [],
    };
  }
  const lead = side === 'PAYABLE' ? name + ' له عندك ' : name + ' باقي عليه ';
  return {
    kind: 'plan',
    headline: lead + moneyText(rows[0]!.amountMinor, rows[0]!.currency),
    period: label,
    lines: rows.slice(1).map((row) => moneyText(row.amountMinor, row.currency)),
    understoodAs,
    compare: [],
  };
}

/** The same plan over the period before it: the figure, the one it is measured against, and the difference. */
function compareLines(
  plan: Plan,
  data: AskData,
  span: DaySpan | undefined,
  kind: 'INCOME' | 'EXPENSE',
  category: string | null,
): readonly string[] {
  if (plan.compare !== 'PREVIOUS_PERIOD' || span === undefined) return [];
  const before = previousSpan(span);
  const previous = sumsOf(cashRowsOf(data, { kind, span: before, category: category ?? undefined }));
  const previousRows = orderedTotals(previous, data.displayCurrency);
  const current = sumsOf(cashRowsOf(data, { kind, span, category: category ?? undefined }));
  const now = current.get(data.displayCurrency) ?? 0;
  const then = previous.get(data.displayCurrency) ?? 0;
  const lines: string[] = [
    'الفترة السابقة (' +
      before.start +
      ' إلى ' +
      before.end +
      '): ' +
      (previousRows.length === 0
        ? 'ما في حركة مسجّلة'
        : moneyText(previousRows[0]!.amountMinor, previousRows[0]!.currency)),
  ];
  const difference = now - then;
  lines.push(
    difference === 0
      ? 'الفرق: لا فرق.'
      : (difference > 0 ? 'زيادة ' : 'نقصان ') +
          moneyText(Math.abs(difference) as Minor, data.displayCurrency),
  );
  return lines;
}

/** The plan in the merchant's words, for the small print under an answer. */
export function describePlan(plan: Plan): string {
  const metric: Record<PlanMetric, string> = {
    SPENT: 'مصروف',
    INCOME: 'دخل',
    NET: 'صافي',
    CASHBOX: 'الصندوق',
    COUNT: 'عدد الحركات',
    OWED_TO_ME: 'دين لي',
    OWED_BY_ME: 'دين عليّ',
  };
  const group: Record<PlanGroupBy, string> = {
    NONE: '',
    CATEGORY: ' · حسب البند',
    PARTY: ' · حسب الشخص',
    CURRENCY: ' · حسب العملة',
    DAY: ' · حسب اليوم',
  };
  const period = plan.period === 'ALL_TIME' ? 'من البداية' : spanWord(plan.period);
  const named = plan.name === null ? '' : ' · ' + plan.name;
  return 'فهمتها: ' + metric[plan.metric] + named + ' · ' + period + group[plan.group_by];
}
