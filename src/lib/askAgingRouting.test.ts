import { describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import type { Party } from '../domain/types';
import { askLocally, asksDebtAge, matchAskQuery, type AskData } from './ask';
import { matchDialectOrPlanLocally } from '../features/ask/dialectEngine';

/**
 * A debt question that names an age or a duration asks how old the debts are, not how much they are.
 *
 * «كم دين قديم فوق شهر» used to be answered with the totals list - who owes what - while the aging figures existed
 * behind the same book. These are his phrasings, and the ones that must NOT move: «كم الديون» is still a total, and
 * «الديون القديمة اللي ما قد انسددت» is still what was never paid, which is the label he gave it himself.
 */

const PARTY: Party = {
  id: 'p1',
  name: 'محمد الصبري',
  phone: null,
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
};

const DATA: AskData = {
  today: '2026-12-27',
  cashRows: [],
  entries: [
    {
      id: 'e1',
      reference: 'D-000003',
      type: 'DEBT',
      partyId: 'p1',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountMinor: minor(5_000_000),
      entryDate: '2026-10-01',
      dueDate: null,
      description: null,
      createdAt: 1,
      reversesEntryId: null,
      correctionOfId: null,
      actor: 'user',
      purpose: '',
    },
  ],
  parties: [PARTY],
  displayCurrency: 'YER',
  openDebts: [
    {
      partyName: 'محمد الصبري',
      side: 'RECEIVABLE',
      currency: 'YER',
      remainingMinor: minor(5_000_000),
      entryDate: '2026-10-01',
      dueDate: null,
    },
  ],
};

const AGED = [
  'كم دين قديم فوق شهر',
  'كم اجمالي الديون فوق الشهر',
  'كم الديون اللي قد لها اكثر من ثلاث شهور',
  'الديون اللي قد لها شهرين كم',
  'كم لي عند الناس حسب العمر',
  'أعمار الديون',
  'فلوسنا اللي عند الزباين من متى وهي معلقة',
];

/** The ones the dialect layer answers itself; the last of the list above is the lexicon's, which runs after it. */
const AGED_BY_DIALECT = AGED.slice(0, 6);

describe('a debts question with an age in it', () => {
  it('is read as the aging view by the lexicon', () => {
    for (const question of AGED) {
      expect(matchAskQuery(question, [PARTY])?.intent, question).toBe('DEBTS_AGING');
    }
  });

  it('is read as the aging view by the dialect layer the screen runs first', () => {
    for (const question of AGED_BY_DIALECT) {
      const matched = matchDialectOrPlanLocally(question, DATA);
      expect(matched?.intentKind ?? null, question).toBe('debts_aging');
    }
  });

  it('answers with the age bands, not with who owes what', () => {
    const answer = askLocally('كم دين قديم فوق شهر', DATA);
    expect(answer.kind).toBe('answer');
    const text = answer.headline + ' ' + answer.lines.join(' ');
    // The debt was taken on 2026-10-01, so it sits in the 61–90 band on 2026-12-27.
    expect(text).toContain('61–90 يوم');
    expect(text).not.toContain('لك عند العملاء');
  });

  it('leaves a total question a total question', () => {
    for (const question of ['كم الديون', 'كم عندي ديون', 'وضع الديون']) {
      expect(asksDebtAge(question), question).toBe(false);
    }
  });

  it('keeps what was never paid as overdue, which is the label he gave it', () => {
    for (const question of ['الديون القديمة اللي ما قد انسددت', 'من عليهم ديون من زمان']) {
      expect(matchAskQuery(question, [PARTY])?.intent, question).toBe('DEBTS_OVERDUE');
    }
  });

  it('does not read an age into a sentence that has none', () => {
    expect(asksDebtAge('كم باقي عند محمد الصبري')).toBe(false);
    expect(asksDebtAge('كم صرفت هذا الشهر')).toBe(false);
    expect(asksDebtAge('الديون القديمة اللي ما قد انسددت')).toBe(false);
  });
});
