import { describe, expect, it } from 'vitest';
import { askLocally, matchAskQuery, type AskData } from './ask';
import type { Party } from '../domain/types';

/**
 * A spoken first name against the book's full names. One match answers; two matches ask which customer, because
 * answering about the wrong one changes a balance.
 */
function bookWith(names: readonly string[]): AskData {
  const parties: Party[] = names.map((name, index) => ({
    id: 'p' + String(index),
    name,
    phone: null,
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 0,
  }));
  return {
    today: '2026-12-27',
    cashRows: [],
    entries: [],
    parties,
    displayCurrency: 'YER',
  };
}

describe('a first name against the book', () => {
  it('answers when exactly one customer carries that given name', () => {
    const data = bookWith(['أحمد الحميري', 'أبو أحمد', 'سالم بن علي']);
    const query = matchAskQuery('باقي عند أحمد كام؟', data.parties);
    expect(query?.intent).toBe('PARTY_BALANCE');
    expect(query?.partyName).toBe('أحمد الحميري');
  });

  it('asks which customer when two of them share the given name', () => {
    const data = bookWith(['أحمد الحميري', 'أحمد العمري']);
    const query = matchAskQuery('باقي عند أحمد كام؟', data.parties);
    expect(query?.intent).toBe('PARTY_AMBIGUOUS');
    const answer = askLocally('باقي عند أحمد كام؟', data);
    expect(answer.kind).toBe('unknown');
    expect(answer.headline).toContain('أحمد الحميري');
    expect(answer.headline).toContain('أحمد العمري');
  });

  it('does not turn an aggregate question into a party question', () => {
    const data = bookWith(['أحمد الحميري', 'سالم بن علي']);
    // «كم صرفت على البضاعة» contains no name, and «كم عليّ للموردين» is about payables, not about a customer.
    expect(matchAskQuery('كم صرفت على البضاعة كام؟', data.parties)?.intent).toBe('MONTH_SPENT');
  });
});
