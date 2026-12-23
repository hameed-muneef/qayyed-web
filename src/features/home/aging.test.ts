import { describe, expect, it } from 'vitest';
import type { Minor } from '../../domain/money';
import { agingRows, bucketOf } from './AgingCard';

/**
 * The aging buckets, from the day each debt was entered (Screens.kt:1245,1310 · Store.kt:199-239).
 * A debt whose date cannot be read gets its own bucket rather than counting as new.
 */
describe('bucketOf', () => {
  it('puts a debt in the bucket its age falls in', () => {
    expect(bucketOf('2026-12-20', '2026-12-23')).toBe('d0');
    expect(bucketOf('2026-11-23', '2026-12-23')).toBe('d0');
    expect(bucketOf('2026-11-22', '2026-12-23')).toBe('d30');
    expect(bucketOf('2026-10-24', '2026-12-23')).toBe('d30');
    expect(bucketOf('2026-10-23', '2026-12-23')).toBe('d60');
    expect(bucketOf('2026-09-01', '2026-12-23')).toBe('d90');
  });

  it('does not call an unreadable or future date new', () => {
    expect(bucketOf('not a date', '2026-12-23')).toBe('unknown');
    expect(bucketOf('2027-01-01', '2026-12-23')).toBe('unknown');
  });
});

describe('agingRows', () => {
  const debt = (currency: string, entryDate: string, remaining: number) => ({
    entry: { currency, entryDate },
    remaining: remaining as Minor,
  });

  it('adds each bucket per currency and never across currencies', () => {
    const rows = agingRows(
      [debt('YER', '2026-12-20', 100), debt('YER', '2026-12-19', 50), debt('USD', '2026-09-01', 7)],
      '2026-12-23',
    );
    expect(rows).toEqual([
      { bucket: 'd90', currency: 'USD', total: 7, count: 1 },
      { bucket: 'd0', currency: 'YER', total: 150, count: 2 },
    ]);
  });

  it('counts a debt with an unreadable date in its own row', () => {
    const rows = agingRows([debt('YER', 'oops', 25)], '2026-12-23');
    expect(rows).toEqual([{ bucket: 'unknown', currency: 'YER', total: 25, count: 1 }]);
  });
});
