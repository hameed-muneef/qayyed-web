import { describe, expect, it } from 'vitest';
import { partyWords, statementWords } from './strings';

/**
 * The two books' words. The business book names the reader's side of a figure (Unsigned.kt); the personal
 * book names the debt's direction (PersonalWords.kt). A row at zero carries no word in either book, and the
 * personal closing line says the account is clear instead of falling back to the business label.
 */
describe('statementWords', () => {
  it('names the business side, and says nothing at zero', () => {
    const words = statementWords(false);
    expect(words.rowWord('RECEIVABLE', 120000)).toBe('دين عنده');
    expect(words.rowWord('RECEIVABLE', -120000)).toBe('رصيد');
    expect(words.rowWord('PAYABLE', 50000)).toBe('دين للمورد');
    expect(words.rowWord('PAYABLE', -50000)).toBe('دين على المورد');
    expect(words.rowWord('RECEIVABLE', 0)).toBe('');
    expect(words.closingLabel('RECEIVABLE', 0)).toBe('الرصيد النهائي');
  });

  it('names the debt in the personal book, and calls a settled account settled', () => {
    const words = statementWords(true);
    expect(words.rowWord('RECEIVABLE', 120000)).toBe('عليه دين');
    expect(words.rowWord('RECEIVABLE', -120000)).toBe('له دين');
    expect(words.rowWord('PAYABLE', 50000)).toBe('له دين');
    expect(words.rowWord('PAYABLE', -50000)).toBe('عليه دين');
    expect(words.rowWord('RECEIVABLE', 0)).toBe('');
    expect(words.closingLabel('RECEIVABLE', 0)).toBe('الحساب مصفى');
    expect(words.debtLabel).toBe('دين');
    expect(words.paymentLabel).toBe('دفعة');
  });
});

describe('partyWords', () => {
  it('keeps the shop words in the business book and the debt words in the personal one', () => {
    expect(partyWords(false)).toMatchObject({ debtors: 'العملاء', creditors: 'الموردون' });
    expect(partyWords(true)).toMatchObject({
      debtors: 'عليهم دين',
      creditors: 'لهم دين',
      partyDebtor: 'عليه دين',
      partyCreditor: 'له دين',
      noBalance: 'الحساب مصفى',
    });
  });
});
