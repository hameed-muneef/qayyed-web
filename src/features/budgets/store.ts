/**
 * The budgets store. One key, `qy.budgets.books`, as the port plan proposes; nobody outside this folder reads
 * it, and a payload that fails the validator is treated as absent rather than handed to a screen.
 */

import { defineStore, type Store } from '../../lib/storage';
import type { Budget, BudgetLine, BudgetPeriod } from '../../domain/types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isPeriod(value: unknown): value is BudgetPeriod {
  return isRecord(value) && typeof value['start'] === 'string' && typeof value['end'] === 'string';
}

function isLine(value: unknown): value is BudgetLine {
  return (
    isRecord(value) &&
    typeof value['category'] === 'string' &&
    typeof value['budgetedMinor'] === 'number' &&
    Number.isInteger(value['budgetedMinor']) &&
    typeof value['responsible'] === 'string' &&
    (value['partyId'] === null || typeof value['partyId'] === 'string')
  );
}

function isBudget(value: unknown): value is Budget {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['name'] === 'string' &&
    typeof value['currency'] === 'string' &&
    isPeriod(value['period']) &&
    Array.isArray(value['lines']) &&
    value['lines'].every(isLine)
  );
}

export const budgetsStore: Store<Budget[]> = defineStore<Budget[]>('qy.budgets.books', {
  version: 1,
  initial: () => [],
  validate: (value: unknown): value is Budget[] => Array.isArray(value) && value.every(isBudget),
});

export const BUDGETS_KEY = budgetsStore.key;
