import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { LedgerEntry, Party } from '../../domain/types';
import type { AskData } from '../../lib/ask';
import { resolveAskTurn } from './askTurn';

/**
 * The two sides of the book, asked in the merchant's own words.
 *
 * «كم لك عند الناس» asks what people owe him; «كم عليك للناس» asks what he owes. On a book where the two sides differ,
 * an answer that carries the other side's figure is not a near miss: it is the merchant telling a supplier he is owed
 * money, or telling himself he owes what is actually his.
 */

const TODAY = '2026-12-26';

function party(id: string, name: string): Party {
  return { id, name, phone: null, isCustomer: true, isSupplier: false, archivedAt: null, createdAt: 1 };
}

function entry(
  id: string,
  partyId: string,
  side: 'RECEIVABLE' | 'PAYABLE',
  amount: number,
  currency = 'YER',
): LedgerEntry {
  return {
    id,
    reference: 'D-1',
    type: 'DEBT',
    partyId,
    side,
    currency,
    amountMinor: minor(amount * 100),
    entryDate: TODAY,
    dueDate: null,
    description: null,
    createdAt: 1,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'user',
    purpose: '',
  } as unknown as LedgerEntry;
}

/** Receivables 657,700 YER + 1,200 USD; payables 453,000 YER + 300 USD: the two sides cannot be confused. */
function book(): AskData {
  const parties = [
    party('r1', 'عميل أحمد'),
    party('r2', 'عميل سالم'),
    party('r3', 'عميل ناصر'),
    party('p1', 'مورد علي'),
    party('p2', 'مورد فهد'),
    party('p3', 'مورد خالد'),
  ];
  const entries = [
    entry('r1d', 'r1', 'RECEIVABLE', 600_000),
    entry('r2d', 'r2', 'RECEIVABLE', 57_700),
    entry('r3d', 'r3', 'RECEIVABLE', 1_200, 'USD'),
    entry('p1d', 'p1', 'PAYABLE', 400_000),
    entry('p2d', 'p2', 'PAYABLE', 53_000),
    entry('p3d', 'p3', 'PAYABLE', 300, 'USD'),
  ];
  return {
    today: TODAY,
    parties,
    entries,
    cashRows: [],
    displayCurrency: 'YER',
  } as unknown as AskData;
}

function ask(question: string): string {
  const turn = resolveAskTurn({
    question,
    context: { topic: 'none' } as never,
    data: book(),
  });
  return [turn.reply.headline, ...(turn.reply.lines ?? [])].join(' | ');
}

describe('asking each side of the book', () => {
  it('answers «كم لك عند الناس» with what people owe, in every currency', () => {
    const answer = ask('كم لك عند الناس');
    expect(answer).toContain('657,700');
    expect(answer).toContain('1,200');
    // The other side's figure has no business in this answer.
    expect(answer).not.toContain('453,000');
    expect(answer).not.toContain('300 دولار');
  });

  it('answers «كم عليك للناس» with what the merchant owes', () => {
    const answer = ask('كم عليك للناس');
    expect(answer).toContain('453,000');
    expect(answer).toContain('300');
    expect(answer).not.toContain('657,700');
  });

  it('keeps «كم لي عند الناس» on the same side as «كم لك»', () => {
    const answer = ask('كم لي عند الناس');
    expect(answer).toContain('657,700');
    expect(answer).not.toContain('453,000');
  });
});
