import { describe, expect, it } from 'vitest';
import type { Minor } from '../../domain/money';
import type { CashItem } from '../../domain/types';
import { liquidityFor, modePresets } from './extras';
import { recurringAlreadyPosted } from './strings';

function item(partial: Partial<CashItem> & Pick<CashItem, 'kind' | 'amountMinor' | 'currency'>): CashItem {
  return {
    id: 'x',
    category: 'مبيعات',
    note: null,
    dateIso: '2026-03-10',
    partyName: null,
    linkedEntryId: null,
    reference: null,
    cancelled: false,
    source: 'MANUAL',
    transactionType: 'cash',
    ...partial,
  };
}

describe('cashbook liquidity breakdown & presets', () => {
  it('splits drawer cash from bank/wallet transfers in integer Minor and ignores cancelled rows & other currencies', () => {
    const rows: readonly CashItem[] = [
      item({ kind: 'INCOME', amountMinor: 10000 as Minor, currency: 'SAR', transactionType: 'cash' }),
      item({ kind: 'EXPENSE', amountMinor: 2500 as Minor, currency: 'SAR', transactionType: 'cash' }),
      item({ kind: 'INCOME', amountMinor: 50000 as Minor, currency: 'SAR', transactionType: 'transfer' }),
      item({ kind: 'EXPENSE', amountMinor: 15000 as Minor, currency: 'SAR', transactionType: 'card' }),
      item({
        kind: 'INCOME',
        amountMinor: 99999 as Minor,
        currency: 'SAR',
        transactionType: 'cash',
        cancelled: true,
      }),
      item({ kind: 'INCOME', amountMinor: 88888 as Minor, currency: 'USD', transactionType: 'cash' }),
    ];

    const sar = liquidityFor(rows, 'SAR');
    expect(sar.drawerMinor).toBe(7500);
    expect(sar.nonCashMinor).toBe(35000);

    const usd = liquidityFor(rows, 'USD');
    expect(usd.drawerMinor).toBe(88888);
    expect(usd.nonCashMinor).toBe(0);
  });

  it('returns distinct everyday categories for personal vs business modes', () => {
    expect(modePresets('personal', 'EXPENSE')).toContain('مقاضي');
    expect(modePresets('business', 'EXPENSE')).toContain('بضاعة');
    expect(modePresets('personal', 'INCOME')).toContain('راتب');
    expect(modePresets('business', 'INCOME')).toContain('مبيعات يومية');
  });
});
