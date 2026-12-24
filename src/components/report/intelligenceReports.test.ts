import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { CashItem, LedgerEntry, Party } from '../../domain/types';
import type { DailyClosing } from '../../features/cashbook/closing';
import type { InternalTransfer } from '../../features/cashbook/extras';
import type { OpenDebt } from '../../features/debts/selectors';
import type { CreditLimitMap } from '../../features/debts/whatsapp';
import {
  buildClosureIntelligenceDocument,
  buildClosureIntelligenceWhatsappSummary,
} from './closureIntelligenceData';
import { generateClosureIntelligencePdf, generateDebtsIntelligencePdf } from './debtsClosurePdf';
import {
  buildDebtsIntelligenceDocument,
  buildDebtsIntelligenceWhatsappSummary,
} from './debtsIntelligenceData';
import { LOW_HISTORY_MESSAGE } from './executiveReportData';

const TODAY = '2026-12-24';

const PARTIES: readonly Party[] = [
  {
    id: 'p1',
    name: 'شركة الأمل للتجارة',
    phone: '+967771111111',
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 1000,
  },
  {
    id: 'p2',
    name: 'محلات الوفاء',
    phone: '+967772222222',
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 2000,
  },
  {
    id: 'p3',
    name: 'مؤسسة التوريد الكبرى',
    phone: '+967773333333',
    isCustomer: false,
    isSupplier: true,
    archivedAt: null,
    createdAt: 3000,
  },
];

const ENTRIES: readonly LedgerEntry[] = [
  // Oct 2026: Debt 10,000, Payment 4,000
  {
    id: 'e1',
    reference: 'D-001',
    type: 'DEBT',
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: minor(1000000),
    entryDate: '2026-09-10',
    dueDate: '2026-10-10',
    description: 'فاتورة قديمة',
    createdAt: 1000,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'local',
    purpose: '',
  },
  {
    id: 'e2',
    reference: 'P-001',
    type: 'PAYMENT',
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: minor(400000),
    entryDate: '2026-10-15',
    dueDate: null,
    description: 'دفعة أولى',
    createdAt: 2000,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'local',
    purpose: '',
  },
  // Nov 2026: Debt 8,000, Payment 4,000 (50% collection)
  {
    id: 'e3',
    reference: 'D-002',
    type: 'DEBT',
    partyId: 'p2',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: minor(800000),
    entryDate: '2026-11-05',
    dueDate: '2026-11-20',
    description: 'بضاعة نوفمبر',
    createdAt: 3000,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'local',
    purpose: '',
  },
  {
    id: 'e4',
    reference: 'P-002',
    type: 'PAYMENT',
    partyId: 'p2',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: minor(400000),
    entryDate: '2026-11-25',
    dueDate: null,
    description: 'دفعة نوفمبر',
    createdAt: 4000,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'local',
    purpose: '',
  },
  // Dec 2026: Debt 5,000, Payment 4,000 (80% collection -> +30% MoM)
  {
    id: 'e5',
    reference: 'D-003',
    type: 'DEBT',
    partyId: 'p2',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: minor(500000),
    entryDate: '2026-12-03',
    dueDate: '2026-12-20',
    description: 'بضاعة ديسمبر',
    createdAt: 5000,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'local',
    purpose: '',
  },
  {
    id: 'e6',
    reference: 'P-003',
    type: 'PAYMENT',
    partyId: 'p2',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: minor(400000),
    entryDate: '2026-12-18',
    dueDate: null,
    description: 'تحصيل ديسمبر',
    createdAt: 6000,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'local',
    purpose: '',
  },
  // Reversed debt (must be ignored completely)
  {
    id: 'e-rev-target',
    reference: 'D-999',
    type: 'DEBT',
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: minor(9000000),
    entryDate: '2026-12-10',
    dueDate: null,
    description: 'قيد خاطئ',
    createdAt: 6100,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'local',
    purpose: '',
  },
  {
    id: 'e-rev',
    reference: 'R-999',
    type: 'REVERSAL',
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: minor(9000000),
    entryDate: '2026-12-10',
    dueDate: null,
    description: 'إلغاء',
    createdAt: 6200,
    reversesEntryId: 'e-rev-target',
    correctionOfId: null,
    actor: 'local',
    purpose: '',
  },
  // Supplier payable: 2,500
  {
    id: 'e7',
    reference: 'D-004',
    type: 'DEBT',
    partyId: 'p3',
    side: 'PAYABLE',
    currency: 'YER',
    amountMinor: minor(250000),
    entryDate: '2026-12-12',
    dueDate: '2026-12-30',
    description: 'توريد مخزون',
    createdAt: 7000,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'local',
    purpose: '',
  },
];

const OPEN_DEBTS: readonly OpenDebt[] = [
  { entry: ENTRIES[0]!, allocated: minor(400000), remaining: minor(600000), overdue: true, ageDays: 105 }, // +90 band
  { entry: ENTRIES[2]!, allocated: minor(400000), remaining: minor(400000), overdue: true, ageDays: 49 }, // 31-60 band
  { entry: ENTRIES[4]!, allocated: minor(400000), remaining: minor(100000), overdue: false, ageDays: 21 }, // 0-30 band
  { entry: ENTRIES[8]!, allocated: minor(0), remaining: minor(250000), overdue: false, ageDays: 12 }, // payable
];

const LIMITS: CreditLimitMap = {
  p1: { currency: 'YER', limitMinor: minor(500000) }, // remaining 600,000 -> 120% exceeded!
  p2: { currency: 'YER', limitMinor: minor(600000) }, // remaining 500,000 -> 83% near!
};

describe('Debts & Aging Intelligence PDF Engine', () => {
  it('computes accurate Minor KPIs, excludes reversed entries, ranks credit-limit overruns, and generates valid PDF', async () => {
    const doc = buildDebtsIntelligenceDocument({
      currencies: ['YER'],
      comparisonPeriod: 'last3',
      today: TODAY,
      mode: 'business',
      shopName: 'محلات النور للتجارة',
      ownerName: 'أحمد المطري',
      showQr: true,
      parties: PARTIES,
      entries: ENTRIES,
      openDebts: OPEN_DEBTS,
      creditLimits: LIMITS,
    });

    expect(doc.reportNumber).toMatch(/^#QYD-DB-2026-\d{4}$/);
    const yer = doc.sections[0]!;
    expect(yer.hasHistoricalComparison).toBe(true);
    expect(yer.monthlyFlow).toHaveLength(3);

    // Receivables = 6,000 + 4,000 + 1,000 = 11,000 | Payables = 2,500 | Net = +8,500
    expect(yer.kpis[0]!.valueText).toBe('11,000');
    expect(yer.kpis[1]!.valueText).toBe('2,500');
    expect(yer.kpis[2]!.valueText).toBe('+8,500');

    // Aging bands: d0 = 1,000 | d30 = 4,000 | d60 = 0 | d90 = 6,000
    expect(yer.agingBands[0]!.amountText).toBe('1,000');
    expect(yer.agingBands[1]!.amountText).toBe('4,000');
    expect(yer.agingBands[3]!.amountText).toBe('6,000');

    // Follow-up list: p1 (120% exceeded) ranked first, p2 (83% near) second
    expect(yer.followUpList[0]!.partyId).toBe('p1');
    expect(yer.followUpList[0]!.limitPercentText).toBe('120%');
    expect(yer.followUpList[0]!.statusLabel).toBe('تجاوز السقف');
    expect(yer.followUpList[1]!.partyId).toBe('p2');
    expect(yer.followUpList[1]!.limitPercentText).toBe('83%');

    // Insights include collection rate rise, credit limit exceeded, and +90 critical share
    expect(yer.insights.some((i) => i.id === 'limit-exceeded' && i.tone === 'danger')).toBe(true);
    expect(yer.insights.some((i) => i.id === 'aging-90' && i.tone === 'danger')).toBe(true);

    const wa = buildDebtsIntelligenceWhatsappSummary(doc);
    expect(wa).toContain('11,000');

    const pdfBlob = await generateDebtsIntelligencePdf(doc);
    expect(pdfBlob.type).toBe('application/pdf');
    expect(pdfBlob.size).toBeGreaterThan(2000);
    const head = String.fromCharCode(...new Uint8Array(await pdfBlob.slice(0, 5).arrayBuffer()));
    expect(head).toBe('%PDF-');
  });

  it('shows low-history message when fewer than 2 months of debt records exist', () => {
    const doc = buildDebtsIntelligenceDocument({
      currencies: ['YER'],
      comparisonPeriod: 'last3',
      today: TODAY,
      mode: 'personal',
      shopName: 'سالم',
      ownerName: '',
      showQr: true,
      parties: PARTIES,
      entries: [ENTRIES[4]!],
      openDebts: [OPEN_DEBTS[2]!],
      creditLimits: {},
    });
    expect(doc.sections[0]!.hasHistoricalComparison).toBe(false);
    expect(doc.sections[0]!.emptyTrendMessage).toBe(LOW_HISTORY_MESSAGE);
  });
});

describe('Cashbox Closure Intelligence PDF Engine (Business Only)', () => {
  const cashItems: readonly CashItem[] = [
    {
      id: 'c1',
      kind: 'INCOME',
      source: 'MANUAL',
      category: 'مبيعات',
      currency: 'YER',
      amountMinor: minor(800000),
      dateIso: '2026-12-22',
      note: '',
      partyName: null,
      linkedEntryId: null,
      cancelled: false,
      reference: '#1',
      transactionType: 'cash',
    },
    {
      id: 'c2',
      kind: 'EXPENSE',
      source: 'MANUAL',
      category: 'مشتريات',
      currency: 'YER',
      amountMinor: minor(200000),
      dateIso: '2026-12-22',
      note: '',
      partyName: null,
      linkedEntryId: null,
      cancelled: false,
      reference: '#2',
      transactionType: 'cash',
    },
    {
      id: 'c3',
      kind: 'INCOME',
      source: 'MANUAL',
      category: 'مبيعات',
      currency: 'YER',
      amountMinor: minor(1000000),
      dateIso: '2026-12-23',
      note: '',
      partyName: null,
      linkedEntryId: null,
      cancelled: false,
      reference: '#3',
      transactionType: 'cash',
    },
    {
      id: 'c4',
      kind: 'INCOME',
      source: 'MANUAL',
      category: 'مبيعات تحويل',
      currency: 'YER',
      amountMinor: minor(400000),
      dateIso: '2026-12-24',
      note: '',
      partyName: null,
      linkedEntryId: null,
      cancelled: false,
      reference: '#4',
      transactionType: 'transfer',
    },
    {
      id: 'c5',
      kind: 'INCOME',
      source: 'MANUAL',
      category: 'مبيعات محفظة',
      currency: 'YER',
      amountMinor: minor(200000),
      dateIso: '2026-12-24',
      note: '',
      partyName: null,
      linkedEntryId: null,
      cancelled: false,
      reference: '#5',
      transactionType: 'wallet',
    },
    {
      id: 'c6',
      kind: 'INCOME',
      source: 'MANUAL',
      category: 'مبيعات كاش',
      currency: 'YER',
      amountMinor: minor(900000),
      dateIso: '2026-12-24',
      note: '',
      partyName: null,
      linkedEntryId: null,
      cancelled: false,
      reference: '#6',
      transactionType: 'cash',
    },
    {
      id: 'c7',
      kind: 'EXPENSE',
      source: 'MANUAL',
      category: 'نقل',
      currency: 'YER',
      amountMinor: minor(150000),
      dateIso: '2026-12-24',
      note: '',
      partyName: null,
      linkedEntryId: null,
      cancelled: false,
      reference: '#7',
      transactionType: 'cash',
    },
  ];

  // Internal transfer cash -> bank (500,000 minor = 5,000 YER): MUST NOT inflate sales/expenses, MUST shift cash -> bank liquidity!
  const transfers: readonly InternalTransfer[] = [
    {
      id: 't1',
      dateIso: '2026-12-24',
      currency: 'YER',
      amountMinor: minor(500000),
      from: 'drawer',
      to: 'bank',
      note: 'توريد بنكي',
      cancelled: false,
    },
  ];

  const closings: readonly DailyClosing[] = [
    {
      dateIso: '2026-12-22',
      currency: 'YER',
      revisions: [
        {
          revision: 1,
          closedAt: 1000,
          openingMinor: minor(0),
          incomeMinor: minor(800000),
          expenseMinor: minor(200000),
          customerCollectionsMinor: minor(0),
          supplierPaymentsMinor: minor(0),
          expectedMinor: minor(600000),
          countedMinor: minor(600000),
          differenceMinor: minor(0),
          status: 'BALANCED',
          note: 'مطابق تماماً',
          correctionReason: null,
          methodsKnown: true,
          fingerprint: 'a1',
        },
      ],
    },
    {
      dateIso: '2026-12-23',
      currency: 'YER',
      revisions: [
        {
          revision: 1,
          closedAt: 2000,
          openingMinor: minor(600000),
          incomeMinor: minor(1000000),
          expenseMinor: minor(100000),
          customerCollectionsMinor: minor(0),
          supplierPaymentsMinor: minor(0),
          expectedMinor: minor(1500000),
          countedMinor: minor(1450000),
          differenceMinor: minor(-50000),
          status: 'SHORTAGE',
          note: 'عجز فكة',
          correctionReason: null,
          methodsKnown: true,
          fingerprint: 'a2',
        },
      ],
    },
    {
      dateIso: '2026-12-24',
      currency: 'YER',
      revisions: [
        {
          revision: 1,
          closedAt: 3000,
          openingMinor: minor(1600000),
          incomeMinor: minor(900000),
          expenseMinor: minor(150000),
          customerCollectionsMinor: minor(0),
          supplierPaymentsMinor: minor(0),
          expectedMinor: minor(2350000),
          countedMinor: minor(2300000),
          differenceMinor: minor(-50000),
          status: 'SHORTAGE',
          note: 'فرق درج المساء',
          correctionReason: null,
          methodsKnown: true,
          fingerprint: 'a3',
        },
      ],
    },
  ];

  it('isolates internal transfers from sales/expenses, compares vs prior closing average, flags recurring monthly shortage, and renders valid PDF', async () => {
    const doc = buildClosureIntelligenceDocument({
      currencies: ['YER'],
      cadence: 'daily',
      targetClosingDateIso: '2026-12-24',
      today: TODAY,
      shopName: 'محلات النور للتجارة',
      ownerName: 'أ. أحمد المطري',
      showSignature: true,
      showStamp: true,
      showQr: true,
      cashItems,
      transfers,
      closings,
    });

    const sec = doc.sections[0]!;
    expect(sec.isDraft).toBe(false);
    expect(sec.status).toBe('SHORTAGE');
    // Daily sales = 9,000 (transfer 5,000 NOT included!) | Expenses = 1,500
    expect(sec.kpis[0]!.amountText).toBe('9,000');
    expect(sec.kpis[1]!.amountText).toBe('1,500');
    expect(sec.kpis[2]!.amountText).toBe('23,500');
    expect(sec.kpis[3]!.amountText).toBe('23,000');

    // Comparison against avg of 2 prior closings: avg sales = (8,000 + 10,000)/2 = 9,000 -> 0%
    expect(sec.comparison.hasComparison).toBe(true);
    expect(sec.comparison.comparedCount).toBe(2);
    expect(sec.comparison.avgSalesText).toBe('9,000');

    // Liquidity channels reflect the 5,000 internal transfer (bank = 4,000 + 5,000 = 9,000; wallet = 2,000)
    expect(sec.internalTransfersExcludedCount).toBe(1);
    expect(sec.liquidityChannels[1]!.amountText).toBe('9,000');
    expect(sec.liquidityChannels[2]!.amountText).toBe('2,000');

    // Variance banner references note + last balanced closing (2026-12-22)
    expect(sec.varianceBanner.reasonNote).toContain('فرق درج المساء');
    expect(sec.varianceBanner.lastBalancedInfo).toContain('22 ديسمبر 2026');

    // Recurring monthly shortage alert triggered (2 shortages in Dec 2026)
    expect(sec.insights.some((i) => i.id === 'recurring-shortage' && i.tone === 'danger')).toBe(true);

    const wa = buildClosureIntelligenceWhatsappSummary(doc);
    expect(wa).toContain('23,000');

    const pdfBlob = await generateClosureIntelligencePdf(doc);
    expect(pdfBlob.type).toBe('application/pdf');
    expect(pdfBlob.size).toBeGreaterThan(2000);
    const head = String.fromCharCode(...new Uint8Array(await pdfBlob.slice(0, 5).arrayBuffer()));
    expect(head).toBe('%PDF-');
  });
});
