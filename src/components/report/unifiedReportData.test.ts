import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { Budget, CashItem, LedgerEntry, Party } from '../../domain/types';
import type { OpenDebt } from '../../features/debts/selectors';
import { generateUnifiedReportPdf, tokenizeRtlPdfLine } from './unifiedPdf';
import {
  buildUnifiedCsvBlob,
  buildUnifiedReportDocument,
  buildUnifiedWhatsappSummary,
  formatArabicCount,
  formatArabicDate,
  formatArabicPeriod,
  wordsWithoutDirection,
  formatReadableArabicPeriod,
  resolveExportPeriod,
  type BuildUnifiedReportInput,
} from './unifiedReportData';

const TODAY = '2026-12-24';

const PARTIES: readonly Party[] = [
  {
    id: 'p1',
    name: 'شركة الأمل',
    phone: '+967771234567',
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 1000,
  },
  {
    id: 'p2',
    name: 'مؤسسة النور',
    phone: '+967779876543',
    isCustomer: false,
    isSupplier: true,
    archivedAt: null,
    createdAt: 2000,
  },
];

const ENTRIES: readonly LedgerEntry[] = [
  {
    id: 'e1',
    reference: 'D-000001',
    type: 'DEBT',
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: minor(345000),
    entryDate: '2026-10-25',
    dueDate: '2026-11-10',
    description: 'فاتورة بضاعة',
    createdAt: 1000,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'local',
    purpose: '',
  },
  {
    id: 'e2',
    reference: 'D-000002',
    type: 'DEBT',
    partyId: 'p2',
    side: 'PAYABLE',
    currency: 'YER',
    amountMinor: minor(120000),
    entryDate: '2026-12-05',
    dueDate: '2026-12-30',
    description: 'توريد مخزون',
    createdAt: 2000,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'local',
    purpose: '',
  },
];

const OPEN_DEBTS: readonly OpenDebt[] = [
  {
    entry: ENTRIES[0]!,
    allocated: minor(0),
    remaining: minor(345000),
    overdue: true,
    ageDays: 44,
  },
  {
    entry: ENTRIES[1]!,
    allocated: minor(0),
    remaining: minor(120000),
    overdue: false,
    ageDays: 19,
  },
];

const CASH_ITEMS: readonly CashItem[] = [
  {
    id: 'c1',
    kind: 'INCOME',
    source: 'MANUAL',
    category: 'مبيعات الصندوق',
    currency: 'YER',
    amountMinor: minor(1245000),
    dateIso: '2026-12-18',
    note: 'دفعة مبيعات نقدية',
    partyName: null,
    linkedEntryId: null,
    cancelled: false,
    reference: '#1039',
    transactionType: 'cash',
  },
  {
    id: 'c2',
    kind: 'EXPENSE',
    source: 'MANUAL',
    category: 'إيجار ومرافق',
    currency: 'YER',
    amountMinor: minor(280000),
    dateIso: '2026-12-20',
    note: 'إيجار المحل - ديسمبر',
    partyName: null,
    linkedEntryId: null,
    cancelled: false,
    reference: '#1040',
    transactionType: 'cash',
  },
  {
    id: 'c3',
    kind: 'EXPENSE',
    source: 'MANUAL',
    category: 'مصروفات تجارية',
    currency: 'YER',
    amountMinor: minor(30000),
    dateIso: '2026-12-22',
    note: 'مصروفات نثرية',
    partyName: null,
    linkedEntryId: null,
    cancelled: false,
    reference: '#1041',
    transactionType: 'transfer',
  },
  {
    id: 'c4',
    kind: 'INCOME',
    source: 'MANUAL',
    category: 'مبيعات دولار',
    currency: 'USD',
    amountMinor: minor(50000),
    dateIso: '2026-12-21',
    note: 'دفعة عميل بالدولار',
    partyName: null,
    linkedEntryId: null,
    cancelled: false,
    reference: '#1042',
    transactionType: 'transfer',
  },
];

const BUDGETS: readonly Budget[] = [
  {
    id: 'b1',
    name: 'ميزانية ديسمبر',
    currency: 'YER',
    period: { start: '2026-12-01', end: '2026-12-31' },
    lines: [
      { category: 'إيجار ومرافق', budgetedMinor: minor(300000), responsible: '', partyId: null },
      { category: 'مصروفات تجارية', budgetedMinor: minor(200000), responsible: '', partyId: null },
    ],
  },
];

function baseInput(overrides: Partial<BuildUnifiedReportInput> = {}): BuildUnifiedReportInput {
  return {
    kind: 'comprehensive',
    currencies: ['YER'],
    period: resolveExportPeriod('month', TODAY, '', ''),
    today: TODAY,
    mode: 'business',
    shopName: 'محلات النور للتجارة والاستيراد',
    ownerName: 'أ. أحمد عبد الله المطري',
    activity: 'تجارة عامة وتجزئة',
    phone: '+967 771 234 567',
    registry: 'CR-4412',
    partyId: '',
    nearPercent: 80,
    options: { showSignature: true, showStamp: true, showQr: true },
    parties: PARTIES,
    entries: ENTRIES,
    openDebts: OPEN_DEBTS,
    cashItems: CASH_ITEMS,
    transfers: [],
    budgets: BUDGETS,
    closings: [],
    ...overrides,
  };
}

describe('Unified Export System', () => {
  it('formats Arabic dates and same-month periods cleanly', () => {
    expect(formatArabicDate('2026-12-24')).toBe('24 ديسمبر 2026');
    expect(formatArabicPeriod('2026-12-01', '2026-12-24')).toBe('01 - 24 ديسمبر 2026');
  });

  it('builds a comprehensive business report from real books with accurate integer running balances', () => {
    const doc = buildUnifiedReportDocument(baseInput());

    expect(doc.reportNumber).toMatch(/^#QYD-2026-\d{4}$/);
    expect(doc.qrPayload).toContain('QAYYED|');
    expect(doc.qrPayload).toContain(doc.reportNumber);
    expect(doc.beneficiary.mode).toBe('business');
    expect(doc.beneficiary.entityName).toBe('محلات النور للتجارة والاستيراد');
    expect(doc.options.showStamp).toBe(true);

    expect(doc.sections).toHaveLength(1);
    const yer = doc.sections[0]!;
    expect(yer.currency).toBe('YER');
    // Income: 12,450 | Expense: 2,800 + 300 = 3,100 | Net: 9,350
    expect(yer.kpis[0]!.amountText).toBe('9,350');
    expect(yer.kpis[1]!.amountText).toBe('12,450');
    expect(yer.kpis[2]!.amountText).toBe('3,100');
    // The net is a positive figure: no sign, and nothing to mark, because it did not go the other way.
    expect(yer.kpis[3]!.amountText).toBe('9,350');

    // Expense breakdown by category: إيجار ومرافق (2,800 -> 90%), مصروفات تجارية (300 -> 10%)
    expect(yer.expenseBreakdown).toHaveLength(2);
    expect(yer.expenseBreakdown![0]).toMatchObject({
      category: 'إيجار ومرافق',
      count: 1,
      amountText: '2,800',
      percentText: '90%',
    });

    // Per-party debts summary is included in the comprehensive report (every debtor & creditor visible!)
    expect(yer.partySummaries).toHaveLength(2);
    expect(yer.partySummaries![0]).toMatchObject({
      partyName: 'شركة الأمل',
      netBalanceText: '3,450',
      directionLabel: 'لك',
    });
    expect(yer.partySummaries![1]).toMatchObject({
      partyName: 'مؤسسة النور',
      netBalanceText: '1,200',
      directionLabel: 'عليك',
    });

    // Budget review table: 2,800 / 3,000 = 93% (>= 80% near) -> warn
    expect(yer.budgetSection?.rows).toHaveLength(2);
    expect(yer.budgetSection?.rows[0]!.percentText).toBe('93%');
    expect(yer.budgetSection?.rows[0]!.statusTone).toBe('warn');

    // Debt aging: p1 (3,450 YER, 44 days -> d31), p2 (1,200 YER, 19 days -> d0)
    expect(yer.agingSection?.receivableTotalText).toBe('3,450');
    expect(yer.agingSection?.payableTotalText).toBe('1,200');
    expect(yer.agingSection?.segments[1]!.totalText).toBe('3,450');

    // Movements displayed newest-first with cumulative running balance:
    // 18th: +12,450 -> bal 12,450; 20th: -2,800 -> bal 9,650; 22nd: -300 -> bal 9,350
    expect(yer.movements).toHaveLength(3);
    expect(yer.movements[0]!.runningBalanceText).toBe('9,350');
    expect(yer.movements[1]!.runningBalanceText).toBe('9,650');
    expect(yer.movements[2]!.runningBalanceText).toBe('12,450');
  });

  it('hides empty debt and aging sections cleanly in comprehensive report when currency has no debts', () => {
    const doc = buildUnifiedReportDocument(
      baseInput({
        kind: 'comprehensive',
        currencies: ['USD'],
      }),
    );
    const usd = doc.sections[0]!;
    expect(usd.partySummaries).toBeNull();
    expect(usd.agingSection).toBeNull();
  });

  it('adapts automatically to personal mode and forces company stamp off', () => {
    const doc = buildUnifiedReportDocument(
      baseInput({
        mode: 'personal',
        shopName: 'محمد علي',
        options: { showSignature: true, showStamp: true, showQr: true },
      }),
    );

    expect(doc.beneficiary.mode).toBe('personal');
    expect(doc.beneficiary.heading).toBe('بيانات المستخدم');
    expect(doc.beneficiary.accountTypeLabel).toBe('شخصي');
    expect(doc.beneficiary.activity).toBe('');
    expect(doc.options.showStamp).toBe(false);
    expect(doc.sections[0]!.agingSection?.receivableUnitLabel).toBe('أشخاص');
  });

  it('keeps multiple currencies strictly separated in both report sections and CSV output', async () => {
    const doc = buildUnifiedReportDocument(baseInput({ currencies: ['YER', 'USD'] }));
    expect(doc.sections).toHaveLength(2);
    expect(doc.sections[0]!.currency).toBe('YER');
    expect(doc.sections[0]!.kpis[0]!.amountText).toBe('9,350');
    expect(doc.sections[1]!.currency).toBe('USD');
    expect(doc.sections[1]!.kpis[0]!.amountText).toBe('500');

    const csvBlob = buildUnifiedCsvBlob(doc);
    expect(csvBlob.type).toContain('text/csv');
    const bom = new Uint8Array(await csvBlob.slice(0, 3).arrayBuffer());
    expect(Array.from(bom)).toEqual([0xef, 0xbb, 0xbf]);
    const text = await csvBlob.text();
    expect(text).toContain('ريال يمني (YER)');
    expect(text).toContain('دولار أمريكي (USD)');

    const wa = buildUnifiedWhatsappSummary(doc);
    expect(wa).toContain(doc.reportNumber);
    expect(wa).toContain('9,350');
    expect(wa).toContain('500');
  });

  it('generates a valid offline PDF binary blob with %PDF- header', async () => {
    const doc = buildUnifiedReportDocument(baseInput({ currencies: ['YER', 'USD'] }));
    const pdfBlob = await generateUnifiedReportPdf(doc);
    expect(pdfBlob.type).toBe('application/pdf');
    expect(pdfBlob.size).toBeGreaterThan(1000);
    const headBytes = new Uint8Array(await pdfBlob.slice(0, 5).arrayBuffer());
    const header = String.fromCharCode(...headBytes);
    expect(header).toBe('%PDF-');
  });

  it('tokenizes mixed RTL Arabic lines with proper shaping and UAX #9 bracket mirroring', () => {
    const agingTokens = tokenizeRtlPdfLine('0–30 يوم (طبيعي): 0');
    expect(agingTokens.map((t) => ({ kind: t.kind, text: t.text }))).toEqual([
      { kind: 'latin', text: '0–30' },
      { kind: 'space', text: ' ' },
      { kind: 'arabic', text: expect.any(String) },
      { kind: 'space', text: ' ' },
      { kind: 'latin', text: ')' },
      { kind: 'arabic', text: expect.any(String) },
      { kind: 'latin', text: '(' },
      { kind: 'latin', text: ':' },
      { kind: 'space', text: ' ' },
      { kind: 'latin', text: '0' },
    ]);

    const currencyTokens = tokenizeRtlPdfLine('العملة الرئيسية: ريال يمني (YER)');
    expect(currencyTokens.some((t) => t.kind === 'latin' && t.text === '(YER)')).toBe(true);

    const refTokens = tokenizeRtlPdfLine('رقم التقرير: #QYD-2026-7143');
    expect(refTokens.some((t) => t.kind === 'latin' && t.text === '#QYD-2026-7143')).toBe(true);
  });

  it('keeps general debt statement strictly separated from cashbook expenses and tracks balance per party', async () => {
    const personalParties: readonly Party[] = [
      {
        id: 'ahmed',
        name: 'أحمد',
        phone: null,
        isCustomer: true,
        isSupplier: false,
        archivedAt: null,
        createdAt: 1000,
      },
      {
        id: 'ali',
        name: 'علي',
        phone: null,
        isCustomer: false,
        isSupplier: true,
        archivedAt: null,
        createdAt: 2000,
      },
    ];
    const debtEntries: readonly LedgerEntry[] = [
      {
        id: 'd1',
        reference: 'D-000001',
        type: 'DEBT',
        partyId: 'ahmed',
        side: 'RECEIVABLE',
        currency: 'EGP',
        amountMinor: minor(2000000),
        entryDate: '2026-12-24',
        dueDate: null,
        description: 'عند أحمد 20,000 جنيه',
        createdAt: 1000,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'local',
        purpose: '',
      },
      {
        id: 'd2',
        reference: 'D-000002',
        type: 'DEBT',
        partyId: 'ali',
        side: 'PAYABLE',
        currency: 'EGP',
        amountMinor: minor(3000000),
        entryDate: '2026-12-24',
        dueDate: null,
        description: 'علي 30,000 جنيه',
        createdAt: 2000,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'local',
        purpose: '',
      },
    ];
    const open: readonly OpenDebt[] = [
      { entry: debtEntries[0]!, allocated: minor(0), remaining: minor(2000000), overdue: false, ageDays: 0 },
      { entry: debtEntries[1]!, allocated: minor(0), remaining: minor(3000000), overdue: false, ageDays: 0 },
    ];
    const cashExpenses: readonly CashItem[] = [
      {
        id: 'exp1',
        kind: 'EXPENSE',
        source: 'MANUAL',
        category: 'أكل وشرب',
        currency: 'EGP',
        amountMinor: minor(2200000),
        dateIso: '2026-12-24',
        note: 'مصاريف',
        partyName: null,
        linkedEntryId: null,
        cancelled: false,
        reference: '#1001',
        transactionType: 'cash',
      },
    ];

    const doc = buildUnifiedReportDocument(
      baseInput({
        kind: 'statement',
        mode: 'personal',
        currencies: ['EGP'],
        partyId: '',
        parties: personalParties,
        entries: debtEntries,
        openDebts: open,
        cashItems: cashExpenses,
        budgets: [],
      }),
    );

    const egp = doc.sections[0]!;
    // KPIs must be 100% debt-only — NEVER cashbook expenses (22,000)!
    expect(egp.kpisHeading).toBe('ملخص الديون والذمم');
    expect(egp.kpis.map((k) => k.label)).toEqual([
      'إجمالي ديون لك',
      'إجمالي ديون عليك',
      'صافي الديون',
      'ديون متأخرة',
    ]);
    expect(egp.kpis[0]!.amountText).toBe('20,000');
    expect(egp.kpis[1]!.amountText).toBe('30,000');
    expect(egp.kpis[2]!.amountText).toBe('10,000');
    expect(egp.kpis[2]!.badge?.label).toBe('عليك');

    // Per-party summary table lists each person's standalone balance
    expect(egp.partySummaries).toHaveLength(2);
    expect(egp.partySummaries![0]).toMatchObject({
      partyName: 'علي',
      netBalanceText: '30,000',
      directionLabel: 'عليك',
    });
    expect(egp.partySummaries![1]).toMatchObject({
      partyName: 'أحمد',
      netBalanceText: '20,000',
      directionLabel: 'لك',
    });

    // Movements track each person's own balance independently (never mixing أحمد + علي into 10,000 عجز!)
    expect(egp.balanceColumnHeader).toBe('رصيد الشخص');
    expect(egp.movements[0]!.runningBalanceText).toBe('20,000 لك');
    expect(egp.movements[1]!.runningBalanceText).toBe('30,000 عليك');

    // CSV must omit cashbook expense figures and cash liquidity rows
    const csv = await buildUnifiedCsvBlob(doc).text();
    expect(csv).not.toContain('إجمالي المصروف');
    expect(csv).not.toContain('22,000');
    expect(csv).not.toContain('السيولة نقداً');
    expect(csv).toContain('ملخص الأرصدة حسب الشخص');

    // PDF renders cleanly with the new per-party table
    const pdf = await generateUnifiedReportPdf(doc);
    expect(pdf.size).toBeGreaterThan(1000);
  });

  it('computes accurate single-party payable statement without cashbook data or deficit labels', () => {
    const doc = buildUnifiedReportDocument(
      baseInput({
        kind: 'statement',
        currencies: ['YER'],
        partyId: 'p2',
      }),
    );

    const yer = doc.sections[0]!;
    expect(doc.title).toBe('كشف حساب — مؤسسة النور');
    expect(yer.kpisHeading).toBe('ملخص حساب مؤسسة النور');
    expect(yer.partySummaries).toBeNull();
    expect(yer.agingSection).toBeNull();
    expect(yer.kpis.map((k) => k.label)).toEqual(['رصيد سابق', 'إجمالي الديون', 'المدفوعات', 'الصافي']);
    expect(yer.kpis[1]!.amountText).toBe('1,200');
    expect(yer.kpis[3]!.amountText).toBe('1,200');
    expect(yer.kpis[3]!.badge?.label).toBe('عليك');
    expect(yer.movements).toHaveLength(1);
    expect(yer.movements[0]!.runningBalanceText).toBe('1,200 عليك');
  });

  it('populates Arabic Tafqeet, watermark status, installments schedule, and hides cancelled rows when requested', async () => {
    const cancelledEntry: LedgerEntry = {
      id: 'e3',
      reference: 'D-000003',
      type: 'DEBT',
      partyId: 'p1',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountMinor: minor(50000),
      entryDate: '2026-12-10',
      dueDate: null,
      description: 'قيد مكرر',
      createdAt: 3000,
      reversesEntryId: null,
      correctionOfId: null,
      actor: 'local',
      purpose: '',
    };
    const reversalEntry: LedgerEntry = {
      id: 'e4',
      reference: 'R-000004',
      type: 'REVERSAL',
      partyId: 'p1',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountMinor: minor(50000),
      entryDate: '2026-12-11',
      dueDate: null,
      description: 'إلغاء مكرر',
      createdAt: 3500,
      reversesEntryId: 'e3',
      correctionOfId: null,
      actor: 'local',
      purpose: '',
    };

    const doc = buildUnifiedReportDocument(
      baseInput({
        kind: 'statement',
        currencies: ['YER'],
        partyId: 'p1',
        entries: [...ENTRIES, cancelledEntry, reversalEntry],
        installments: [
          {
            id: 'inst-1',
            planId: 'plan-1',
            partyId: 'p1',
            side: 'RECEIVABLE',
            currency: 'YER',
            amountMinor: minor(150000),
            dueDateIso: '2026-12-15',
            index: 1,
            totalCount: 2,
            note: 'القسط الأول',
            paidAtIso: null,
          },
          {
            id: 'inst-2',
            planId: 'plan-1',
            partyId: 'p1',
            side: 'RECEIVABLE',
            currency: 'YER',
            amountMinor: minor(195000),
            dueDateIso: '2027-01-15',
            index: 2,
            totalCount: 2,
            note: 'القسط الثاني',
            paidAtIso: null,
          },
        ],
        options: {
          showSignature: true,
          showStamp: true,
          showQr: true,
          printFriendly: true,
          showWatermark: true,
          showTafqeet: true,
          includeCancelled: false,
          showBalanceConfirmation: true,
          footerNote: 'التحويل عبر بنك الكريمي حساب 123456',
        },
      }),
    );

    const yer = doc.sections[0]!;
    expect(yer.headlineTafqeet).toContain('ريال');
    expect(yer.headlineTafqeet).toContain('لا غير');
    expect(yer.watermarkText).toBe('مستحق السداد');
    // Cancelled & reversal entries are hidden when includeCancelled is false
    expect(yer.movements.some((m) => m.cancelled)).toBe(false);
    // Scheduled installments appear sorted by due date with overdue detection
    expect(yer.installments).toHaveLength(2);
    expect(yer.installments![0]).toMatchObject({
      label: 'قسط 1 من 2',
      note: 'القسط الأول',
      dueDateIso: '2026-12-15',
      statusLabel: 'متأخر',
      tone: 'danger',
    });
    expect(yer.installments![1]).toMatchObject({
      label: 'قسط 2 من 2',
      note: 'القسط الثاني',
      dueDateIso: '2027-01-15',
      statusLabel: 'قادم',
      tone: 'warn',
    });

    // Enhanced print-friendly PDF with watermark, Tafqeet, installments, and confirmation box compiles cleanly
    const pdf = await generateUnifiedReportPdf(doc);
    expect(pdf.size).toBeGreaterThan(1000);
  });

  it('keeps aging segments and totals accurate while omitting partyRows when hidePartyNames is true', () => {
    const visibleDoc = buildUnifiedReportDocument(
      baseInput({
        kind: 'aging',
        currencies: ['YER'],
        options: { showSignature: false, showStamp: false, showQr: true, hidePartyNames: false },
      }),
    );
    const hiddenDoc = buildUnifiedReportDocument(
      baseInput({
        kind: 'aging',
        currencies: ['YER'],
        options: { showSignature: false, showStamp: false, showQr: true, hidePartyNames: true },
      }),
    );

    const visibleAging = visibleDoc.sections[0]!.agingSection!;
    const hiddenAging = hiddenDoc.sections[0]!.agingSection!;

    expect(visibleAging.hidePartyNames).toBeFalsy();
    expect(visibleAging.partyRows.length).toBeGreaterThan(0);

    expect(hiddenAging.hidePartyNames).toBe(true);
    expect(hiddenAging.partyRows).toEqual([]);
    expect(hiddenAging.receivableTotalText).toBe(visibleAging.receivableTotalText);
    expect(hiddenAging.payableTotalText).toBe(visibleAging.payableTotalText);
    expect(hiddenAging.segments).toEqual(visibleAging.segments);
  });

  it('formats Arabic singular, dual, and plural counts and readable same-month periods', () => {
    expect(formatArabicCount(0, 'أشخاص')).toBe('0 أشخاص');
    expect(formatArabicCount(1, 'أشخاص')).toBe('شخص واحد');
    expect(formatArabicCount(2, 'أشخاص')).toBe('شخصان');
    expect(formatArabicCount(3, 'أشخاص')).toBe('3 أشخاص');
    expect(formatArabicCount(11, 'أشخاص')).toBe('11 شخصاً');
    expect(formatArabicCount(1, 'عملاء')).toBe('عميل واحد');
    expect(formatArabicCount(2, 'موردين')).toBe('موردان');
    expect(formatArabicCount(1, 'ذمم')).toBe('ذمة واحدة');

    expect(formatReadableArabicPeriod('01 - 28 ديسمبر 2026')).toBe('من 1 إلى 28 ديسمبر 2026');
    expect(formatReadableArabicPeriod('28 ديسمبر 2026')).toBe('28 ديسمبر 2026');
  });

  it('omits offline status jargon, deduplicates party names in descriptions, totals party summaries, and scopes cash note', () => {
    const personalParties: readonly Party[] = [
      {
        id: 'ahmad',
        name: 'أحمد',
        phone: null,
        isCustomer: true,
        isSupplier: false,
        archivedAt: null,
        createdAt: 1000,
      },
      {
        id: 'omar',
        name: 'عمر',
        phone: null,
        isCustomer: false,
        isSupplier: true,
        archivedAt: null,
        createdAt: 2000,
      },
    ];
    const personalEntries: readonly LedgerEntry[] = [
      {
        id: 'd1',
        reference: 'D-000001',
        partyId: 'ahmad',
        side: 'RECEIVABLE',
        type: 'DEBT',
        amountMinor: minor(2000000),
        currency: 'EGP',
        entryDate: '2026-12-20',
        dueDate: null,
        description: 'عند أحمد 20,000 جنيه',
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'local',
        purpose: '',
        createdAt: 1000,
      },
      {
        id: 'd2',
        reference: 'D-000002',
        partyId: 'omar',
        side: 'PAYABLE',
        type: 'DEBT',
        amountMinor: minor(3000000),
        currency: 'EGP',
        entryDate: '2026-12-21',
        dueDate: null,
        description: 'سلفة',
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'local',
        purpose: '',
        createdAt: 2000,
      },
    ];

    const personalOpenDebts: readonly OpenDebt[] = [
      {
        entry: personalEntries[0]!,
        allocated: minor(0),
        remaining: minor(2000000),
        overdue: false,
        ageDays: 4,
      },
      {
        entry: personalEntries[1]!,
        allocated: minor(0),
        remaining: minor(3000000),
        overdue: false,
        ageDays: 3,
      },
    ];

    const stmt = buildUnifiedReportDocument(
      baseInput({
        kind: 'statement',
        mode: 'personal',
        currencies: ['EGP'],
        partyId: '',
        parties: personalParties,
        entries: personalEntries,
        openDebts: personalOpenDebts,
        cashItems: [],
      }),
    );

    expect(stmt.beneficiary.statusLabel).toBe('');
    const sec = stmt.sections[0]!;
    // KPI count badges use natural Arabic singular instead of "1 أشخاص"
    expect(sec.kpis[0]!.badge?.label).toBe('شخص واحد');
    expect(sec.kpis[1]!.badge?.label).toBe('شخص واحد');
    // Description containing party name is not suffixed with a duplicate party name
    expect(sec.movements[0]!.description).toBe('عند أحمد 20,000 جنيه');
    expect(sec.movements[1]!.description).toBe('سلفة — عمر');
    // Party summary totals row is computed in exact Minor units
    expect(sec.partySummariesTotal).toEqual({
      totalDebtsText: '50,000',
      totalPaidText: '0',
      netBalanceText: '10,000',
      directionLabel: 'عليك',
      tone: 'danger',
    });

    // Debt-only WhatsApp summary omits the cash-balance disclaimer
    const stmtWa = buildUnifiedWhatsappSummary(stmt);
    expect(stmtWa).not.toContain('الديون لا تدخل في هذا الرصيد.');

    // Cash/comprehensive WhatsApp summary keeps the cash-balance disclaimer
    const compWa = buildUnifiedWhatsappSummary(buildUnifiedReportDocument(baseInput()));
    expect(compWa).toContain('الديون لا تدخل في هذا الرصيد.');
  });
});

describe('the amount in words', () => {
  it('drops the direction marker the sentence was handed, and only that', () => {
    expect(wordsWithoutDirection('مائة ألف ريال يمني فقط لا غير (لك)')).toBe('مائة ألف ريال يمني فقط لا غير');
    expect(wordsWithoutDirection('خمسة عشر ألف ريال يمني فقط لا غير (عليك)')).toBe(
      'خمسة عشر ألف ريال يمني فقط لا غير',
    );
    // Words with no marker are left exactly as they are.
    expect(wordsWithoutDirection('ثمانون ألف ريال يمني')).toBe('ثمانون ألف ريال يمني');
  });
});
