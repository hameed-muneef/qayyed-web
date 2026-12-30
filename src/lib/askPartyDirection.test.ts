import { describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import type { LedgerEntry, Party } from '../domain/types';
import { askLocally, matchAskQuery, type AskData } from './ask';

/**
 * Which way a party's balance points.
 *
 * The way is a property of the account, not of the phrasing: a payable debt is never printed as money owed to the
 * merchant. Two accounts that point opposite ways in two currencies cannot be read as one sum, and no default side is
 * ever picked for the merchant — the answer is the question.
 */

const TODAY = '2026-12-27';

const PARTY: Party = {
  id: 'p1',
  name: 'سالم',
  phone: null,
  isCustomer: true,
  isSupplier: true,
  archivedAt: null,
  createdAt: 1,
};

function entry(
  overrides: Partial<LedgerEntry> & { id: string; side: 'RECEIVABLE' | 'PAYABLE' },
): LedgerEntry {
  return {
    reference: 'D-' + overrides.id,
    type: 'DEBT',
    partyId: 'p1',
    currency: 'YER',
    amountMinor: minor(0),
    entryDate: TODAY,
    dueDate: null,
    description: null,
    createdAt: 1,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'user',
    purpose: '',
    ...overrides,
  } as LedgerEntry;
}

function data(entries: readonly LedgerEntry[]): AskData {
  return {
    today: TODAY,
    cashRows: [],
    entries,
    parties: [PARTY],
    displayCurrency: 'YER',
  };
}

// «حساب سالم كم وصل» names the person and asks about the account without saying which way the money goes.
const ASKS_THE_ACCOUNT = 'حساب سالم كم وصل';

describe('the way a party balance points', () => {
  it('is read as a party balance with no side stated', () => {
    const query = matchAskQuery(ASKS_THE_ACCOUNT, [PARTY]);
    expect(query?.intent).toBe('PARTY_BALANCE');
    expect(query?.partyName).toBe('سالم');
    expect(query?.directionStated).not.toBe(true);
  });

  it('prints a receivable as money owed to the merchant', () => {
    const answer = askLocally(
      ASKS_THE_ACCOUNT,
      data([entry({ id: 'e1', side: 'RECEIVABLE', amountMinor: minor(150_000) })]),
    );
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('باقي عليه');
    expect(answer.headline).not.toContain('له عندك');
    expect(answer.headline).toContain('1,500');
  });

  it('prints a payable as money the merchant owes, never as a receivable', () => {
    const answer = askLocally(
      ASKS_THE_ACCOUNT,
      data([entry({ id: 'e1', side: 'PAYABLE', amountMinor: minor(80_000) })]),
    );
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('له عندك');
    expect(answer.headline).not.toContain('باقي عليه');
    expect(answer.headline).toContain('800');
  });

  it('reads both accounts in one currency off their net, on the side the figure points', () => {
    const owedToMe = askLocally(
      ASKS_THE_ACCOUNT,
      data([
        entry({ id: 'e1', side: 'RECEIVABLE', amountMinor: minor(200_000) }),
        entry({ id: 'e2', side: 'PAYABLE', amountMinor: minor(50_000) }),
      ]),
    );
    expect(owedToMe.headline).toContain('باقي عليه');
    expect(owedToMe.headline).toContain('1,500');

    const owedByMe = askLocally(
      ASKS_THE_ACCOUNT,
      data([
        entry({ id: 'e1', side: 'RECEIVABLE', amountMinor: minor(50_000) }),
        entry({ id: 'e2', side: 'PAYABLE', amountMinor: minor(200_000) }),
      ]),
    );
    expect(owedByMe.headline).toContain('له عندك');
    expect(owedByMe.headline).toContain('1,500');
  });

  it('asks which account when two currencies point opposite ways, instead of adding them', () => {
    // A receivable in riyals and a payable in dollars are two accounts in two monies. Their sum names no direction.
    const answer = askLocally(
      ASKS_THE_ACCOUNT,
      data([
        entry({ id: 'e1', side: 'RECEIVABLE', currency: 'YER', amountMinor: minor(100_000) }),
        entry({ id: 'e2', side: 'PAYABLE', currency: 'USD', amountMinor: minor(5_000) }),
      ]),
    );
    expect(answer.kind).toBe('unknown');
    expect(answer.headline).toContain('اتجاهين');
    expect(answer.headline).toContain('ريال يمني');
    expect(answer.headline).toContain('دولار');
    expect(answer.headline).toContain('أي حساب تقصد');
    expect(answer.headline).not.toContain('باقي عليه');
  });

  it('answers on the side the sentence itself named, whatever the account points to', () => {
    const both = data([
      entry({ id: 'e1', side: 'RECEIVABLE', amountMinor: minor(100_000) }),
      entry({ id: 'e2', side: 'PAYABLE', amountMinor: minor(30_000) }),
    ]);
    const owedByMe = askLocally('كم له عندي يا سالم', both);
    expect(owedByMe.kind).toBe('answer');
    expect(owedByMe.headline).toContain('له عندك');
    expect(owedByMe.headline).toContain('300');

    const owedToMe = askLocally('كم باقي عليه يا سالم', both);
    expect(owedToMe.kind).toBe('answer');
    expect(owedToMe.headline).toContain('باقي عليه');
    expect(owedToMe.headline).toContain('1,000');
  });
});
