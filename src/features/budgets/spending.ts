/**
 * Where a budget's "spent" figure comes from.
 *
 * The cashbook belongs to another worker's folder (`src/features/cashbook/`), and a feature never imports
 * from another feature. The port plan's answer is that budgets read the cashbook's own category totals, so
 * the two can never disagree about the same money. Until the cashbook publishes a selector, this module is
 * the single place that reads its rows: the documented store key `qy.cashbook.entries` and the `CashEntry`
 * shape from `src/domain/types.ts`. It is read-only, it validates every row, and it never writes.
 *
 * When the cashbook lands its public entry point, only this file changes: `readSpending()` returns a
 * SpendingSource and the screen is written against that, not against the cashbook's storage.
 *
 * Nothing here guesses: a missing, unreadable or newer-versioned cashbook reports `available: false`, and the
 * screen then says the spending is not computed instead of showing a zero that looks like a fact.
 */

import type { CashEntry } from '../../domain/types';
import type { Minor } from '../../domain/money';
import type { SpendingRow } from './rules';

export const CASHBOOK_KEY = 'qy.cashbook.entries';

export interface SpendingSource {
  /** True only when a readable cashbook was found. */
  readonly available: boolean;
  readonly rows: readonly SpendingRow[];
  /** Why the source is unavailable, when it is. */
  readonly reason: 'no-cashbook' | 'unreadable' | 'storage-refused' | null;
}

const NO_CASHBOOK: SpendingSource = { available: false, rows: [], reason: 'no-cashbook' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function asCashEntry(value: unknown): CashEntry | null {
  if (!isRecord(value)) return null;
  if (value['kind'] !== 'EXPENSE' && value['kind'] !== 'INCOME') return null;
  if (typeof value['category'] !== 'string' || typeof value['currency'] !== 'string') return null;
  if (typeof value['amountMinor'] !== 'number' || !Number.isInteger(value['amountMinor'])) return null;
  if (typeof value['dateIso'] !== 'string') return null;
  if (typeof value['cancelled'] !== 'boolean') return null;
  return value as unknown as CashEntry;
}

/**
 * Read the cashbook's expense rows as spending. Only a live expense counts: a cancelled row is not money
 * that left, and an income row is not spending.
 */
export function readSpending(readRaw: (key: string) => string | null = defaultRead): SpendingSource {
  let raw: string | null;
  try {
    raw = readRaw(CASHBOOK_KEY);
  } catch {
    return { available: false, rows: [], reason: 'storage-refused' };
  }
  if (raw === null) return NO_CASHBOOK;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { available: false, rows: [], reason: 'unreadable' };
  }
  if (!isRecord(parsed) || parsed['v'] !== 1 || !Array.isArray(parsed['data'])) {
    return { available: false, rows: [], reason: 'unreadable' };
  }

  const rows: SpendingRow[] = [];
  for (const item of parsed['data']) {
    const entry = asCashEntry(item);
    if (entry === null) return { available: false, rows: [], reason: 'unreadable' };
    if (entry.kind !== 'EXPENSE' || entry.cancelled) continue;
    rows.push({
      category: entry.category,
      currency: entry.currency,
      amountMinor: entry.amountMinor as Minor,
      dateIso: entry.dateIso,
    });
  }
  return { available: true, rows, reason: null };
}

function defaultRead(key: string): string | null {
  if (typeof localStorage === 'undefined') return null;
  return localStorage.getItem(key);
}
