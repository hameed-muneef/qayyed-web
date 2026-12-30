import { describe, expect, it } from 'vitest';
import { buildCsvImportCandidates } from './csvImport';

describe('csvImport validation', () => {
  const baseMapping = {
    dateCol: 0,
    kindCol: 1,
    amountCol: 2,
    categoryCol: 3,
    currencyCol: 4,
    methodCol: 5,
    noteCol: 6,
  };

  it('accepts valid positive amounts with grouping commas and rejects interior signs', () => {
    const rows = buildCsvImportCandidates({
      rows: [
        ['2026-12-10', 'دخل', '1,250.50', 'مبيعات', 'EGP', 'نقدًا', ''],
        ['2026-12-10', 'مصروف', '10-20', 'بضاعة', 'EGP', 'نقدًا', ''],
        ['2026-12-10', 'دخل', '-500', 'مبيعات', 'EGP', 'نقدًا', ''],
      ],
      mapping: baseMapping,
      defaultCurrency: 'EGP',
      defaultDateIso: '2026-12-20',
    });
    expect(rows[0]?.valid).toBe(true);
    expect(rows[0]?.amountMinor).toBe(125050);
    expect(rows[1]?.valid).toBe(false);
    expect(rows[1]?.reason).toBe('مبلغ غير صالح');
    expect(rows[2]?.valid).toBe(false);
    expect(rows[2]?.reason).toBe('مبلغ سالب مع نوع دخل');
  });

  it('accepts a negative amount when classified as expense', () => {
    const rows = buildCsvImportCandidates({
      rows: [['2026-12-10', 'مصروف', '-300', 'إيجار', 'EGP', 'تحويل', '']],
      mapping: baseMapping,
      defaultCurrency: 'EGP',
      defaultDateIso: '2026-12-20',
    });
    expect(rows[0]?.valid).toBe(true);
    expect(rows[0]?.kind).toBe('EXPENSE');
    expect(rows[0]?.amountMinor).toBe(30000);
  });
});
