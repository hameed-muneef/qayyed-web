import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { Allocation, LedgerEntry } from '../../domain/types';
import { heldByParty, walletBalances, walletTotals } from './wallet';

const entry = (over: Partial<LedgerEntry>): LedgerEntry =>
  ({
    id: 'x',
    reference: 'X-1',
    type: 'PAYMENT',
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: minor(0),
    entryDate: '2026-12-01',
    dueDate: null,
    description: null,
    createdAt: 1,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'owner',
    purpose: '',
    ...over,
  }) as LedgerEntry;

const allocation = (over: Partial<Allocation>): Allocation =>
  ({
    id: 'a1',
    paymentEntryId: 'pay',
    debtEntryId: 'debt',
    amountMinor: minor(0),
    createdAt: 2,
    voidedAt: null,
    origin: 'wallet',
    ...over,
  }) as Allocation;

describe('walletBalances', () => {
  it('holds a deposit that was not spread over any debt', () => {
    const balances = walletBalances(
      [entry({ id: 'pay', amountMinor: minor(50_000), purpose: 'wallet_deposit' })],
      [],
    );
    expect(balances).toHaveLength(1);
    expect(balances[0]?.balance).toBe(50_000);
  });

  it('keeps only what a spread did not use', () => {
    const pay = entry({ id: 'pay', amountMinor: minor(50_000), purpose: 'wallet_deposit' });
    const debt = entry({ id: 'debt', type: 'DEBT', amountMinor: minor(30_000) });
    const balances = walletBalances([pay, debt], [allocation({ amountMinor: minor(30_000) })]);
    expect(balances[0]?.balance).toBe(20_000);
  });

  it('holds the unused part of a hand-made payment too', () => {
    const balances = walletBalances([entry({ id: 'pay', amountMinor: minor(15_000) })], []);
    expect(balances[0]?.balance).toBe(15_000);
  });

  it('never mixes two currencies', () => {
    const balances = walletBalances(
      [
        entry({ id: 'a', amountMinor: minor(10_000) }),
        entry({ id: 'b', amountMinor: minor(5_000), currency: 'USD' }),
      ],
      [],
    );
    expect(balances.map((row) => row.currency).sort()).toEqual(['USD', 'YER']);
  });
});

describe('walletTotals', () => {
  it('adds the positive balances of one side and currency', () => {
    const balances = walletBalances(
      [
        entry({ id: 'a', amountMinor: minor(10_000), partyId: 'p1' }),
        entry({ id: 'b', amountMinor: minor(5_000), partyId: 'p2' }),
      ],
      [],
    );
    expect(walletTotals(balances)).toEqual([{ side: 'RECEIVABLE', currency: 'YER', total: 15_000 }]);
  });

  it('leaves a settled person out', () => {
    const pay = entry({ id: 'pay', amountMinor: minor(10_000) });
    const debt = entry({ id: 'debt', type: 'DEBT', amountMinor: minor(10_000) });
    const balances = walletBalances([pay, debt], [allocation({ amountMinor: minor(10_000) })]);
    expect(walletTotals(balances)).toEqual([]);
  });
});

describe('heldByParty', () => {
  it('gives one person their own held balances only', () => {
    const balances = walletBalances(
      [
        entry({ id: 'a', amountMinor: minor(10_000), partyId: 'p1' }),
        entry({ id: 'b', amountMinor: minor(5_000), partyId: 'p2' }),
      ],
      [],
    );
    expect(heldByParty(balances, 'p1').map((row) => row.balance)).toEqual([10_000]);
  });
});
