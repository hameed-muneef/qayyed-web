import type { Minor } from '../../domain/money';
import { defineStore } from '../../lib/storage';

/**
 * The budget warning (BudgetWarnings.kt:16-58 on main).
 *
 * Two thresholds and no blocking: a line warns once when it nears 80% of its cap and once when it passes it. The
 * comparison is integer only, so exactly 80% warns, and a line budgeted at zero with any spend counts as passed.
 * A line fires once per level per crossing: it re-arms when it falls back under the threshold, so its next
 * crossing warns again, while a line sitting far past its cap does not repeat itself every time it is read.
 */

export type WarningLevel = 'none' | 'near' | 'over';

export interface WarningLine {
  /** The category, exactly as the book stores it: two lines on one category are one line here. */
  readonly category: string;
  readonly budgetedMinor: Minor;
  readonly spentMinor: Minor;
  readonly currency: string;
}

export interface WarningMemory {
  /** The last level each line was warned at, keyed by currency and category. */
  readonly levels: Readonly<Record<string, WarningLevel>>;
}

const EMPTY: WarningMemory = { levels: {} };

function isMemory(value: unknown): value is WarningMemory {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  const levels = record.levels;
  if (typeof levels !== 'object' || levels === null) return false;
  return Object.values(levels as Record<string, unknown>).every(
    (level) => level === 'none' || level === 'near' || level === 'over',
  );
}

export const warningMemoryStore = defineStore<WarningMemory>('qy.budgets.warnings', {
  version: 1,
  initial: () => EMPTY,
  validate: isMemory,
});

export function keyOf(currency: string, category: string): string {
  return currency + '\u001F' + category;
}

/** The level a line stands at: past its cap, near it, or neither. */
export function levelOf(line: WarningLine): WarningLevel {
  if (line.budgetedMinor === 0) return line.spentMinor > 0 ? 'over' : 'none';
  if (line.spentMinor >= line.budgetedMinor) return 'over';
  if (line.spentMinor * 10 >= line.budgetedMinor * 8) return 'near';
  return 'none';
}

/** Lines that have not been warned at their current level yet, and the memory that remembers them as warned. */
export function dueWarnings(
  lines: readonly WarningLine[],
  memory: WarningMemory,
): {
  readonly due: readonly { readonly line: WarningLine; readonly level: WarningLevel }[];
  readonly next: WarningMemory;
} {
  const merged = new Map<string, WarningLine>();
  for (const line of lines) {
    const key = keyOf(line.currency, line.category);
    const seen = merged.get(key);
    merged.set(
      key,
      seen === undefined
        ? line
        : {
            ...seen,
            budgetedMinor: (seen.budgetedMinor + line.budgetedMinor) as Minor,
            spentMinor: (seen.spentMinor + line.spentMinor) as Minor,
          },
    );
  }

  const levels: Record<string, WarningLevel> = {};
  const due: { line: WarningLine; level: WarningLevel }[] = [];
  for (const [key, line] of merged) {
    const level = levelOf(line);
    levels[key] = level;
    const before = memory.levels[key] ?? 'none';
    if (level === 'none') continue;
    // A level reached again after falling back is a new crossing; the same level held is not.
    if (level !== before) due.push({ line, level });
  }
  // A line that left the budget entirely forgets its level, so re-adding it warns again.
  return { due, next: { levels } };
}
