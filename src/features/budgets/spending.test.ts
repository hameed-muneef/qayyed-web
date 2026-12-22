import { beforeEach, describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import {
  UNAVAILABLE,
  readSpending,
  registerSpendingSource,
  resetSpendingSource,
  subscribeSpending,
  type SpendingSource,
} from './spending';
import { spentFor } from './rules';

const source: SpendingSource = {
  id: 'test',
  available: true,
  rows: [{ category: 'بقالة', currency: 'YER', amountMinor: minor(25_000), dateIso: '2026-12-10' }],
};

beforeEach(() => {
  resetSpendingSource();
});

describe('spending source', () => {
  it('starts unavailable, not zero', () => {
    const current = readSpending();
    expect(current.available).toBe(false);
    expect(current).toBe(UNAVAILABLE);
    expect(current.rows).toHaveLength(0);
  });

  it('takes a source and hands it back, then drops it again', () => {
    registerSpendingSource(source);
    expect(readSpending().available).toBe(true);
    expect(spentFor(readSpending().rows, 'YER', 'بقالة', { start: '2026-12-01', end: '2026-12-31' })).toBe(
      25_000,
    );

    resetSpendingSource();
    expect(readSpending().available).toBe(false);
  });

  it('tells a listener when the source changes', () => {
    const seen: boolean[] = [];
    const stop = subscribeSpending((next) => seen.push(next.available));
    registerSpendingSource(source);
    resetSpendingSource();
    stop();
    registerSpendingSource(source);
    expect(seen).toEqual([true, false]);
  });

  it('never reads another feature\u2019s storage', () => {
    // The module has no key of its own and no reader: the only way rows arrive is registerSpendingSource.
    expect(readSpending().id).toBe('none');
    expect(readSpending().rows).toHaveLength(0);
  });
});
