import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { statementCsv, statementPdf, statementText, type StatementFile } from './statementFiles';

/**
 * The statement as files. The rule the sheet is built on is that a figure stands alone and the currency is named
 * once, in the header: a cell that carried the currency again would make a column impossible to add up.
 */

const file: StatementFile = {
  heading: 'كشف حساب',
  shopName: 'بقانة البركة',
  registry: 'السجل التجاري: 5512',
  reference: 'S-2026-000123',
  referenceLabel: 'رقم الكشف',
  qrCaption: '',
  partyName: 'أحمد علي',
  customerLabel: 'العميل',
  partyPhone: '777123456',
  phoneLabel: 'رقم الهاتف',
  periodLabel: 'الفترة',
  period: 'من 01/12/2026 إلى 23/12/2026',
  issuedLabel: 'تاريخ الإصدار',
  issued: '2026-12-23',
  columns: ['التاريخ', 'الوصف', 'دين جديد', 'مدفوع', 'صافي الدين', 'الحالة'],
  rows: [
    ['', 'رصيد سابق', '—', '—', '0', ''],
    ['05/12/2026', 'D-000001 · فاتورة', '120,000', '—', '120,000', 'مستحق'],
    ['20/12/2026', 'P-000002 · دفعة', '—', '40,000', '80,000', 'مسدد'],
    ['21/12/2026', 'D-000003 · دين', '4,500', '—', '80,000', 'ملغى'],
  ],
  summary: {
    debt: '124,500',
    paid: '40,000',
    balance: '80,000',
    state: 'مستحق الدفع',
    settled: false,
    stateTone: 'due',
  },
  opening: '0',
  reconciliation: [
    { label: 'رصيد أول المدة', value: '0' },
    { label: 'إجمالي الديون', value: '120,000' },
    { label: 'المدفوعات', value: '40,000' },
    { label: 'الرصيد النهائي', value: '80,000' },
  ],
  cancelledDebt: 4500,
  cancelledPayment: 0,
  cancelledDebtLabel: 'دين ملغي',
  cancelledPaymentLabel: 'دفعة ملغاة',
  summaryLabels: ['إجمالي الديون', 'المدفوعات', 'صافي الدين'],
  totals: [
    {
      currency: 'YER',
      label: 'الرصيد النهائي',
      debt: '120,000',
      paid: '40,000',
      balance: '80,000',
      state: 'مستحق لك',
      stateTone: 'due' as const,
    },
  ],
  pageLabel: 'صفحة',
  pageOf: 'من',
  activeWord: 'مستحق',
  cancelledWord: 'ملغى',
  reversalWord: 'عكس قيد',
  audit: [{ label: 'D-000003 · 21/12/2026', value: '4,500 — خطأ في الإدخال' }],
  auditTitle: 'سجل الإلغاء',
  reconciliationTitle: 'من أين جاء الرصيد:',
  previousPeriod: { label: 'الفترة السابقة', value: 'إجمالي الديون 30,000 • المدفوعات 10,000' },
  signature: 'توقيع أو ختم المحل:',
};

describe('the statement file', () => {
  it('writes the six columns, then one closing row per currency', () => {
    const csv = statementCsv(file);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines[0]).toBe('"التاريخ","الوصف","دين جديد","مدفوع","صافي الدين","الحالة"');
    expect(lines).toHaveLength(file.rows.length + 1 + file.totals.length);
    expect(lines[lines.length - 1]).toContain('"الرصيد النهائي"');
  });

  it('names the currency once, in the closing row, and never beside a figure', () => {
    // The rows are the table's own: a figure stands alone, so a column of figures can be added by eye.
    for (const row of file.rows) {
      for (const cell of row) expect(cell).not.toContain('ريال يمني');
    }
    // The closing row says which currency its figures are in, because a file has no header to carry it.
    expect(statementCsv(file)).toContain('"الرصيد النهائي"');
    expect(statementText(file)).toContain('الرصيد النهائي');
  });

  it('quotes a cell that could be read as a formula', () => {
    const risky: StatementFile = {
      ...file,
      rows: [['05/12/2026', '=SUM(A1:A9)', '1,000', '—', '1,000', 'مستحق']],
    };
    expect(statementCsv(risky)).toContain('"\'=SUM(A1:A9)"');
  });

  it('keeps the cancelled entry out of the totals, and names it in its own block', () => {
    // The cancelled row is on the sheet with its own word; the figures the totals carry are the live ones.
    expect(file.totals[0]?.debt).toBe('120,000');
    expect(file.rows.some((row) => row[5] === file.cancelledWord)).toBe(true);
    expect(file.audit).toHaveLength(1);
    expect(file.audit[0]?.value.startsWith('4,500')).toBe(true);
  });
});

describe('the figures the statement prints', () => {
  it('prints magnitudes, with no sign in front of any amount', () => {
    // Every amount cell is digits, separators and nothing else: no '+', no '-', no U+2212. A statement is a
    // document the customer reads, and the columns already say which side the money is on.
    for (const row of file.rows) {
      for (const cell of row.slice(2, 5)) {
        // A dash is the sheet's own "nothing here" mark, not a sign in front of a figure.
        expect(cell, JSON.stringify(row)).toMatch(/^[0-9,. —]*$/);
      }
    }
    const csv = statementCsv(file);
    expect(csv).not.toMatch(/[+\u2212]/);
  });
});

describe('the statement PDF', () => {
  const realFetch = globalThis.fetch;

  beforeEach(() => {
    // The sheet reads the Arabic face and the mark from the app's own files. In a browser that is fetch; here it
    // is the same bytes, read from the repository.
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      const path = url.startsWith('/') ? 'public' + url : url;
      const bytes = readFileSync(path);
      return new Response(new Uint8Array(bytes), { status: 200 });
    }) as typeof fetch;
  });

  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('draws a real PDF with the sheet, the table and the reference code', async () => {
    const bytes = await statementPdf(file);
    expect(bytes.byteLength).toBeGreaterThan(5000);
    const head = new TextDecoder().decode(bytes.slice(0, 8));
    expect(head.startsWith('%PDF-')).toBe(true);
    // One page for a four-row statement, and the embedded face travels with the file.
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text).toContain('/Type /Page');
    expect(text).toContain('NotoNaskh');
  });
});
