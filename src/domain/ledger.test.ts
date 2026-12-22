import { describe, expect, it } from 'vitest';
import { balanceOf, balancesOf, effectOf, indexEntries, liveEntries, reversedEntryIds } from './ledger';
import { minor } from './money';
import type { LedgerEntry } from './types';

function entry(over: Partial<LedgerEntry> & Pick<LedgerEntry, 'id' | 'type' | 'amountMinor'>): LedgerEntry {
  return {
    reference: 'R-' + over.id,
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'EGP',
    entryDate: '2026-12-01',
    dueDate: null,
    description: null,
    createdAt: 0,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'owner',
    purpose: '',
    ...over,
  };
}

describe('effectOf', () => {
  it('adds a debt, subtracts a payment, and mirrors a reversal', () => {
    const debt = entry({ id: 'd1', type: 'DEBT', amountMinor: minor(10000) });
    const payment = entry({ id: 'p1', type: 'PAYMENT', amountMinor: minor(2500) });
    const reversal = entry({ id: 'r1', type: 'REVERSAL', amountMinor: minor(10000), reversesEntryId: 'd1' });
    const index = indexEntries([debt, payment, reversal]);
    expect(effectOf(debt, index)).toBe(10000);
    expect(effectOf(payment, index)).toBe(-2500);
    expect(effectOf(reversal, index)).toBe(-10000);
  });

  it('refuses a reversal that does not name its target', () => {
    const reversal = entry({ id: 'r1', type: 'REVERSAL', amountMinor: minor(10000) });
    expect(() => effectOf(reversal, indexEntries([reversal]))).toThrow(/reverses/);
  });

  it('refuses a reversal whose target is missing', () => {
    const reversal = entry({ id: 'r1', type: 'REVERSAL', amountMinor: minor(1), reversesEntryId: 'gone' });
    expect(() => effectOf(reversal, indexEntries([reversal]))).toThrow(/not here/);
  });

  it('refuses a reversal of a reversal', () => {
    const debt = entry({ id: 'd1', type: 'DEBT', amountMinor: minor(100) });
    const first = entry({ id: 'r1', type: 'REVERSAL', amountMinor: minor(100), reversesEntryId: 'd1' });
    const second = entry({ id: 'r2', type: 'REVERSAL', amountMinor: minor(100), reversesEntryId: 'r1' });
    expect(() => effectOf(second, indexEntries([debt, first, second]))).toThrow(/another reversal/);
  });
});

describe('balanceOf', () => {
  it('sums one account and ignores the others', () => {
    const entries = [
      entry({ id: 'd1', type: 'DEBT', amountMinor: minor(50000) }),
      entry({ id: 'p1', type: 'PAYMENT', amountMinor: minor(20000) }),
      entry({ id: 'd2', type: 'DEBT', amountMinor: minor(90000), partyId: 'p2' }),
      entry({ id: 'd3', type: 'DEBT', amountMinor: minor(7000), side: 'PAYABLE' }),
      entry({ id: 'd4', type: 'DEBT', amountMinor: minor(1100), currency: 'USD' }),
    ];
    expect(balanceOf(entries, { partyId: 'p1', side: 'RECEIVABLE', currency: 'EGP' })).toBe(30000);
    expect(balanceOf(entries, { partyId: 'p2', side: 'RECEIVABLE', currency: 'EGP' })).toBe(90000);
    expect(balanceOf(entries, { partyId: 'p1', side: 'PAYABLE', currency: 'EGP' })).toBe(7000);
    expect(balanceOf(entries, { partyId: 'p1', side: 'RECEIVABLE', currency: 'USD' })).toBe(1100);
  });

  it('returns zero for an account with no rows', () => {
    expect(balanceOf([], { partyId: 'nobody', side: 'RECEIVABLE', currency: 'EGP' })).toBe(0);
  });

  it('cancels a debt by its reversal exactly once', () => {
    const entries = [
      entry({ id: 'd1', type: 'DEBT', amountMinor: minor(50000) }),
      entry({ id: 'r1', type: 'REVERSAL', amountMinor: minor(50000), reversesEntryId: 'd1' }),
    ];
    expect(balanceOf(entries, { partyId: 'p1', side: 'RECEIVABLE', currency: 'EGP' })).toBe(0);
  });
});

describe('balancesOf and live rows', () => {
  it('groups by party, side and currency', () => {
    const entries = [
      entry({ id: 'd1', type: 'DEBT', amountMinor: minor(100) }),
      entry({ id: 'd2', type: 'DEBT', amountMinor: minor(200) }),
      entry({ id: 'd3', type: 'DEBT', amountMinor: minor(300), side: 'PAYABLE' }),
    ];
    const balances = balancesOf(entries);
    expect(balances).toHaveLength(2);
    const receivable = balances.find((b) => b.account.side === 'RECEIVABLE');
    expect(receivable?.balance).toBe(300);
  });

  it('lists the rows a reversal cancels', () => {
    const entries = [
      entry({ id: 'd1', type: 'DEBT', amountMinor: minor(100) }),
      entry({ id: 'r1', type: 'REVERSAL', amountMinor: minor(100), reversesEntryId: 'd1' }),
    ];
    expect([...reversedEntryIds(entries)]).toEqual(['d1']);
    expect(liveEntries(entries).map((e) => e.id)).toEqual(['r1']);
  });
});
