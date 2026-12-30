import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { CashItem } from '../../domain/types';
import { csvCell, csvFileName, csvRows, CSV_BOM, CSV_HEADERS, toCsv } from './export';

const TODAY = '2026-12-23';

function item(
  over: Omit<Partial<CashItem>, 'amountMinor'> & {
    readonly kind: CashItem['kind'];
    readonly amountMinor: number;
  },
) {
  return {
    id: over.id ?? 'row-' + Math.random().toString(36).slice(2, 8),
    kind: over.kind,
    source: over.source ?? 'MANUAL',
    category: over.category ?? 'طعام',
    currency: over.currency ?? 'SAR',
    amountMinor: minor(over.amountMinor),
    dateIso: over.dateIso ?? TODAY,
    note: over.note ?? null,
    partyName: over.partyName ?? null,
    linkedEntryId: over.linkedEntryId ?? null,
    cancelled: over.cancelled ?? false,
    reference: over.reference ?? null,
    transactionType: over.transactionType ?? null,
  } satisfies CashItem;
}

describe('the CSV file', () => {
  it('starts with a byte-order mark and the Arabic headers, so a spreadsheet reads it right', () => {
    const csv = toCsv([]);
    expect(csv.startsWith(CSV_BOM)).toBe(true);
    expect(csv.slice(1).split('\r\n')[0]).toBe(CSV_HEADERS.join(','));
    expect(CSV_HEADERS[0]).toBe('التاريخ');
    // CRLF between the lines, which every spreadsheet accepts, and one after the last row.
    expect(csv).toContain('\r\n');
  });

  it('writes amounts plain: no thousands separator, and the currency in its own column', () => {
    const rows = csvRows([
      item({ kind: 'INCOME', amountMinor: 123_456, currency: 'SAR' }),
      item({ kind: 'EXPENSE', amountMinor: 1_234, currency: 'KWD' }),
    ]);
    const sar = rows.find((row) => row[5] === 'SAR');
    const kwd = rows.find((row) => row[5] === 'KWD');
    expect(sar?.[4]).toBe('1234.56');
    expect(kwd?.[4]).toBe('1.234');
    expect(sar?.[4]?.includes(',')).toBe(false);
  });

  it('says what each row is: direction, method, source, reference and whether it still stands', () => {
    const rows = csvRows([
      item({
        id: 'a',
        kind: 'EXPENSE',
        amountMinor: 100,
        note: 'غداء',
        partyName: 'سالم',
        transactionType: 'cash',
      }),
      item({ id: 'b', kind: 'INCOME', amountMinor: 100, source: 'AUTO_CUSTOMER', reference: 'P-000001' }),
      item({ id: 'c', kind: 'EXPENSE', amountMinor: 100, cancelled: true }),
      item({ id: 'd', kind: 'INCOME', amountMinor: 100, transactionType: 'transfer' }),
    ]);
    // Found by what they are, not by where they sit: the feed's order is its own rule, tested above.
    const typed = rows.find((row) => row[3] === 'سالم');
    const collected = rows.find((row) => row[7] === 'تحصيل عميل');
    const cancelled = rows.find((row) => row[10] === 'ملغاة');
    const transferred = rows.find((row) => row[6] === 'تحويل بنكي');
    expect(typed?.slice(1, 4)).toEqual(['مصروف', 'طعام', 'سالم']);
    expect(typed?.[7]).toBe('يدوي');
    expect(typed?.[10]).toBe('نشطة');
    // A typed row states its method; the ledger's row states none, because the ledger does not record one.
    expect(typed?.[6]).toBe('نقدًا');
    expect(collected?.[6]).toBe('');
    expect(transferred?.[1]).toBe('دخل');
    expect(collected?.[1]).toBe('دخل');
    expect(collected?.[7]).toBe('تحصيل عميل');
    expect(collected?.[8]).toBe('P-000001');
    expect(cancelled?.[10]).toBe('ملغاة');
  });

  it('keeps the feed order, so the file and the screen show the same first row', () => {
    const rows = csvRows([
      item({ kind: 'INCOME', amountMinor: 100, dateIso: '2026-12-01', category: 'قديم' }),
      item({ kind: 'INCOME', amountMinor: 100, dateIso: TODAY, category: 'جديد' }),
    ]);
    expect(rows[0]?.[2]).toBe('جديد');
    expect(rows[1]?.[2]).toBe('قديم');
  });

  it('quotes a cell only when it has to, and doubles a quote inside it', () => {
    expect(csvCell('طعام')).toBe('طعام');
    expect(csvCell('طعام, غداء')).toBe('"طعام, غداء"');
    expect(csvCell('قال "تم"')).toBe('"قال ""تم"""');
    expect(csvCell('سطر\nثانٍ')).toBe('"سطر\nثانٍ"');
    // A comma inside a note does not become a new column.
    const line = toCsv([item({ kind: 'EXPENSE', amountMinor: 100, note: 'غداء, مع سالم' })]).split('\r\n')[1];
    expect(line?.includes('"غداء, مع سالم"')).toBe(true);
  });

  it('names the file after the day it was made', () => {
    expect(csvFileName(TODAY)).toBe('دفتر-الصندوق-2026-12-23.csv');
  });

  it('neutralizes spreadsheet formula triggers without quoting plain Arabic text', () => {
    expect(csvCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvCell('+1+1')).toBe("'+1+1");
    expect(csvCell('-50')).toBe("'-50");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell('\t=1+1')).toBe("'\t=1+1");
    expect(csvCell('\r=1+1')).toBe('"\'\r=1+1"');
    expect(csvCell('=1,2')).toBe('"\'=1,2"');
    expect(csvCell('مبيعات')).toBe('مبيعات');
  });
});
