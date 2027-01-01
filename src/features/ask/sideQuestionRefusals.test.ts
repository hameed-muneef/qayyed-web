import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { AskData } from '../../lib/ask';
import { answerBotLocally, EMPTY_BOT_CONTEXT } from './botIntelligence';

/**
 * The two side questions that had the closing's shape: aging and the budget.
 *
 * When there is nothing aging the answer says so; when there is no budget it says so. Neither may fall through to a
 * default and come back with a real figure about something else, which is what the closing question did on the phone.
 */
const CASH = {
  kind: 'EXPENSE' as const,
  category: 'بضاعة ومخزون',
  currency: 'YER',
  amountMinor: minor(50_000),
  dateIso: '2027-01-01',
  note: null,
  party: null,
  cancelled: false,
};

const BUDGET = {
  name: 'ميزانية الشهر',
  currency: 'YER',
  periodLabel: 'ديسمبر 2026',
  periodStartIso: '2026-12-01',
  plannedMinor: minor(1_000_000),
  spentMinor: minor(500_000),
  remainingMinor: minor(500_000),
  percent: 50,
  status: 'ok' as const,
  periodEndIso: '2026-12-31',
  availableTodayMinor: minor(10_000),
  ended: false,
  lines: [],
};

function book(extra: Record<string, unknown>): AskData {
  return {
    today: '2027-01-01',
    cashRows: [CASH],
    entries: [],
    parties: [],
    displayCurrency: 'YER',
    openDebts: [],
    ...extra,
  } as unknown as AskData;
}

const ask = (text: string, data: AskData) => answerBotLocally(text, EMPTY_BOT_CONTEXT, data);

describe('a budget question in a book with no budget', () => {
  it('says there is no budget instead of answering with the month spending', () => {
    const result = ask('كم باقي في الميزانية', book({}));
    expect(result?.answer.kind).toBe('unknown');
    expect(result?.answer.headline).toContain('ما في ميزانية');
  });

  it('says there is no budget for «ايش وضع الميزانية» too, instead of an overdue alert with a real figure', () => {
    const result = ask('ايش وضع الميزانية', book({}));
    expect(result?.answer.kind).toBe('unknown');
    expect(result?.answer.headline).toContain('ما في ميزانية');
    expect(result?.answer.headline).not.toContain('عجز');
  });

  it('answers the budget when there is one', () => {
    const result = ask('كم باقي في الميزانية', book({ budget: BUDGET }));
    expect(result?.answer.kind).toBe('answer');
    expect(result?.answer.headline).toContain('باقي في ميزانية');
  });
});

describe('an aging question in a book with nothing aging', () => {
  it('says there is nothing overdue, never a figure about something else', () => {
    const result = ask('كم دين متأخر', book({}));
    expect(result?.answer.headline).toContain('ديون');
    expect(result?.answer.headline).not.toContain('في الصندوق');
    expect(result?.answer.headline).not.toContain('صرفت');
  });
});
