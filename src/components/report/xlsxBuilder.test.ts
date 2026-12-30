import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { CashItem } from '../../domain/types';
import type { StatementFile } from '../../features/debts/statementFiles';
import { buildUnifiedReportDocument, resolveExportPeriod } from './unifiedReportData';
import {
  buildStatementXlsxBytes,
  buildUnifiedXlsxBlob,
  buildXlsxBytes,
  parseDisplayNumber,
} from './xlsxBuilder';

function decodeZipText(bytes: Uint8Array): string {
  // Stored (uncompressed) OpenXML entries contain raw UTF-8 XML directly inside the ZIP stream.
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

describe('Zero-dependency RTL Excel (.xlsx) Builder', () => {
  it('parses formatted display numbers accurately and ignores text', () => {
    expect(parseDisplayNumber('12,450')).toBe(12450);
    expect(parseDisplayNumber('+1,250.50')).toBe(1250.5);
    expect(parseDisplayNumber('-300.25')).toBe(-300.25);
    expect(parseDisplayNumber('—')).toBeNull();
    expect(parseDisplayNumber('9,350 لك')).toBeNull();
  });

  it('produces a valid OpenXML ZIP archive with rightToLeft worksheets and SUM formulas', () => {
    const bytes = buildXlsxBytes([
      {
        name: 'كشف حساب YER',
        colWidths: [16, 28, 16],
        rows: [
          [{ value: 'كشف حساب', style: 1 }],
          [
            { value: 'التاريخ', style: 3 },
            { value: 'البيان', style: 3 },
            { value: 'المبلغ', style: 3 },
          ],
          [
            { value: '2026-12-20', style: 4 },
            { value: 'دفعة أولى', style: 4 },
            { value: 5000, style: 6 },
          ],
          [
            { value: 'الإجمالي', style: 7 },
            { value: '', style: 7 },
            { value: 0, formula: 'SUM(C3:C3)', style: 7 },
          ],
        ],
      },
    ]);

    // Standard ZIP local file header signature PK\x03\x04
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);

    const xmlDump = decodeZipText(bytes);
    expect(xmlDump).toContain('[Content_Types].xml');
    expect(xmlDump).toContain('xl/workbook.xml');
    expect(xmlDump).toContain('xl/styles.xml');
    expect(xmlDump).toContain('rightToLeft="1"');
    expect(xmlDump).toContain('<f>SUM(C3:C3)</f>');
    expect(xmlDump).toContain('دفعة أولى');
    // Must not use #,##0.## (causes trailing/flipped decimal dots on whole numbers in Excel)
    expect(xmlDump).not.toContain('#,##0.##');
    // Unified Deep Navy header (no purple header fill)
    expect(xmlDump).not.toContain('FF4C1D95');
    expect(xmlDump).toContain('FF1E3A5F');
    // Integer-only sheet keeps built-in #,##0 (numFmtId=3) on numeric cells and text style 15 on total label
    expect(xmlDump).toContain('<c r="C3" s="6"><v>5000</v></c>');
    expect(xmlDump).toContain('<c r="A4" t="inlineStr" s="15">');
  });

  it('upgrades numeric styles to #,##0.00 (numFmtId=4) when a sheet contains decimal values', () => {
    const bytes = buildXlsxBytes([
      {
        name: 'USD',
        colWidths: [16, 16],
        rows: [
          [{ value: 'Amount', style: 3 }],
          [{ value: 1250.5, style: 6 }],
          [{ value: 0, formula: 'SUM(A2:A2)', style: 7 }],
        ],
      },
    ]);
    const xmlDump = decodeZipText(bytes);
    expect(xmlDump).toContain('<c r="A2" s="11"><v>1250.5</v></c>');
    expect(xmlDump).toContain('<c r="A3" s="12"><f>SUM(A2:A2)</f><v>0</v></c>');
  });

  it('builds a multi-currency unified workbook with one tab per currency', async () => {
    const items: readonly CashItem[] = [
      {
        id: 'c1',
        kind: 'INCOME',
        source: 'MANUAL',
        category: 'مبيعات',
        currency: 'YER',
        amountMinor: minor(500000),
        dateIso: '2026-12-20',
        note: 'مبيعات نقدية',
        partyName: null,
        linkedEntryId: null,
        cancelled: false,
        reference: '#1001',
        transactionType: 'cash',
      },
      {
        id: 'c2',
        kind: 'INCOME',
        source: 'MANUAL',
        category: 'مبيعات دولار',
        currency: 'USD',
        amountMinor: minor(20000),
        dateIso: '2026-12-21',
        note: 'تحويل بنكي',
        partyName: null,
        linkedEntryId: null,
        cancelled: false,
        reference: '#1002',
        transactionType: 'transfer',
      },
    ];

    const doc = buildUnifiedReportDocument({
      kind: 'cashbook',
      currencies: ['YER', 'USD'],
      period: resolveExportPeriod('month', '2026-12-24', '', ''),
      today: '2026-12-24',
      mode: 'business',
      shopName: 'متجر الأمل',
      ownerName: 'أحمد',
      activity: 'تجارة',
      phone: '',
      registry: '',
      partyId: '',
      nearPercent: 80,
      options: { showSignature: true, showStamp: true, showQr: true, showTafqeet: true },
      parties: [],
      entries: [],
      openDebts: [],
      cashItems: items,
      transfers: [],
      budgets: [],
      closings: [],
    });

    const blob = buildUnifiedXlsxBlob(doc);
    expect(blob.type).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const xmlDump = decodeZipText(bytes);
    expect(xmlDump).toContain('xl/worksheets/sheet1.xml');
    expect(xmlDump).toContain('xl/worksheets/sheet2.xml');
    expect(xmlDump).toContain('rightToLeft="1"');
    expect(xmlDump).toContain('SUM(');
  });

  it('builds a customer statement .xlsx file including Tafqeet and SUM totals', () => {
    const file: StatementFile = {
      heading: 'كشف حساب',
      shopName: 'محلات النور',
      registry: null,
      reference: 'ST-2026-001',
      referenceLabel: 'رقم الكشف',
      qrCaption: '',
      partyName: 'محمد صالح',
      customerLabel: 'العميل',
      partyPhone: '777000111',
      phoneLabel: 'الهاتف',
      periodLabel: 'الفترة',
      period: 'كل الفترات',
      issuedLabel: 'تاريخ الإصدار',
      issued: '2026-12-24',
      columns: ['التاريخ', 'البيان', 'دين', 'سداد', 'الرصيد', 'الحالة'],
      rows: [
        ['', 'رصيد مرحّل', '—', '—', '0', ''],
        ['2026-12-10', 'فاتورة رقم 1', '10,000', '—', '10,000', 'مفتوح'],
        ['2026-12-15', 'دفعة نقدية', '—', '4,000', '6,000', 'مسدد'],
      ],
      summary: {
        debt: '10,000',
        paid: '4,000',
        balance: '6,000',
        state: 'عليك',
        settled: false,
        stateTone: 'due',
      },
      opening: '0',
      reconciliation: [],
      cancelledDebt: 0,
      cancelledPayment: 0,
      cancelledDebtLabel: 'ديون ملغاة',
      cancelledPaymentLabel: 'سدادات ملغاة',
      summaryLabels: ['إجمالي الديون', 'المدفوعات', 'الصافي'],
      totals: [
        {
          currency: 'YER',
          label: 'الرصيد الختامي',
          debt: '10,000',
          paid: '4,000',
          balance: '6,000',
          state: 'مستحق لك',
          stateTone: 'due' as const,
        },
      ],
      pageLabel: 'صفحة',
      pageOf: 'من',
      activeWord: 'مفتوح',
      cancelledWord: 'ملغي',
      reversalWord: 'عكس قيد',
      audit: [],
      auditTitle: 'القيود الملغاة',
      reconciliationTitle: 'المطابقة',
      previousPeriod: null,
      signature: 'التوقيع',
      balanceInWords: 'ستة آلاف ريال يمني لا غير',
    };

    const bytes = buildStatementXlsxBytes(file);
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    const xmlDump = decodeZipText(bytes);
    expect(xmlDump).toContain('ستة آلاف ريال يمني لا غير');
    expect(xmlDump).toContain('rightToLeft="1"');
    expect(xmlDump).toContain('SUM(');
  });
});
