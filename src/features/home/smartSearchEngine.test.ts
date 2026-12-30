import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { Budget, CashItem, LedgerEntry, Party } from '../../domain/types';
import type { CustomReminder } from '../../lib/reminders';
import type { CurrencyExchange } from '../cashbook/exchange';
import type { RecurringTemplate } from '../cashbook/extras';
import type { DebtInstallment } from '../debts/installments';
import type { OpenDebt } from '../debts/selectors';
import {
  buildSearchCsv,
  computeQuickPresetCounts,
  DEFAULT_SMART_SEARCH_QUERY,
  executeSmartSearch,
  getDateRangeError,
  normalizeSearchText,
  type SmartSearchData,
} from './smartSearchEngine';

const parties: readonly Party[] = [
  {
    id: 'p1',
    name: 'أحمد العولقي',
    phone: '777123456',
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 1,
  },
  {
    id: 'p2',
    name: 'مورد السلام',
    phone: '711998877',
    isCustomer: false,
    isSupplier: true,
    archivedAt: null,
    createdAt: 2,
  },
];

const cashItems: readonly CashItem[] = [
  {
    id: 'c1',
    kind: 'EXPENSE',
    source: 'MANUAL',
    category: 'كهرباء',
    currency: 'YER',
    amountMinor: minor(5000),
    dateIso: '2026-12-23',
    note: 'فاتورة الشهر',
    partyName: null,
    linkedEntryId: null,
    cancelled: false,
    reference: null,
    transactionType: 'cash',
  },
  {
    id: 'c2',
    kind: 'INCOME',
    source: 'MANUAL',
    category: 'مبيعات',
    currency: 'YER',
    amountMinor: minor(25000),
    dateIso: '2026-12-23',
    note: 'مبيعات الصباح',
    partyName: null,
    linkedEntryId: null,
    cancelled: false,
    reference: null,
    transactionType: 'bank_transfer',
  },
  {
    id: 'c3',
    kind: 'EXPENSE',
    source: 'MANUAL',
    category: 'إيجار',
    currency: 'SAR',
    amountMinor: minor(150000), // 1,500.00 SAR
    dateIso: '2026-12-10',
    note: '=SUM(A1:A2)',
    partyName: null,
    linkedEntryId: null,
    cancelled: false,
    reference: null,
    transactionType: 'bank_transfer',
  },
  {
    id: 'c4',
    kind: 'INCOME',
    source: 'MANUAL',
    category: 'ملغي',
    currency: 'YER',
    amountMinor: minor(9999),
    dateIso: '2026-12-23',
    note: 'عملية ملغاة',
    partyName: null,
    linkedEntryId: null,
    cancelled: true,
    reference: null,
    transactionType: 'cash',
  },
];

const entries: readonly LedgerEntry[] = [
  {
    id: 'e1',
    reference: 'D-0001',
    partyId: 'p1',
    type: 'DEBT',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: minor(40000),
    entryDate: '2026-11-01',
    dueDate: '2026-12-01',
    description: 'بضاعة جملة',
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'local',
    purpose: '',
    createdAt: 10,
  },
  {
    id: 'e2',
    reference: 'D-0002',
    partyId: 'p2',
    type: 'DEBT',
    side: 'PAYABLE',
    currency: 'SAR',
    amountMinor: minor(50000), // 500.00 SAR
    entryDate: '2026-12-20',
    dueDate: '2027-01-10',
    description: 'توريد بضاعة',
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'local',
    purpose: '',
    createdAt: 11,
  },
];

const openDebts: readonly OpenDebt[] = [
  {
    entry: entries[0]!,
    allocated: minor(10000),
    remaining: minor(30000),
    ageDays: 52,
    overdue: true,
  },
  {
    entry: entries[1]!,
    allocated: minor(0),
    remaining: minor(50000),
    ageDays: 3,
    overdue: false,
  },
];

const budgets: readonly Budget[] = [
  {
    id: 'b1',
    name: 'ميزانية ديسمبر',
    currency: 'YER',
    period: { start: '2026-12-01', end: '2026-12-31' },
    lines: [{ category: 'كهرباء', budgetedMinor: minor(10000), responsible: '', partyId: null }],
  },
];

const installments: readonly DebtInstallment[] = [
  {
    id: 'inst1',
    planId: 'plan1',
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: minor(15000),
    dueDateIso: '2026-12-20',
    index: 1,
    totalCount: 2,
    note: 'قسط أول',
    paidAtIso: null,
  },
];

const exchanges: readonly CurrencyExchange[] = [
  {
    id: 'ex1',
    dateIso: '2026-12-22',
    fromCurrency: 'USD',
    fromAmountMinor: minor(10000), // $100.00
    fromChannel: 'drawer',
    toCurrency: 'YER',
    toAmountMinor: minor(53000),
    toChannel: 'bank',
    rateNote: '530',
    note: 'صرف دولار',
    cancelled: false,
  },
];

const templates: readonly RecurringTemplate[] = [
  {
    id: 'tpl1',
    label: 'إيجار المحل',
    kind: 'EXPENSE',
    category: 'إيجار',
    currency: 'YER',
    amountMinor: minor(60000),
    method: 'cash',
    dayOfMonth: 20,
    frequency: 'monthly',
    lastPostedIso: null,
  },
];

const customReminders: readonly CustomReminder[] = [
  {
    id: 'rem1',
    title: 'تجديد رخصة المحل',
    note: 'مكتب البلدية',
    dueDateIso: '2026-12-21',
    dueTime: '09:00',
    repeat: 'none',
    doneAtIso: null,
  },
];

const sampleData: SmartSearchData = {
  today: '2026-12-23',
  cashItems,
  parties,
  entries,
  openDebts,
  budgets,
  installments,
  exchanges,
  templates,
  customReminders,
};

describe('Smart Search Engine', () => {
  it('normalizes Arabic letters and Arabic-Indic/Persian digits cleanly', () => {
    expect(normalizeSearchText('أحمد')).toBe('احمد');
    expect(normalizeSearchText('فاتورة ٥٠٠٠')).toBe('فاتوره 5000');
    expect(normalizeSearchText('۱۲۳')).toBe('123');
  });

  it('matches Arabic queries forgivingly (alef/taa marbuta/Arabic-Indic numerals) and skips cancelled cash items', () => {
    const byDigits = executeSmartSearch({ ...DEFAULT_SMART_SEARCH_QUERY, query: '٥٠٠٠' }, sampleData);
    expect(byDigits.hits.some((h) => h.id === 'cash-c1')).toBe(true);

    const byArabicName = executeSmartSearch({ ...DEFAULT_SMART_SEARCH_QUERY, query: 'احمد' }, sampleData);
    expect(byArabicName.hits.some((h) => h.id === 'debt-e1')).toBe(true);
    expect(byArabicName.hits.some((h) => h.id === 'party-p1')).toBe(true);
    expect(byArabicName.hits.some((h) => h.id === 'inst-inst1')).toBe(true);

    const cancelled = executeSmartSearch({ ...DEFAULT_SMART_SEARCH_QUERY, query: 'ملغاة' }, sampleData);
    expect(cancelled.hits).toHaveLength(0);
  });

  it('filters overdue items across debts, installments, and reminders and attaches WhatsApp metadata for receivables', () => {
    const overdue = executeSmartSearch({ ...DEFAULT_SMART_SEARCH_QUERY, timeframe: 'overdue' }, sampleData);
    const ids = overdue.hits.map((h) => h.id);
    expect(ids).toContain('debt-e1');
    expect(ids).toContain('inst-inst1');
    expect(ids).toContain('rem-rem1');
    expect(ids).not.toContain('debt-e2');

    const debtHit = overdue.hits.find((h) => h.id === 'debt-e1');
    expect(debtHit?.whatsapp?.phone).toBe('777123456');
    expect(debtHit?.whatsapp?.amountMinor).toBe(30000);
    expect(debtHit?.whatsapp?.overdue).toBe(true);
  });

  it('computes exact per-currency totals without mixing currencies and respects min/max amount filters', () => {
    const allCash = executeSmartSearch({ ...DEFAULT_SMART_SEARCH_QUERY, scope: 'cash' }, sampleData);
    const yerSum = allCash.summaries.find((s) => s.currency === 'YER');
    const sarSum = allCash.summaries.find((s) => s.currency === 'SAR');
    expect(yerSum?.incomeMinor).toBe(25000);
    expect(yerSum?.expenseMinor).toBe(5000);
    expect(sarSum?.expenseMinor).toBe(150000);

    // Filter SAR amount >= 1000 (1000.00 SAR = 100000 minor)
    const highSar = executeSmartSearch(
      { ...DEFAULT_SMART_SEARCH_QUERY, currency: 'SAR', minAmountText: '1000' },
      sampleData,
    );
    expect(highSar.hits.map((h) => h.id)).toEqual(['cash-c3']);
  });

  it('computes authentic live quick-preset counts from the book', () => {
    const counts = computeQuickPresetCounts(sampleData);
    expect(counts.todayCash).toBe(2); // c1 & c2 (c4 is cancelled)
    expect(counts.overdueTotal).toBe(3); // e1 + inst1 + rem1
    expect(counts.monthExpenses).toBe(2); // c1 & c3
    expect(counts.exchangesCount).toBe(1); // ex1
  });

  it('builds UTF-8 BOM CSV and neutralizes spreadsheet formula injection', () => {
    const res = executeSmartSearch(
      { ...DEFAULT_SMART_SEARCH_QUERY, scope: 'cash', currency: 'SAR' },
      sampleData,
    );
    const bytes = buildSearchCsv(res.hits);
    expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf]);
    const csvText = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
    expect(csvText.startsWith('\uFEFF')).toBe(true);
    expect(csvText).toContain('إيجار');
    // Ensure raw "=SUM" is neutralized or inside safe column
    expect(csvText).not.toMatch(/,=SUM\(/);
  });

  it('filters records accurately by custom fromDate/toDate range and validates inverted bounds', () => {
    const midDec = executeSmartSearch(
      { ...DEFAULT_SMART_SEARCH_QUERY, fromDate: '2026-12-20', toDate: '2026-12-22' },
      sampleData,
    );
    const ids = midDec.hits.map((h) => h.id);
    expect(ids).toContain('debt-e2'); // 2026-12-20
    expect(ids).toContain('inst-inst1'); // 2026-12-20
    expect(ids).toContain('rem-rem1'); // 2026-12-21
    expect(ids).toContain('ex-ex1'); // 2026-12-22
    expect(ids).toContain('budget-b1'); // 2026-12-01..2026-12-31 overlaps
    expect(ids).not.toContain('cash-c1'); // 2026-12-23
    expect(ids).not.toContain('cash-c3'); // 2026-12-10
    expect(ids).not.toContain('debt-e1'); // 2026-11-01
    expect(ids).not.toContain('rec-tpl1'); // lastPostedIso null

    const fromOnly = executeSmartSearch(
      { ...DEFAULT_SMART_SEARCH_QUERY, scope: 'cash', fromDate: '2026-12-23' },
      sampleData,
    );
    expect(fromOnly.hits.map((h) => h.id).sort()).toEqual(['cash-c1', 'cash-c2']);

    expect(getDateRangeError('2026-12-25', '2026-12-20')).not.toBeNull();
    expect(getDateRangeError('2026-12-20', '2026-12-25')).toBeNull();
    const inverted = executeSmartSearch(
      { ...DEFAULT_SMART_SEARCH_QUERY, fromDate: '2026-12-25', toDate: '2026-12-20' },
      sampleData,
    );
    expect(inverted.hits).toHaveLength(0);
  });

  it('excludes reversed entries and reversals, avoids double-counting payments/installments/closed debts, and matches totalRecords to active hits', () => {
    const complexData: SmartSearchData = {
      ...sampleData,
      cashItems: [
        ...sampleData.cashItems,
        {
          id: 'c-debt-settle',
          kind: 'EXPENSE',
          source: 'AUTO_SUPPLIER',
          category: 'سداد مورد',
          currency: 'YER',
          amountMinor: minor(50000),
          dateIso: '2026-12-15',
          note: 'سداد دين',
          partyName: 'مورد السلام',
          linkedEntryId: 'e2',
          cancelled: false,
          reference: null,
          transactionType: 'cash',
        },
      ],
      entries: [
        ...sampleData.entries,
        // Payment on e1 (must remain searchable as 'سداد', never added to open receivable summary)
        {
          id: 'e-pay',
          reference: 'P-0001',
          partyId: 'p1',
          type: 'PAYMENT',
          side: 'RECEIVABLE',
          currency: 'YER',
          amountMinor: minor(10000),
          entryDate: '2026-12-12',
          dueDate: null,
          description: 'دفعة جزئية',
          reversesEntryId: null,
          correctionOfId: null,
          actor: 'local',
          purpose: '',
          createdAt: 12,
        },
        // Fully closed debt (must show 'مسدد', never added to open receivable summary)
        {
          id: 'e-closed',
          reference: 'D-0003',
          partyId: 'p1',
          type: 'DEBT',
          side: 'RECEIVABLE',
          currency: 'YER',
          amountMinor: minor(20000),
          entryDate: '2026-11-10',
          dueDate: null,
          description: 'دين مسدد بالكامل',
          reversesEntryId: null,
          correctionOfId: null,
          actor: 'local',
          purpose: '',
          createdAt: 13,
        },
        // Reversed debt + its reversal (neither may appear or count)
        {
          id: 'e-rev-orig',
          reference: 'D-0004',
          partyId: 'p1',
          type: 'DEBT',
          side: 'RECEIVABLE',
          currency: 'YER',
          amountMinor: minor(99000),
          entryDate: '2026-12-05',
          dueDate: null,
          description: 'دين ملغى',
          reversesEntryId: null,
          correctionOfId: null,
          actor: 'local',
          purpose: '',
          createdAt: 14,
        },
        {
          id: 'e-rev',
          reference: 'R-0004',
          partyId: 'p1',
          type: 'REVERSAL',
          side: 'RECEIVABLE',
          currency: 'YER',
          amountMinor: minor(99000),
          entryDate: '2026-12-06',
          dueDate: null,
          description: 'عكس دين ملغى',
          reversesEntryId: 'e-rev-orig',
          correctionOfId: null,
          actor: 'local',
          purpose: '',
          createdAt: 15,
        },
      ],
    };

    const allDebts = executeSmartSearch({ ...DEFAULT_SMART_SEARCH_QUERY, scope: 'debts' }, complexData);
    const debtIds = allDebts.hits.map((h) => h.id);
    expect(debtIds).toContain('debt-e1');
    expect(debtIds).toContain('debt-e-pay');
    expect(debtIds).toContain('debt-e-closed');
    expect(debtIds).not.toContain('debt-e-rev-orig');
    expect(debtIds).not.toContain('debt-e-rev');

    // Only e1 (remaining 30,000 YER) counts as open receivable — not e-pay (10,000), e-closed (20,000), or inst1 (15,000)
    const allSearch = executeSmartSearch(
      { ...DEFAULT_SMART_SEARCH_QUERY, scope: 'all', sort: 'amountDesc' },
      complexData,
    );
    const yerSum = allSearch.summaries.find((s) => s.currency === 'YER');
    expect(yerSum?.receivableMinor).toBe(30000);

    // Budget b1 (planned 10,000 YER) must NOT count the 50,000 AUTO_SUPPLIER debt-settlement cash item as spent
    const budgetHit = allSearch.hits.find((h) => h.id === 'budget-b1');
    expect(budgetHit?.overdue).toBe(false);
    expect(budgetHit?.metaParts.join(' ')).toContain('صرف 50%');

    // Scope tab counts add up to 'all'
    expect(
      allSearch.countsByScope.cash +
        allSearch.countsByScope.debts +
        allSearch.countsByScope.budgets +
        allSearch.countsByScope.more,
    ).toBe(allSearch.countsByScope.all);

    // totalRecords matches the exact number of active searchable records
    const counts = computeQuickPresetCounts(complexData);
    expect(counts.totalRecords).toBe(allSearch.countsByScope.all);

    // Preset checks match real filtered counts
    const todayCashRes = executeSmartSearch(
      { ...DEFAULT_SMART_SEARCH_QUERY, scope: 'cash', timeframe: 'today' },
      complexData,
    );
    expect(todayCashRes.totalMatches).toBe(counts.todayCash);

    const monthExpRes = executeSmartSearch(
      { ...DEFAULT_SMART_SEARCH_QUERY, scope: 'cash', timeframe: 'month', flow: 'EXPENSE' },
      complexData,
    );
    expect(monthExpRes.totalMatches).toBe(counts.monthExpenses);

    const exchangesRes = executeSmartSearch(
      { ...DEFAULT_SMART_SEARCH_QUERY, scope: 'more', query: 'مصارفة' },
      complexData,
    );
    expect(exchangesRes.totalMatches).toBe(counts.exchangesCount);

    // Amount sort strictly descending
    const amounts = allSearch.hits.map((h) => h.amountMinor ?? -1);
    for (let i = 1; i < amounts.length; i += 1) {
      expect(amounts[i - 1]!).toBeGreaterThanOrEqual(amounts[i]!);
    }

    // Category filter returns matching cash + budget + recurring hits and excludes debts
    const elec = executeSmartSearch({ ...DEFAULT_SMART_SEARCH_QUERY, category: 'كهرباء' }, complexData);
    expect(elec.hits.map((h) => h.id).sort()).toEqual(['budget-b1', 'cash-c1']);

    // Payment hit is labeled accurately
    const payHit = allDebts.hits.find((h) => h.id === 'debt-e-pay');
    expect(payHit?.badgeLabel).toBe('سداد');
    expect(payHit?.metaParts[0]).toBe('تحصيل من عميل');

    const closedHit = allDebts.hits.find((h) => h.id === 'debt-e-closed');
    expect(closedHit?.badgeLabel).toBe('دين مسدد');
  });
});
