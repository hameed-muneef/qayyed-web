import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { Budget, CashEntry, CashItem, LedgerEntry, Party } from '../../domain/types';
import {
  activeDashboardCurrencies,
  agingBucketsForCurrency,
  budgetSummaryForCurrency,
  runSmartSearch,
} from './dashboardHelpers';
import { resolvePeriodRange } from './dashboardExports';
import {
  isRecurringDue,
  liquidityFor,
  type InternalTransfer,
  type RecurringTemplate,
} from '../cashbook/extras';
import { totalsFor } from '../cashbook/selectors';
import { openDebts } from '../debts/selectors';

describe('Dashboard helpers', () => {
  it('lists only currencies with active transactions and falls back cleanly when empty', () => {
    const empty = activeDashboardCurrencies({
      cashItems: [],
      ledgerEntries: [],
      budgets: [],
      fallbackCurrency: 'YER',
    });
    expect(empty).toEqual(['YER']);

    const cashItem: CashItem = {
      id: 'c1',
      kind: 'INCOME',
      source: 'MANUAL',
      category: 'مبيعات',
      currency: 'SAR',
      amountMinor: minor(5000),
      dateIso: '2026-12-20',
      note: null,
      partyName: null,
      linkedEntryId: null,
      cancelled: false,
      reference: null,
      transactionType: 'cash',
    };
    const cancelledUsd: CashItem = { ...cashItem, id: 'c2', currency: 'USD', cancelled: true };
    const found = activeDashboardCurrencies({
      cashItems: [cashItem, cancelledUsd],
      ledgerEntries: [],
      budgets: [],
      fallbackCurrency: 'YER',
    });
    expect(found).toEqual(['SAR']);
  });

  it('counts only the spend of the budgeted categories, the way the budget screen does', () => {
    // A month where part of the spend belongs to no budget line: counting it here would print a spent figure and a
    // remaining figure the budget screen never shows, under the same budget's name.
    const budget: Budget = {
      id: 'b-depth',
      name: 'ميزانية العمق',
      currency: 'YER',
      period: { start: '2026-12-01', end: '2026-12-31' },
      lines: [{ category: 'مقاضي', budgetedMinor: minor(1_250_000_00), responsible: '', partyId: null }],
    };
    const spend = (id: string, category: string, amount: number): CashItem => ({
      id,
      kind: 'EXPENSE',
      source: 'MANUAL',
      category,
      currency: 'YER',
      amountMinor: minor(amount),
      dateIso: '2026-12-10',
      note: null,
      partyName: null,
      linkedEntryId: null,
      cancelled: false,
      reference: null,
      transactionType: 'cash',
    });
    const summary = budgetSummaryForCurrency(
      [budget],
      [spend('s1', 'مقاضي', 135_200_00), spend('s2', 'مواصلات ووقود', 75_000_00)],
      'YER',
      '2026-12-15',
      80,
    );
    expect(summary.spentMinor).toBe(135_200_00);
    expect(summary.remainingMinor).toBe(1_250_000_00 - 135_200_00);
    expect(summary.percent).toBe(11);
  });

  it('computes single-currency budget status (ok / near / over) from real cashbook expenses', () => {
    const budget: Budget = {
      id: 'b1',
      name: 'ميزانية ديسمبر',
      currency: 'YER',
      period: { start: '2026-12-01', end: '2026-12-31' },
      lines: [{ category: 'مقاضي', budgetedMinor: minor(10000), responsible: '', partyId: null }],
    };
    const expense = (amount: number): CashItem => ({
      id: 'e1',
      kind: 'EXPENSE',
      source: 'MANUAL',
      category: 'مقاضي',
      currency: 'YER',
      amountMinor: minor(amount),
      dateIso: '2026-12-10',
      note: null,
      partyName: null,
      linkedEntryId: null,
      cancelled: false,
      reference: null,
      transactionType: 'cash',
    });

    const ok = budgetSummaryForCurrency([budget], [expense(5000)], 'YER', '2026-12-15', 80);
    expect(ok.status).toBe('ok');
    expect(ok.remainingMinor).toBe(5000);

    const near = budgetSummaryForCurrency([budget], [expense(8500)], 'YER', '2026-12-15', 80);
    expect(near.status).toBe('near');
    expect(near.remainingMinor).toBe(1500);

    const over = budgetSummaryForCurrency([budget], [expense(12000)], 'YER', '2026-12-15', 80);
    expect(over.status).toBe('over');
    expect(over.remainingMinor).toBe(-2000);

    const supplierSettlement: CashItem = {
      ...expense(9000),
      id: 'settle-1',
      source: 'AUTO_SUPPLIER',
      category: 'سداد مورد',
      transactionType: 'PAYMENT',
    };
    const withSettlement = budgetSummaryForCurrency(
      [budget],
      [expense(5000), supplierSettlement],
      'YER',
      '2026-12-15',
      80,
    );
    expect(withSettlement.spentMinor).toBe(5000);
    expect(withSettlement.status).toBe('ok');
  });

  it('groups open receivables into 4 aging buckets with party phone for WhatsApp reminders', () => {
    const parties: Party[] = [
      {
        id: 'p1',
        name: 'أحمد',
        phone: '777111222',
        isCustomer: true,
        isSupplier: false,
        archivedAt: null,
        createdAt: 1,
      },
      {
        id: 'p2',
        name: 'سالم',
        phone: null,
        isCustomer: true,
        isSupplier: false,
        archivedAt: null,
        createdAt: 1,
      },
    ];
    const mkEntry = (id: string, partyId: string, entryDate: string, amount: number): LedgerEntry => ({
      id,
      reference: 'R-' + id,
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountMinor: minor(amount),
      entryDate,
      dueDate: null,
      description: null,
      reversesEntryId: null,
      correctionOfId: null,
      actor: 'local',
      purpose: '',
      createdAt: 1,
    });
    const open = [
      {
        entry: mkEntry('1', 'p1', '2026-12-15', 1000),
        allocated: minor(0),
        remaining: minor(1000),
        ageDays: 8,
        overdue: false,
      },
      {
        entry: mkEntry('2', 'p1', '2026-11-01', 2500),
        allocated: minor(0),
        remaining: minor(2500),
        ageDays: 52,
        overdue: true,
      },
      {
        entry: mkEntry('3', 'p2', '2026-08-01', 4000),
        allocated: minor(0),
        remaining: minor(4000),
        ageDays: 144,
        overdue: true,
      },
    ];
    const buckets = agingBucketsForCurrency(open, parties, 'YER', '2026-12-23');
    expect(buckets[0]?.totalMinor).toBe(1000); // 0-30
    expect(buckets[1]?.totalMinor).toBe(2500); // 31-60
    expect(buckets[2]?.totalMinor).toBe(0); // 61-90
    expect(buckets[3]?.totalMinor).toBe(4000); // +90
    expect(buckets[1]?.parties[0]?.phone).toBe('777111222');
  });

  it('filters smart search by today, type, currency, and category', () => {
    const cash: CashEntry[] = [
      {
        id: 'c1',
        kind: 'EXPENSE',
        category: 'كهرباء',
        currency: 'YER',
        amountMinor: minor(5000),
        dateIso: '2026-12-23',
        note: 'فاتورة الشهر',
        cancelled: false,
        cancelledAt: null,
      },
      {
        id: 'c2',
        kind: 'INCOME',
        category: 'مبيعات',
        currency: 'SAR',
        amountMinor: minor(30000),
        dateIso: '2026-12-20',
        note: null,
        cancelled: false,
        cancelledAt: null,
      },
    ];
    const hits = runSmartSearch(
      { query: 'فاتورة', todayOnly: true, type: 'cash', currency: 'YER', category: 'كهرباء' },
      { parties: [], cash, entries: [], budgets: [], today: '2026-12-23' },
    );
    expect(hits).toHaveLength(1);
    expect(hits[0]?.title).toBe('كهرباء');
  });

  it('resolves export period ranges cleanly', () => {
    expect(resolvePeriodRange('today', '2026-12-23', '', '').start).toBe('2026-12-23');
    expect(resolvePeriodRange('week', '2026-12-23', '', '').start).toBe('2026-12-17');
    expect(resolvePeriodRange('month', '2026-12-23', '', '').start).toBe('2026-12-01');
    const custom = resolvePeriodRange('custom', '2026-12-23', '2026-12-20', '2026-12-10');
    expect(custom.start).toBe('2026-12-10');
    expect(custom.end).toBe('2026-12-20');
  });

  it('shifts Cash <-> Bank liquidity on internal transfers without changing total income/expense/net', () => {
    const items: CashItem[] = [
      {
        id: 'i1',
        kind: 'INCOME',
        source: 'MANUAL',
        category: 'مبيعات',
        currency: 'YER',
        amountMinor: minor(10000),
        dateIso: '2026-12-23',
        note: null,
        partyName: null,
        linkedEntryId: null,
        cancelled: false,
        reference: null,
        transactionType: 'cash',
      },
    ];
    const transfers: InternalTransfer[] = [
      {
        id: 't1',
        dateIso: '2026-12-23',
        currency: 'YER',
        amountMinor: minor(4000),
        from: 'drawer',
        to: 'bank',
        note: 'إيداع بنكي',
        cancelled: false,
      },
    ];
    const totals = totalsFor(items, 'YER');
    const liq = liquidityFor(items, 'YER', transfers);
    expect(totals.inMinor).toBe(10000);
    expect(totals.outMinor).toBe(0);
    expect(totals.netMinor).toBe(10000);
    expect(liq.drawerMinor).toBe(6000);
    expect(liq.nonCashMinor).toBe(4000);
    expect(liq.drawerMinor + liq.nonCashMinor).toBe(totals.netMinor);
  });

  it('detects monthly and weekly recurring expenses when due', () => {
    const monthly: RecurringTemplate = {
      id: 'r1',
      label: 'إيجار',
      kind: 'EXPENSE',
      category: 'إيجار',
      currency: 'YER',
      amountMinor: minor(50000),
      method: 'cash',
      dayOfMonth: 20,
      frequency: 'monthly',
      lastPostedIso: null,
    };
    expect(isRecurringDue(monthly, '2026-12-19')).toBe(false);
    expect(isRecurringDue(monthly, '2026-12-23')).toBe(true);
    expect(isRecurringDue({ ...monthly, lastPostedIso: '2026-12-21' }, '2026-12-23')).toBe(false);

    const weekly: RecurringTemplate = {
      ...monthly,
      id: 'r2',
      frequency: 'weekly',
      lastPostedIso: '2026-12-15',
    };
    expect(isRecurringDue(weekly, '2026-12-21')).toBe(false);
    expect(isRecurringDue(weekly, '2026-12-23')).toBe(true);
  });
});

describe('the aging card keeps each debt in its own band', () => {
  const party: Party = {
    id: 'p-salem',
    name: 'سالم',
    phone: null,
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 1,
  };
  const debt = (
    id: string,
    amount: number,
    entryDate: string,
    dueDate: string,
    createdAt: number,
  ): LedgerEntry => ({
    id,
    reference: 'D-' + id,
    type: 'DEBT',
    partyId: party.id,
    side: 'RECEIVABLE',
    currency: 'YER',
    amountMinor: minor(amount),
    entryDate,
    dueDate,
    description: null,
    createdAt,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'local',
    purpose: '',
  });

  it('sends an old receivable to +90 even when the same person has a new one', () => {
    const entries = [
      debt('1', 40_000, '2026-09-15', '2026-09-15', 10),
      debt('2', 120_050, '2026-11-15', '2026-12-15', 20),
    ];
    const open = openDebts(entries, [], '2026-12-25');
    expect(open).toHaveLength(2);
    const buckets = agingBucketsForCurrency(open, [party], 'YER', '2026-12-25');
    expect(buckets[3]?.totalMinor).toBe(40_000); // +90: 400.00, the September debt, 101 days old
    // 1,200.50 entered on 15 November, so it is 40 days old on 25 December: the age of the debt, not of its due date.
    expect(buckets[1]?.totalMinor).toBe(120_050);
  });

  it('keeps the old band right after the payment that settles the old debt', () => {
    const entries = [
      debt('1', 40_000, '2026-09-15', '2026-09-15', 10),
      debt('2', 120_050, '2026-11-15', '2026-12-15', 20),
      {
        ...debt('3', 50_025, '2026-12-20', '2026-12-20', 30),
        type: 'PAYMENT' as const,
        side: 'RECEIVABLE' as const,
      },
    ];
    const open = openDebts(entries, [], '2026-12-25');
    const buckets = agingBucketsForCurrency(open, [party], 'YER', '2026-12-25');
    expect(buckets[3]?.totalMinor).toBe(0);
    expect(buckets[1]?.totalMinor).toBe(110_025); // 1,100.25 left once the payment settles the old debt
  });

  it('supports PAYABLE side, semantic status labels, and oldestAgeDays per party', () => {
    const supplier: Party = {
      id: 'sup-1',
      name: 'مورد النور',
      phone: '777000111',
      isCustomer: false,
      isSupplier: true,
      archivedAt: null,
      createdAt: 1,
    };
    const entries: LedgerEntry[] = [
      {
        ...debt('r1', 10_000, '2026-12-20', '2026-12-20', 10),
        side: 'RECEIVABLE',
      },
      {
        ...debt('p1', 30_000, '2026-10-01', '2026-10-01', 20),
        partyId: supplier.id,
        side: 'PAYABLE',
      },
      {
        ...debt('p2', 20_000, '2026-11-20', '2026-11-20', 30),
        partyId: supplier.id,
        side: 'PAYABLE',
      },
    ];
    const open = openDebts(entries, [], '2026-12-25');
    const payableBuckets = agingBucketsForCurrency(open, [party, supplier], 'YER', '2026-12-25', 'PAYABLE');

    expect(payableBuckets.map((b) => b.statusLabel)).toEqual(['طبيعي', 'تنبيه', 'متابعة', 'حرج']);
    expect(payableBuckets[0]?.totalMinor).toBe(0); // receivable excluded
    expect(payableBuckets[1]?.totalMinor).toBe(20_000); // 35 days old -> 31-60
    expect(payableBuckets[1]?.parties[0]?.oldestAgeDays).toBe(35);
    expect(payableBuckets[2]?.totalMinor).toBe(30_000); // 85 days old -> 61-90
    expect(payableBuckets[2]?.parties[0]?.partyName).toBe('مورد النور');
    expect(payableBuckets[2]?.parties[0]?.oldestAgeDays).toBe(85);
    expect(payableBuckets[3]?.totalMinor).toBe(0);
  });
});
