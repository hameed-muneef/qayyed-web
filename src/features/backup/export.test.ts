import { describe, expect, it } from 'vitest';
import { memoryBookStorage, readBook } from './book';
import { bookFile, csvCell, fieldLabel, tablesOf, toCsv } from './export';

const STAMP = 1_700_000_000_000;

function snapshot() {
  return readBook(
    memoryBookStorage({
      'qy.debts.entries': JSON.stringify({
        v: 1,
        data: [
          { id: 'e1', currency: 'EGP', amountMinor: 123_455, description: 'فاتورة', entryDate: '2026-12-20' },
          { id: 'e2', currency: 'KWD', amountMinor: 1_234, description: '=SUM(A1)', entryDate: '2026-12-21' },
        ],
      }),
      'qy.settings.prefs': JSON.stringify({ v: 1, data: { pin: { hash: 'secret' } } }),
      'qy.settings.business': JSON.stringify({
        v: 1,
        data: { name: 'بقالة النور', country: 'EG', createdAt: 1 },
      }),
    }),
    STAMP,
  );
}

describe('CSV export', () => {
  it('starts with a byte-order mark and uses Arabic column names', () => {
    const csv = toCsv([{ currency: 'EGP', amountMinor: 100, description: 'x' }]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('العملة');
    expect(csv).toContain('المبلغ');
    expect(csv.split('\r\n')[0]).toContain('الوصف');
  });

  it('writes amounts as plain numbers with the currency\u2019s own decimals', () => {
    const csv = toCsv([{ currency: 'EGP', amountMinor: 123_455 }]);
    expect(csv).toContain('1234.55');
    const kuwaiti = toCsv([{ currency: 'KWD', amountMinor: 1_234 }]);
    expect(kuwaiti).toContain('1.234');
    const yen = toCsv([{ currency: 'JPY', amountMinor: 500 }]);
    expect(yen).toContain('500');
  });

  it('never lets a note run as a formula, and never mangles a number', () => {
    expect(csvCell('=SUM(A1)', true)).toBe("'=SUM(A1)");
    expect(csvCell('1234.55', false)).toBe('1234.55');
    expect(csvCell('-49', false)).toBe('-49');
    expect(csvCell('a,b', true)).toBe('"a,b"');
    expect(csvCell('say "hi"', true)).toBe('"say ""hi"""');
  });

  it('exports a table per store and leaves the preferences out', () => {
    const tables = tablesOf(snapshot());
    const keys = tables.map((table) => table.key);
    expect(keys).toEqual(['qy.debts.entries', 'qy.settings.business']);
    const entries = tables[0];
    expect(entries?.title).toBe('الديون والسداد');
    expect(entries?.rows).toBe(2);
    expect(entries?.slug).toBe('debts-entries');
  });

  it('falls back to the field name for a field it does not know', () => {
    expect(fieldLabel('mysteryField')).toBe('mysteryField');
  });
});

describe('the whole book as a file', () => {
  it('names the file, counts it, and says it is not encrypted', () => {
    const file = bookFile(snapshot(), { name: 'بقالة النور', mode: 'business', currency: 'EGP' }, STAMP);
    expect(file.fileName).toMatch(/^qayyed-book-\d{8}-\d{4}\.json$/);
    expect(file.storeCount).toBe(3);
    const body = JSON.parse(file.json) as { format: string; stores: unknown[] };
    expect(body.format).toBe('qybook-plain/1');
    expect(body.stores).toHaveLength(3);
  });
});
