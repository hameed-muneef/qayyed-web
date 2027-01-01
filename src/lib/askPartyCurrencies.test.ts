import { describe, expect, it } from 'vitest';
import type { LedgerEntry, Party } from '../domain/types';
import { minor } from '../domain/money';
import { answerAsk, type AskData } from './ask';

/**
 * One party holding a balance in two currencies.
 *
 * The figures are never added together, so the answer has to name each balance with its own currency and say plainly
 * that they are separate. Before this, «محمد باقي عليه 20,000 جنيه مصري» was followed by a bare second figure, which
 * reads as a breakdown of the first number rather than a second balance.
 */
const PARTY: Party = {
  id: 'p1',
  name: 'محمد',
  phone: null,
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
} as Party;

function debt(overrides: Partial<LedgerEntry>): LedgerEntry {
  return {
    id: 'e-1',
    reference: 'D-000001',
    type: 'DEBT',
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'EGP',
    amountMinor: minor(2_000_000),
    entryDate: '2026-12-20',
    dueDate: null,
    description: null,
    createdAt: 1,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'owner',
    purpose: '',
    ...overrides,
  } as LedgerEntry;
}

function book(entries: readonly LedgerEntry[], displayCurrency = 'YER'): AskData {
  return {
    today: '2027-01-01',
    cashRows: [],
    entries,
    parties: [PARTY],
    displayCurrency,
    openDebts: [],
  } as unknown as AskData;
}

describe('a party holding two currencies', () => {
  it('names each balance with its own currency and says they are separate', () => {
    const answer = answerAsk(
      { intent: 'PARTY_BALANCE', direction: 'OWED_TO_ME', partyName: 'محمد' },
      book([
        debt({}),
        debt({ id: 'e-2', reference: 'D-000002', currency: 'YER', amountMinor: minor(50_000) }),
      ]),
    );
    // The display currency leads, then the other one, then the sentence that keeps them apart.
    expect(answer.headline).toBe('محمد باقي عليه 500 ريال يمني');
    expect(answer.lines).toEqual(['20,000 جنيه مصري', 'كل عملة رصيد لوحده، وما في جمع بينهم.']);
  });

  it('says nothing about separate balances when the party holds one currency', () => {
    const answer = answerAsk(
      { intent: 'PARTY_BALANCE', direction: 'OWED_TO_ME', partyName: 'محمد' },
      book([debt({})]),
    );
    expect(answer.headline).toBe('محمد باقي عليه 20,000 جنيه مصري');
    expect(answer.lines).toEqual([]);
  });

  it('keeps the sentence when the way the money points is asked for explicitly', () => {
    const answer = answerAsk(
      { intent: 'PARTY_BALANCE', direction: 'OWED_TO_ME', directionStated: true, partyName: 'محمد' },
      book([
        debt({}),
        debt({ id: 'e-2', reference: 'D-000002', currency: 'YER', amountMinor: minor(50_000) }),
      ]),
    );
    expect(answer.lines).toContain('كل عملة رصيد لوحده، وما في جمع بينهم.');
  });
});
