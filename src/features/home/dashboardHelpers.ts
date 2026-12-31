/**
 * Pure dashboard computations: currency discovery, single-currency budget status,
 * 4-bucket debt aging with per-party breakdown for WhatsApp reminders, smart search filters,
 * and cross-screen debts filter handoff.
 *
 * All money math stays strictly in integer Minor units via `src/domain/money.ts`.
 */

import { addAmounts, minor, subtractAmounts, type Minor, formatDisplayIn } from '../../domain/money';
import type { Budget, CashEntry, CashItem, LedgerEntry, Party } from '../../domain/types';
import { ageInDays, bucketOfDays, isOverdue, type AgedDebt, type AgingBucket } from './AgingCard';
import type { OpenDebt } from '../debts/selectors';
import { isDebtCash } from '../cashbook/selectors';
import { canonicalCategory } from '../budgets/rules';

export type DashboardAgingBand = 'd0' | 'd30' | 'd60' | 'd90';

export interface AgingPartyItem {
  readonly partyId: string;
  readonly partyName: string;
  readonly phone: string | null;
  readonly remainingMinor: Minor;
  readonly debtCount: number;
  readonly overdueCount: number;
  readonly oldestAgeDays: number;
}

export interface DashboardAgingBucket {
  readonly id: DashboardAgingBand;
  readonly label: string;
  readonly statusLabel: string;
  readonly dotTone: 'ok' | 'warn' | 'orange' | 'danger';
  readonly totalMinor: Minor;
  readonly count: number;
  readonly parties: readonly AgingPartyItem[];
}

export const AGING_BANDS: readonly {
  readonly id: DashboardAgingBand;
  readonly label: string;
  readonly statusLabel: string;
  readonly dotTone: 'ok' | 'warn' | 'orange' | 'danger';
}[] = [
  { id: 'd0', label: '0–30 يوم', statusLabel: 'طبيعي', dotTone: 'ok' },
  { id: 'd30', label: '31–60 يوم', statusLabel: 'تنبيه', dotTone: 'warn' },
  { id: 'd60', label: '61–90 يوم', statusLabel: 'متابعة', dotTone: 'orange' },
  { id: 'd90', label: '+90 يوم', statusLabel: 'حرج', dotTone: 'danger' },
];

/**
 * Dynamically lists ONLY currencies that have actual transactions (active cashbook items,
 * ledger debt entries, or budgets). Falls back to `[fallbackCurrency]` when the book is empty.
 */
export function activeDashboardCurrencies(input: {
  readonly cashItems: readonly CashItem[];
  readonly ledgerEntries: readonly LedgerEntry[];
  readonly budgets: readonly Budget[];
  readonly fallbackCurrency: string;
}): readonly string[] {
  const seen: string[] = [];
  const push = (code: string): void => {
    if (code !== '' && !seen.includes(code)) seen.push(code);
  };
  for (const item of input.cashItems) {
    if (!item.cancelled) push(item.currency);
  }
  for (const entry of input.ledgerEntries) {
    push(entry.currency);
  }
  for (const budget of input.budgets) {
    push(budget.currency);
  }
  if (seen.length === 0) {
    push(input.fallbackCurrency !== '' ? input.fallbackCurrency : 'YER');
  }
  return seen;
}

export interface CurrencyBudgetSummary {
  readonly hasBudget: boolean;
  readonly budget: Budget | null;
  readonly plannedMinor: Minor;
  readonly spentMinor: Minor;
  readonly remainingMinor: Minor;
  readonly percent: number;
  readonly status: 'none' | 'ok' | 'near' | 'over';
}

/** Picks the most relevant budget in `currency` (preferring one covering `today`) and computes its live figures. */
export function budgetSummaryForCurrency(
  budgets: readonly Budget[],
  cashItems: readonly CashItem[],
  currency: string,
  today: string,
  nearThresholdPct = 80,
): CurrencyBudgetSummary {
  const sameCurrency = budgets.filter((b) => b.currency === currency);
  if (sameCurrency.length === 0) {
    return {
      hasBudget: false,
      budget: null,
      plannedMinor: minor(0),
      spentMinor: minor(0),
      remainingMinor: minor(0),
      percent: 0,
      status: 'none',
    };
  }
  const active =
    sameCurrency.find((b) => b.period.start <= today && b.period.end >= today) ??
    sameCurrency.slice().sort((a, b) => (a.period.start < b.period.start ? 1 : -1))[0]!;

  let planned = minor(0);
  for (const line of active.lines) {
    planned = addAmounts(planned, line.budgetedMinor);
  }
  // Only the spend of the budget's own lines. The budget screen sums its lines, and money that belongs to no line is
  // reported there on its own; counting every expense of the month here would print a spent figure, a remaining figure
  // and a percentage that the budget screen never shows, under that budget's name.
  const budgeted = new Set(active.lines.map((line) => canonicalCategory(line.category)));
  let spent = minor(0);
  for (const item of cashItems) {
    if (item.cancelled || item.kind !== 'EXPENSE' || item.currency !== currency || isDebtCash(item)) continue;
    if (item.dateIso < active.period.start || item.dateIso > active.period.end) continue;
    if (!budgeted.has(canonicalCategory(item.category))) continue;
    spent = addAmounts(spent, item.amountMinor);
  }
  const remaining = subtractAmounts(planned, spent);
  const percent = planned <= 0 ? 0 : Math.round((spent / planned) * 100);
  const status: CurrencyBudgetSummary['status'] =
    planned <= 0 ? 'ok' : spent > planned ? 'over' : percent >= nearThresholdPct ? 'near' : 'ok';

  return {
    hasBudget: true,
    budget: active,
    plannedMinor: planned,
    spentMinor: spent,
    remainingMinor: remaining,
    percent,
    status,
  };
}

/** Builds the 4 aging buckets (0–30, 31–60, 61–90, +90) for open debts on `side` in `currency`, grouped by party. */
export function agingBucketsForCurrency(
  open: readonly OpenDebt[],
  parties: readonly Party[],
  currency: string,
  today: string,
  side: 'RECEIVABLE' | 'PAYABLE' = 'RECEIVABLE',
): readonly DashboardAgingBucket[] {
  const partyById = new Map<string, Party>();
  for (const party of parties) partyById.set(party.id, party);

  const buckets = new Map<
    DashboardAgingBand,
    {
      total: Minor;
      count: number;
      byParty: Map<
        string,
        {
          partyId: string;
          partyName: string;
          phone: string | null;
          remaining: Minor;
          debtCount: number;
          overdueCount: number;
          oldestAgeDays: number;
        }
      >;
    }
  >();
  for (const band of AGING_BANDS) {
    buckets.set(band.id, { total: minor(0), count: 0, byParty: new Map() });
  }

  for (const row of open) {
    if (row.entry.side !== side || row.entry.currency !== currency) continue;
    const party = partyById.get(row.entry.partyId);
    const partyName = party?.name ?? 'بدون اسم';
    const aged: AgedDebt = {
      partyName,
      currency: row.entry.currency,
      remaining: row.remaining,
      entryDate: row.entry.entryDate,
      dueDate: row.entry.dueDate,
    };
    const days = ageInDays(aged, today);
    const rawBucket: AgingBucket = bucketOfDays(days);
    const bandId: DashboardAgingBand = rawBucket === 'unknown' ? 'd0' : rawBucket;
    const slot = buckets.get(bandId)!;
    slot.total = addAmounts(slot.total, row.remaining);
    slot.count += 1;

    const late = isOverdue(aged, today);
    const prev = slot.byParty.get(row.entry.partyId) ?? {
      partyId: row.entry.partyId,
      partyName,
      phone: party?.phone ?? null,
      remaining: minor(0),
      debtCount: 0,
      overdueCount: 0,
      oldestAgeDays: 0,
    };
    slot.byParty.set(row.entry.partyId, {
      ...prev,
      remaining: addAmounts(prev.remaining, row.remaining),
      debtCount: prev.debtCount + 1,
      overdueCount: prev.overdueCount + (late ? 1 : 0),
      oldestAgeDays: Math.max(prev.oldestAgeDays, days ?? 0),
    });
  }

  return AGING_BANDS.map((band) => {
    const slot = buckets.get(band.id)!;
    const partyList: AgingPartyItem[] = [...slot.byParty.values()]
      .sort((a, b) => b.remaining - a.remaining)
      .map((item) => ({
        partyId: item.partyId,
        partyName: item.partyName,
        phone: item.phone,
        remainingMinor: item.remaining,
        debtCount: item.debtCount,
        overdueCount: item.overdueCount,
        oldestAgeDays: item.oldestAgeDays,
      }));
    return {
      id: band.id,
      label: band.label,
      statusLabel: band.statusLabel,
      dotTone: band.dotTone,
      totalMinor: slot.total,
      count: slot.count,
      parties: partyList,
    };
  });
}

export type SmartSearchType = 'all' | 'cash' | 'debts' | 'budgets';

export interface SmartSearchFilters {
  readonly query: string;
  readonly todayOnly: boolean;
  readonly type: SmartSearchType;
  readonly currency: string; // '' means all
  readonly category: string; // '' means all
}

export interface SmartSearchHit {
  readonly id: string;
  readonly kind: 'cash' | 'debt' | 'party' | 'budget';
  readonly title: string;
  readonly subtitle: string;
  readonly amountText: string | null;
  readonly currency: string | null;
  readonly dateIso: string | null;
  readonly route: '/cashbook' | '/debts' | '/budgets';
}

function norm(value: string): string {
  return value.trim().toLowerCase();
}

/** Instant search across cashbook, debts, parties, and budgets with quick filters (today, type, currency, category). */
export function runSmartSearch(
  filters: SmartSearchFilters,
  data: {
    readonly parties: readonly Party[];
    readonly cash: readonly CashEntry[];
    readonly entries: readonly LedgerEntry[];
    readonly budgets: readonly Budget[];
    readonly today: string;
  },
  limit = 24,
): readonly SmartSearchHit[] {
  const needle = norm(filters.query);
  const hasFilter =
    needle !== '' ||
    filters.todayOnly ||
    filters.currency !== '' ||
    filters.category !== '' ||
    filters.type !== 'all';
  if (!hasFilter) return [];

  const hits: SmartSearchHit[] = [];
  const partyById = new Map<string, Party>();
  for (const p of data.parties) partyById.set(p.id, p);

  if (filters.type === 'all' || filters.type === 'cash') {
    for (const row of data.cash) {
      if (row.cancelled) continue;
      if (filters.todayOnly && row.dateIso !== data.today) continue;
      if (filters.currency !== '' && row.currency !== filters.currency) continue;
      if (filters.category !== '' && row.category !== filters.category) continue;
      const amt = formatDisplayIn(row.currency, row.amountMinor);
      const plainAmt = String(row.amountMinor);
      const match =
        needle === '' ||
        norm(row.category).includes(needle) ||
        (row.note !== null && norm(row.note).includes(needle)) ||
        norm(amt).includes(needle) ||
        plainAmt.includes(needle);
      if (!match) continue;
      hits.push({
        id: 'cash-' + row.id,
        kind: 'cash',
        title: row.category,
        subtitle: (row.kind === 'INCOME' ? 'دخل' : 'مصروف') + (row.note ? ' · ' + row.note : ''),
        amountText: amt,
        currency: row.currency,
        dateIso: row.dateIso,
        route: '/cashbook',
      });
    }
  }

  if (filters.type === 'all' || filters.type === 'debts') {
    const reversedIds = new Set<string>();
    for (const e of data.entries) {
      if (e.reversesEntryId !== null) reversedIds.add(e.reversesEntryId);
    }
    for (const entry of data.entries) {
      if (entry.type === 'REVERSAL' || reversedIds.has(entry.id)) continue;
      if (filters.todayOnly && entry.entryDate !== data.today) continue;
      if (filters.currency !== '' && entry.currency !== filters.currency) continue;
      if (filters.category !== '') continue;
      const partyName = partyById.get(entry.partyId)?.name ?? '';
      const amt = formatDisplayIn(entry.currency, entry.amountMinor);
      const match =
        needle === '' ||
        norm(partyName).includes(needle) ||
        norm(entry.reference).includes(needle) ||
        (entry.description !== null && norm(entry.description).includes(needle)) ||
        norm(amt).includes(needle);
      if (!match) continue;
      hits.push({
        id: 'debt-' + entry.id,
        kind: 'debt',
        title: partyName !== '' ? partyName : entry.reference,
        subtitle:
          (entry.side === 'RECEIVABLE' ? 'دين لك' : 'دين عليك') +
          (entry.description ? ' · ' + entry.description : ''),
        amountText: amt,
        currency: entry.currency,
        dateIso: entry.entryDate,
        route: '/debts',
      });
    }

    if (!filters.todayOnly && filters.currency === '' && filters.category === '' && needle !== '') {
      for (const party of data.parties) {
        if (party.archivedAt !== null) continue;
        if (
          norm(party.name).includes(needle) ||
          (party.phone !== null && norm(party.phone).includes(needle))
        ) {
          hits.push({
            id: 'party-' + party.id,
            kind: 'party',
            title: party.name,
            subtitle: party.phone ?? 'طرف في الديون',
            amountText: null,
            currency: null,
            dateIso: null,
            route: '/debts',
          });
        }
      }
    }
  }

  if (filters.type === 'all' || filters.type === 'budgets') {
    for (const budget of data.budgets) {
      if (filters.currency !== '' && budget.currency !== filters.currency) continue;
      if (filters.todayOnly && todayOutside(data.today, budget.period.start, budget.period.end)) continue;
      const lineMatch =
        filters.category !== ''
          ? budget.lines.find((l) => l.category === filters.category)
          : needle !== ''
            ? budget.lines.find((l) => norm(l.category).includes(needle))
            : budget.lines[0];
      if (filters.category !== '' && lineMatch === undefined) continue;
      const nameHit = needle === '' || norm(budget.name).includes(needle) || lineMatch !== undefined;
      if (!nameHit) continue;
      hits.push({
        id: 'budget-' + budget.id,
        kind: 'budget',
        title: budget.name,
        subtitle: lineMatch !== undefined ? 'بند: ' + lineMatch.category : 'ميزانية',
        amountText: null,
        currency: budget.currency,
        dateIso: budget.period.start,
        route: '/budgets',
      });
    }
  }

  return hits.slice(0, limit);
}

function todayOutside(today: string, start: string, end: string): boolean {
  return today < start || today > end;
}

/* Lightweight cross-screen handoff so Dashboard "ديون لك" / "ديون عليك" opens Debts pre-filtered. */
export type DebtsInitialFilter = 'customers' | 'suppliers' | null;
let pendingDebtsFilter: DebtsInitialFilter = null;

export function setPendingDebtsFilter(filter: DebtsInitialFilter): void {
  pendingDebtsFilter = filter;
}

export function consumePendingDebtsFilter(): DebtsInitialFilter {
  const next = pendingDebtsFilter;
  pendingDebtsFilter = null;
  return next;
}
