/**
 * The batch as the merchant reviewed it, held under its own key until the book has it.
 *
 * It exists so a refused book write does not lose the batch: the staged copy is what the retry writes again, with
 * the same row ids, so the retry replaces the rows instead of adding a second copy of each. Nothing reads this key
 * for a total, a report or a balance, so a staged batch that never commits never moves a figure.
 */
import { defineStore } from '../../lib/storage';
import type { CashRow } from './store';

export interface StagedCopy {
  readonly ids: readonly string[];
  readonly rows: readonly CashRow[];
}

function isStagedCopy(value: unknown): value is StagedCopy {
  if (typeof value !== 'object' || value === null) return false;
  const copy = value as Record<string, unknown>;
  return (
    Array.isArray(copy.ids) &&
    copy.ids.every((id) => typeof id === 'string') &&
    Array.isArray(copy.rows) &&
    copy.rows.length === copy.ids.length
  );
}

export const stagedBatchStore = defineStore<StagedCopy | null>('qy.cashbook.stagedBatch', {
  version: 1,
  initial: () => null,
  validate: (value: unknown): value is StagedCopy | null => value === null || isStagedCopy(value),
});
