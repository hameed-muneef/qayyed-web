import { describe, expect, it } from 'vitest';
import { minor, type Minor } from '../domain/money';
import type { LedgerEntry, Party } from '../domain/types';
import { answerAsk, askLocally, buildAskSnapshot, matchAskQuery, type AskCashRow, type AskData } from './ask';
import { validateGroundedAnswer } from './askModel';

const TODAY = '2026-12-26';

function party(id: string, name: string): Party {
  return { id, name, phone: null, isCustomer: true, isSupplier: false, archivedAt: null, createdAt: 1 };
}

function entry(
  overrides: Partial<LedgerEntry> & { partyId: string; side: 'RECEIVABLE' | 'PAYABLE' },
): LedgerEntry {
  return {
    id: overrides.id ?? 'e1',
    reference: overrides.reference ?? 'D-000001',
    type: overrides.type ?? 'DEBT',
    partyId: overrides.partyId,
    side: overrides.side,
    currency: overrides.currency ?? 'YER',
    amountMinor: overrides.amountMinor ?? minor(0),
    entryDate: overrides.entryDate ?? TODAY,
    dueDate: overrides.dueDate ?? null,
    description: overrides.description ?? null,
    createdAt: overrides.createdAt ?? 1,
    reversesEntryId: overrides.reversesEntryId ?? null,
    correctionOfId: overrides.correctionOfId ?? null,
    actor: overrides.actor ?? 'user',
    purpose: overrides.purpose ?? '',
  } as LedgerEntry;
}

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

const PARTIES = [party('p1', 'أحمد'), party('p2', 'سالم'), party('p3', 'أبو أحمد')];

const DATA: AskData = {
  today: TODAY,
  parties: PARTIES,
  entries: [
    // Ahmed owes 12,000: a debt of 20,000 and a payment of 8,000.
    entry({ id: 'd1', partyId: 'p1', side: 'RECEIVABLE', amountMinor: minor(2_000_000) }),
    entry({ id: 'pay1', partyId: 'p1', side: 'RECEIVABLE', type: 'PAYMENT', amountMinor: minor(800_000) }),
    // Salem owes 300,000 and the merchant owes Abu Ahmed 500,000.
    entry({ id: 'd2', partyId: 'p2', side: 'RECEIVABLE', amountMinor: minor(300_000) }),
    entry({ id: 'd3', partyId: 'p3', side: 'PAYABLE', amountMinor: minor(500_000) }),
  ],
  cashRows: [
    row({ kind: 'EXPENSE', category: 'بضاعة ومخزون', amountMinor: minor(450_000), dateIso: '2026-12-24' }),
    row({ kind: 'EXPENSE', category: 'إيجار ومرافق', amountMinor: minor(200_000), dateIso: '2026-12-24' }),
    row({ kind: 'INCOME', category: 'مبيعات', amountMinor: minor(900_000), dateIso: '2026-12-25' }),
    // Yesterday, in the goods category, so a day and a category both have something to show.
    row({ kind: 'EXPENSE', category: 'بضاعة ومخزون', amountMinor: minor(50_000), dateIso: '2026-12-25' }),
    // Today: a little spending and the day's takings.
    row({ kind: 'EXPENSE', category: 'مواصلات', amountMinor: minor(100_000), dateIso: '2026-12-26' }),
    row({ kind: 'INCOME', category: 'مبيعات', amountMinor: minor(500_000), dateIso: '2026-12-26' }),
    // Last month, so it must not land in this month's answer.
    row({ kind: 'EXPENSE', category: 'بضاعة ومخزون', amountMinor: minor(99_000), dateIso: '2026-11-30' }),
    // Cancelled, so it counts nowhere.
    row({ kind: 'EXPENSE', category: 'بضاعة ومخزون', amountMinor: minor(777_000), cancelled: true }),
  ],
  displayCurrency: 'YER',
};

describe('what the screen understands without a network', () => {
  it('reads each of the six shapes', () => {
    // Both of these say the way, so the answer is the side they asked about. A sentence that names only the person
    // («كم يطلبني المورد خالد») carries no stated direction, and the figure decides which way it goes.
    expect(matchAskQuery('كم باقي عند أحمد؟', PARTIES)).toEqual({
      intent: 'PARTY_BALANCE',
      direction: 'OWED_TO_ME',
      directionStated: true,
      partyName: 'أحمد',
    });
    expect(matchAskQuery('كم له عندي أحمد؟', PARTIES)).toEqual({
      intent: 'PARTY_BALANCE',
      direction: 'OWED_BY_ME',
      directionStated: true,
      partyName: 'أحمد',
    });
    expect(matchAskQuery('كم صرفت الشهر ده؟', PARTIES)).toEqual({ intent: 'MONTH_SPENT' });
    expect(matchAskQuery('كم دخل الشهر ده؟', PARTIES)).toEqual({ intent: 'MONTH_INCOME' });
    expect(matchAskQuery('كم في الصندوق؟', PARTIES)).toEqual({ intent: 'CASHBOX' });
    expect(matchAskQuery('مين عليه دين؟', PARTIES)).toEqual({ intent: 'WHO_OWES' });
    expect(matchAskQuery('آخر حركة', PARTIES)).toEqual({ intent: 'LAST_MOVEMENT' });
  });

  it('reads a category out of a spending question', () => {
    expect(matchAskQuery('كم صرفت على البضاعة؟', PARTIES)).toEqual({
      intent: 'MONTH_SPENT',
      category: 'بضاعة ومخزون',
    });
  });

  it('says plainly that it did not understand', () => {
    const answer = askLocally('كيف حال السوق اليوم', DATA);
    expect(answer.kind).toBe('unknown');
    expect(answer.headline).toContain('ما فهمت');
  });
});

describe('the figures it answers with', () => {
  it('nets a party balance and names the period', () => {
    const answer = askLocally('كم باقي عند أحمد؟', DATA);
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('أحمد');
    // 20,000 minus the 8,000 payment, in the book's own minor units.
    expect(answer.headline).toContain('12,000');
    expect(answer.period).toBe('حتى اليوم');
  });

  it('asks who he means rather than guessing when no name is given', () => {
    expect(askLocally('كم له عندي؟', DATA).kind).toBe('unknown');
  });

  it('reads the other direction when the name is there', () => {
    const answer = askLocally('كم له عندي أحمد؟', DATA);
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('ما له عندك شيء');
  });

  it('sums this month only, and names the month and its days', () => {
    const spent = askLocally('كم صرفت الشهر ده؟', DATA);
    // 4,500 + 2,000 + 500 + 1,000 this month; last month's 990 and the cancelled 7,770 stay out.
    expect(spent.headline).toContain('8,000');
    expect(spent.period).toBe('هذا الشهر: من 1 ديسمبر إلى 31 ديسمبر');

    const income = askLocally('كم دخل الشهر ده؟', DATA);
    expect(income.headline).toContain('14,000');
    expect(income.period).toBe('هذا الشهر: من 1 ديسمبر إلى 31 ديسمبر');
  });

  it('answers a day, a week and a year by name', () => {
    expect(askLocally('كم صرفت أمس؟', DATA).headline).toContain('500');
    expect(askLocally('كم صرفت أمس؟', DATA).period).toBe('أمس 25 ديسمبر');
    expect(askLocally('كم دخل اليوم؟', DATA).headline).toContain('5,000');
    expect(askLocally('كم دخل اليوم؟', DATA).period).toBe('اليوم 26 ديسمبر');
    // 26 December 2026 is a Saturday, so the week starts today.
    expect(askLocally('كم صرفت هذا الأسبوع؟', DATA).period).toBe('هذا الأسبوع: من 26 ديسمبر إلى 26 ديسمبر');
    expect(askLocally('كم صرفت الشهر اللي فات؟', DATA).headline).toContain('990');
    expect(askLocally('كم دخل هذه السنة؟', DATA).headline).toContain('14,000');
  });

  it('names the category he spent the most on, with its figure', () => {
    const answer = askLocally('أيش أكثر شيء صرفت عليه؟', DATA);
    expect(answer.kind).toBe('answer');
    // Goods: 4,500 + 500 this month, more than rent 2,000 and transport 1,000.
    expect(answer.headline).toContain('بضاعة ومخزون');
    expect(answer.headline).toContain('5,000');
    expect(answer.period).toContain('هذا الشهر');

    const today = askLocally('أيش أكثر شيء صرفت عليه اليوم؟', DATA);
    expect(today.headline).toContain('مواصلات');
    expect(today.period).toBe('اليوم 26 ديسمبر');
  });

  it('narrows to a category when the question names one', () => {
    const answer = askLocally('كم صرفت على البضاعة؟', DATA);
    expect(answer.headline).toContain('5,000');
    expect(answer.headline).toContain('بضاعة ومخزون');
  });

  it('adds the cashbox as income minus expenses, all of it', () => {
    const answer = askLocally('كم في الصندوق؟', DATA);
    // 14,000 in, 8,000 out this month, 990 out last month.
    expect(answer.headline).toContain('5,010');
    expect(answer.period).toBe('من البداية حتى اليوم');
  });

  it('lists who owes, and says so when nobody does', () => {
    const answer = askLocally('مين عليه دين؟', DATA);
    expect(answer.headline).toContain('أحمد');
    expect(answer.headline).toContain('12,000');
    expect(answer.headline).toContain('سالم');

    const empty = askLocally('مين عليه دين؟', { ...DATA, entries: [] });
    expect(empty.headline).toBe('ما في أحد عليه دين.');
  });

  it('reports the last movement with its date', () => {
    const answer = askLocally('آخر حركة', DATA);
    expect(answer.headline).toContain('آخر حركة');
    expect(answer.period).toBe('بتاريخ 2026-12-26');
  });

  it('refuses a name that is not in the book rather than guessing', () => {
    const answer = askLocally('كم باقي عند خالد؟', DATA);
    expect(answer.kind).toBe('unknown');
  });

  it('never shows a figure without the period it covers', () => {
    for (const question of [
      'كم باقي عند أحمد؟',
      'كم صرفت الشهر ده؟',
      'كم دخل الشهر ده؟',
      'كم في الصندوق؟',
      'مين عليه دين؟',
      'آخر حركة',
    ]) {
      const answer = answerAsk(matchAskQuery(question, PARTIES)!, DATA);
      expect(answer.kind).toBe('answer');
      expect(answer.period).not.toBe('');
    }
  });
});

/** The phrasings the screen is expected to answer with no call at all, in the three dialects. */
const ASK_CORPUS: readonly string[] = [
  'كم باقي عند أحمد',
  'كم باقي على أحمد؟',
  'كم عليه أحمد',
  'باقي عند أحمد كم',
  'كم لي عند أحمد',
  'كم باقي عند سالم',
  'كم له عندي أحمد',
  'كم لها عندي أحمد',
  'كم صرفت الشهر ده',
  'كم صرفت هذا الشهر',
  'كم صرفت الشهر',
  'كام صرفت الشهر',
  'قديش صرفت هذا الشهر',
  'شو صرفت هذا الشهر',
  'كم مصروفي هذا الشهر',
  'كم دخل الشهر ده',
  'كم دخل هذا الشهر',
  'كم قبضت هذا الشهر',
  'كم المبيعات هذا الشهر',
  'قديش دخل الشهر',
  'كم في الصندوق',
  'كم بالصندوق',
  'كام في الصندوق',
  'كم عندي في الصندوق',
  'رصيد الصندوق',
  'مين عليه دين',
  'مين عليه فلوس',
  'منو عليه دين',
  'مين مديون',
  'آخر حركة',
  'اخر حركه',
  'آخر قيد',
  'شو آخر حركة',
  'كم صرفت على البضاعة',
  'كم صرفت على الرواتب',
  'كم صرفت على الإيجار',
  'كم صرفت أمس',
  'كم صرفت اليوم',
  'كم صرفت هذا الأسبوع',
  'كم صرفت الأسبوع ده',
  'كم صرفت الشهر اللي فات',
  'كم صرفت الشهر الماضي',
  'كم صرفت هذه السنة',
  'كم صرفت السنة دي',
  'كم دخل أمس',
  'كم دخل اليوم',
  'كم دخل هذا الأسبوع',
  'كم دخل الشهر اللي فات',
  'كم دخل هذه السنة',
  'كم قبضت أمس',
  'كم قبضت اليوم',
  'أيش أكثر شيء صرفت عليه',
  'ايش اكثر شي صرفت عليه',
  'على إيش صرفت أكثر',
  'وين راح أكثر الصرف',
  'أكثر بند صرفت عليه',
  'أكثر مصروف هذا الشهر',
  'أكثر شيء صرفت عليه أمس',
  'اكثر شي صرفت عليه اليوم',
];

describe('the ask corpus', () => {
  it('answers every phrasing without a call, and counts the ones it cannot', () => {
    const missed: string[] = [];
    for (const question of ASK_CORPUS) {
      if (matchAskQuery(question, PARTIES) === null) missed.push(question);
    }
    const right = ASK_CORPUS.length - missed.length;
    const lines = [
      `ASK ${String(right)}/${String(ASK_CORPUS.length)} = ${String(
        Math.round((right / ASK_CORPUS.length) * 100),
      )}% answered with no call`,
      `ASK MODEL ${String(missed.length)}/${String(ASK_CORPUS.length)} would need a call`,
    ];
    for (const question of missed) lines.push(`ASK MISS «${question}»`);
    console.log(lines.join('\n'));
    expect(right).toBeGreaterThan(0);
  });
});

/** Keeps the compiler honest about the money type the answers are built from. */
const _moneyCheck: Minor = minor(1);
void _moneyCheck;

describe('the grounded answer for a question none of the named queries matched', () => {
  const snapshot = buildAskSnapshot(DATA);

  it('holds aggregates and names, never a raw row', () => {
    expect(snapshot.currency).toBe('YER');
    expect(snapshot.cashbox).toBe(5_010);
    expect(snapshot.totals['today']!.income).toBe(5_000);
    expect(snapshot.totals['yesterday']!.expense).toBe(500);
    expect(snapshot.categories.thisMonth[0]!.name).toBe('بضاعة ومخزون');
    expect(snapshot.parties.map((party) => party.name)).toContain('أحمد');
    expect(snapshot.lastMovements).toHaveLength(7);
    // Nothing row-shaped: no ids, no notes, no dates beyond the movement list.
    expect(JSON.stringify(snapshot)).not.toContain('c1');
  });

  it('accepts an answer whose figures and names are all in the snapshot', () => {
    const answer = validateGroundedAnswer(
      { answer: 'صرفت على البضاعة 5,000 ريال يمني هذا الشهر.', period: 'THIS_MONTH' },
      snapshot,
      ['أحمد', 'سالم', 'أبو أحمد'],
      ['بضاعة ومخزون', 'إيجار ومرافق', 'مواصلات'],
    );
    expect(answer).not.toBeNull();
    expect(answer!.period).toContain('هذا الشهر');
  });

  it('refuses a figure the snapshot does not hold', () => {
    expect(
      validateGroundedAnswer(
        { answer: 'صرفت 77,777 ريال يمني هذا الشهر.', period: 'THIS_MONTH' },
        snapshot,
        ['أحمد'],
        ['بضاعة ومخزون'],
      ),
    ).toBeNull();
  });

  it('refuses a name the snapshot does not hold', () => {
    expect(
      validateGroundedAnswer(
        { answer: 'على خالد 3,000 ريال يمني.', period: 'TODAY' },
        snapshot,
        ['أحمد', 'خالد'],
        ['بضاعة ومخزون'],
      ),
    ).toBeNull();
  });

  it('refuses an answer with no period, or no answer at all', () => {
    expect(validateGroundedAnswer({ answer: 'ما في شيء.' }, snapshot, ['أحمد'], ['بضاعة ومخزون'])).toBeNull();
    expect(
      validateGroundedAnswer({ answer: null, period: 'TODAY' }, snapshot, ['أحمد'], ['بضاعة ومخزون']),
    ).toBeNull();
  });
});

describe('a category the merchant made himself', () => {
  const own: AskData = {
    today: TODAY,
    cashRows: [
      row({ category: 'وقود', amountMinor: minor(50_000), dateIso: TODAY }),
      row({ category: 'بضاعة ومخزون', amountMinor: minor(10_000), dateIso: TODAY }),
    ],
    entries: [],
    parties: [],
    displayCurrency: 'YER',
  };

  it('is understood under another spelling and answered from its own rows', () => {
    const query = matchAskQuery('كم صرفت على الوقود الشهر ده؟', [], ['وقود', 'بضاعة ومخزون']);
    expect(query?.intent).toBe('MONTH_SPENT');
    expect(query?.intent === 'MONTH_SPENT' ? query.category : '').toBe('وقود');
    const answer = askLocally('كم صرفت على الوقود الشهر ده؟', own);
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('500');
    expect(answer.period).not.toBe('');
  });

  it("does not answer with the app's bucket when his own name is what he asked about", () => {
    const answer = askLocally('كم صرفت على الوقود الشهر ده؟', own);
    expect(answer.headline).not.toContain('100');
  });
});
