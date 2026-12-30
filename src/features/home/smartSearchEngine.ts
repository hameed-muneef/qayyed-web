/**
 * Unified Smart Search Engine ("بحث ذكي") — Pure, Offline-First, Exact Integer Minor Math.
 *
 * Searches across every active record in the merchant/personal book:
 *   - Cashbook entries (income & expense, with payment method & notes)
 *   - Ledger debt entries (with live remaining open balance, overdue detection, & WhatsApp metadata)
 *   - Parties (with live open receivable/payable totals & phone lookup)
 *   - Budgets (with live planned vs. spent progress)
 *   - Debt Installments (upcoming, overdue, & paid schedules)
 *   - Currency Exchanges (multi-currency liquidity conversions)
 *   - Recurring Templates (weekly & monthly scheduled items)
 *   - Custom Reminders (one-time, weekly, & monthly user reminders)
 *
 * All monetary math stays strictly in integer `Minor` units via `src/domain/money.ts`.
 * Never sums across different currencies.
 */

import { addAmounts, minor, parseAmountIn, type Minor, formatDisplayIn } from '../../domain/money';
import type { Budget, CashItem, LedgerEntry, Party } from '../../domain/types';
import { addDays, monthPeriod } from '../../lib/dates';
import type { CustomReminder } from '../../lib/reminders';
import { isDebtCash } from '../cashbook/selectors';
import type { CurrencyExchange } from '../cashbook/exchange';
import { isRecurringDue, type RecurringTemplate } from '../cashbook/extras';
import type { OpenDebt } from '../debts/selectors';
import type { DebtInstallment } from '../debts/installments';

export type SmartSearchScope = 'all' | 'cash' | 'debts' | 'budgets' | 'more';
export type SmartSearchTimeframe = 'all' | 'today' | 'week' | 'month' | 'overdue';
export type SmartSearchFlow = 'all' | 'INCOME' | 'EXPENSE' | 'RECEIVABLE' | 'PAYABLE';
export type SmartSearchSort = 'newest' | 'amountDesc' | 'amountAsc';

export type SmartHitEntity =
  'cash' | 'debt' | 'party' | 'budget' | 'installment' | 'exchange' | 'recurring' | 'reminder';

export interface SmartSearchQuery {
  readonly query: string;
  readonly scope: SmartSearchScope;
  readonly timeframe: SmartSearchTimeframe;
  readonly fromDate: string; // '' or YYYY-MM-DD
  readonly toDate: string; // '' or YYYY-MM-DD
  readonly currency: string; // '' = all
  readonly category: string; // '' = all
  readonly flow: SmartSearchFlow;
  readonly minAmountText: string;
  readonly maxAmountText: string;
  readonly sort: SmartSearchSort;
}

export const DEFAULT_SMART_SEARCH_QUERY: SmartSearchQuery = {
  query: '',
  scope: 'all',
  timeframe: 'all',
  fromDate: '',
  toDate: '',
  currency: '',
  category: '',
  flow: 'all',
  minAmountText: '',
  maxAmountText: '',
  sort: 'newest',
};

export interface SmartSearchData {
  readonly today: string;
  readonly cashItems: readonly CashItem[];
  readonly parties: readonly Party[];
  readonly entries: readonly LedgerEntry[];
  readonly openDebts: readonly OpenDebt[];
  readonly budgets: readonly Budget[];
  readonly installments: readonly DebtInstallment[];
  readonly exchanges: readonly CurrencyExchange[];
  readonly templates: readonly RecurringTemplate[];
  readonly customReminders: readonly CustomReminder[];
}

export interface SmartHitWhatsApp {
  readonly partyName: string;
  readonly phone: string | null;
  readonly currency: string;
  readonly amountMinor: Minor;
  readonly overdue: boolean;
}

export interface SmartHit {
  readonly id: string;
  readonly scope: Exclude<SmartSearchScope, 'all'>;
  readonly entity: SmartHitEntity;
  readonly badgeLabel: string;
  readonly tone: 'ok' | 'danger' | 'warn' | 'purple' | 'navy';
  readonly title: string;
  readonly metaParts: readonly string[];
  readonly amountMinor: Minor | null;
  /** Always '' now: no amount the app shows carries a sign. Kept so the hit shape does not change under its callers. */
  readonly amountPrefix: '' | '';
  readonly amountText: string | null;
  readonly currency: string | null;
  readonly dateIso: string | null;
  readonly overdue: boolean;
  readonly flow: Exclude<SmartSearchFlow, 'all'> | null;
  readonly route: '/cashbook' | '/debts' | '/budgets' | '/settings';
  readonly debtsFilter?: 'customers' | 'suppliers';
  readonly whatsapp?: SmartHitWhatsApp;
  /** False for entries that must never inflate live cash/open-debt totals (payments, closed debts, installments). */
  readonly countInSummary?: boolean;
}

export interface CurrencySearchSummary {
  readonly currency: string;
  readonly count: number;
  readonly incomeMinor: Minor;
  readonly expenseMinor: Minor;
  readonly receivableMinor: Minor;
  readonly payableMinor: Minor;
}

export interface SmartSearchOutput {
  readonly isActive: boolean;
  readonly hits: readonly SmartHit[];
  readonly totalMatches: number;
  readonly countsByScope: Record<SmartSearchScope, number>;
  readonly summaries: readonly CurrencySearchSummary[];
}

export interface QuickPresetCounts {
  readonly todayCash: number;
  readonly overdueTotal: number;
  readonly monthExpenses: number;
  readonly upcomingMore: number;
  readonly exchangesCount: number;
  readonly totalRecords: number;
}

const ARABIC_INDIC = '٠١٢٣٤٥٦٧٨٩';
const EASTERN_ARABIC = '۰۱۲۳۴۵۶۷۸۹';

/** Normalizes Arabic letters, Arabic-Indic/Persian digits, and whitespace for forgiving matching. */
export function normalizeSearchText(raw: string): string {
  let out = '';
  const trimmed = raw.trim().toLowerCase();
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i]!;
    const idxA = ARABIC_INDIC.indexOf(ch);
    if (idxA !== -1) {
      out += String(idxA);
      continue;
    }
    const idxE = EASTERN_ARABIC.indexOf(ch);
    if (idxE !== -1) {
      out += String(idxE);
      continue;
    }
    if (ch === 'أ' || ch === 'إ' || ch === 'آ') {
      out += 'ا';
    } else if (ch === 'ة') {
      out += 'ه';
    } else if (ch === 'ى') {
      out += 'ي';
    } else if (ch === 'ـ') {
      // Strip tatweel
    } else {
      out += ch;
    }
  }
  return out.replace(/\s+/g, ' ');
}

/** Strips formatting commas/spaces for numeric query comparison (e.g. "5,000" -> "5000"). */
function compactNumericNeedle(normalized: string): string {
  return normalized.replace(/[,،\s]/g, '');
}

/** Returns a plain-Arabic validation message when custom date range is inverted. */
export function getDateRangeError(fromDate: string, toDate: string): string | null {
  if (fromDate !== '' && toDate !== '' && fromDate > toDate) {
    return 'تاريخ البداية لا يمكن أن يكون بعد تاريخ النهاية.';
  }
  return null;
}

/** True when any search query or non-default filter is currently engaged. */
export function hasActiveSearchFilters(q: SmartSearchQuery): boolean {
  return (
    normalizeSearchText(q.query) !== '' ||
    q.scope !== 'all' ||
    q.timeframe !== 'all' ||
    q.fromDate !== '' ||
    q.toDate !== '' ||
    q.currency !== '' ||
    q.category !== '' ||
    q.flow !== 'all' ||
    q.minAmountText.trim() !== '' ||
    q.maxAmountText.trim() !== '' ||
    q.sort !== 'newest'
  );
}

/** Counts how many advanced filters (currency, category, flow, min/max, sort) are active. */
export function countAdvancedFilters(q: SmartSearchQuery): number {
  let n = 0;
  if (q.currency !== '') n += 1;
  if (q.category !== '') n += 1;
  if (q.flow !== 'all') n += 1;
  if (q.minAmountText.trim() !== '') n += 1;
  if (q.maxAmountText.trim() !== '') n += 1;
  if (q.sort !== 'newest') n += 1;
  return n;
}

function matchesTimeframe(
  timeframe: SmartSearchTimeframe,
  fromDate: string,
  toDate: string,
  dateIso: string | null,
  overdue: boolean,
  today: string,
  weekStart: string,
  monthStart: string,
  monthEnd: string,
): boolean {
  if (timeframe === 'overdue' && !overdue) return false;
  if (fromDate !== '' || toDate !== '') {
    if (dateIso === null) return false;
    if (fromDate !== '' && toDate !== '' && fromDate > toDate) return false;
    if (fromDate !== '' && dateIso < fromDate) return false;
    if (toDate !== '' && dateIso > toDate) return false;
    return true;
  }
  if (timeframe === 'all' || timeframe === 'overdue') return true;
  if (dateIso === null) return false;
  if (timeframe === 'today') return dateIso === today;
  if (timeframe === 'week') return dateIso >= weekStart && dateIso <= today;
  if (timeframe === 'month') return dateIso >= monthStart && dateIso <= monthEnd;
  return true;
}

function matchesAmountRange(
  amountMinor: Minor | null,
  currency: string | null,
  minText: string,
  maxText: string,
): boolean {
  const minRaw = minText.trim();
  const maxRaw = maxText.trim();
  if (minRaw === '' && maxRaw === '') return true;
  if (amountMinor === null || currency === null) return false;

  if (minRaw !== '') {
    const parsedMin = parseAmountIn(currency, normalizeSearchText(minRaw));
    if (parsedMin !== null && amountMinor < parsedMin) return false;
  }
  if (maxRaw !== '') {
    const parsedMax = parseAmountIn(currency, normalizeSearchText(maxRaw));
    if (parsedMax !== null && amountMinor > parsedMax) return false;
  }
  return true;
}

function activeReversedIds(entries: readonly LedgerEntry[]): Set<string> {
  const reversed = new Set<string>();
  for (const e of entries) {
    if (e.reversesEntryId !== null) reversed.add(e.reversesEntryId);
  }
  return reversed;
}

function matchesNeedle(
  needle: string,
  numericNeedle: string,
  fields: readonly (string | null | undefined)[],
): boolean {
  if (needle === '') return true;
  for (const field of fields) {
    if (field === null || field === undefined || field === '') continue;
    const normField = normalizeSearchText(field);
    if (normField.includes(needle)) return true;
    if (numericNeedle !== '' && compactNumericNeedle(normField).includes(numericNeedle)) return true;
  }
  return false;
}

function methodLabel(txType: CashItem['transactionType']): string {
  return txType === 'bank_transfer' ? 'تحويل بنكي' : 'نقداً';
}

function channelLabel(ch: CurrencyExchange['fromChannel']): string {
  return ch === 'bank' ? 'بنك / محفظة' : 'درج النقد';
}

/** Runs the full multi-entity smart search with exact per-currency totals and scope counts. */
export function executeSmartSearch(
  query: SmartSearchQuery,
  data: SmartSearchData,
  limit = 60,
): SmartSearchOutput {
  const isActive = hasActiveSearchFilters(query);
  const emptyCounts: Record<SmartSearchScope, number> = {
    all: 0,
    cash: 0,
    debts: 0,
    budgets: 0,
    more: 0,
  };
  if (!isActive) {
    return {
      isActive: false,
      hits: [],
      totalMatches: 0,
      countsByScope: emptyCounts,
      summaries: [],
    };
  }

  const needle = normalizeSearchText(query.query);
  const numericNeedle = compactNumericNeedle(needle);
  const weekStart = addDays(data.today, -6);
  const month = monthPeriod(data.today);

  const partyById = new Map<string, Party>();
  for (const p of data.parties) partyById.set(p.id, p);

  const openByEntryId = new Map<string, OpenDebt>();
  for (const row of data.openDebts) openByEntryId.set(row.entry.id, row);

  const allHits: SmartHit[] = [];

  // 1. CASHBOOK ITEMS
  for (const item of data.cashItems) {
    if (item.cancelled) continue;
    if (query.currency !== '' && item.currency !== query.currency) continue;
    if (query.category !== '' && item.category !== query.category) continue;
    if (query.flow !== 'all' && query.flow !== item.kind) continue;
    if (
      !matchesTimeframe(
        query.timeframe,
        query.fromDate,
        query.toDate,
        item.dateIso,
        false,
        data.today,
        weekStart,
        month.start,
        month.end,
      )
    ) {
      continue;
    }
    if (!matchesAmountRange(item.amountMinor, item.currency, query.minAmountText, query.maxAmountText)) {
      continue;
    }

    const formatted = formatDisplayIn(item.currency, item.amountMinor);
    const kindWord = item.kind === 'INCOME' ? 'دخل' : 'مصروف';
    const methodWord = methodLabel(item.transactionType);
    if (
      !matchesNeedle(needle, numericNeedle, [
        item.category,
        item.note,
        item.partyName,
        item.reference,
        kindWord,
        methodWord,
        formatted,
        String(item.amountMinor),
        item.dateIso,
      ])
    ) {
      continue;
    }

    const meta: string[] = [kindWord, methodWord];
    if (item.partyName !== null && item.partyName.trim() !== '') meta.push(item.partyName.trim());
    if (item.note !== null && item.note.trim() !== '') meta.push(item.note.trim());
    meta.push(item.dateIso);

    allHits.push({
      id: 'cash-' + item.id,
      scope: 'cash',
      entity: 'cash',
      badgeLabel: kindWord,
      tone: item.kind === 'INCOME' ? 'ok' : 'danger',
      title: item.category,
      metaParts: meta,
      amountMinor: item.amountMinor,
      amountPrefix: '',
      amountText: formatted,
      currency: item.currency,
      dateIso: item.dateIso,
      overdue: false,
      flow: item.kind,
      route: '/cashbook',
    });
  }

  // 2. DEBTS (LEDGER ENTRIES — skip reversals and reversed entries so cancelled debts never leak)
  const reversedIds = activeReversedIds(data.entries);
  if (query.category === '') {
    for (const entry of data.entries) {
      if (entry.type === 'REVERSAL' || reversedIds.has(entry.id)) continue;
      if (query.currency !== '' && entry.currency !== query.currency) continue;
      if (query.flow !== 'all' && query.flow !== entry.side) continue;

      const openRow = openByEntryId.get(entry.id);
      const isLate = openRow !== undefined && openRow.overdue;
      const isPayment = entry.type === 'PAYMENT';
      const isClosedDebt = !isPayment && openRow === undefined;
      const effectiveAmount = openRow !== undefined ? openRow.remaining : entry.amountMinor;

      if (
        !matchesTimeframe(
          query.timeframe,
          query.fromDate,
          query.toDate,
          entry.entryDate,
          isLate,
          data.today,
          weekStart,
          month.start,
          month.end,
        )
      ) {
        continue;
      }
      if (!matchesAmountRange(effectiveAmount, entry.currency, query.minAmountText, query.maxAmountText)) {
        continue;
      }

      const party = partyById.get(entry.partyId);
      const partyName = party?.name ?? entry.reference;
      const sideWord = isPayment
        ? entry.side === 'RECEIVABLE'
          ? 'تحصيل من عميل'
          : 'سداد لمورد'
        : entry.side === 'RECEIVABLE'
          ? 'دين لك'
          : 'دين عليك';
      const formattedOriginal = formatDisplayIn(entry.currency, entry.amountMinor);
      const formattedEffective = formatDisplayIn(entry.currency, effectiveAmount);

      if (
        !matchesNeedle(needle, numericNeedle, [
          partyName,
          party?.phone,
          entry.reference,
          entry.description,
          entry.purpose,
          sideWord,
          isPayment ? 'سداد' : '',
          isClosedDebt ? 'مسدد' : '',
          formattedOriginal,
          formattedEffective,
          String(entry.amountMinor),
          entry.entryDate,
          entry.dueDate,
        ])
      ) {
        continue;
      }

      const meta: string[] = [sideWord];
      if (isLate) meta.push('متأخر');
      else if (openRow !== undefined) meta.push('مفتوح');
      else if (isPayment) meta.push('دفعة');
      else meta.push('مسدد');
      if (entry.reference !== '') meta.push(entry.reference);
      if (entry.description !== null && entry.description.trim() !== '') meta.push(entry.description.trim());
      meta.push(entry.entryDate);

      allHits.push({
        id: 'debt-' + entry.id,
        scope: 'debts',
        entity: 'debt',
        badgeLabel: isLate ? 'دين متأخر' : isPayment ? 'سداد' : isClosedDebt ? 'دين مسدد' : sideWord,
        tone: isLate
          ? 'danger'
          : isPayment || isClosedDebt
            ? 'ok'
            : entry.side === 'RECEIVABLE'
              ? 'purple'
              : 'warn',
        title: partyName,
        metaParts: meta,
        amountMinor: effectiveAmount,
        amountPrefix: '',
        amountText: formattedEffective,
        currency: entry.currency,
        dateIso: entry.entryDate,
        overdue: isLate,
        flow: entry.side,
        route: '/debts',
        debtsFilter: entry.side === 'RECEIVABLE' ? 'customers' : 'suppliers',
        countInSummary: openRow !== undefined,
        whatsapp:
          openRow !== undefined && entry.side === 'RECEIVABLE'
            ? {
                partyName,
                phone: party?.phone ?? null,
                currency: entry.currency,
                amountMinor: openRow.remaining,
                overdue: isLate,
              }
            : undefined,
      });
    }

    // 3. PARTIES (only when searching by text & no date/amount-only filter blocks non-dated entities)
    if (
      needle !== '' &&
      query.timeframe === 'all' &&
      query.fromDate === '' &&
      query.toDate === '' &&
      query.minAmountText.trim() === '' &&
      query.maxAmountText.trim() === ''
    ) {
      for (const party of data.parties) {
        if (party.archivedAt !== null) continue;
        if (
          !matchesNeedle(needle, numericNeedle, [
            party.name,
            party.phone,
            party.isCustomer ? 'عميل' : '',
            party.isSupplier ? 'مورد' : '',
          ])
        ) {
          continue;
        }

        // Compute live open balance for this party in the chosen currency (or primary open currency)
        const partyOpen = data.openDebts.filter(
          (row) =>
            row.entry.partyId === party.id &&
            (query.currency === '' || row.entry.currency === query.currency),
        );
        const primaryCur = partyOpen[0]?.entry.currency ?? null;
        let recSum = minor(0);
        let paySum = minor(0);
        let hasLate = false;
        if (primaryCur !== null) {
          for (const row of partyOpen) {
            if (row.entry.currency !== primaryCur) continue;
            if (row.entry.side === 'RECEIVABLE') recSum = addAmounts(recSum, row.remaining);
            else paySum = addAmounts(paySum, row.remaining);
            if (row.overdue) hasLate = true;
          }
        }
        if (query.flow === 'INCOME' || query.flow === 'EXPENSE') continue;
        if (query.flow === 'RECEIVABLE' && recSum <= 0) continue;
        if (query.flow === 'PAYABLE' && paySum <= 0) continue;

        const roleLabel =
          party.isCustomer && party.isSupplier
            ? 'عميل ومورد'
            : party.isCustomer
              ? 'عميل'
              : party.isSupplier
                ? 'مورد'
                : 'طرف';
        const meta: string[] = [roleLabel];
        if (party.phone !== null && party.phone.trim() !== '') meta.push(party.phone.trim());
        if (primaryCur !== null && recSum > 0) meta.push(`لك ${formatDisplayIn(primaryCur, recSum)}`);
        if (primaryCur !== null && paySum > 0) meta.push(`عليك ${formatDisplayIn(primaryCur, paySum)}`);

        allHits.push({
          id: 'party-' + party.id,
          scope: 'debts',
          entity: 'party',
          badgeLabel: roleLabel,
          tone: hasLate ? 'danger' : 'navy',
          title: party.name,
          metaParts: meta,
          amountMinor: primaryCur !== null ? (recSum > 0 ? recSum : paySum > 0 ? paySum : null) : null,
          amountPrefix: '',
          amountText:
            primaryCur !== null && (recSum > 0 || paySum > 0)
              ? formatDisplayIn(primaryCur, recSum > 0 ? recSum : paySum)
              : null,
          currency: primaryCur,
          dateIso: null,
          overdue: hasLate,
          flow: recSum > 0 ? 'RECEIVABLE' : paySum > 0 ? 'PAYABLE' : null,
          route: '/debts',
          debtsFilter: party.isCustomer ? 'customers' : 'suppliers',
          whatsapp:
            primaryCur !== null && recSum > 0
              ? {
                  partyName: party.name,
                  phone: party.phone,
                  currency: primaryCur,
                  amountMinor: recSum,
                  overdue: hasLate,
                }
              : undefined,
        });
      }
    }
  }

  // 4. BUDGETS
  if (query.flow === 'all' || query.flow === 'EXPENSE') {
    for (const budget of data.budgets) {
      if (query.currency !== '' && budget.currency !== query.currency) continue;

      let planned = minor(0);
      for (const line of budget.lines) planned = addAmounts(planned, line.budgetedMinor);

      let spent = minor(0);
      for (const item of data.cashItems) {
        if (
          item.cancelled ||
          item.kind !== 'EXPENSE' ||
          item.currency !== budget.currency ||
          isDebtCash(item)
        ) {
          continue;
        }
        if (item.dateIso < budget.period.start || item.dateIso > budget.period.end) continue;
        spent = addAmounts(spent, item.amountMinor);
      }
      const isOverBudget = planned > 0 && spent > planned;
      const pct = planned > 0 ? Math.round((spent / planned) * 100) : 0;

      if (query.timeframe === 'overdue' && !isOverBudget) continue;
      if (query.fromDate !== '' || query.toDate !== '') {
        if (query.fromDate !== '' && query.toDate !== '' && query.fromDate > query.toDate) continue;
        if (query.fromDate !== '' && budget.period.end < query.fromDate) continue;
        if (query.toDate !== '' && budget.period.start > query.toDate) continue;
      } else {
        if (
          query.timeframe === 'today' &&
          (data.today < budget.period.start || data.today > budget.period.end)
        ) {
          continue;
        }
        if (
          query.timeframe === 'week' &&
          (budget.period.end < weekStart || budget.period.start > data.today)
        ) {
          continue;
        }
        if (
          query.timeframe === 'month' &&
          (budget.period.end < month.start || budget.period.start > month.end)
        ) {
          continue;
        }
      }

      if (!matchesAmountRange(planned, budget.currency, query.minAmountText, query.maxAmountText)) {
        continue;
      }

      const matchedLine =
        query.category !== ''
          ? budget.lines.find((l) => l.category === query.category)
          : needle !== ''
            ? budget.lines.find((l) => matchesNeedle(needle, numericNeedle, [l.category, l.responsible]))
            : undefined;
      if (query.category !== '' && matchedLine === undefined) continue;

      const plannedText = formatDisplayIn(budget.currency, planned);
      if (
        !matchesNeedle(needle, numericNeedle, [
          budget.name,
          'ميزانية',
          matchedLine?.category,
          plannedText,
          budget.period.start,
          budget.period.end,
        ])
      ) {
        continue;
      }

      const meta: string[] = [
        isOverBudget ? `تجاوزت الحد (${pct}%)` : `صرف ${pct}%`,
        `${budget.period.start} ← ${budget.period.end}`,
      ];
      if (matchedLine !== undefined) meta.unshift(`بند: ${matchedLine.category}`);

      allHits.push({
        id: 'budget-' + budget.id,
        scope: 'budgets',
        entity: 'budget',
        badgeLabel: isOverBudget ? 'ميزانية متجاوزة' : 'ميزانية',
        tone: isOverBudget ? 'danger' : pct >= 80 ? 'warn' : 'purple',
        title: budget.name,
        metaParts: meta,
        amountMinor: planned,
        amountPrefix: '',
        amountText: plannedText,
        currency: budget.currency,
        dateIso: budget.period.start,
        overdue: isOverBudget,
        flow: null,
        route: '/budgets',
      });
    }
  }

  // 5. MORE: DEBT INSTALLMENTS
  if (query.category === '') {
    for (const inst of data.installments) {
      if (query.currency !== '' && inst.currency !== query.currency) continue;
      if (query.flow !== 'all' && query.flow !== inst.side) continue;

      const isPaid = inst.paidAtIso !== null;
      const isLate = !isPaid && inst.dueDateIso < data.today;

      if (
        !matchesTimeframe(
          query.timeframe,
          query.fromDate,
          query.toDate,
          inst.dueDateIso,
          isLate,
          data.today,
          weekStart,
          month.start,
          month.end,
        )
      ) {
        continue;
      }
      if (!matchesAmountRange(inst.amountMinor, inst.currency, query.minAmountText, query.maxAmountText)) {
        continue;
      }

      const party = partyById.get(inst.partyId);
      const partyName = party?.name ?? 'طرف';
      const formatted = formatDisplayIn(inst.currency, inst.amountMinor);
      const statusText = isPaid ? 'مسدد' : isLate ? 'قسط متأخر' : 'قسط قادم';

      if (
        !matchesNeedle(needle, numericNeedle, [
          partyName,
          party?.phone,
          inst.note,
          'قسط',
          'اقساط',
          statusText,
          formatted,
          inst.dueDateIso,
        ])
      ) {
        continue;
      }

      const meta: string[] = [
        statusText,
        `قسط ${inst.index} من ${inst.totalCount}`,
        inst.side === 'RECEIVABLE' ? 'تحصيل' : 'سداد',
      ];
      if (inst.note !== null && inst.note.trim() !== '') meta.push(inst.note.trim());
      meta.push(inst.dueDateIso);

      allHits.push({
        id: 'inst-' + inst.id,
        scope: 'more',
        entity: 'installment',
        badgeLabel: statusText,
        tone: isPaid ? 'ok' : isLate ? 'danger' : 'warn',
        title: `قسط · ${partyName}`,
        metaParts: meta,
        amountMinor: inst.amountMinor,
        amountPrefix: '',
        amountText: formatted,
        currency: inst.currency,
        dateIso: inst.dueDateIso,
        overdue: isLate,
        flow: inst.side,
        route: '/debts',
        debtsFilter: inst.side === 'RECEIVABLE' ? 'customers' : 'suppliers',
        countInSummary: false,
        whatsapp:
          !isPaid && inst.side === 'RECEIVABLE'
            ? {
                partyName,
                phone: party?.phone ?? null,
                currency: inst.currency,
                amountMinor: inst.amountMinor,
                overdue: isLate,
              }
            : undefined,
      });
    }
  }

  // 6. MORE: CURRENCY EXCHANGES
  if (query.category === '' && query.flow === 'all') {
    for (const ex of data.exchanges) {
      if (ex.cancelled) continue;
      if (query.currency !== '' && ex.fromCurrency !== query.currency && ex.toCurrency !== query.currency) {
        continue;
      }
      if (
        !matchesTimeframe(
          query.timeframe,
          query.fromDate,
          query.toDate,
          ex.dateIso,
          false,
          data.today,
          weekStart,
          month.start,
          month.end,
        )
      ) {
        continue;
      }
      if (
        !matchesAmountRange(ex.fromAmountMinor, ex.fromCurrency, query.minAmountText, query.maxAmountText)
      ) {
        continue;
      }

      const fromFmt = formatDisplayIn(ex.fromCurrency, ex.fromAmountMinor);
      const toFmt = formatDisplayIn(ex.toCurrency, ex.toAmountMinor);
      if (
        !matchesNeedle(needle, numericNeedle, [
          'مصارفه',
          'تحويل عمله',
          'صرف',
          ex.fromCurrency,
          ex.toCurrency,
          fromFmt,
          toFmt,
          ex.rateNote,
          ex.note,
          ex.dateIso,
        ])
      ) {
        continue;
      }

      const meta: string[] = [
        `${fromFmt} ${ex.fromCurrency} → ${toFmt} ${ex.toCurrency}`,
        `${channelLabel(ex.fromChannel)} → ${channelLabel(ex.toChannel)}`,
      ];
      if (ex.rateNote !== null && ex.rateNote.trim() !== '') meta.push(ex.rateNote.trim());
      if (ex.note !== null && ex.note.trim() !== '') meta.push(ex.note.trim());
      meta.push(ex.dateIso);

      allHits.push({
        id: 'ex-' + ex.id,
        scope: 'more',
        entity: 'exchange',
        badgeLabel: 'مصارفة',
        tone: 'navy',
        title: `مصارفة ${ex.fromCurrency} ← ${ex.toCurrency}`,
        metaParts: meta,
        amountMinor: ex.toAmountMinor,
        amountPrefix: '',
        amountText: toFmt,
        currency: ex.toCurrency,
        dateIso: ex.dateIso,
        overdue: false,
        flow: null,
        route: '/cashbook',
      });
    }
  }

  // 7. MORE: RECURRING TEMPLATES
  for (const tpl of data.templates) {
    if (query.currency !== '' && tpl.currency !== query.currency) continue;
    if (query.category !== '' && tpl.category !== query.category) continue;
    if (query.flow !== 'all' && query.flow !== tpl.kind) continue;
    const dueNow = isRecurringDue(tpl, data.today);
    const lastPosted = tpl.lastPostedIso ?? null;
    if (query.timeframe === 'overdue' && !dueNow) continue;
    if (query.timeframe === 'today' && !dueNow) continue;
    if (
      query.timeframe === 'week' &&
      !dueNow &&
      (lastPosted === null || lastPosted < weekStart || lastPosted > data.today)
    ) {
      continue;
    }
    if (query.fromDate !== '' || query.toDate !== '') {
      if (
        !matchesTimeframe(
          query.timeframe,
          query.fromDate,
          query.toDate,
          tpl.lastPostedIso ?? null,
          dueNow,
          data.today,
          weekStart,
          month.start,
          month.end,
        )
      ) {
        continue;
      }
    }
    if (!matchesAmountRange(tpl.amountMinor, tpl.currency, query.minAmountText, query.maxAmountText)) {
      continue;
    }

    const formatted = formatDisplayIn(tpl.currency, tpl.amountMinor);
    const freqWord = tpl.frequency === 'weekly' ? 'أسبوعي' : 'شهري';
    if (!matchesNeedle(needle, numericNeedle, [tpl.label, tpl.category, 'متكرر', freqWord, formatted])) {
      continue;
    }

    const meta: string[] = [
      dueNow ? 'مستحق للتسجيل' : `متكرر ${freqWord}`,
      tpl.kind === 'INCOME' ? 'دخل' : 'مصروف',
      tpl.category,
    ];
    allHits.push({
      id: 'rec-' + tpl.id,
      scope: 'more',
      entity: 'recurring',
      badgeLabel: dueNow ? 'متكرر مستحق' : 'متكرر',
      tone: dueNow ? 'warn' : 'purple',
      title: tpl.label,
      metaParts: meta,
      amountMinor: tpl.amountMinor,
      amountPrefix: '',
      amountText: formatted,
      currency: tpl.currency,
      dateIso: tpl.lastPostedIso ?? null,
      overdue: dueNow,
      flow: tpl.kind,
      route: '/cashbook',
    });
  }

  // 8. MORE: CUSTOM REMINDERS
  if (
    query.currency === '' &&
    query.category === '' &&
    query.flow === 'all' &&
    query.minAmountText.trim() === '' &&
    query.maxAmountText.trim() === ''
  ) {
    for (const rem of data.customReminders) {
      const isDone = rem.doneAtIso !== null;
      const isLate = !isDone && rem.dueDateIso < data.today;
      if (
        !matchesTimeframe(
          query.timeframe,
          query.fromDate,
          query.toDate,
          rem.dueDateIso,
          isLate,
          data.today,
          weekStart,
          month.start,
          month.end,
        )
      ) {
        continue;
      }
      const repeatWord = rem.repeat === 'monthly' ? 'شهري' : rem.repeat === 'weekly' ? 'أسبوعي' : 'مرة واحدة';
      if (!matchesNeedle(needle, numericNeedle, [rem.title, rem.note, 'تذكير', repeatWord, rem.dueDateIso])) {
        continue;
      }

      const meta: string[] = [isDone ? 'مكتمل' : isLate ? 'تذكير متأخر' : 'تذكير نشط', repeatWord];
      if (rem.note !== null && rem.note.trim() !== '') meta.push(rem.note.trim());
      meta.push(rem.dueDateIso);

      allHits.push({
        id: 'rem-' + rem.id,
        scope: 'more',
        entity: 'reminder',
        badgeLabel: isLate ? 'تذكير متأخر' : 'تذكير',
        tone: isDone ? 'ok' : isLate ? 'danger' : 'purple',
        title: rem.title,
        metaParts: meta,
        amountMinor: null,
        amountPrefix: '',
        amountText: null,
        currency: null,
        dateIso: rem.dueDateIso,
        overdue: isLate,
        flow: null,
        route: '/settings',
      });
    }
  }

  // Compute scope counts BEFORE slicing by active scope tab
  const countsByScope: Record<SmartSearchScope, number> = {
    all: allHits.length,
    cash: 0,
    debts: 0,
    budgets: 0,
    more: 0,
  };
  for (const hit of allHits) {
    countsByScope[hit.scope] += 1;
  }

  // Filter by selected scope
  const scoped = query.scope === 'all' ? allHits : allHits.filter((h) => h.scope === query.scope);

  // Sort results
  const sorted = scoped.slice().sort((a, b) => {
    if (query.sort === 'amountDesc') {
      return (b.amountMinor ?? -1) - (a.amountMinor ?? -1);
    }
    if (query.sort === 'amountAsc') {
      const amA = a.amountMinor ?? Number.MAX_SAFE_INTEGER;
      const amB = b.amountMinor ?? Number.MAX_SAFE_INTEGER;
      return amA - amB;
    }
    // Default: overdue first when timeframe === 'overdue', then newest dateIso desc
    if (query.timeframe === 'overdue' && a.overdue !== b.overdue) {
      return a.overdue ? -1 : 1;
    }
    const dateA = a.dateIso ?? '';
    const dateB = b.dateIso ?? '';
    if (dateA !== dateB) return dateB.localeCompare(dateA);
    return (b.amountMinor ?? 0) - (a.amountMinor ?? 0);
  });

  const summaries = computeSearchSummary(sorted);

  return {
    isActive: true,
    hits: sorted.slice(0, limit),
    totalMatches: sorted.length,
    countsByScope,
    summaries,
  };
}

/** Computes exact per-currency totals in integer Minor units across matching hits (never mixes currencies). */
export function computeSearchSummary(hits: readonly SmartHit[]): readonly CurrencySearchSummary[] {
  const byCur = new Map<
    string,
    { count: number; income: Minor; expense: Minor; receivable: Minor; payable: Minor }
  >();

  for (const hit of hits) {
    if (hit.currency === null || hit.amountMinor === null) continue;
    // Skip summary/schedule rows, payments, and closed debts so cash & open-debt totals are never double-counted
    if (
      hit.countInSummary === false ||
      hit.entity === 'party' ||
      hit.entity === 'budget' ||
      hit.entity === 'recurring' ||
      hit.entity === 'installment'
    ) {
      continue;
    }
    const slot = byCur.get(hit.currency) ?? {
      count: 0,
      income: minor(0),
      expense: minor(0),
      receivable: minor(0),
      payable: minor(0),
    };
    slot.count += 1;
    if (hit.flow === 'INCOME') slot.income = addAmounts(slot.income, hit.amountMinor);
    else if (hit.flow === 'EXPENSE') slot.expense = addAmounts(slot.expense, hit.amountMinor);
    else if (hit.flow === 'RECEIVABLE') slot.receivable = addAmounts(slot.receivable, hit.amountMinor);
    else if (hit.flow === 'PAYABLE') slot.payable = addAmounts(slot.payable, hit.amountMinor);
    byCur.set(hit.currency, slot);
  }

  return [...byCur.entries()].map(([currency, slot]) => ({
    currency,
    count: slot.count,
    incomeMinor: slot.income,
    expenseMinor: slot.expense,
    receivableMinor: slot.receivable,
    payableMinor: slot.payable,
  }));
}

/** Computes live, authentic counts for the 1-tap Smart Presets in the Discovery view. */
export function computeQuickPresetCounts(data: SmartSearchData): QuickPresetCounts {
  const month = monthPeriod(data.today);
  let todayCash = 0;
  let monthExpenses = 0;
  let activeCash = 0;

  for (const item of data.cashItems) {
    if (item.cancelled) continue;
    activeCash += 1;
    if (item.dateIso === data.today) todayCash += 1;
    if (item.kind === 'EXPENSE' && item.dateIso >= month.start && item.dateIso <= month.end) {
      monthExpenses += 1;
    }
  }

  const overdueDebts = data.openDebts.filter((d) => d.overdue).length;
  const overdueInst = data.installments.filter(
    (i) => i.paidAtIso === null && i.dueDateIso < data.today,
  ).length;
  const overdueRem = data.customReminders.filter(
    (r) => r.doneAtIso === null && r.dueDateIso < data.today,
  ).length;

  const upcomingMore =
    data.installments.filter((i) => i.paidAtIso === null).length +
    data.customReminders.filter((r) => r.doneAtIso === null).length +
    data.templates.filter((t) => isRecurringDue(t, data.today)).length;

  const exchangesCount = data.exchanges.filter((e) => !e.cancelled).length;
  const reversedIds = activeReversedIds(data.entries);
  const activeEntriesCount = data.entries.filter(
    (e) => e.type !== 'REVERSAL' && !reversedIds.has(e.id),
  ).length;

  return {
    todayCash,
    overdueTotal: overdueDebts + overdueInst + overdueRem,
    monthExpenses,
    upcomingMore,
    exchangesCount,
    totalRecords:
      activeCash +
      activeEntriesCount +
      data.budgets.length +
      data.installments.length +
      exchangesCount +
      data.templates.length +
      data.customReminders.length,
  };
}

/** Escapes a CSV cell and neutralizes spreadsheet formula injection on untrusted text. */
function csvCell(value: string): string {
  const trimmed = value.replace(/\r?\n/g, ' ');
  const safe = /^[=+\-@\t\r]/.test(trimmed) ? `'${trimmed}` : trimmed;
  if (safe.includes(',') || safe.includes('"')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/** Builds a UTF-8 BOM CSV file from the current Smart Search results. */
export function buildSearchCsv(hits: readonly SmartHit[]): Uint8Array {
  const header = ['النوع', 'العنوان', 'التفاصيل', 'التاريخ', 'المبلغ', 'العملة', 'الحالة'];
  const lines = [header.map(csvCell).join(',')];
  for (const hit of hits) {
    const amountRaw = hit.amountText !== null ? `${hit.amountPrefix}${hit.amountText}` : '';
    const row = [
      hit.badgeLabel,
      hit.title,
      hit.metaParts.join(' · '),
      hit.dateIso ?? '',
      amountRaw,
      hit.currency ?? '',
      hit.overdue ? 'متأخر' : 'عادي',
    ];
    lines.push(row.map(csvCell).join(','));
  }
  const content = '\uFEFF' + lines.join('\r\n');
  return new TextEncoder().encode(content);
}

/* ---- Recent Searches Local Persistence ------------------------------------------------------- */
const RECENT_KEY = 'qy.search.recent.v1';
const MAX_RECENT = 6;

export function readRecentSearches(): readonly string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export function saveRecentSearch(term: string): readonly string[] {
  const clean = term.trim();
  if (clean.length < 2) return readRecentSearches();
  const prev = readRecentSearches().filter(
    (item) => normalizeSearchText(item) !== normalizeSearchText(clean),
  );
  const next = [clean, ...prev].slice(0, MAX_RECENT);
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function clearRecentSearches(): readonly string[] {
  try {
    window.localStorage.removeItem(RECENT_KEY);
  } catch {
    // Ignore storage errors
  }
  return [];
}
