/**
 * Budget status, in the figures the home screen prints.
 *
 * The rules held here: with no budget there is nothing to read, so the app refuses with words instead of printing
 * zeros; a question about one line is not answered from the overall figures; and the answer carries the period the
 * budget covers, because a budget figure without its span is a figure he cannot check.
 */
import { describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import { askLocally, matchAskQuery, type AskBudgetStatus, type AskData } from './ask';

const BUDGET: AskBudgetStatus = {
  name: 'ميزانية ديسمبر',
  currency: 'YER',
  periodLabel: 'ديسمبر 2026',
  periodStartIso: '2026-12-01',
  periodEndIso: '2026-12-31',
  availableTodayMinor: minor(10_000),
  ended: false,
  plannedMinor: minor(200_000),
  spentMinor: minor(150_000),
  remainingMinor: minor(50_000),
  percent: 75,
  status: 'ok',
  lines: [
    {
      category: 'الأكل',
      budgetedMinor: minor(80_000),
      spentMinor: minor(60_000),
      remainingMinor: minor(20_000),
      percent: 75,
      overLimit: false,
    },
    {
      category: 'المواصلات',
      budgetedMinor: minor(40_000),
      spentMinor: minor(10_000),
      remainingMinor: minor(30_000),
      percent: 25,
      overLimit: false,
    },
  ],
};

function data(budget: AskBudgetStatus | null): AskData {
  return {
    today: '2026-12-27',
    cashRows: [],
    entries: [],
    parties: [],
    displayCurrency: 'YER',
    openDebts: [],
    budget,
  };
}

describe('budget status', () => {
  it('is read from a question about the budget', () => {
    expect(matchAskQuery('حالة الميزانية', [], [])?.intent).toBe('BUDGET_STATUS');
    expect(matchAskQuery('كم متبقي لي في الميزانية', [], [])?.intent).toBe('BUDGET_STATUS');
  });

  it('answers with what is left, the plan, the spend and the span', () => {
    const answer = askLocally('حالة الميزانية', data(BUDGET));
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('500');
    // The span is named the way every other answer names it, so the figure can be checked against the question.
    expect(answer.period).toBe('هذا الشهر: من 1 ديسمبر إلى 31 ديسمبر');
    expect(answer.lines.join(' | ')).toContain('المخطط');
    expect(answer.lines.join(' | ')).toContain('75%');
  });

  it('says by how much it was exceeded when it was', () => {
    const answer = askLocally(
      'هل تجاوزت الميزانية',
      data({ ...BUDGET, status: 'over', spentMinor: minor(230_000) }),
    );
    expect(answer.headline).toContain('تجاوزت');
    expect(answer.headline).toContain('300');
  });

  it('refuses with words when the book has no budget for this month', () => {
    const answer = askLocally('حالة الميزانية', data(null));
    expect(answer.kind).toBe('unknown');
    expect(answer.headline).toContain('ما في ميزانية');
    expect(answer.headline).toContain('كم صرفت هذا الشهر');
  });

  it("answers for one line from the budget feature's own per-line figures", () => {
    const answer = askLocally('كم باقي في ميزانية الأكل', data(BUDGET));
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('الأكل');
    expect(answer.headline).toContain('200');
    expect(answer.headline).toContain('800');
  });

  it('answers the daily allowance from what is left over the days left, both printed', () => {
    const answer = askLocally('كم مسموح لي اصرف في اليوم', data(BUDGET));
    expect(answer.kind).toBe('answer');
    // 500 left, 4 days to the end of the period on 2026-12-27.
    expect(answer.headline).toContain('4 يوم');
    expect(answer.lines.join(' | ')).toContain('الأيام الباقية: 4');
  });

  it('says the month is over instead of dividing by zero days', () => {
    const answer = askLocally(
      'كم مسموح لي اصرف في اليوم',
      data({ ...BUDGET, ended: true, availableTodayMinor: null }),
    );
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('خلصت');
  });
});

describe('the span a budget answer carries', () => {
  it('names last month when the budget is last month’s', () => {
    const answer = askLocally(
      'حالة الميزانية',
      data({ ...BUDGET, periodStartIso: '2026-11-01', periodEndIso: '2026-11-30' }),
    );
    expect(answer.period).toBe('الشهر الماضي: من 1 نوفمبر إلى 30 نوفمبر');
  });

  it('names its own two days when it is not a calendar month', () => {
    const answer = askLocally(
      'حالة الميزانية',
      data({ ...BUDGET, periodStartIso: '2026-12-10', periodEndIso: '2027-01-09' }),
    );
    expect(answer.period).toBe('من 10 ديسمبر إلى 9 يناير');
  });

  it('falls back to the caller’s label when the start is not sent', () => {
    const answer = askLocally(
      'حالة الميزانية',
      data({ ...BUDGET, periodStartIso: undefined, periodLabel: 'ديسمبر 2026' }),
    );
    expect(answer.period).toBe('ديسمبر 2026');
  });
});
