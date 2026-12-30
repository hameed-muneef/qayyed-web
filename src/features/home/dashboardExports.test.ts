import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { Budget, CashItem, LedgerEntry, Party } from '../../domain/types';
import type { InternalTransfer } from '../cashbook/extras';
import { buildUnifiedExportAsset, resolvePeriodRange } from './dashboardExports';

const party: Party = {
  id: 'p1',
  name: 'أحمد العولقي',
  phone: '777123456',
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
};

describe('dashboardExports accuracy audit', () => {
  it('excludes debt-settlement cash items from exported budget reports', async () => {
    const budget: Budget = {
      id: 'b1',
      name: 'ميزانية ديسمبر',
      currency: 'YER',
      period: { start: '2026-12-01', end: '2026-12-31' },
      lines: [{ category: 'كهرباء', budgetedMinor: minor(10000), responsible: '', partyId: null }],
    };
    const cashItems: readonly CashItem[] = [
      {
        id: 'c1',
        kind: 'EXPENSE',
        source: 'MANUAL',
        category: 'كهرباء',
        currency: 'YER',
        amountMinor: minor(3000),
        dateIso: '2026-12-10',
        note: null,
        partyName: null,
        linkedEntryId: null,
        cancelled: false,
        reference: null,
        transactionType: 'cash',
      },
      {
        id: 'c2',
        kind: 'EXPENSE',
        source: 'AUTO_SUPPLIER',
        category: 'كهرباء',
        currency: 'YER',
        amountMinor: minor(5000),
        dateIso: '2026-12-11',
        note: 'سداد دين مورد',
        partyName: 'مورد',
        linkedEntryId: 'e-sup',
        cancelled: false,
        reference: null,
        transactionType: 'cash',
      },
    ];
    const asset = await buildUnifiedExportAsset({
      kind: 'budget',
      format: 'csv',
      currency: 'YER',
      period: resolvePeriodRange('month', '2026-12-20', '', ''),
      today: '2026-12-20',
      mode: 'business',
      shopName: 'متجر تجريبي',
      registry: null,
      partyId: '',
      parties: [party],
      entries: [],
      openDebts: [],
      cashItems,
      transfers: [],
      budgets: [budget],
      closings: [],
    });
    expect(asset.summaryText).toContain('المصروف: 30 ريال يمني (30%)');
    expect(asset.summaryText).not.toContain('80 ريال يمني');
  });

  it('excludes reversed debts and reversal entries from statement summary totals', async () => {
    const entries: readonly LedgerEntry[] = [
      {
        id: 'e1',
        reference: 'D-0001',
        partyId: 'p1',
        type: 'DEBT',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(12000),
        entryDate: '2026-12-10',
        dueDate: null,
        description: 'دين صحيح',
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'local',
        purpose: '',
        createdAt: 1,
      },
      {
        id: 'e2',
        reference: 'D-0002',
        partyId: 'p1',
        type: 'DEBT',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(50000),
        entryDate: '2026-12-11',
        dueDate: null,
        description: 'دين ملغى',
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'local',
        purpose: '',
        createdAt: 2,
      },
      {
        id: 'e2-rev',
        reference: 'R-0002',
        partyId: 'p1',
        type: 'REVERSAL',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(50000),
        entryDate: '2026-12-12',
        dueDate: null,
        description: 'عكس دين ملغى',
        reversesEntryId: 'e2',
        correctionOfId: null,
        actor: 'local',
        purpose: '',
        createdAt: 3,
      },
    ];
    const asset = await buildUnifiedExportAsset({
      kind: 'statement',
      format: 'csv',
      currency: 'YER',
      period: resolvePeriodRange('month', '2026-12-20', '', ''),
      today: '2026-12-20',
      mode: 'business',
      shopName: 'متجر تجريبي',
      registry: null,
      partyId: 'p1',
      parties: [party],
      entries,
      openDebts: [],
      cashItems: [],
      transfers: [],
      budgets: [],
      closings: [],
    });
    expect(asset.summaryText).toContain('إجمالي الديون: 120 ريال يمني');
    expect(asset.summaryText).not.toContain('620 ريال يمني');
    const csvText = await asset.blob.text();
    expect(csvText).toContain('(ملغى)');
  });

  it('scopes internal transfers to the selected period in cashbook export liquidity', async () => {
    const transfers: readonly InternalTransfer[] = [
      {
        id: 't-old',
        dateIso: '2026-11-01',
        currency: 'YER',
        amountMinor: minor(9000),
        from: 'drawer',
        to: 'bank',
        note: null,
        cancelled: false,
      },
      {
        id: 't-now',
        dateIso: '2026-12-15',
        currency: 'YER',
        amountMinor: minor(2000),
        from: 'drawer',
        to: 'bank',
        note: null,
        cancelled: false,
      },
    ];
    const cashItems: readonly CashItem[] = [
      {
        id: 'c1',
        kind: 'INCOME',
        source: 'MANUAL',
        category: 'مبيعات',
        currency: 'YER',
        amountMinor: minor(5000),
        dateIso: '2026-12-15',
        note: null,
        partyName: null,
        linkedEntryId: null,
        cancelled: false,
        reference: null,
        transactionType: 'cash',
      },
    ];
    const asset = await buildUnifiedExportAsset({
      kind: 'cashbook',
      format: 'csv',
      currency: 'YER',
      period: resolvePeriodRange('month', '2026-12-20', '', ''),
      today: '2026-12-20',
      mode: 'business',
      shopName: 'متجر تجريبي',
      registry: null,
      partyId: '',
      parties: [],
      entries: [],
      openDebts: [],
      cashItems,
      transfers,
      budgets: [],
      closings: [],
    });
    expect(asset.summaryText).toContain('نقداً: 30 ريال يمني');
    expect(asset.summaryText).toContain('بنك: 20 ريال يمني');
    expect(asset.summaryText).not.toContain('90 ريال يمني');
  });

  it('includes period-scoped currency exchanges in cashbook export liquidity', async () => {
    const asset = await buildUnifiedExportAsset({
      kind: 'cashbook',
      format: 'csv',
      currency: 'YER',
      period: resolvePeriodRange('month', '2026-12-20', '', ''),
      today: '2026-12-20',
      mode: 'business',
      shopName: 'متجر تجريبي',
      registry: null,
      partyId: '',
      parties: [],
      entries: [],
      openDebts: [],
      cashItems: [],
      transfers: [],
      exchanges: [
        {
          id: 'ex-in',
          dateIso: '2026-12-10',
          fromCurrency: 'USD',
          fromAmountMinor: minor(1000),
          fromChannel: 'drawer',
          toCurrency: 'YER',
          toAmountMinor: minor(5000),
          toChannel: 'drawer',
          rateNote: null,
          note: null,
          cancelled: false,
        },
        {
          id: 'ex-old',
          dateIso: '2026-11-10',
          fromCurrency: 'USD',
          fromAmountMinor: minor(1000),
          fromChannel: 'drawer',
          toCurrency: 'YER',
          toAmountMinor: minor(9000),
          toChannel: 'bank',
          rateNote: null,
          note: null,
          cancelled: false,
        },
      ],
      budgets: [],
      closings: [],
    });
    expect(asset.summaryText).toContain('نقداً: 50 ريال يمني');
    expect(asset.summaryText).toContain('بنك: 0 ريال يمني');
    expect(asset.summaryText).not.toContain('90 ريال يمني');
  });

  it('separates receivable and payable totals instead of summing them in mixed statements', async () => {
    const entries: readonly LedgerEntry[] = [
      {
        id: 'r1',
        reference: 'D-0001',
        partyId: 'p1',
        type: 'DEBT',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(20000),
        entryDate: '2026-12-10',
        dueDate: null,
        description: 'دين عميل',
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'local',
        purpose: '',
        createdAt: 1,
      },
      {
        id: 'p1-d',
        reference: 'D-0002',
        partyId: 'p2',
        type: 'DEBT',
        side: 'PAYABLE',
        currency: 'YER',
        amountMinor: minor(15000),
        entryDate: '2026-12-11',
        dueDate: null,
        description: 'دين مورد',
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'local',
        purpose: '',
        createdAt: 2,
      },
    ];
    const asset = await buildUnifiedExportAsset({
      kind: 'statement',
      format: 'csv',
      currency: 'YER',
      period: resolvePeriodRange('month', '2026-12-20', '', ''),
      today: '2026-12-20',
      mode: 'business',
      shopName: 'متجر تجريبي',
      registry: null,
      partyId: '',
      parties: [party],
      entries,
      openDebts: [],
      cashItems: [],
      transfers: [],
      budgets: [],
      closings: [],
    });
    expect(asset.summaryText).toContain('ديون لك: 200 ريال يمني');
    expect(asset.summaryText).toContain('ديون عليك: 150 ريال يمني');
    expect(asset.summaryText).not.toContain('إجمالي الديون: 350 ريال يمني');
  });
});
