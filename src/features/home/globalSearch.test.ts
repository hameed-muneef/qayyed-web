import { describe, expect, it } from 'vitest';
import type { Minor } from '../../domain/money';
import type { Budget, CashEntry, LedgerEntry, Party } from '../../domain/types';
import { searchBook } from './globalSearch';

const parties: readonly Party[] = [
  {
    id: 'p1',
    name: 'أحمد صالح',
    phone: '777123456',
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 1,
  },
  {
    id: 'p2',
    name: 'شركة النور',
    phone: null,
    isCustomer: false,
    isSupplier: true,
    archivedAt: null,
    createdAt: 2,
  },
];

const cash: readonly CashEntry[] = [
  {
    id: 'c1',
    kind: 'EXPENSE',
    amountMinor: 50000 as Minor,
    currency: 'YER',
    category: 'مقاضي البيت',
    note: 'خضار وفاكهة',
    dateIso: '2026-03-10',
    cancelled: false,
    cancelledAt: null,
  },
  {
    id: 'c2',
    kind: 'INCOME',
    amountMinor: 100000 as Minor,
    currency: 'YER',
    category: 'مبيعات',
    note: 'ملغي',
    dateIso: '2026-03-11',
    cancelled: true,
    cancelledAt: 12,
  },
];

const entries: readonly LedgerEntry[] = [
  {
    id: 'e1',
    partyId: 'p1',
    side: 'RECEIVABLE',
    type: 'DEBT',
    amountMinor: 25000 as Minor,
    currency: 'YER',
    reference: 'QY-101',
    entryDate: '2026-03-09',
    dueDate: '2026-03-20',
    description: 'فاتورة بضاعة',
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'merchant',
    purpose: '',
    createdAt: 20,
  },
];

const budgets: readonly Budget[] = [
  {
    id: 'b1',
    name: 'ميزانية مارس',
    currency: 'YER',
    period: { start: '2026-03-01', end: '2026-03-31' },
    lines: [{ category: 'مقاضي البيت', budgetedMinor: 150000 as Minor, responsible: '', partyId: null }],
  },
];

describe('searchBook global search', () => {
  it('returns empty results for blank queries', () => {
    const res = searchBook('   ', { parties, cash, entries, budgets });
    expect(res.total).toBe(0);
  });

  it('finds parties by name or phone and skips cancelled cash entries', () => {
    const byPhone = searchBook('777123', { parties, cash, entries, budgets });
    expect(byPhone.parties).toHaveLength(1);
    expect(byPhone.parties[0]?.name).toBe('أحمد صالح');

    const cancelled = searchBook('ملغي', { parties, cash, entries, budgets });
    expect(cancelled.cash).toHaveLength(0);
  });

  it('finds matches across cashbook, debt references, and budget categories', () => {
    const grocery = searchBook('مقاضي', { parties, cash, entries, budgets });
    expect(grocery.cash).toHaveLength(1);
    expect(grocery.budgets).toHaveLength(1);
    expect(grocery.budgets[0]?.matchedCategory).toBe('مقاضي البيت');

    const ref = searchBook('qy-101', { parties, cash, entries, budgets });
    expect(ref.entries).toHaveLength(1);
    expect(ref.entries[0]?.partyName).toBe('أحمد صالح');
  });

  it('skips archived parties, reversal rows, and reversed ledger entries', () => {
    const res = searchBook('مؤرشف', {
      parties: [
        ...parties,
        {
          id: 'p-arch',
          name: 'عميل مؤرشف',
          phone: null,
          isCustomer: true,
          isSupplier: false,
          archivedAt: 100,
          createdAt: 3,
        },
      ],
      cash,
      entries: [
        ...entries,
        {
          id: 'e-old',
          partyId: 'p1',
          side: 'RECEIVABLE',
          type: 'DEBT',
          amountMinor: 9000 as Minor,
          currency: 'YER',
          reference: 'QY-999',
          entryDate: '2026-03-10',
          dueDate: null,
          description: 'دين مؤرشف',
          reversesEntryId: null,
          correctionOfId: null,
          actor: 'merchant',
          purpose: '',
          createdAt: 30,
        },
        {
          id: 'e-old-rev',
          partyId: 'p1',
          side: 'RECEIVABLE',
          type: 'REVERSAL',
          amountMinor: 9000 as Minor,
          currency: 'YER',
          reference: 'R-999',
          entryDate: '2026-03-11',
          dueDate: null,
          description: 'عكس دين مؤرشف',
          reversesEntryId: 'e-old',
          correctionOfId: null,
          actor: 'merchant',
          purpose: '',
          createdAt: 31,
        },
      ],
      budgets,
    });
    expect(res.parties).toHaveLength(0);
    expect(res.entries).toHaveLength(0);
  });
});
