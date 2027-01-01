import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { AskData } from '../../lib/ask';
import { answerBotLocally, EMPTY_BOT_CONTEXT } from './botIntelligence';

/**
 * A closing question with no closing to read.
 *
 * On the phone, «هل في عجز في الصندوق اليوم» was answered «في الصندوق 500 عجز ريال يمني» — the drawer's figure standing
 * in for the closing's — because the closing branch fell through to a default when it had no figure. The answer to a
 * closing question is the closing or the app's own sentence saying there is none; it is never a nearby figure.
 */
function book(withClosing: boolean): AskData {
  return {
    today: '2027-01-01',
    cashRows: [
      {
        kind: 'EXPENSE',
        category: 'بضاعة ومخزون',
        currency: 'YER',
        amountMinor: minor(50_000),
        dateIso: '2027-01-01',
        note: null,
        party: null,
        cancelled: false,
      },
    ],
    entries: [],
    parties: [],
    displayCurrency: 'YER',
    openDebts: [],
    ...(withClosing
      ? {
          closing: {
            dateIso: '2027-01-01',
            currency: 'YER',
            expectedMinor: minor(50_000),
            countedMinor: minor(45_000),
            differenceMinor: minor(-5_000),
            revision: 1,
          },
        }
      : {}),
  } as unknown as AskData;
}

const ask = (text: string, data: AskData) => answerBotLocally(text, EMPTY_BOT_CONTEXT, data);

describe('a closing question on a day with no closing', () => {
  it('answers with the app sentence saying there is none, not the drawer figure', () => {
    const result = ask('هل في عجز في الصندوق اليوم', book(false));
    expect(result).not.toBeNull();
    expect(result?.answer.kind).toBe('unknown');
    expect(result?.answer.headline).toContain('ما في إغلاق');
    // The refusal quotes «كم في الصندوق» on purpose, as the question it can answer instead; what it must not carry is
    // a figure. A refusal with a number in it is the defect this file exists for.
    expect(result?.answer.headline).not.toMatch(/[0-9\u0660-\u0669]/);
  });

  it('still answers the closing when the day has one', () => {
    const result = ask('هل في عجز في الصندوق اليوم', book(true));
    expect(result?.answer.kind).toBe('answer');
    expect(result?.answer.headline).toContain('عجز');
  });

  it('still answers the drawer when the question is about the drawer', () => {
    const result = ask('كم في الصندوق', book(false));
    expect(result?.answer.headline).toContain('في الصندوق');
  });
});
