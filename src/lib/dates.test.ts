import { describe, expect, it } from 'vitest';
import {
  addDays,
  daysBetween,
  isIsoDate,
  isoDayOf,
  localDaysBetween,
  monthPeriod,
  startOfLocalDay,
  startOfWeek,
  todayIso,
  weekdayOf,
} from './dates';

describe('ISO dates', () => {
  it('accepts real dates and refuses the rest', () => {
    expect(isIsoDate('2026-12-23')).toBe(true);
    expect(isIsoDate('2026-02-29')).toBe(false);
    expect(isIsoDate('2024-02-29')).toBe(true);
    expect(isIsoDate('2026-13-01')).toBe(false);
    expect(isIsoDate('23-12-2026')).toBe(false);
  });

  it('adds days across a month and a year boundary', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(daysBetween('2026-12-01', '2026-12-23')).toBe(22);
    expect(daysBetween('2026-12-23', '2026-12-01')).toBe(-22);
  });

  it('starts the book week on Saturday', () => {
    // 2026-12-23 is a Wednesday.
    expect(weekdayOf('2026-12-23')).toBe(3);
    expect(startOfWeek('2026-12-23')).toBe('2026-12-19');
    expect(startOfWeek('2026-12-19')).toBe('2026-12-19');
    expect(startOfWeek('2026-12-18')).toBe('2026-12-12');
  });

  it('gives the calendar month both ends inclusive', () => {
    expect(monthPeriod('2026-12-23')).toEqual({ start: '2026-12-01', end: '2026-12-31' });
    expect(monthPeriod('2026-02-10')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
  });

  it('reads today in the device time zone', () => {
    expect(todayIso(new Date(2026, 11, 23, 0, 5))).toBe('2026-12-23');
    expect(todayIso(new Date(2026, 11, 23, 23, 55))).toBe('2026-12-23');
  });

  it('reads a moment after midnight as the day it is, not yesterday', () => {
    // A backup taken at 01:49 on 25 December must not be filed under the 24th.
    const late = new Date(2026, 11, 25, 1, 49);
    expect(isoDayOf(late.getTime())).toBe('2026-12-25');
    expect(startOfLocalDay(late.getTime())).toBe(new Date(2026, 11, 25, 0, 0).getTime());
    expect(localDaysBetween(new Date(2026, 11, 24, 23, 55).getTime(), late.getTime())).toBe(1);
    expect(localDaysBetween(late.getTime(), late.getTime())).toBe(0);
  });
});
