/**
 * ISO dates (YYYY-MM-DD) without a time zone, which is how the ledger stores a day.
 *
 * Everything here is UTC arithmetic on the calendar date, so a day is 24 hours and never 23 or 25.
 * The book's week starts on Saturday: the Kotlin app fixed that on 13 Dec 2026, and every "this week"
 * figure has to agree with it.
 */

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isIsoDate(value: string): boolean {
  const match = ISO_DATE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function toUtc(iso: string): number {
  const match = ISO_DATE.exec(iso);
  if (!match) throw new RangeError('not an ISO date: ' + iso);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return Date.UTC(year, month - 1, day);
}

function fromUtc(millis: number): string {
  const date = new Date(millis);
  const year = String(date.getUTCFullYear()).padStart(4, '0');
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const day = String(date.getUTCDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
}

/** Today's calendar date in the device's own time zone: a merchant's "today" is his phone's day. */
export function todayIso(now: Date = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return year + '-' + month + '-' + day;
}

/** The calendar day of an instant, in the device's own zone: east of UTC, toISOString() names the day before. */
export function isoDayOf(ms: number): string {
  return todayIso(new Date(ms));
}

/** Midnight of the instant's own day, in the device's zone. The base for a calendar-day difference. */
export function startOfLocalDay(ms: number): number {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Whole calendar days from one instant's day to another's, in the device's zone. Never negative going back. */
export function localDaysBetween(fromMs: number, toMs: number): number {
  return Math.round((startOfLocalDay(toMs) - startOfLocalDay(fromMs)) / 86_400_000);
}

export function addDays(iso: string, days: number): string {
  if (!Number.isInteger(days)) throw new RangeError('days must be an integer');
  return fromUtc(toUtc(iso) + days * 86_400_000);
}

/** Whole days from `from` to `to`; negative when `to` is earlier. */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

/** 0 = Sunday ... 6 = Saturday, matching Date.getUTCDay(). */
export function weekdayOf(iso: string): number {
  return new Date(toUtc(iso)).getUTCDay();
}

/** The book's week starts on Saturday. */
export const WEEK_START = 6;

/** The first day of the calendar week `iso` falls in. */
export function startOfWeek(iso: string): string {
  const shift = (weekdayOf(iso) - WEEK_START + 7) % 7;
  return addDays(iso, -shift);
}

export interface Period {
  readonly start: string;
  readonly end: string;
}

/** The calendar month `iso` falls in, both ends inclusive. */
export function monthPeriod(iso: string): Period {
  const year = iso.slice(0, 4);
  const month = iso.slice(5, 7);
  const start = year + '-' + month + '-01';
  const nextMonth = Number(month) === 12 ? 1 : Number(month) + 1;
  const nextYear = Number(month) === 12 ? Number(year) + 1 : Number(year);
  const firstOfNext = String(nextYear).padStart(4, '0') + '-' + String(nextMonth).padStart(2, '0') + '-01';
  return { start, end: addDays(firstOfNext, -1) };
}

export function periodContains(period: Period, iso: string): boolean {
  return iso >= period.start && iso <= period.end;
}

/** True when a day is after today, which the ledger refuses as an entry date. */
export function isFuture(iso: string, today: string = todayIso()): boolean {
  return iso > today;
}
