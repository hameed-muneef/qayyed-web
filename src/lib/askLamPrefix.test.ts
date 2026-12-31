import { describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import type { LedgerEntry, Party } from '../domain/types';
import { askLocally, matchAskQuery, type AskData } from './ask';

/**
 * The little word in front of a name. A merchant says «كم باقي عليه لسالم» as readily as «كم باقي عليه يا سالم», and the
 * first was refused while the book held the figure. The preposition is not part of the name: it is read, then dropped.
 */

const TODAY = '2026-12-27';

const PARTY: Party = {
  id: 'p1',
  name: 'سالم',
  phone: null,
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
};

const OTHER: Party = {
  id: 'p2',
  name: 'سالم بن علي',
  phone: null,
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
};

function entry(overrides: Partial<LedgerEntry> & { side: 'RECEIVABLE' | 'PAYABLE' }): LedgerEntry {
  return {
    id: 'e1',
    reference: 'D-000001',
    type: 'DEBT',
    partyId: 'p1',
    currency: 'YER',
    amountMinor: minor(150_000),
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

function data(entries: readonly LedgerEntry[], parties: readonly Party[] = [PARTY]): AskData {
  return { today: TODAY, cashRows: [], entries, parties, displayCurrency: 'YER' };
}

describe('a name with a preposition in front of it', () => {
  it('answers «كم باقي عليه لسالم» where it used to refuse', () => {
    const answer = askLocally('كم باقي عليه لسالم', data([entry({ side: 'RECEIVABLE' })]));
    expect(answer.kind).toBe('answer');
    expect(answer.headline).toContain('باقي عليه');
    expect(answer.headline).toContain('1,500');
  });

  it('reads the other prepositions the same way', () => {
    for (const sentence of ['كم باقي عليه بسالم', 'كم باقي عليه ويا سالم', 'كم باقي عليه لسالم؟']) {
      const query = matchAskQuery(sentence, [PARTY]);
      expect(query?.intent, sentence).toBe('PARTY_BALANCE');
      expect(query?.partyName, sentence).toBe('سالم');
    }
  });

  it('still asks which customer when the prepositioned name fits two', () => {
    const query = matchAskQuery('كم باقي عليه لسالم', [PARTY, OTHER]);
    expect(query?.intent).toBe('PARTY_AMBIGUOUS');
    expect(askLocally('كم باقي عليه لسالم', data([entry({ side: 'RECEIVABLE' })], [PARTY, OTHER])).kind).toBe(
      'unknown',
    );
  });

  it('does not turn a word that merely starts with the letter into a name', () => {
    // «للبقالة» and «بالبضاعة» are not people, and nothing in the book should answer for them.
    expect(matchAskQuery('كم باقي عليه للبقالة', [PARTY])?.intent).not.toBe('PARTY_BALANCE');
    expect(askLocally('كم باقي عليه للبقالة', data([entry({ side: 'RECEIVABLE' })])).kind).toBe('unknown');
  });
});
