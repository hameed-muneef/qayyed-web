import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { Budget, CashItem, LedgerEntry, Party } from '../../domain/types';
import type { OpenDebt } from '../../features/debts/selectors';
import { generateUnifiedReportPdf, tokenizeRtlPdfLine } from './unifiedPdf';
import {
  buildUnifiedCsvBlob,
  buildUnifiedReportDocument,
  buildUnifiedWhatsappSummary,
  formatArabicDate,
  formatArabicPeriod,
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
});
