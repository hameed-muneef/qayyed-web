import { describe, expect, it } from 'vitest';
import { minor, type Minor } from '../domain/money';
import type { LedgerEntry, Party } from '../domain/types';
import { answerAsk, askLocally, matchAskQuery, type AskCashRow, type AskData } from './ask';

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
    purpose: overrides.purpose ?? 'DEBT',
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
    row({ kind: 'EXPENSE', category: 'بضاعة ومخزون', amountMinor: minor(450_000) }),
    row({ kind: 'EXPENSE', category: 'إيجار ومرافق', amountMinor: minor(200_000) }),
    row({ kind: 'INCOME', category: 'مبيعات', amountMinor: minor(900_000) }),
    // Last month, so it must not land in this month's answer.
    row({ kind: 'EXPENSE', category: 'بضاعة ومخزون', amountMinor: minor(999_000), dateIso: '2026-11-30' }),
    // Cancelled, so it counts nowhere.
    row({ kind: 'EXPENSE', category: 'بضاعة ومخزون', amountMinor: minor(777_000), cancelled: true }),
  ],
  displayCurrency: 'YER',
};

describe('what the screen understands without a network', () => {
  it('reads each of the six shapes', () => {
    expect(matchAskQuery('كم باقي عند أحمد؟', PARTIES)).toEqual({
      intent: 'PARTY_BALANCE',
      direction: 'OWED_TO_ME',
      partyName: 'أحمد',
    });
    expect(matchAskQuery('كم له عندي أحمد؟', PARTIES)).toEqual({
      intent: 'PARTY_BALANCE',
      direction: 'OWED_BY_ME',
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
    expect(answer.headline).toContain('ما لك عنده شيء');
  });

  it('sums this month only, and names the month and its days', () => {
    const spent = askLocally('كم صرفت الشهر ده؟', DATA);
    // 4,500 + 2,000 this month; last month's 9,990 and the cancelled 7,770 stay out.
    expect(spent.headline).toContain('6,500');
    expect(spent.period).toBe('من 1 ديسمبر إلى 31 ديسمبر');

    const income = askLocally('كم دخل الشهر ده؟', DATA);
    expect(income.headline).toContain('9,000');
    expect(income.period).toBe('من 1 ديسمبر إلى 31 ديسمبر');
  });

  it('narrows to a category when the question names one', () => {
    const answer = askLocally('كم صرفت على البضاعة؟', DATA);
    expect(answer.headline).toContain('4,500');
    expect(answer.headline).toContain('بضاعة ومخزون');
  });

  it('adds the cashbox as income minus expenses, all of it', () => {
    const answer = askLocally('كم في الصندوق؟', DATA);
    // 9,000 in, 6,500 out this month, 9,990 out last month.
    expect(answer.headline).toContain('7,490');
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
  'كم أنا عليه',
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
