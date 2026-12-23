/**
 * The feed's filters, and the one rule that makes them safe: a filter the app cannot read narrows nothing, so it
 * is reported instead of quietly showing the whole book.
 *
 * A filter is a value, not a piece of screen state: the unit tests and the browser exercise the same function.
 * Every field starts at "no opinion" (`'all'`, or an empty string), and the period presets are the four the
 * cashbook README names: day, week starting Saturday, month, year. The explicit date range sits on top of them
 * and can only narrow the preset, never widen it.
 */

import { compareAmounts, parseAmountIn, type Minor } from '../../domain/money';
import { addDays, isIsoDate, monthPeriod, startOfWeek } from '../../lib/dates';
import type { CashItem, CashKind, CashSource } from '../../domain/types';

export type PeriodPreset = 'all' | 'day' | 'week' | 'month' | 'year';
export type StatusFilter = 'all' | 'active' | 'cancelled';
export type KindFilter = 'all' | CashKind;
export type SourceFilter = 'all' | CashSource;

export interface FeedFilter {
  readonly kind: KindFilter;
  /** A category exactly as the book stores it, or '' for every category. */
  readonly category: string;
  readonly currency: string;
  readonly source: SourceFilter;
  readonly status: StatusFilter;
  readonly period: PeriodPreset;
  /** Two ISO days on top of the period, each optional. */
  readonly from: string;
  readonly to: string;
  readonly text: string;
  /** The bounds a merchant types, in the row's own currency: "100" means 100 units of it. */
  readonly minAmount: string;
  readonly maxAmount: string;
}

export const NO_FILTER: FeedFilter = {
  kind: 'all',
  category: '',
  currency: '',
  source: 'all',
  status: 'all',
  period: 'all',
  from: '',
  to: '',
  text: '',
  minAmount: '',
  maxAmount: '',
};

/** A filter the app could not read. It is shown, not ignored: ignoring it would answer a different question. */
export type FilterProblem =
  { readonly code: 'range' } | { readonly code: 'amount'; readonly currency: string };

export interface FilterResult {
  readonly items: readonly CashItem[];
  readonly problems: readonly FilterProblem[];
}

/** The calendar period a preset names, or null for "every day the book holds". */
export function periodOf(preset: PeriodPreset, today: string): { start: string; end: string } | null {
  switch (preset) {
    case 'all':
      return null;
    case 'day':
      return { start: today, end: today };
    case 'week': {
      // The book's week starts on Saturday (lib/dates.ts, WEEK_START), so the week is Saturday to Friday.
      const start = startOfWeek(today);
      return { start, end: addDays(start, 6) };
    }
    case 'month':
      return monthPeriod(today);
    case 'year': {
      const year = today.slice(0, 4);
      return { start: year + '-01-01', end: year + '-12-31' };
    }
  }
}

type DateRange = { readonly start: string; readonly end: string } | null | 'invalid';

/**
 * The days the filter keeps: the preset, narrowed by the explicit range.
 *
 * 'invalid' is a range the app cannot read: a day that is not an ISO date, or a start after its end. It is never
 * treated as "no range", because that would show rows the merchant asked to hide.
 */
export function dateRangeOf(filter: FeedFilter, today: string): DateRange {
  const from = filter.from.trim();
  const to = filter.to.trim();
  if (from !== '' && !isIsoDate(from)) return 'invalid';
  if (to !== '' && !isIsoDate(to)) return 'invalid';
  if (from !== '' && to !== '' && from > to) return 'invalid';

  const preset = periodOf(filter.period, today);
  let start = preset === null ? '' : preset.start;
  let end = preset === null ? '' : preset.end;
  if (from !== '' && (start === '' || from > start)) start = from;
  if (to !== '' && (end === '' || to < end)) end = to;
  if (start === '' && end === '') return null;
  return { start: start === '' ? '0000-01-01' : start, end: end === '' ? '9999-12-31' : end };
}

function matchesText(item: CashItem, needle: string): boolean {
  const haystack = [item.category, item.partyName ?? '', item.note ?? '', item.reference ?? '']
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle.toLowerCase());
}

/**
 * Whether a row's amount is inside the bounds, read in the row's own currency.
 *
 * A bound with more decimals than the row's currency can hold is not a bound this row can be compared to: the app
 * cannot say 1.234 riyals, and rounding it would answer a question the merchant did not ask. That row is reported
 * as a problem rather than silently kept or dropped.
 */
function amountMatches(item: CashItem, filter: FeedFilter): boolean | 'unreadable' {
  const min = filter.minAmount.trim();
  const max = filter.maxAmount.trim();
  let low: Minor | null = null;
  let high: Minor | null = null;

  if (min !== '') {
    low = parseAmountIn(item.currency, min);
    if (low === null) return 'unreadable';
  }
  if (max !== '') {
    high = parseAmountIn(item.currency, max);
    if (high === null) return 'unreadable';
  }

  if (low !== null && compareAmounts(item.amountMinor, low) < 0) return false;
  if (high !== null && compareAmounts(item.amountMinor, high) > 0) return false;
  return true;
}

/**
 * The rows the filter keeps, in the order they were given.
 *
 * An unreadable date range or amount bound answers with no rows and the reason, so the screen can say what is
 * wrong instead of showing a list that looks filtered but is not.
 */
export function filterItems(items: readonly CashItem[], filter: FeedFilter, today: string): FilterResult {
  const range = dateRangeOf(filter, today);
  if (range === 'invalid') return { items: [], problems: [{ code: 'range' }] };

  const text = filter.text.trim();
  const problems = new Map<string, FilterProblem>();
  const kept: CashItem[] = [];

  for (const item of items) {
    if (filter.kind !== 'all' && item.kind !== filter.kind) continue;
    if (filter.category !== '' && item.category !== filter.category) continue;
    if (filter.currency !== '' && item.currency !== filter.currency) continue;
    if (filter.source !== 'all' && item.source !== filter.source) continue;
    if (filter.status === 'active' && item.cancelled) continue;
    if (filter.status === 'cancelled' && !item.cancelled) continue;
    if (range !== null && (item.dateIso < range.start || item.dateIso > range.end)) continue;
    if (text !== '' && !matchesText(item, text)) continue;

    const amount = amountMatches(item, filter);
    if (amount === 'unreadable') {
      problems.set(item.currency, { code: 'amount', currency: item.currency });
      continue;
    }
    if (!amount) continue;
    kept.push(item);
  }

  if (problems.size > 0) return { items: [], problems: [...problems.values()] };
  return { items: kept, problems: [] };
}

/** How many fields the merchant has narrowed, for the "الفلاتر (٣)" count on the panel. */
export function activeFilterCount(filter: FeedFilter): number {
  let count = 0;
  if (filter.kind !== 'all') count += 1;
  if (filter.category !== '') count += 1;
  if (filter.currency !== '') count += 1;
  if (filter.source !== 'all') count += 1;
  if (filter.status !== 'all') count += 1;
  if (filter.period !== 'all') count += 1;
  if (filter.from.trim() !== '' || filter.to.trim() !== '') count += 1;
  if (filter.text.trim() !== '') count += 1;
  if (filter.minAmount.trim() !== '' || filter.maxAmount.trim() !== '') count += 1;
  return count;
}
