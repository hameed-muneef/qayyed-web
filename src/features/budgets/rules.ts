/**
 * The budgets rules, pure: validation of a budget a merchant typed, and the arithmetic that reads it against
 * what the cashbook says was spent.
 *
 * Two rules govern the numbers here:
 * - an amount is an integer in its currency's minor unit, added only through domain/money.ts;
 * - a budget never sums two currencies, and never shows a figure it did not compute.
 *
 * The pace comparison multiplies an amount by a day count. That is a ratio for the "ahead of the clock"
 * question, not an amount: the operands stay under 10^13 minor units and 366 days, so the product is inside
 * the safe integer range and nothing is rounded.
 */

import { exponentOf, isKnown } from '../../domain/currencies';
import {
  addAmounts,
  compareAmounts,
  parseAmount,
  scaleOf,
  subtractAmounts,
  type Minor,
} from '../../domain/money';
import { daysBetween, isIsoDate } from '../../lib/dates';
import type { Budget, BudgetLine, BudgetPeriod, BudgetState } from '../../domain/types';
import type { BudgetRefusal } from './strings';

export type Refusal = { readonly ok: false; readonly code: BudgetRefusal };
export type Outcome<T> = { readonly ok: true; readonly value: T } | Refusal;

export function refuse(code: BudgetRefusal): Refusal {
  return { ok: false, code };
}

export function accept<T>(value: T): Outcome<T> {
  return { ok: true, value };
}

export const MAX_AMOUNT_MINOR = 10_000_000_000_000;
export const MAX_NAME_LENGTH = 120;
export const MAX_CATEGORY_LENGTH = 60;

/**
 * Control characters and the bidi overrides that let a name read as something else. Written as code points
 * rather than a regular expression: the ranges are the point, and a reader can see exactly what is refused.
 */
function hasHidden(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    const control = code <= 0x1f || code === 0x7f;
    const bidi =
      (code >= 0x200b && code <= 0x200f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2066 && code <= 0x2069) ||
      code === 0xfeff;
    if (control || bidi) return true;
  }
  return false;
}

/** Arabic-Indic, Persian and Latin digits, and the separators a merchant's keyboard produces. */
export function normalizeNumberText(text: string): string {
  return text
    .replace(/[\u0660-\u0669]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace(/\u066b/g, '.')
    .replace(/[\u066c,\u00a0\s]/g, '');
}

/** The comparison key of a word a merchant types: same letters, same spaces. */
export function textKey(text: string): string {
  return text
    .trim()
    .replace(/[\u064b-\u0652\u0670]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

/**
 * The category a row belongs to, whichever of its names the merchant used.
 *
 * The cashbook's own chip stores «إيجار ومرافق» while the budget presets say «إيجار المحل», and the sheet accepts
 * whatever he types. Matching by the literal word meant a budget never saw the spending: three names for one
 * category, and a line that read 0 spent with the money sitting in the book. This maps the names the app itself
 * ships, and the common ways of writing them, onto one key.
 */
const CATEGORY_GROUPS: readonly (readonly string[])[] = [
  ['ايجار', 'ايجارالمحل', 'ايجارومرافق', 'ايجاركهرباء', 'ايجاروالكهرباء', 'الايجار'],
  ['كهرباء', 'كهرباءومياه', 'فواتيروكهرباء', 'كهرباءمياه'],
  ['بضاعه', 'شراءبضاعه', 'بضاعهومخزون', 'مخزون'],
  ['رواتب', 'رواتبوالاجور', 'اجور'],
  ['مواصلات', 'مواصلاتونقل', 'نقل'],
  ['مقاضي', 'مقاضيالبيت', 'بقاله'],
  ['صحه', 'صحهوعلاج', 'علاج'],
  ['ترفيه', 'ترفيهوهدايا', 'هدايا'],
  ['شحن', 'شحنتوصيل', 'شحنتوصيل'],
  ['صيانه', 'صيانهواصلاح'],
];

const CANONICAL_BY_NAME: ReadonlyMap<string, string> = (() => {
  const map = new Map<string, string>();
  for (const group of CATEGORY_GROUPS) {
    const canonical = group[0] ?? '';
    for (const name of group) map.set(name, canonical);
  }
  return map;
})();

/** The name a category is counted under: its group's first name, or itself when it belongs to no group. */
export function canonicalCategory(text: string): string {
  const flat = textKey(text)
    .replace(/[/|،,·•\-–—]+/g, ' ')
    .replace(/\s+/g, '')
    .replace(/^ال/, '');
  return CANONICAL_BY_NAME.get(flat) ?? flat;
}

export interface LineInput {
  readonly category: string;
  readonly amountText: string;
  readonly responsible: string;
}

export interface BudgetInput {
  readonly name: string;
  readonly currency: string;
  readonly start: string;
  readonly end: string;
  readonly lines: readonly LineInput[];
}

export interface ValidBudget {
  readonly name: string;
  readonly currency: string;
  readonly period: BudgetPeriod;
  readonly lines: readonly BudgetLine[];
}

export function validateBudget(
  input: BudgetInput,
  existing: readonly Budget[],
  ignoreBudgetId: string | null = null,
): Outcome<ValidBudget> {
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (name === '') return refuse('nameEmpty');
  if (hasHidden(input.name)) return refuse('nameHidden');
  if (name.length > MAX_NAME_LENGTH) return refuse('nameTooLong');
  const duplicate = existing.some(
    (budget) => budget.id !== ignoreBudgetId && textKey(budget.name) === textKey(name),
  );
  if (duplicate) return refuse('nameDuplicate');

  if (!isKnown(input.currency)) return refuse('currencyUnknown');

  if (!isIsoDate(input.start) || !isIsoDate(input.end)) return refuse('periodInvalid');
  if (input.end < input.start) return refuse('periodOrder');

  if (input.lines.length === 0) return refuse('noLines');

  const lines: BudgetLine[] = [];
  const seen = new Set<string>();
  for (const draft of input.lines) {
    const category = draft.category.trim().replace(/\s+/g, ' ');
    if (category === '') return refuse('categoryEmpty');
    if (hasHidden(draft.category)) return refuse('categoryEmpty');
    if (category.length > MAX_CATEGORY_LENGTH) return refuse('categoryTooLong');
    // Two lines for one category would each count the same spending: the sheet keeps one line per concept.
    const key = canonicalCategory(category);
    if (seen.has(key)) return refuse('categoryDuplicate');
    seen.add(key);

    const amountText = normalizeNumberText(draft.amountText);
    if (amountText === '') return refuse('amountEmpty');
    const amount = parseAmount(amountText, exponentOf(input.currency));
    if (amount === null) return refuse('amountInvalid');
    if (amount === 0) return refuse('amountZero');
    if (amount > MAX_AMOUNT_MINOR) return refuse('amountTooLarge');

    const responsible = draft.responsible.trim().replace(/\s+/g, ' ');
    if (responsible.length > MAX_NAME_LENGTH) return refuse('responsibleTooLong');

    lines.push({
      category,
      budgetedMinor: amount,
      responsible,
      partyId: null,
    });
  }

  return accept({
    name,
    currency: input.currency,
    period: { start: input.start, end: input.end },
    lines,
  });
}

/** One row of spending as the cashbook states it: an expense in a category, in its own currency, on a day. */
export interface SpendingRow {
  readonly category: string;
  readonly currency: string;
  readonly amountMinor: Minor;
  readonly dateIso: string;
}

/** What was spent in one category, in one currency, inside the period. Nothing is converted. */
export function spentFor(
  rows: readonly SpendingRow[],
  currency: string,
  category: string,
  period: BudgetPeriod,
): Minor {
  const wanted = canonicalCategory(category);
  let total = 0 as Minor;
  for (const row of rows) {
    if (row.currency !== currency) continue;
    // Matched by what the category is, not by the exact letters it was typed with.
    if (canonicalCategory(row.category) !== wanted) continue;
    if (row.dateIso < period.start || row.dateIso > period.end) continue;
    total = addAmounts(total, row.amountMinor);
  }
  return total;
}

/** The number of days a period covers, both ends included. */
export function periodDays(period: BudgetPeriod): number {
  return daysBetween(period.start, period.end) + 1;
}

/** How far into the period today is: 0 before it starts, the whole length once it ends. */
export function elapsedDays(period: BudgetPeriod, today: string): number {
  const days = periodDays(period);
  if (today < period.start) return 0;
  if (today > period.end) return days;
  return Math.min(Math.max(daysBetween(period.start, today) + 1, 1), days);
}

export interface LineProgress {
  readonly line: BudgetLine;
  /** null when there is no spending source: the screen says so instead of showing a zero. */
  readonly spent: Minor | null;
  readonly remaining: Minor | null;
  readonly state: BudgetState | null;
  readonly percent: number;
  readonly nearLimit: boolean;
  readonly overLimit: boolean;
}

/**
 * One line against the clock and against the money.
 *
 * NOT_STARTED before the period begins, ENDED after it ends, OVER once spending passes the cap, AHEAD when
 * spending is faster than the elapsed share of the period, ON_PACE otherwise.
 */
export function lineState(budgeted: Minor, spent: Minor, period: BudgetPeriod, today: string): BudgetState {
  if (today > period.end) return 'ENDED';
  if (today < period.start) return 'NOT_STARTED';
  if (compareAmounts(spent, budgeted) > 0) return 'OVER';
  const days = periodDays(period);
  const elapsed = elapsedDays(period, today);
  // A ratio, not an amount: both sides are a count of minor units times a count of days.
  return spent * days > budgeted * elapsed ? 'AHEAD' : 'ON_PACE';
}

export function lineProgress(
  line: BudgetLine,
  rows: readonly SpendingRow[] | null,
  currency: string,
  period: BudgetPeriod,
  today: string,
): LineProgress {
  if (rows === null) {
    return {
      line,
      spent: null,
      remaining: null,
      state: null,
      percent: 0,
      nearLimit: false,
      overLimit: false,
    };
  }
  const spent = spentFor(rows, currency, line.category, period);
  const remaining = subtractAmounts(line.budgetedMinor, spent);
  // Percentages, not money: spent * 100 is a ratio against the cap, so nothing here is a figure to show as cash.
  const percent = line.budgetedMinor === 0 ? 0 : Math.round((spent * 100) / line.budgetedMinor);
  return {
    line,
    spent,
    remaining,
    state: lineState(line.budgetedMinor, spent, period, today),
    percent: Math.min(Math.max(percent, 0), 999),
    nearLimit: spent * 100 >= line.budgetedMinor * 80,
    overLimit: compareAmounts(spent, line.budgetedMinor) > 0,
  };
}

export interface BudgetProgress {
  readonly lines: readonly LineProgress[];
  readonly planned: Minor;
  readonly spent: Minor | null;
  readonly remaining: Minor | null;
  /** Spending in the budget's currency and period that no line names. null when the cashbook cannot be read. */
  readonly unclassified: Minor | null;
  /** What is left to spend a day for the rest of the period. null when the period is over or the book is dark. */
  readonly availableToday: Minor | null;
  /** Spending share minus elapsed-time share, in points: positive means spending faster than the month. */
  readonly pacePoints: number | null;
  /** How far past the plan the spending went, in money. null when it is inside the plan. */
  readonly overBy: Minor | null;
  readonly state: BudgetState | null;
  readonly nearLimit: boolean;
  readonly overLimit: boolean;
}

const STATE_ORDER: Record<BudgetState, number> = {
  NOT_STARTED: 0,
  ON_PACE: 1,
  AHEAD: 2,
  OVER: 3,
  ENDED: 4,
};

/** The whole budget: every line, the totals, and the worst state any line is in. */
export function budgetProgress(
  budget: Budget,
  rows: readonly SpendingRow[] | null,
  today: string,
): BudgetProgress {
  const lines = budget.lines.map((line) => lineProgress(line, rows, budget.currency, budget.period, today));
  let planned = 0 as Minor;
  let spent = 0 as Minor;
  let spentKnown = rows !== null;
  for (const row of lines) {
    planned = addAmounts(planned, row.line.budgetedMinor);
    if (row.spent === null) spentKnown = false;
    else spent = addAmounts(spent, row.spent);
  }
  const remaining = spentKnown ? subtractAmounts(planned, spent) : null;

  // Money the cashbook spent that no line covers: a budget that hides it would read as if every pound were planned.
  let unclassified: Minor | null = null;
  if (rows !== null) {
    const named = new Set(lines.map((row) => canonicalCategory(row.line.category)));
    let loose = 0 as Minor;
    for (const row of rows) {
      if (row.currency !== budget.currency) continue;
      if (row.dateIso < budget.period.start || row.dateIso > budget.period.end) continue;
      if (named.has(canonicalCategory(row.category))) continue;
      loose = addAmounts(loose, row.amountMinor);
    }
    unclassified = loose;
  }

  let state: BudgetState | null = null;
  if (rows !== null) {
    if (today > budget.period.end) state = 'ENDED';
    else if (today < budget.period.start) state = 'NOT_STARTED';
    else {
      state = 'ON_PACE';
      for (const row of lines) {
        const rowState = row.state ?? 'ON_PACE';
        if (STATE_ORDER[rowState] > STATE_ORDER[state]) state = rowState;
      }
    }
  }

  const daysLeft = Math.max(0, periodDays(budget.period) - elapsedDays(budget.period, today));
  // A share of what is left over the days left, rounded to the currency's own step: a figure a merchant can
  // spend today, not a fraction of a unit nobody can hand over.
  const currencyStep = scaleOf(exponentOf(budget.currency));
  const availableToday =
    remaining === null || daysLeft <= 0 || today > budget.period.end
      ? null
      : ((Math.round(Number(remaining) / daysLeft / currencyStep) * currencyStep) as unknown as Minor);
  const timeShare = Math.round((elapsedDays(budget.period, today) * 100) / periodDays(budget.period));
  const spentShare =
    planned === 0 || spentKnown === false ? null : Math.round((Number(spent) * 100) / Number(planned));
  const pacePoints = spentShare === null ? null : spentShare - timeShare;
  const overBy =
    remaining === null || compareAmounts(remaining, 0 as Minor) >= 0
      ? null
      : (Math.abs(Number(remaining)) as unknown as Minor);

  return {
    lines,
    planned,
    spent: spentKnown ? spent : null,
    remaining,
    unclassified,
    availableToday,
    pacePoints,
    overBy,
    state,
    nearLimit: lines.some((row) => row.nearLimit),
    overLimit: lines.some((row) => row.overLimit),
  };
}
