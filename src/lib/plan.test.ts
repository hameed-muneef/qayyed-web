import { describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import { askLocally, type AskData, type AskCashRow } from './ask';
import { askDataOf, HOUSEHOLD, SHOP, WHOLESALE, type FixtureBook } from './scenarios/books';
import { computePlan, parsePlan, type Plan, type PlanAnswer } from './plan';
import { askQuestion } from './askModel';
import { buildAskSnapshot } from './ask';

/** A plan as the model would send it, parsed and computed against one book. */
function answer(raw: unknown, data: AskData): PlanAnswer {
  const plan = parsePlan(raw);
  expect(plan, 'plan refused: ' + JSON.stringify(raw)).not.toBeNull();
  return computePlan(plan as Plan, data);
}

function expense(category: string, amountMinor: number, dateIso: string): AskCashRow {
  return {
    kind: 'EXPENSE',
    category,
    currency: 'YER',
    amountMinor: minor(amountMinor),
    dateIso,
    note: null,
    party: null,
    cancelled: false,
  };
}

describe('the vocabulary a plan may use', () => {
  it('fills the defaults for the fields the model left out', () => {
    expect(parsePlan({ metric: 'SPENT' })).toEqual({
      metric: 'SPENT',
      entity: 'BOOK',
      name: null,
      period: 'THIS_MONTH',
      group_by: 'NONE',
      order: 'DESC',
      limit: 5,
      compare: 'NONE',
    });
  });

  it('accepts a full plan, in any case the model writes it in', () => {
    expect(
      parsePlan({
        metric: 'spent',
        entity: 'category',
        name: 'بضاعة ومخزون',
        period: 'last_month',
        group_by: 'day',
        order: 'asc',
        limit: 3,
        compare: 'previous_period',
      }),
    ).toMatchObject({
      metric: 'SPENT',
      entity: 'CATEGORY',
      period: 'LAST_MONTH',
      group_by: 'DAY',
      order: 'ASC',
    });
  });

  it('refuses every field that is outside the vocabulary', () => {
    // A word the app does not know is a question it cannot answer, never a default.
    expect(parsePlan({ metric: 'AVERAGE' })).toBeNull();
    expect(parsePlan({ metric: 'SPENT', group_by: 'SQL' })).toBeNull();
    expect(parsePlan({ metric: 'SPENT', period: 'FOREVER' })).toBeNull();
    expect(parsePlan({ metric: 'SPENT', order: 'RANDOM' })).toBeNull();
    expect(parsePlan({ metric: 'SPENT', compare: 'YEAR_ON_YEAR' })).toBeNull();
    expect(parsePlan({ metric: 'SPENT', limit: 0 })).toBeNull();
    expect(parsePlan({ metric: 'SPENT', limit: 21 })).toBeNull();
    expect(parsePlan({ metric: 'SPENT', limit: 2.5 })).toBeNull();
    expect(parsePlan('كم صرفت؟')).toBeNull();
    expect(parsePlan(null)).toBeNull();
  });

  it('refuses a plan whose parts cannot go together', () => {
    // A category is only ever a filter on spending or income, and it has to name one.
    expect(parsePlan({ metric: 'SPENT', entity: 'CATEGORY' })).toBeNull();
    expect(parsePlan({ metric: 'OWED_TO_ME', entity: 'CATEGORY', name: 'بضاعة ومخزون' })).toBeNull();
    // The drawer is as it stands today; it has no period and no grouping.
    expect(parsePlan({ metric: 'CASHBOX', period: 'THIS_MONTH' })).toBeNull();
    expect(parsePlan({ metric: 'CASHBOX', period: 'ALL_TIME', group_by: 'DAY' })).toBeNull();
    // A net is one figure; a net per category is a different question with no answer here.
    expect(parsePlan({ metric: 'NET', group_by: 'CATEGORY' })).toBeNull();
    // A balance is a balance today, not a figure over a period.
    expect(parsePlan({ metric: 'OWED_TO_ME', period: 'THIS_MONTH' })).toBeNull();
    expect(parsePlan({ metric: 'COUNT', group_by: 'DAY' })).toBeNull();
  });
});

describe('a plan and the named question are the same question', () => {
  // This is the whole point of one computation layer: the two paths must not be able to disagree.
  const cases: readonly { readonly book: FixtureBook; readonly question: string; readonly plan: unknown }[] =
    [
      { book: SHOP, question: 'كم صرفت الشهر ده؟', plan: { metric: 'SPENT' } },
      { book: SHOP, question: 'كم دخل الشهر ده؟', plan: { metric: 'INCOME' } },
      { book: SHOP, question: 'كم في الصندوق؟', plan: { metric: 'CASHBOX', period: 'ALL_TIME' } },
      { book: WHOLESALE, question: 'كم صرفت الشهر ده؟', plan: { metric: 'SPENT' } },
      { book: WHOLESALE, question: 'كم دخل الشهر ده؟', plan: { metric: 'INCOME' } },
      { book: WHOLESALE, question: 'كم في الصندوق؟', plan: { metric: 'CASHBOX', period: 'ALL_TIME' } },
      { book: HOUSEHOLD, question: 'كم صرفت الشهر ده؟', plan: { metric: 'SPENT' } },
      { book: HOUSEHOLD, question: 'كم دخل الشهر ده؟', plan: { metric: 'INCOME' } },
      { book: HOUSEHOLD, question: 'كم في الصندوق؟', plan: { metric: 'CASHBOX', period: 'ALL_TIME' } },
    ];

  for (const item of cases) {
    it(item.book.key + ': ' + item.question, () => {
      const named = askLocally(item.question, askDataOf(item.book));
      const planned = answer(item.plan, askDataOf(item.book));
      expect(named.kind).toBe('answer');
      expect(planned.headline).toBe(named.headline);
      expect(planned.lines).toEqual(named.lines);
      expect(planned.period).toBe(named.period);
    });
  }

  it('reads a party the same way in both paths', () => {
    const named = askLocally('كم باقي عند أحمد الحميري؟', askDataOf(SHOP));
    const planned = answer(
      { metric: 'OWED_TO_ME', entity: 'PARTY', name: 'أحمد الحميري', period: 'ALL_TIME' },
      askDataOf(SHOP),
    );
    expect(planned.headline).toBe(named.headline);
  });

  it('reads a category the same way in both paths', () => {
    const named = askLocally('كم صرفت على البضاعة؟', askDataOf(SHOP));
    const planned = answer({ metric: 'SPENT', entity: 'CATEGORY', name: 'بضاعة ومخزون' }, askDataOf(SHOP));
    expect(planned.headline).toBe(named.headline);
  });

  it('names the same parties who owe', () => {
    const named = askLocally('مين عليه دين؟', askDataOf(SHOP));
    const planned = answer({ metric: 'OWED_TO_ME', period: 'ALL_TIME' }, askDataOf(SHOP));
    expect(planned.headline).toContain('أحمد الحميري 700 ريال يمني');
    expect(planned.headline).toContain('سالم بن علي 600 ريال يمني');
    expect(named.headline).toContain('أحمد الحميري 700 ريال يمني');
  });
});

describe('a grouped plan ranks the book the way it asked', () => {
  const shop = askDataOf(SHOP);

  it('lists the largest categories first, and stops at the limit', () => {
    const planned = answer({ metric: 'SPENT', group_by: 'CATEGORY', order: 'DESC', limit: 3 }, shop);
    // Added up from the book: goods 180,000+55,000+70,000+48,000; salaries 90,000; rent 60,000+12,000+8,500.
    expect(planned.headline).toContain('بضاعة ومخزون 3,530 ريال يمني');
    expect(planned.headline).toContain('رواتب وأجور 900 ريال يمني');
    expect(planned.headline).toContain('إيجار ومرافق 805 ريال يمني');
    expect(planned.headline).not.toContain('مواصلات');
    expect(planned.period).toBe('هذا الشهر: من 1 ديسمبر إلى 31 ديسمبر');
  });

  it('lists the smallest when the plan asks for ascending', () => {
    const planned = answer({ metric: 'SPENT', group_by: 'CATEGORY', order: 'ASC', limit: 2 }, shop);
    expect(planned.headline).toContain('مواصلات 105 ريال يمني');
    expect(planned.headline).toContain('طعام وشراب 155 ريال يمني');
  });

  it('groups by the day when the plan asks for days', () => {
    const planned = answer({ metric: 'SPENT', group_by: 'DAY', limit: 2 }, shop);
    // The 1st carries the rent and the month's first stock; the 8th carries the salary.
    expect(planned.headline).toContain('2026-12-01 2,400 ريال يمني');
    expect(planned.headline).toContain('2026-12-08 900 ريال يمني');
  });

  it('groups by the party named on the row', () => {
    const planned = answer({ metric: 'SPENT', group_by: 'PARTY', limit: 3 }, shop);
    // Abu Ahmed is the only supplier named on a spending row this month: 1,800 on the 1st and 700 on the 14th.
    expect(planned.headline).toContain('أبو أحمد 2,500 ريال يمني');
  });
});

describe('a plan that cannot be answered says so', () => {
  const shop = askDataOf(SHOP);

  it('refuses a category the book does not hold', () => {
    const planned = answer({ metric: 'SPENT', entity: 'CATEGORY', name: 'صيانة سيارات' }, shop);
    expect(planned.kind).toBe('refused');
    expect(planned.headline).toContain('ما في بند اسمه');
  });

  it('refuses a party the book does not hold', () => {
    const planned = answer({ metric: 'OWED_TO_ME', entity: 'PARTY', name: 'خالد', period: 'ALL_TIME' }, shop);
    expect(planned.kind).toBe('refused');
    expect(planned.headline).toContain('ما لقيت حساباً باسم');
  });

  it('says no movement was recorded instead of a figure of zero', () => {
    const empty: AskData = {
      today: '2026-12-26',
      cashRows: [],
      entries: [],
      parties: [],
      displayCurrency: 'YER',
    };
    const planned = answer({ metric: 'SPENT' }, empty);
    expect(planned.headline).toBe('ما في حركة مسجّلة هذا الشهر.');
  });
});

describe('a period against the one before it', () => {
  it('prints the earlier span, its figure, and the difference', () => {
    const planned = answer({ metric: 'SPENT', compare: 'PREVIOUS_PERIOD' }, askDataOf(SHOP));
    expect(planned.compare[0]).toContain('الفترة السابقة (2026-11-01 إلى 2026-11-30)');
    expect(planned.compare[0]).toContain('4,570 ريال يمني');
    // 5,495 this month against 400 last month.
    expect(planned.compare[1]).toBe('زيادة 925 ريال يمني');
  });

  it('says there is no difference when the two periods agree', () => {
    const flat: AskData = {
      today: '2026-12-26',
      displayCurrency: 'YER',
      parties: [],
      entries: [],
      cashRows: [expense('مواصلات', 10_000, '2026-12-10'), expense('مواصلات', 10_000, '2026-11-10')],
    };
    const planned = answer({ metric: 'SPENT', compare: 'PREVIOUS_PERIOD' }, flat);
    expect(planned.compare[1]).toBe('الفرق: لا فرق.');
  });
});

describe('the model path asks for a plan, and one request is still one question', () => {
  const book = askDataOf(SHOP);
  const snapshot = buildAskSnapshot(book);
  const now = () => Date.parse('2026-12-26T10:00:00Z');

  /** A fetch that answers with one JSON body, the way the chat completions endpoint does. */
  function replyingWith(body: unknown): typeof fetch {
    return (async () => ({
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: JSON.stringify(body) } }] }),
    })) as unknown as typeof fetch;
  }

  const deps = (body: unknown) => ({
    apiKey: 'test-key',
    fetchImpl: replyingWith(body),
    storage: null,
    online: true,
    now,
  });

  it('turns a plan the model returned into a figure from the book', async () => {
    const outcome = await askQuestion(
      'كم صرفت الشهر الماضي؟',
      snapshot,
      book.parties,
      [],
      deps({ metric: 'SPENT', period: 'LAST_MONTH' }),
    );
    expect(outcome?.kind).toBe('plan');
    if (outcome?.kind !== 'plan') throw new Error('expected a plan');
    const answer = computePlan(outcome.plan, book);
    expect(answer.headline).toBe('صرفت الشهر الماضي 4,570 ريال يمني');
    expect(answer.period).toBe('الشهر الماضي: من 1 نوفمبر إلى 30 نوفمبر');
  });

  it('refuses a reply whose fields are outside the vocabulary', async () => {
    const outcome = await askQuestion(
      'كم صرفت؟',
      snapshot,
      book.parties,
      [],
      deps({ metric: 'AVERAGE', period: 'THIS_MONTH' }),
    );
    expect(outcome).toBeNull();
  });

  it('refuses a reply that is neither a plan nor an answer', async () => {
    const outcome = await askQuestion('كيف حال السوق؟', snapshot, book.parties, [], deps({ metric: null }));
    expect(outcome).toBeNull();
  });
});
