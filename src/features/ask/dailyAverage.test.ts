import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { AskCashRow, AskData } from '../../lib/ask';
import { resolveAskTurn } from './askTurn';

/**
 * The daily average, per currency, the book's own currency first.
 *
 * A merchant who thinks in riyals needs the riyal line even when the month's spending happened to be in dollars: an
 * answer that shows only the dollar average reads as if the riyals were never counted.
 */

const TODAY = '2026-12-26';

function row(kind: 'INCOME' | 'EXPENSE', currency: string, amount: number): AskCashRow {
  return {
    kind,
    category: 'بضاعة ومخزون',
    currency,
    amountMinor: minor(amount * 100),
    dateIso: '2026-12-05',
    note: null,
    party: null,
    cancelled: false,
  };
}

function book(rows: AskCashRow[]): AskData {
  return {
    today: TODAY,
    parties: [],
    entries: [],
    cashRows: rows,
    displayCurrency: 'YER',
  } as unknown as AskData;
}

function ask(question: string, rows: AskCashRow[]): string {
  const turn = resolveAskTurn({ question, context: { topic: 'none' } as never, data: book(rows) });
  return [turn.reply.headline, ...(turn.reply.lines ?? [])].join(' | ');
}

describe('the daily spending average', () => {
  it('names every currency, with the book currency first', () => {
    const answer = ask('متوسط الصرف اليومي', [row('EXPENSE', 'YER', 210_200), row('EXPENSE', 'USD', 200)]);
    const riyal = answer.indexOf('ريال يمني');
    const dollar = answer.indexOf('دولار');
    expect(riyal).toBeGreaterThanOrEqual(0);
    expect(dollar).toBeGreaterThanOrEqual(0);
    expect(riyal).toBeLessThan(dollar);
  });

  it('still names the book currency when the whole month was spent in another one', () => {
    const answer = ask('متوسط الصرف اليومي', [row('EXPENSE', 'USD', 200)]);
    expect(answer).toContain('دولار');
    // The riyal is the merchant's own currency: a silent zero is what made the answer look wrong.
    expect(answer).toContain('ريال يمني');
  });
});
