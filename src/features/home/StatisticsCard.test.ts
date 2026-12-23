import { describe, expect, it } from 'vitest';
import { periodStart } from './StatisticsCard';

describe('the first day of the period', () => {
  it('is read from the merchant s own calendar, not from UTC', () => {
    // East of UTC, toISOString() would have named the day before and pulled a month's start into the month before it.
    expect(periodStart('month', '2026-12-23')).toBe('2026-12-01');
    expect(periodStart('year', '2026-12-23')).toBe('2026-01-01');
    expect(periodStart('week', '2026-12-23')).toBe('2026-12-17');
  });

  it('crosses a month and a year without losing a day', () => {
    expect(periodStart('week', '2027-01-02')).toBe('2026-12-27');
    expect(periodStart('week', '2026-03-02')).toBe('2026-02-24');
  });
});
