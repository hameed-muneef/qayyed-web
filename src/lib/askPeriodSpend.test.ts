import { describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import { askLocally, matchAskQuery, type AskCashRow, type AskData } from './ask';

/**
 * Two of his own sentences, pinned to the reading they must keep.
 *
 * «كم صرفت هذا الشهر يا خبير» and «كم خرجت زلط هذا الأسبوع» were reported by the acceptance set as wrong answers. They are
 * not: the first asks what he spent this month and gets this month's spending, the second asks how much went out this
 * week and gets this week's spending. The defect was in how the set scored them, not in what the app said, and this file
 * holds the answers still so a future change to the wording around the question («يا خبير» after it, «زلط» inside it)
 * cannot quietly turn a right answer into a refusal.
 *
 * The book below is the acceptance set's own: one expense of 200 on 2026-12-20 (last week) and one of 300 on 2026-12-27
 * (today), so the month holds 500 and this week holds 300.
 */
const TODAY = '2026-12-27';

function row(overrides: Partial<AskCashRow>): AskCashRow {
  return {
    kind: overrides.kind ?? 'EXPENSE',
    category: overrides.category ?? 'بضاعة ومخزون',
    currency: overrides.currency ?? 'YER',
    amountMinor: overrides.amountMinor ?? minor(0),
    dateIso: overrides.dateIso ?? TODAY,
    note: overrides.note ?? null,
    party: overrides.party ?? null,
    cancelled: overrides.cancelled ?? false,
  };
}

const DATA: AskData = {
  today: TODAY,
  parties: [],
  entries: [],
  displayCurrency: 'YER',
  cashRows: [
    row({ amountMinor: minor(20_000), dateIso: '2026-12-20' }),
    row({ amountMinor: minor(30_000), dateIso: '2026-12-27' }),
  ],
};

describe('his period questions keep their reading', () => {
  it('«كم صرفت هذا الشهر يا خبير» answers this month’s spending', () => {
    const matched = matchAskQuery('كم صرفت هذا الشهر يا خبير', DATA.parties, []);
    const answer = askLocally('كم صرفت هذا الشهر يا خبير', DATA);
    expect(matched?.intent).toBe('MONTH_SPENT');
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toBe('صرفت هذا الشهر 500 ريال يمني');
  });

  it('«كم خرجت زلط هذا الأسبوع» answers this week’s spending', () => {
    const matched = matchAskQuery('كم خرجت زلط هذا الأسبوع', DATA.parties, []);
    const answer = askLocally('كم خرجت زلط هذا الأسبوع', DATA);
    expect(matched?.intent).toBe('MONTH_SPENT');
    expect((matched as { period?: string } | null)?.period).toBe('THIS_WEEK');
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toBe('صرفت هذا الأسبوع 300 ريال يمني');
  });

  it('the span noun before «هذا» still names the span', () => {
    // «الأسبوع هذا» is the same week as «هذا الأسبوع». Without it the answer fell back to the month and printed «هذا
    // الشهر» for a question about the week: a right reading with the wrong span, which is a wrong figure.
    expect(askLocally('كم صرفت الأسبوع هذا', DATA).headline).toBe('صرفت هذا الأسبوع 300 ريال يمني');
    expect(askLocally('كم قد صرفنا خلال الأسبوع هذا', DATA).headline).toBe(
      'دخل هذا الأسبوع 0 ريال يمني، وصرف 300 ريال يمني.',
    );
  });

  it('«من الصباح» names today, not the month', () => {
    expect(askLocally('كم صرفت من الصباح', DATA).headline).toBe('صرفت اليوم 300 ريال يمني');
    expect(askLocally('كم دخلنا فلوس من الصباح', DATA).headline).toBe(
      'دخل اليوم 0 ريال يمني، وصرف 300 ريال يمني.',
    );
  });

  it('the two words around the question do not change it', () => {
    // Dropping «يا خبير» and «زلط» must land on the same reading and the same figure: if it ever does not, the wording
    // has started carrying the question, and the merchant's own sentence is the one that breaks.
    expect(askLocally('كم صرفت هذا الشهر', DATA).headline).toBe(
      askLocally('كم صرفت هذا الشهر يا خبير', DATA).headline,
    );
    expect(askLocally('كم خرجت هذا الأسبوع', DATA).headline).toBe(
      askLocally('كم خرجت زلط هذا الأسبوع', DATA).headline,
    );
  });
});
