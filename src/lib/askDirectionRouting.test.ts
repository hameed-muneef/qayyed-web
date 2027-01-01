import { describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import type { LedgerEntry, Party } from '../domain/types';
import { askLocally, type AskData } from './ask';

/**
 * Where the query-direction layer lands: the three answers it produces, and the two questions it must leave alone.
 *
 * The layer is called last in matchAskQuery, so it can only fill a refusal. These cases pin both halves of that: what it
 * answers, and what it declines so an existing refusal stays a refusal.
 */

const TODAY = '2026-12-26';

function party(id: string, name: string): Party {
  return { id, name, phone: null, isCustomer: true, isSupplier: false, archivedAt: null, createdAt: 1 };
}

function entry(
  overrides: Partial<LedgerEntry> & { partyId: string; side: 'RECEIVABLE' | 'PAYABLE' },
): LedgerEntry {
  return {
    id: overrides.id ?? 'e1',
    reference: 'D-000001',
    type: overrides.type ?? 'DEBT',
    partyId: overrides.partyId,
    side: overrides.side,
    currency: 'YER',
    amountMinor: overrides.amountMinor ?? minor(0),
    entryDate: TODAY,
    dueDate: null,
    description: null,
    createdAt: 1,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'user',
    purpose: '',
  } as LedgerEntry;
}

// Ahmed 12,000 after his payment, Salem 3,000: 15,000 owed to the merchant, 5,000 owed by him.
const BOOK: AskData = {
  today: TODAY,
  parties: [party('p1', 'أحمد'), party('p2', 'سالم'), party('p3', 'أبو أحمد')],
  entries: [
    entry({ id: 'd1', partyId: 'p1', side: 'RECEIVABLE', amountMinor: minor(2_000_000) }),
    entry({ id: 'pay1', partyId: 'p1', side: 'RECEIVABLE', type: 'PAYMENT', amountMinor: minor(800_000) }),
    entry({ id: 'd2', partyId: 'p2', side: 'RECEIVABLE', amountMinor: minor(300_000) }),
    entry({ id: 'd3', partyId: 'p3', side: 'PAYABLE', amountMinor: minor(500_000) }),
  ],
  cashRows: [],
  displayCurrency: 'YER',
};

const NO_PAYABLES: AskData = { ...BOOK, entries: BOOK.entries.filter((row) => row.side !== 'PAYABLE') };

// The same book with one debt in a second currency, so a net has to be said twice.
const TWO_CURRENCIES: AskData = {
  ...BOOK,
  entries: [
    ...BOOK.entries,
    {
      ...entry({ id: 'd8', partyId: 'p1', side: 'RECEIVABLE', amountMinor: minor(2_000_000) }),
      currency: 'EGP',
    },
  ],
};

const OWING_MORE: AskData = {
  ...BOOK,
  entries: [
    ...NO_PAYABLES.entries,
    entry({ id: 'd4', partyId: 'p3', side: 'PAYABLE', amountMinor: minor(5_000_000) }),
  ],
};

describe('what he will see when he asks which way the money runs', () => {
  it('answers «كم لي عند الناس» on the receivables side and says the direction in words', () => {
    const answer = askLocally('كم لي عند الناس؟', BOOK);
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('لك عند الناس');
    expect(answer.headline).toContain('15,000');
    expect(answer.period).toBe('حتى اليوم');
  });

  it('answers «كم عليّ للناس» on the payables side and says the direction in words', () => {
    const answer = askLocally('كم عليّ للناس؟', BOOK);
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('عليك للناس');
    expect(answer.headline).toContain('5,000');
    expect(answer.period).toBe('حتى اليوم');
  });

  it('reads «كم لي» alone as the whole book, not as a person it has to ask about', () => {
    expect(askLocally('كم لي؟', BOOK).headline).toContain('لك عند الناس');
    expect(askLocally('كم علي؟', BOOK).headline).toContain('عليك للناس');
  });

  it('prints the three figures when one sentence names both sides, with the net and its direction', () => {
    const answer = askLocally('كم لي عند الناس وكم علي للناس؟', BOOK);
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('الصافي');
    expect(answer.headline).toContain('10,000');
    expect(answer.headline).toContain('فائض لك');
    expect(answer.lines.join('\n')).toContain('لك عليه: 15,000');
    expect(answer.lines.join('\n')).toContain('له عندك: 5,000');
  });

  it('says «عجز عليك» when what he owes is the larger side', () => {
    const answer = askLocally('كم لي وكم علي؟', OWING_MORE);
    expect(answer.headline).toContain('عجز عليك');
    // 50,000 owed by him against 15,000 owed to him: a 35,000 deficit, printed without a sign.
    expect(answer.headline).toContain('35,000');
  });

  it('prints a side that is zero instead of hiding the line', () => {
    const answer = askLocally('كم لي وكم علي؟', NO_PAYABLES);
    expect(answer.lines.join('\n')).toContain('له عندك: 0');
  });
});

describe('what the layer must leave alone', () => {
  it('keeps «كم باقي عند خالد» refused: it reads a side, it never supplies a party', () => {
    expect(askLocally('كم باقي عند خالد؟', BOOK).kind).toBe('unknown');
  });

  it('keeps «كم له عندي» refused: the bare pronoun asks which person, not how much', () => {
    expect(askLocally('كم له عندي؟', BOOK).kind).toBe('unknown');
  });

  it('answers «كم لي عند أحمد» as that person’s balance, not as a whole-book total', () => {
    const answer = askLocally('كم لي عند أحمد؟', BOOK);
    expect(answer.headline).toContain('أحمد');
    expect(answer.headline).toContain('12,000');
    expect(answer.headline).not.toContain('الناس');
  });
});

// The book with a customer who is called «علي», which is the trap his specification names.
const ALI_BOOK: AskData = {
  ...BOOK,
  parties: [...BOOK.parties, party('p4', 'علي')],
  entries: [
    ...BOOK.entries,
    entry({ id: 'd4', partyId: 'p4', side: 'RECEIVABLE', amountMinor: minor(100_000) }),
    entry({ id: 'd5', partyId: 'p4', side: 'PAYABLE', amountMinor: minor(400_000) }),
  ],
};

describe('a person named and no side, which his §5 answers with all three', () => {
  it('answers «حساب أحمد» with his three figures rather than refusing', () => {
    const answer = askLocally('حساب أحمد', BOOK);
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('أحمد');
    expect(answer.headline).toContain('الصافي');
    expect(answer.lines.join('\n')).toContain('لك عليه: 12,000');
    // He owes Ahmed nothing, and the line says zero instead of disappearing.
    expect(answer.lines.join('\n')).toContain('له عندك: 0');
  });

  it('says «عليك» when the person is owed more than he owes him', () => {
    const answer = askLocally('حساب أبو أحمد', BOOK);
    expect(answer.headline).toContain('عليك');
    expect(answer.lines.join('\n')).toContain('لك عليه: 0');
    expect(answer.lines.join('\n')).toContain('له عندك: 5,000');
  });

  it('keeps «رصيد خالد» refused, because the book does not hold him', () => {
    expect(askLocally('رصيد خالد', BOOK).kind).toBe('unknown');
  });

  it('does not let a customer called «علي» hijack «كم علي ديون»', () => {
    const answer = askLocally('كم علي ديون', ALI_BOOK);
    expect(answer.headline).toContain('عليك للناس');
    expect(answer.headline).not.toContain('علي ');
  });

  it('answers «كم عليّ للموردين» on the payables side, the line from his own set', () => {
    expect(askLocally('كم عليّ للموردين', BOOK).headline).toContain('عليك للناس');
  });
});

// A book whose only debt is in another currency: the display currency has no rows at all.
const EGP_ONLY: AskData = {
  ...BOOK,
  entries: [entry({ id: 'd9', partyId: 'p1', side: 'RECEIVABLE', amountMinor: minor(2_000_000) })].map(
    (row) => ({
      ...row,
      currency: 'EGP',
    }),
  ),
};

describe('the net never adds two currencies together', () => {
  it('names the currency the net was computed in, not the display currency with no rows', () => {
    // The phone found this one: «الصافي: 0 ريال يمني الحسابات متوازنة» beside «لك عليه: 20,000 جنيه مصري».
    const answer = askLocally('كم لي وكم علي', EGP_ONLY);
    expect(answer.headline).toContain('جنيه مصري');
    expect(answer.headline).toContain('20,000');
    expect(answer.headline).not.toContain('متوازنة');
  });

  it('prints a second currency on its own net line rather than folding it into the first', () => {
    const answer = askLocally('كم لي وكم علي', TWO_CURRENCIES);
    expect(answer.headline).toContain('10,000');
    expect(answer.headline).toContain('ريال يمني');
    expect(answer.lines.join('\n')).toContain('الصافي بعملة أخرى (جنيه مصري)');
  });
});

// The same book with money going the other way to أحمد as well: a collection from him and a settlement to him.
const BOTH_WAYS: AskData = {
  ...BOOK,
  entries: [
    ...BOOK.entries,
    entry({ id: 'd6', partyId: 'p1', side: 'PAYABLE', amountMinor: minor(400_000) }),
    entry({ id: 'p7', partyId: 'p1', side: 'PAYABLE', type: 'PAYMENT', amountMinor: minor(100_000) }),
  ],
};

describe('a movement sentence with no asking word', () => {
  it('answers «أحمد دفع لي» as the collection from him, not as his three figures', () => {
    // His §4 lists «دفع لي» as a movement word with no «كم» condition, so the sentence alone is the question.
    const answer = askLocally('أحمد دفع لي', BOTH_WAYS);
    expect(answer.headline).toContain('استلمت من أحمد');
    expect(answer.headline).toContain('8,000');
    expect(answer.lines.join('\n')).toContain('هذا تحصيل من العميل، مو إيراد.');
  });

  it('answers «دفعت لأحمد» as the settlement to him, with its own line', () => {
    const answer = askLocally('دفعت لأحمد', BOTH_WAYS);
    expect(answer.headline).toContain('دفعت لأحمد');
    expect(answer.headline).toContain('1,000');
    expect(answer.lines.join('\n')).toContain('هذا سداد لمورد، مو مصروف.');
  });

  it('still answers a party question that names no movement', () => {
    // The widening must not swallow the questions the party path answers.
    expect(askLocally('حساب أحمد', BOTH_WAYS).headline).toContain('الصافي');
    expect(askLocally('كم باقي عند أحمد', BOTH_WAYS).headline).toContain('باقي عليه');
  });
});
