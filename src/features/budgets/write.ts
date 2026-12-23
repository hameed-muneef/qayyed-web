/** The budgets write path: validate with the pure rules, then one store write. No half-written budget. */

import { newId } from '../../lib/ids';
import type { Budget } from '../../domain/types';
import { accept, refuse, validateBudget, type BudgetInput, type Outcome } from './rules';
import { budgetsStore } from './store';

export function saveBudget(input: BudgetInput, existingId: string | null): Outcome<Budget> {
  const books = budgetsStore.get();
  const valid = validateBudget(input, books, existingId);
  if (!valid.ok) return valid;

  if (existingId === null) {
    const budget: Budget = {
      id: newId(),
      name: valid.value.name,
      currency: valid.value.currency,
      period: valid.value.period,
      lines: valid.value.lines,
    };
    budgetsStore.set([...books, budget]);
    return accept(budget);
  }

  const existing = books.find((budget) => budget.id === existingId);
  if (existing === undefined) return refuse('budgetMissing');
  const next: Budget = {
    ...existing,
    name: valid.value.name,
    currency: valid.value.currency,
    period: valid.value.period,
    lines: valid.value.lines,
  };
  budgetsStore.set(books.map((budget) => (budget.id === existingId ? next : budget)));
  return accept(next);
}
