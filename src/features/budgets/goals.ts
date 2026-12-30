/**
 * Savings goals and mode-tailored 1-tap budget templates.
 *
 * Every amount is stored as an integer Minor in the goal's own currency, validated on every write, and never
 * summed across currencies.
 */

import { currencyOf, exponentOf } from '../../domain/currencies';
import { addAmounts, parseAmount, type Minor } from '../../domain/money';
import type { Mode } from '../../domain/types';
import { isIsoDate } from '../../lib/dates';
import { defineStore } from '../../lib/storage';
import { newId } from '../../lib/ids';

export interface SavingsGoal {
  readonly id: string;
  readonly name: string;
  readonly currency: string;
  readonly targetMinor: Minor;
  readonly savedMinor: Minor;
  readonly targetDate: string | null;
  readonly createdAt: number;
}

export type GoalRefusal =
  | 'nameEmpty'
  | 'nameTooLong'
  | 'currencyUnknown'
  | 'targetInvalid'
  | 'targetZero'
  | 'amountInvalid'
  | 'amountZero'
  | 'goalMissing';

export const GOAL_REFUSALS: Record<GoalRefusal, string> = {
  nameEmpty: 'اكتب اسم هدف الادخار.',
  nameTooLong: 'اسم الهدف أطول من ٦٠ حرفًا.',
  currencyUnknown: 'اختر عملة معروفة للهدف.',
  targetInvalid: 'المبلغ المستهدف غير مقروء.',
  targetZero: 'المبلغ المستهدف يجب أن يكون أكبر من صفر.',
  amountInvalid: 'مبلغ الإضافة غير مقروء.',
  amountZero: 'مبلغ الإضافة يجب أن يكون أكبر من صفر.',
  goalMissing: 'هدف الادخار غير موجود.',
};

export type GoalResult<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly code: GoalRefusal };

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

function isGoal(raw: unknown): raw is SavingsGoal {
  if (typeof raw !== 'object' || raw === null) return false;
  const g = raw as Record<string, unknown>;
  if (typeof g['id'] !== 'string' || g['id'].trim() === '') return false;
  if (typeof g['name'] !== 'string' || g['name'].trim() === '') return false;
  if (typeof g['currency'] !== 'string' || currencyOf(g['currency']) === undefined) return false;
  if (typeof g['targetMinor'] !== 'number' || !Number.isInteger(g['targetMinor']) || g['targetMinor'] <= 0)
    return false;
  if (typeof g['savedMinor'] !== 'number' || !Number.isInteger(g['savedMinor']) || g['savedMinor'] < 0)
    return false;
  if (g['targetDate'] !== null && (typeof g['targetDate'] !== 'string' || !ISO_DAY.test(g['targetDate'])))
    return false;
  if (typeof g['createdAt'] !== 'number' || !Number.isFinite(g['createdAt'])) return false;
  return true;
}

export const goalsStore = defineStore<readonly SavingsGoal[]>('qy.budgets.goals', {
  version: 1,
  initial: () => [],
  validate: (raw): raw is readonly SavingsGoal[] => Array.isArray(raw) && raw.every(isGoal),
});

/** Completion percentage (0..100 integer). */
export function goalPercent(goal: SavingsGoal): number {
  if (goal.targetMinor <= 0) return 0;
  return Math.min(100, Math.round((goal.savedMinor / goal.targetMinor) * 100));
}

/** Remaining amount to reach the target, floored at 0. */
export function goalRemaining(goal: SavingsGoal): Minor {
  const diff = (goal.targetMinor - goal.savedMinor) as Minor;
  return diff > 0 ? diff : (0 as Minor);
}

export function addSavingsGoal(input: {
  readonly name: string;
  readonly currency: string;
  readonly targetText: string;
  readonly initialText?: string;
  readonly targetDate?: string;
}): GoalResult<SavingsGoal> {
  const name = input.name.trim();
  if (name === '') return { ok: false, code: 'nameEmpty' };
  if (name.length > 60) return { ok: false, code: 'nameTooLong' };
  if (currencyOf(input.currency) === undefined) return { ok: false, code: 'currencyUnknown' };

  const exp = exponentOf(input.currency);
  const stripGrouping = (s: string): string => s.replace(/[\u066c,\u00a0\s]/g, '');
  const target = parseAmount(stripGrouping(input.targetText), exp);
  if (target === null) return { ok: false, code: 'targetInvalid' };
  if (target <= 0) return { ok: false, code: 'targetZero' };

  let saved = 0 as Minor;
  const initRaw = stripGrouping(input.initialText ?? '');
  if (initRaw !== '') {
    const parsedInit = parseAmount(initRaw, exp);
    if (parsedInit === null || parsedInit < 0) return { ok: false, code: 'amountInvalid' };
    saved = parsedInit;
  }

  const rawDate = (input.targetDate ?? '').trim();
  const targetDate = rawDate !== '' && isIsoDate(rawDate) ? rawDate : null;

  const goal: SavingsGoal = {
    id: newId(),
    name,
    currency: input.currency,
    targetMinor: target,
    savedMinor: saved,
    targetDate,
    createdAt: Date.now(),
  };

  goalsStore.set([goal, ...goalsStore.get()]);
  return { ok: true, value: goal };
}

export function contributeSavingsGoal(id: string, amountText: string): GoalResult<SavingsGoal> {
  const list = goalsStore.get();
  const found = list.find((g) => g.id === id);
  if (found === undefined) return { ok: false, code: 'goalMissing' };

  const parsed = parseAmount(amountText.replace(/[\u066c,\u00a0\s]/g, ''), exponentOf(found.currency));
  if (parsed === null) return { ok: false, code: 'amountInvalid' };
  if (parsed <= 0) return { ok: false, code: 'amountZero' };

  const updated: SavingsGoal = {
    ...found,
    savedMinor: addAmounts(found.savedMinor, parsed),
  };
  goalsStore.set(list.map((g) => (g.id === id ? updated : g)));
  return { ok: true, value: updated };
}

export function deleteSavingsGoal(id: string): void {
  goalsStore.set(goalsStore.get().filter((g) => g.id !== id));
}

export interface BudgetTemplate {
  readonly name: string;
  readonly categories: readonly string[];
}

export const BUDGET_TEMPLATES: Record<Mode, BudgetTemplate> = {
  personal: {
    name: 'ميزانية البيت الشهرية',
    categories: ['إيجار', 'مقاضي البيت', 'فواتير وكهرباء', 'مواصلات', 'صحة وعلاج', 'ترفيه وهدايا'],
  },
  business: {
    name: 'ميزانية مصاريف المتجر',
    categories: ['إيجار المحل', 'رواتب', 'شراء بضاعة', 'كهرباء ومياه', 'شحن وتوصيل', 'صيانة'],
  },
};
