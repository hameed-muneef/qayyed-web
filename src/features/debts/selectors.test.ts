import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { Allocation, LedgerEntry } from '../../domain/types';
import {
  balancesByParty,
  debtRemaining,
  openDebts,
  partyBalances,
  paymentRemaining,
  statementOf,
} from './selectors';
import { statementReference } from './format';

const entry = (
  over: Partial<LedgerEntry> & Pick<LedgerEntry, 'id' | 'type' | 'amountMinor'>,
): LedgerEntry => ({
  reference: 'D-' + over.id,
  partyId: 'p1',
  side: 'RECEIVABLE',
  currency: 'YER',
  entryDate: '2026-12-01',
  dueDate: null,
  description: null,
  createdAt: 1,
  reversesEntryId: null,
  correctionOfId: null,
  actor: 'local',
  purpose: '',
  ...over,
});

const allocation = (
  over: Partial<Allocation> & Pick<Allocation, 'id' | 'paymentEntryId' | 'debtEntryId' | 'amountMinor'>,
): Allocation => ({
  createdAt: 1,
  voidedAt: null,
  origin: 'manual',
  ...over,
});

describe('balances', () => {
  const debt = entry({ id: 'd1', type: 'DEBT', amountMinor: minor(100_000) });
  const payment = entry({ id: 'p1', type: 'PAYMENT', amountMinor: minor(40_000) });

  it('a debt adds and a payment subtracts on the party account', () => {
    const rows = partyBalances([debt, payment], 'p1');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.side).toBe('RECEIVABLE');
    expect(rows[0]?.balance).toBe(60_000);
  });

  it('never adds two currencies together', () => {
    const inDollars = entry({ id: 'd2', type: 'DEBT', amountMinor: minor(500), currency: 'USD' });
    const rows = partyBalances([debt, inDollars], 'p1');
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.currency).sort()).toEqual(['USD', 'YER']);
  });

  it('a reversal takes the row out of the balance', () => {
    const reversal = entry({
      id: 'r1',
      type: 'REVERSAL',
      amountMinor: minor(100_000),
      reversesEntryId: 'd1',
      createdAt: 3,
    });
    const rows = partyBalances([debt, payment, reversal], 'p1');
    expect(rows[0]?.balance).toBe(-40_000);
  });

  it('groups every party at once', () => {
    const other = entry({ id: 'd9', type: 'DEBT', amountMinor: minor(10), partyId: 'p2' });
    const map = balancesByParty([debt, payment, other]);
    expect(map.get('p1')?.[0]?.balance).toBe(60_000);
    expect(map.get('p2')?.[0]?.balance).toBe(10);
  });
});

describe('statement', () => {
  it('runs a balance per account in date order', () => {
    const rows = statementOf(
      [
        entry({ id: 'a', type: 'DEBT', amountMinor: minor(100), entryDate: '2026-12-01', createdAt: 1 }),
        entry({ id: 'b', type: 'PAYMENT', amountMinor: minor(30), entryDate: '2026-12-05', createdAt: 2 }),
        entry({ id: 'c', type: 'DEBT', amountMinor: minor(20), entryDate: '2026-12-07', createdAt: 3 }),
      ],
      'p1',
    );
    expect(rows.map((row) => row.balance)).toEqual([100, 70, 90]);
  });

  it('marks a cancelled row without removing it', () => {
    const debt = entry({ id: 'a', type: 'DEBT', amountMinor: minor(100) });
    const reversal = entry({
      id: 'b',
      type: 'REVERSAL',
      amountMinor: minor(100),
      reversesEntryId: 'a',
      createdAt: 2,
    });
    const rows = statementOf([debt, reversal], 'p1');
    expect(rows).toHaveLength(2);
    expect(rows[0]?.reversed).toBe(true);
  });
});

describe('open debts and allocation remainders', () => {
  const debt = entry({ id: 'd1', type: 'DEBT', amountMinor: minor(100_000), entryDate: '2026-12-01' });
  const payment = entry({ id: 'p1', type: 'PAYMENT', amountMinor: minor(40_000) });
  const placed = allocation({
    id: 'a1',
    paymentEntryId: 'p1',
    debtEntryId: 'd1',
    amountMinor: minor(40_000),
  });

  it('a debt keeps only what is not covered yet', () => {
    expect(debtRemaining([debt, payment], [placed], 'd1')).toBe(60_000);
    expect(paymentRemaining([debt, payment], [placed], 'p1')).toBe(0);
  });

  it('a voided allocation gives both amounts back', () => {
    const voided = { ...placed, voidedAt: 10 };
    expect(debtRemaining([debt, payment], [voided], 'd1')).toBe(100_000);
    expect(paymentRemaining([debt, payment], [voided], 'p1')).toBe(40_000);
  });

  it('lists open debts oldest first, with the age in days', () => {
    const older = entry({ id: 'd0', type: 'DEBT', amountMinor: minor(500), entryDate: '2026-11-20' });
    const rows = openDebts([debt, older, payment], [placed], '2026-12-21');
    expect(rows.map((row) => row.entry.id)).toEqual(['d0', 'd1']);
    expect(rows[1]?.remaining).toBe(60_000);
    expect(rows[1]?.ageDays).toBe(20);
  });

  it('a debt whose date cannot be read has no age rather than zero days', () => {
    const broken = entry({ id: 'd9', type: 'DEBT', amountMinor: minor(700), entryDate: 'bad date' });
    const rows = openDebts([broken], [], '2026-12-21');
    expect(rows[0]?.ageDays).toBeNull();
    expect(rows[0]?.remaining).toBe(700);
  });

  it('a fully covered debt leaves the list, and a cancelled one never enters it', () => {
    const covered = allocation({
      id: 'a2',
      paymentEntryId: 'p1',
      debtEntryId: 'd1',
      amountMinor: minor(60_000),
    });
    expect(openDebts([debt, payment], [placed, covered], '2026-12-21')).toHaveLength(0);

    const reversal = entry({
      id: 'r1',
      type: 'REVERSAL',
      amountMinor: minor(500),
      reversesEntryId: 'd0',
      createdAt: 9,
    });
    const older = entry({ id: 'd0', type: 'DEBT', amountMinor: minor(500), entryDate: '2026-11-20' });
    expect(openDebts([debt, older, reversal], [], '2026-12-21').map((row) => row.entry.id)).toEqual(['d1']);
  });
});

describe('the statement number', () => {
  it('names one statement: the same sheet printed twice keeps its number', () => {
    const period = '2026-12-01 — 2026-12-20';
    expect(statementReference('party-nour', period, '2026-12-23')).toBe(
      statementReference('party-nour', period, '2026-12-23'),
    );
  });
  it('gives the same party another period its own number', () => {
    expect(statementReference('party-nour', '2026-12-01 — 2026-12-20', '2026-12-23')).not.toBe(
      statementReference('party-nour', '2026-11-01 — 2026-11-30', '2026-12-23'),
    );
  });
  it('changes with the day it is issued on', () => {
    expect(statementReference('party-nour', '2026-12-01 — 2026-12-20', '2026-12-23')).not.toBe(
      statementReference('party-nour', '2026-12-01 — 2026-12-20', '2026-12-24'),
    );
  });
});
