/**
 * Where a budget's "spent" figure comes from, and the honest answer when nothing can state it yet.
 *
 * The edge is registered: docs/SHARED-CONTRACT.md (since 620aa9d) allows `budgets` ->
 * `src/features/cashbook/public.ts`, the spending selector the cashbook exports. What is missing is the other end
 * of it: `src/features/cashbook/public.ts` does not exist on main yet, so there is nothing to import today. This
 * module still does NOT read `qy.cashbook.entries` or any other feature's storage: reading the key directly would
 * be a second edge invented in code instead of in the contract.
 *
 * So it is a seam with one empty seat. Whoever wires the selector hands the rows over through
 * `registerSpendingSource`; until that happens the source is `UNAVAILABLE`, the screen says the spending is not
 * computed, and it shows the planned amounts only. Unavailable is never rendered as a zero: a zero would read as
 * "you spent nothing", which is a fact nobody established.
 *
 * The wiring is one call and this file keeps its shape.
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
