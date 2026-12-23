import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import { dueWarnings, keyOf, levelOf, type WarningLine } from './warnings';

const line = (over: Partial<WarningLine> = {}): WarningLine => ({
  category: 'بضاعة',
  budgetedMinor: minor(100_000),
  spentMinor: minor(80_000),
  currency: 'YER',
  ...over,
});

describe('levelOf', () => {
  it('warns at exactly 80 percent', () => {
    expect(levelOf(line())).toBe('near');
    expect(levelOf(line({ spentMinor: minor(79_999) }))).toBe('none');
  });

  it('passes once the cap is reached', () => {
    expect(levelOf(line({ spentMinor: minor(100_000) }))).toBe('over');
  });

  it('counts any spend against a line budgeted at zero', () => {
    expect(levelOf(line({ budgetedMinor: minor(0), spentMinor: minor(1) }))).toBe('over');
    expect(levelOf(line({ budgetedMinor: minor(0), spentMinor: minor(0) }))).toBe('none');
  });
});

describe('dueWarnings', () => {
  it('fires once per line per level', () => {
    const first = dueWarnings([line()], { levels: {} });
    expect(first.due).toHaveLength(1);
    const again = dueWarnings([line()], first.next);
    expect(again.due).toHaveLength(0);
  });

  it('fires again when a line passes its cap after warning near it', () => {
    const near = dueWarnings([line()], { levels: {} });
    const over = dueWarnings([line({ spentMinor: minor(120_000) })], near.next);
    expect(over.due.map((entry) => entry.level)).toEqual(['over']);
  });

  it('re-arms when the line falls back under the threshold', () => {
    const warned = dueWarnings([line()], { levels: {} });
    const under = dueWarnings([line({ spentMinor: minor(10_000) })], warned.next);
    expect(under.next.levels[keyOf('YER', 'بضاعة')]).toBe('none');
    const again = dueWarnings([line()], under.next);
    expect(again.due).toHaveLength(1);
  });

  it('merges two stored lines on one category before measuring', () => {
    const result = dueWarnings(
      [
        line({ budgetedMinor: minor(50_000), spentMinor: minor(0) }),
        line({ budgetedMinor: minor(50_000), spentMinor: minor(0) }),
      ],
      { levels: {} },
    );
    expect(result.due).toHaveLength(0);
  });

  it('never mixes two currencies', () => {
    const result = dueWarnings([line(), line({ currency: 'USD' })], { levels: {} });
    expect(result.due).toHaveLength(2);
    expect(Object.keys(result.next.levels)).toHaveLength(2);
  });
});
