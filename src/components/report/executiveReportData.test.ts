import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { Budget, CashItem } from '../../domain/types';
import { generateExecutiveReportPdf } from './executivePdf';
import {
  buildExecutiveReportDocument,
  buildExecutiveWhatsappSummary,
  LOW_HISTORY_MESSAGE,
  type BuildExecutiveReportInput,
} from './executiveReportData';

const TODAY = '2026-12-24';

function makeCashItem(
  overrides: Partial<CashItem> &
    Pick<CashItem, 'id' | 'kind' | 'category' | 'currency' | 'amountMinor' | 'dateIso'>,
): CashItem {
  return {
    source: 'MANUAL',
    note: '',
    partyName: null,
    linkedEntryId: null,
    cancelled: false,
    reference: '#1000',
    transactionType: 'cash',
    ...overrides,
  };
}

const THREE_MONTH_ITEMS: readonly CashItem[] = [
  // October 2026 (YER): Income 10,000 | Expense 6,000 | Net +4,000
  makeCashItem({
    id: 'o1',
    kind: 'INCOME',
    category: 'مبيعات',
    currency: 'YER',
    amountMinor: minor(1000000),
    dateIso: '2026-10-10',
  }),
  makeCashItem({
    id: 'o2',
    kind: 'EXPENSE',
    category: 'إيجار',
    currency: 'YER',
    amountMinor: minor(300000),
    dateIso: '2026-10-12',
  }),
  makeCashItem({
    id: 'o3',
    kind: 'EXPENSE',
    category: 'مشتريات',
    currency: 'YER',
    amountMinor: minor(300000),
    dateIso: '2026-10-18',
  }),

  // November 2026 (YER): Income 12,000 | Expense 7,000 | Net +5,000
  makeCashItem({
    id: 'n1',
    kind: 'INCOME',
    category: 'مبيعات',
    currency: 'YER',
    amountMinor: minor(1200000),
    dateIso: '2026-11-05',
  }),
  makeCashItem({
    id: 'n2',
    kind: 'EXPENSE',
    category: 'إيجار',
    currency: 'YER',
    amountMinor: minor(300000),
    dateIso: '2026-11-08',
  }),
  makeCashItem({
    id: 'n3',
    kind: 'EXPENSE',
    category: 'مشتريات',
    currency: 'YER',
    amountMinor: minor(200000),
    dateIso: '2026-11-15',
  }),
  makeCashItem({
    id: 'n4',
    kind: 'EXPENSE',
    category: 'وقود ونقل',
    currency: 'YER',
    amountMinor: minor(200000),
    dateIso: '2026-11-22',
  }),

  // December 2026 (YER): Income 15,000 | Expense 9,500 | Net +5,500
  makeCashItem({
    id: 'd1',
    kind: 'INCOME',
    category: 'مبيعات',
    currency: 'YER',
    amountMinor: minor(900000),
    dateIso: '2026-12-03',
  }),
  makeCashItem({
    id: 'd2',
    kind: 'INCOME',
    category: 'تحصيل عملاء',
    currency: 'YER',
    amountMinor: minor(600000),
    dateIso: '2026-12-16',
  }),
  makeCashItem({
    id: 'd3',
    kind: 'EXPENSE',
    category: 'إيجار',
    currency: 'YER',
    amountMinor: minor(300000),
    dateIso: '2026-12-05',
  }),
  makeCashItem({
    id: 'd4',
    kind: 'EXPENSE',
    category: 'مشتريات',
    currency: 'YER',
    amountMinor: minor(350000),
    dateIso: '2026-12-12',
  }),
  makeCashItem({
    id: 'd5',
    kind: 'EXPENSE',
    category: 'رواتب',
    currency: 'YER',
    amountMinor: minor(150000),
    dateIso: '2026-12-15',
  }),
  makeCashItem({
    id: 'd6',
    kind: 'EXPENSE',
    category: 'وقود ونقل',
    currency: 'YER',
    amountMinor: minor(100000),
    dateIso: '2026-12-19',
  }),
  makeCashItem({
    id: 'd7',
    kind: 'EXPENSE',
    category: 'كهرباء ومياه',
    currency: 'YER',
    amountMinor: minor(50000),
    dateIso: '2026-12-21',
  }),
  // Cancelled item must be ignored completely
  makeCashItem({
    id: 'd-cancel',
    kind: 'EXPENSE',
    category: 'مشتريات',
    currency: 'YER',
    amountMinor: minor(999900),
    dateIso: '2026-12-22',
    cancelled: true,
  }),

  // USD separate currency: Income 500 | Expense 120
  makeCashItem({
    id: 'u1',
    kind: 'INCOME',
    category: 'توريد خارجي',
    currency: 'USD',
    amountMinor: minor(50000),
    dateIso: '2026-12-10',
  }),
  makeCashItem({
    id: 'u2',
    kind: 'EXPENSE',
    category: 'شحن دولي',
    currency: 'USD',
    amountMinor: minor(12000),
    dateIso: '2026-12-14',
  }),
];

const DECEMBER_BUDGETS: readonly Budget[] = [
  {
    id: 'b-dec',
    name: 'ميزانية ديسمبر',
    currency: 'YER',
    period: { start: '2026-12-01', end: '2026-12-31' },
    lines: [
      { category: 'مشتريات', budgetedMinor: minor(300000), responsible: '', partyId: null }, // spent 350,000 -> over budget!
      { category: 'إيجار', budgetedMinor: minor(320000), responsible: '', partyId: null }, // spent 300,000 -> 93% near limit
    ],
  },
];

function baseInput(overrides: Partial<BuildExecutiveReportInput> = {}): BuildExecutiveReportInput {
  return {
    currencies: ['YER'],
    comparisonPeriod: 'mom',
    scope: 'general',
    today: TODAY,
    mode: 'business',
    shopName: 'محلات النور للتجارة',
    ownerName: 'أحمد المطري',
    nearPercent: 80,
    showQr: true,
    cashItems: THREE_MONTH_ITEMS,
    budgets: DECEMBER_BUDGETS,
    ...overrides,
  };
}

describe('Executive Smart Analytics PDF Engine', () => {
  it('computes accurate Minor KPIs, comparison deltas, 3-month trends, Top 5 expenses, daily series, and rule-based insights', () => {
    const doc = buildExecutiveReportDocument(baseInput());

    expect(doc.reportNumber).toMatch(/^#QYD-EX-2026-\d{4}$/);
    expect(doc.sections).toHaveLength(1);

    const yer = doc.sections[0]!;
    expect(yer.currency).toBe('YER');
    expect(yer.hasHistoricalComparison).toBe(true);
    expect(yer.trendMonths).toHaveLength(3);

    // KPI values for December 2026 (cancelled item excluded):
    // Balance = (10000-6000) + (12000-7000) + (15000-9500) = 4000 + 5000 + 5500 = 14,500
    // Income = 9,000: the 6,000 «تحصيل عملاء» row is a debt collected, not a sale, so it is cash and not income -
    //   the cashbook and the budgets have always read it that way, and this report now agrees with them.
    // Expense = 9,500 vs Nov 7,000 -> +36% (danger since expense rose >10%)
    // Netflow = -500 vs Nov +5,000
    const [bal, inc, exp, net] = yer.kpis;
    expect(bal!.amountText).toBe('14,500');
    expect(inc!.amountText).toBe('9,000');
    expect(inc!.badge.text).toBe('-25%');
    expect(inc!.badge.tone).toBe('danger');
    expect(exp!.amountText).toBe('9,500');
    expect(exp!.badge.text).toBe('+36%');
    expect(exp!.badge.tone).toBe('danger');
    expect(net!.amountText).toBe('500 عجز');
    expect(net!.badge.text).toBe('-110%');
    expect(net!.badge.tone).toBe('danger');

    // Top 5 expenses sorted descending
    expect(yer.topExpenses).toHaveLength(5);
    expect(yer.topExpenses[0]!.category).toBe('مشتريات');
    expect(yer.topExpenses[0]!.amountText).toBe('3,500');
    expect(yer.topExpenses[0]!.overBudget).toBe(true);
    expect(yer.topExpenses[1]!.category).toBe('إيجار');

    // Daily liquidity series covers days 1..24 of December
    expect(yer.dailySeries).toHaveLength(24);
    expect(yer.dailySeries[yer.dailySeries.length - 1]!.balanceMinor).toBe(minor(1450000));

    // Rule-based auto insights (3 to 5 concise alerts)
    expect(yer.insights.length).toBeGreaterThanOrEqual(3);
    expect(yer.insights.length).toBeLessThanOrEqual(5);
    // Should catch budget overrun for "مشتريات" and category MoM surge (2000 -> 3500 = +75%)
    expect(yer.insights.some((i) => i.text.includes('مشتريات') && i.tone === 'danger')).toBe(true);
  });

  it('adapts cleanly when fewer than 2 months of recorded activity exist', () => {
    const singleMonthItems: readonly CashItem[] = [
      makeCashItem({
        id: 's1',
        kind: 'INCOME',
        category: 'راتب',
        currency: 'YER',
        amountMinor: minor(500000),
        dateIso: '2026-12-01',
      }),
      makeCashItem({
        id: 's2',
        kind: 'EXPENSE',
        category: 'طعام',
        currency: 'YER',
        amountMinor: minor(150000),
        dateIso: '2026-12-10',
      }),
    ];

    const doc = buildExecutiveReportDocument(
      baseInput({
        mode: 'personal',
        comparisonPeriod: 'mom',
        cashItems: singleMonthItems,
        budgets: [],
      }),
    );

    const yer = doc.sections[0]!;
    expect(yer.hasHistoricalComparison).toBe(false);
    expect(yer.emptyTrendMessage).toBe(LOW_HISTORY_MESSAGE);
    expect(yer.insights.length).toBeGreaterThanOrEqual(1);
  });

  it('supports 6-month trend comparisons and separates multiple currencies into independent sections', async () => {
    const doc = buildExecutiveReportDocument(
      baseInput({
        currencies: ['YER', 'USD'],
        comparisonPeriod: 'last6',
        scope: 'budget',
      }),
    );

    expect(doc.title).toContain('للميزانية');
    expect(doc.sections).toHaveLength(2);
    expect(doc.sections[0]!.currency).toBe('YER');
    expect(doc.sections[0]!.trendMonths).toHaveLength(6);
    expect(doc.sections[1]!.currency).toBe('USD');
    expect(doc.sections[1]!.hasHistoricalComparison).toBe(false);
    expect(doc.sections[1]!.kpis[0]!.amountText).toBe('380');

    const wa = buildExecutiveWhatsappSummary(doc);
    expect(wa).toContain(doc.reportNumber);
    expect(wa).toContain('14,500');
    expect(wa).toContain('380');

    const pdfBlob = await generateExecutiveReportPdf(doc);
    expect(pdfBlob.type).toBe('application/pdf');
    expect(pdfBlob.size).toBeGreaterThan(2000);
    const headBytes = new Uint8Array(await pdfBlob.slice(0, 5).arrayBuffer());
    expect(String.fromCharCode(...headBytes)).toBe('%PDF-');
  });
});
