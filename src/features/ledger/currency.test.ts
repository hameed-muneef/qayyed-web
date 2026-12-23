import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { LedgerEntry } from '../../domain/types';
import { currenciesInUse, resolveOpeningCurrency } from './currency';

const KNOWN = ['YER', 'EGP', 'USD'];

function entry(over: Partial<LedgerEntry> & { readonly id: string }): LedgerEntry {
  return {
    reference: 'D-' + over.id,
    type: 'DEBT',
    partyId: 'p1',
    side: 'RECEIVABLE',
    currency: 'EGP',
    amountMinor: minor(100),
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

describe('currenciesInUse', () => {
  it('lists the currencies the book wrote in, the most recent first', () => {
    expect(
      currenciesInUse([
        entry({ id: 'a', currency: 'EGP', createdAt: 1 }),
        entry({ id: 'b', currency: 'USD', createdAt: 3 }),
        entry({ id: 'c', currency: 'EGP', createdAt: 2 }),
      ]),
    ).toEqual(['USD', 'EGP']);
  });
});

describe('resolveOpeningCurrency', () => {
  it('opens in the book’s own currency first', () => {
    expect(resolveOpeningCurrency('EGP', ['USD'], KNOWN)).toBe('EGP');
  });

  it('falls back to the currency this book used last', () => {
    expect(resolveOpeningCurrency(null, ['USD', 'EGP'], KNOWN)).toBe('USD');
  });

  it('skips a book currency the app cannot hold instead of showing it in the form', () => {
    expect(resolveOpeningCurrency('XYZ', ['USD'], KNOWN)).toBe('USD');
  });

  it('falls back to the first currency the app knows, never to nothing', () => {
    expect(resolveOpeningCurrency(null, [], KNOWN)).toBe('YER');
    expect(resolveOpeningCurrency('', [], [])).toBe('');
  });
});
