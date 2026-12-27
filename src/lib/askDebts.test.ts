/**
 * Aging and overdue, answered from the same open debts the debts screen draws.
 *
 * The rules these tests hold: a figure is only printed when the book has open debts to divide; a debt with no due date
 * is undated, not late; and when there is nothing to answer the app says what it can answer instead of printing zeros.
 */
import { describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import { askLocally, matchAskQuery, type AskData, type AskOpenDebt } from './ask';

const TODAY = '2026-12-27';

function debt(overrides: Partial<AskOpenDebt>): AskOpenDebt {
  return {
    partyName: overrides.partyName ?? 'أحمد',
    side: overrides.side ?? 'RECEIVABLE',
    currency: overrides.currency ?? 'YER',
    remainingMinor: overrides.remainingMinor ?? minor(100_000),
    entryDate: overrides.entryDate ?? '2026-12-01',
    dueDate: overrides.dueDate ?? null,
  };
}

function data(openDebts: readonly AskOpenDebt[]): AskData {
  return {
    today: TODAY,
    cashRows: [],
    entries: [],
    parties: [],
    displayCurrency: 'YER',
    openDebts,
  };
}

describe('aging', () => {
  it('is read from a question about the age of the debts', () => {
    expect(matchAskQuery('أعمار الديون', [], [])?.intent).toBe('DEBTS_AGING');
    expect(matchAskQuery('كم لي عند الناس حسب العمر', [], [])?.intent).toBe('DEBTS_AGING');
  });

  it('prints the four bands with what each holds, from the open debts', () => {
    const answer = askLocally(
      'أعمار الديون',
      data([
        debt({ remainingMinor: minor(50_000), entryDate: '2026-12-20' }),
        debt({ remainingMinor: minor(30_000), entryDate: '2026-11-15' }),
        debt({ remainingMinor: minor(20_000), entryDate: '2026-06-01' }),
      ]),
    );
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('1,000');
    expect(answer.period).toBe('حتى اليوم');
    expect(answer.lines.join(' | ')).toContain('0–30 يوم');
    expect(answer.lines.join(' | ')).toContain('31–60 يوم');
    expect(answer.lines.join(' | ')).toContain('+90 يوم');
  });

  it('leaves out the money he owes, which is not his to age', () => {
    const answer = askLocally(
      'أعمار الديون',
      data([debt({ side: 'PAYABLE', remainingMinor: minor(70_000) })]),
    );
    expect(answer.kind).toBe('unknown');
  });

  it('refuses with words when the book holds no open debt', () => {
    const answer = askLocally('أعمار الديون', data([]));
    expect(answer.kind).toBe('unknown');
    expect(answer.headline).toContain('مين عليه دين');
    expect(answer.headline).not.toContain('0');
  });
});

describe('overdue', () => {
  it('is read from a question about late payment', () => {
    expect(matchAskQuery('قائمة الديون المتأخرة', [], [])?.intent).toBe('DEBTS_OVERDUE');
    expect(matchAskQuery('مين اللي اتأخر في الدفع', [], [])?.intent).toBe('DEBTS_OVERDUE');
  });

  it('does not read a comparison between months as a late debt', () => {
    // This sentence is a comparison the dictionary does not recognise yet; what matters here is that it is not
    // answered as a late debt, which is what it did before the aging and overdue words were narrowed.
    expect(matchAskQuery('هل صرفت أكثر من الشهر اللي فات', [], [])?.intent).not.toBe('DEBTS_OVERDUE');
  });

  it('prints what is late, and by how many days', () => {
    const answer = askLocally(
      'المتأخرين في السداد',
      data([debt({ partyName: 'أحمد', remainingMinor: minor(40_000), dueDate: '2026-12-07' })]),
    );
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('400');
    expect(answer.lines.join(' | ')).toContain('أحمد');
    expect(answer.lines.join(' | ')).toContain('20 يوم');
  });

  it('says plainly when nothing is late, instead of refusing', () => {
    const answer = askLocally('المتأخرين في السداد', data([debt({ dueDate: '2027-01-10' })]));
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('ما في دين متأخر');
  });

  it('treats a debt with no due date as undated, not late', () => {
    const answer = askLocally('المتأخرين في السداد', data([debt({ dueDate: null })]));
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('ما في دين متأخر');
  });

  it('refuses with words when the book holds no open debt at all', () => {
    const answer = askLocally('المتأخرين في السداد', data([]));
    expect(answer.kind).toBe('unknown');
    expect(answer.headline).toContain('مين عليه دين');
  });
});
