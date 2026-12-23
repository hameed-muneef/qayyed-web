import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { Allocation, LedgerEntry, Party } from '../../domain/types';
import type { OpenDebt } from '../debts/public';
import { collectionByParty, recentMovements, summaryByCurrency } from './summary';

function entry(over: Partial<LedgerEntry> & { readonly id: string }): LedgerEntry {
  return {
    reference: 'D-' + over.id,
    type: 'DEBT',
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'EGP',
    amountMinor: minor(10_000),
    entryDate: '2026-12-01',
    dueDate: null,
    description: null,
    createdAt: 1,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'merchant',
    purpose: '',
    ...over,
  };
}

function party(over: Partial<Party> & { readonly id: string }): Party {
  return {
    name: 'أحمد',
    phone: null,
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 1,
    ...over,
  };
}

function openDebt(row: LedgerEntry, remaining: number, ageDays: number, overdue = false): OpenDebt {
  return {
    entry: row,
    allocated: minor(row.amountMinor - remaining),
    remaining: minor(remaining),
    ageDays,
    overdue,
  };
}

describe('summaryByCurrency', () => {
  it('keeps each currency on its own row and never adds two together', () => {
    const rows = summaryByCurrency([
      entry({ id: 'a', amountMinor: minor(10_000) }),
      entry({ id: 'b', side: 'PAYABLE', amountMinor: minor(4_000) }),
      entry({ id: 'c', currency: 'USD', amountMinor: minor(50_000) }),
    ]);

    expect(rows.map((row) => row.currency)).toEqual(['EGP', 'USD']);
    expect(rows[0]).toMatchObject({ receivable: 10_000, payable: 4_000, net: 6_000 });
    expect(rows[1]).toMatchObject({ receivable: 50_000, payable: 0, net: 50_000 });
  });

  it('subtracts a payment from the side it was taken on', () => {
    const rows = summaryByCurrency([
      entry({ id: 'a', amountMinor: minor(10_000) }),
      entry({ id: 'b', type: 'PAYMENT', amountMinor: minor(10_000) }),
    ]);
    expect(rows).toEqual([]);
  });

  it('keeps both sides of a currency that nets to nothing: they are two real figures', () => {
    const rows = summaryByCurrency([
      entry({ id: 'a', amountMinor: minor(10_000) }),
      entry({ id: 'b', side: 'PAYABLE', amountMinor: minor(10_000) }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ currency: 'EGP', receivable: 10_000, payable: 10_000, net: 0 });
  });

  it('a reversal takes its row back out of the total', () => {
    const rows = summaryByCurrency([
      entry({ id: 'a', amountMinor: minor(10_000) }),
      entry({ id: 'b', type: 'REVERSAL', reversesEntryId: 'a', amountMinor: minor(10_000) }),
    ]);
    expect(rows).toEqual([]);
  });
});

describe('collectionByParty', () => {
  const people = [
    party({ id: 'p1', name: 'أحمد' }),
    party({ id: 'p2', name: 'سامي' }),
    party({ id: 'p3', name: 'شركة اليمن', isCustomer: false, isSupplier: true }),
  ];

  it('groups a person’s debts into one row per currency, oldest first', () => {
    const rows = collectionByParty(
      [
        openDebt(entry({ id: 'a', partyId: 'p1', entryDate: '2026-12-01' }), 6_000, 22),
        openDebt(entry({ id: 'b', partyId: 'p1', entryDate: '2026-11-01' }), 2_000, 52, true),
        openDebt(entry({ id: 'c', partyId: 'p1', currency: 'USD' }), 5_000, 3),
        openDebt(entry({ id: 'd', partyId: 'p2' }), 9_000, 9),
      ],
      people,
    );

    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      partyId: 'p1',
      partyName: 'أحمد',
      currency: 'EGP',
      remaining: 8_000,
      debts: 2,
      oldestAgeDays: 52,
      overdue: true,
    });
    expect(rows[1]).toMatchObject({ partyId: 'p2', currency: 'EGP', remaining: 9_000, overdue: false });
    expect(rows[2]).toMatchObject({ partyId: 'p1', currency: 'USD', remaining: 5_000 });
  });

  it('leaves a payable debt out: that is money to pay, not money to collect', () => {
    const rows = collectionByParty(
      [openDebt(entry({ id: 'a', partyId: 'p3', side: 'PAYABLE' }), 4_000, 5)],
      people,
    );
    expect(rows).toEqual([]);
  });

  it('keeps the row of a party the book can no longer name, rather than dropping the money', () => {
    const rows = collectionByParty([openDebt(entry({ id: 'a', partyId: 'gone' }), 4_000, 5)], people);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.partyName).toBe('');
  });
});

describe('recentMovements', () => {
  const people = [party({ id: 'p1', name: 'أحمد' })];

  it('shows the newest row first and stops at the limit', () => {
    const rows = recentMovements(
      [entry({ id: 'a', createdAt: 1 }), entry({ id: 'b', createdAt: 3 }), entry({ id: 'c', createdAt: 2 })],
      people,
      [],
      2,
    );
    expect(rows.map((row) => row.entry.id)).toEqual(['b', 'c']);
    expect(rows[0]?.partyName).toBe('أحمد');
  });

  it('marks a row a reversal cancels, and counts only live allocations', () => {
    const rows = recentMovements(
      [
        entry({ id: 'a', createdAt: 1, amountMinor: minor(10_000) }),
        entry({ id: 'r', type: 'REVERSAL', reversesEntryId: 'a', createdAt: 2, amountMinor: minor(10_000) }),
        entry({ id: 'p', type: 'PAYMENT', createdAt: 3, amountMinor: minor(4_000) }),
      ],
      people,
      [
        allocation({ id: 'x', debtEntryId: 'a', amountMinor: minor(4_000) }),
        allocation({ id: 'y', debtEntryId: 'a', amountMinor: minor(1_000), voidedAt: 5 }),
      ],
    );

    const byId = new Map(rows.map((row) => [row.entry.id, row]));
    expect(byId.get('a')?.cancelled).toBe(true);
    expect(byId.get('a')?.allocated).toBe(4_000);
    expect(byId.get('p')?.allocated).toBe(0);
    expect(rows[0]?.entry.id).toBe('p');
  });

  it('does not count an allocation whose payment was reversed', () => {
    const rows = recentMovements(
      [
        entry({ id: 'a', createdAt: 1 }),
        entry({ id: 'p', type: 'PAYMENT', createdAt: 2, amountMinor: minor(4_000) }),
        entry({ id: 'r', type: 'REVERSAL', reversesEntryId: 'p', createdAt: 3, amountMinor: minor(4_000) }),
      ],
      people,
      [allocation({ id: 'x', paymentEntryId: 'p', debtEntryId: 'a', amountMinor: minor(4_000) })],
    );
    expect(rows.find((row) => row.entry.id === 'a')?.allocated).toBe(0);
  });
});

function allocation(over: Partial<Allocation> & { readonly id: string }): Allocation {
  return {
    paymentEntryId: 'p',
    debtEntryId: 'a',
    amountMinor: minor(0),
    createdAt: 1,
    voidedAt: null,
    origin: 'manual',
    ...over,
  };
}
