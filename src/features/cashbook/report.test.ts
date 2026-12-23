import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import { REPORT_COLUMNS, reportLines, sourceLabel, toReportCsv, toReportTxt } from './report';
import type { CashRow } from './store';

const row = (
  over: Partial<CashRow & { source?: 'MANUAL' | 'AUTO_CUSTOMER' | 'AUTO_SUPPLIER' }> = {},
): CashRow =>
  ({
    id: 'c1',
    kind: 'INCOME',
    category: 'مبيعات نقدية',
    currency: 'YER',
    amountMinor: minor(12000),
    dateIso: '2026-12-20',
    note: null,
    party: null,
    cancelled: false,
    cancelledAt: null,
    ...over,
  }) as CashRow;

describe('sourceLabel', () => {
  it('names the source in the commercial book', () => {
    expect(sourceLabel('MANUAL', false)).toBe('يدوي');
    expect(sourceLabel('AUTO_CUSTOMER', false)).toBe('تلقائي · عميل');
    expect(sourceLabel('AUTO_SUPPLIER', false)).toBe('تلقائي · مورد');
  });

  it('says only «تلقائي» in the personal book, which has no customers', () => {
    expect(sourceLabel('AUTO_CUSTOMER', true)).toBe('تلقائي');
    expect(sourceLabel('AUTO_SUPPLIER', true)).toBe('تلقائي');
  });
});

describe('toReportCsv', () => {
  it('heads the columns in the report order', () => {
    expect(REPORT_COLUMNS).toEqual([
      'العملة',
      'التاريخ',
      'النوع',
      'التصنيف',
      'المصدر',
      'الاسم أو ملاحظة',
      'مدخول',
      'مصروف',
      'الصافي',
      'حالة الصافي',
    ]);
    expect(toReportCsv([]).split('\r\n')[0]).toBe(REPORT_COLUMNS.map((c) => '"' + c + '"').join(','));
  });

  it('writes the source of an automatic row, and leaves the other side of the amount empty', () => {
    const lines = reportLines([row({ source: 'AUTO_CUSTOMER', amountMinor: minor(1_200_000) })], false);
    const line = toReportCsv(lines).split('\r\n')[1] ?? '';
    expect(line).toContain('"تلقائي · عميل"');
    expect(line).toContain('"12,000"');
    // The expense side of an income row is empty, not zero.
    expect(line.endsWith('"12,000","","12,000","دخل"')).toBe(true);
  });

  it('marks a cancelled row as cancelled', () => {
    const lines = reportLines([row({ cancelled: true })], false);
    expect(lines[0]?.kindWord).toBe('ملغاة');
  });
});

describe('toReportTxt', () => {
  it('has no source column', () => {
    const head = toReportTxt([]).split('\r\n')[0]?.split('\t') ?? [];
    expect(head).not.toContain('المصدر');
    expect(head).toHaveLength(REPORT_COLUMNS.length - 1);
  });
});
