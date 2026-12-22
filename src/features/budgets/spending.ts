/**
 * Where a budget's "spent" figure comes from, and the honest answer when nothing can state it yet.
 *
 * The cashbook belongs to another worker's folder, and the contract (docs/SHARED-CONTRACT.md at b5a1828) allows
 * exactly one edge between features, `cashbook`/`ledger` -> `debts/public.ts`. There is no registered edge for
 * budgets reading the cashbook, so this module does NOT read `qy.cashbook.entries` or any other feature's
 * storage: that would be a second edge invented in code instead of in the contract.
 *
 * Instead it is a seam with one empty seat. The cashbook (or the worker who owns it) hands over a source
 * through `registerSpendingSource`; until that happens the source is `UNAVAILABLE`, the screen says the spending
 * is not computed, and it shows the planned amounts only. Unavailable is never rendered as a zero: a zero would
 * read as "you spent nothing", which is a fact nobody established.
 *
 * When the contract names the edge, the wiring is one call and this file keeps its shape.
 */

import type { SpendingRow } from './rules';

export interface SpendingSource {
  /** A short name for the source, for a screen or a test that wants to say where the figures came from. */
  readonly id: string;
  /** True only when the rows are a real statement of what was spent. */
  readonly available: boolean;
  readonly rows: readonly SpendingRow[];
}

export const UNAVAILABLE: SpendingSource = { id: 'none', available: false, rows: [] };

let current: SpendingSource = UNAVAILABLE;
const listeners = new Set<(source: SpendingSource) => void>();

/** Hand budgets a spending source, or pass null to take it away again. */
export function registerSpendingSource(source: SpendingSource | null): void {
  current = source ?? UNAVAILABLE;
  for (const listener of listeners) listener(current);
}

export function readSpending(): SpendingSource {
  return current;
}

export function subscribeSpending(listener: (source: SpendingSource) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test and app-reset helper: back to the honest "nothing states the spending" state. */
export function resetSpendingSource(): void {
  registerSpendingSource(null);
}
