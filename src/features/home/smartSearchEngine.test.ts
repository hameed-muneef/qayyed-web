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
    const byDigits = executeSmartSearch(
      { ...DEFAULT_SMART_SEARCH_QUERY, query: '٥٠٠٠' },
      sampleData,
    );
    expect(byDigits.hits.some((h) => h.id === 'cash-c1')).toBe(true);

    const byArabicName = executeSmartSearch(
      { ...DEFAULT_SMART_SEARCH_QUERY, query: 'احمد' },
      sampleData,
    );
    expect(byArabicName.hits.some((h) => h.id === 'debt-e1')).toBe(true);
    expect(byArabicName.hits.some((h) => h.id === 'party-p1')).toBe(true);
    expect(byArabicName.hits.some((h) => h.id === 'inst-inst1')).toBe(true);

    const cancelled = executeSmartSearch(
      { ...DEFAULT_SMART_SEARCH_QUERY, query: 'ملغاة' },
      sampleData,
    );
    expect(cancelled.hits).toHaveLength(0);
  });

  it('filters overdue items across debts, installments, and reminders and attaches WhatsApp metadata for receivables', () => {
    const overdue = executeSmartSearch(
      { ...DEFAULT_SMART_SEARCH_QUERY, timeframe: 'overdue' },
      sampleData,
    );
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
    const allCash = executeSmartSearch(
      { ...DEFAULT_SMART_SEARCH_QUERY, scope: 'cash' },
      sampleData,
    );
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
});
