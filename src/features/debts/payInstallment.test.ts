import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createInstallmentSchedule, installmentsStore } from './installments';
import { payInstallment } from './payInstallment';
import { partyBalances } from './selectors';
import { allocationsStore, auditStore, countersStore, entriesStore, partiesStore } from './store';
import { addEntry, addParty } from './write';

describe('payInstallment', () => {
  beforeEach(() => {
    const disk = new Map<string, string>();
    const storage = {
      getItem: (key: string): string | null => disk.get(key) ?? null,
      setItem: (key: string, value: string): void => {
        disk.set(key, value);
      },
      removeItem: (key: string): void => {
        disk.delete(key);
      },
    };
    Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
    partiesStore.set([]);
    entriesStore.set([]);
    allocationsStore.set([]);
    auditStore.set([]);
    countersStore.set({});
    installmentsStore.set([]);
  });

  afterEach(() => {
    partiesStore.clear();
    entriesStore.clear();
    allocationsStore.clear();
    auditStore.clear();
    countersStore.clear();
    installmentsStore.clear();
  });

  it('records a real PAYMENT entry, allocates it to the debt, reduces balance, and marks installment paid', async () => {
    const p = await addParty({
      name: 'أحمد علي',
      phone: '777123456',
      isCustomer: true,
      isSupplier: false,
    });
    expect(p.ok).toBe(true);
    if (!p.ok) return;

    const d = await addEntry(
      {
        type: 'DEBT',
        partyId: p.value.id,
        side: 'RECEIVABLE',
        currency: 'YER',
        amountText: '600',
        entryDate: '2026-12-01',
        dueDate: '',
        description: 'بضاعة آجل',
      },
      '2026-12-01',
    );
    expect(d.ok).toBe(true);

    const schedule = createInstallmentSchedule({
      partyId: p.value.id,
      side: 'RECEIVABLE',
      currency: 'YER',
      totalAmountText: '600',
      firstDueDateIso: '2026-12-15',
      count: 2,
      cadence: 'monthly',
      note: 'تقسيط البضاعة',
    });
    expect(schedule.ok).toBe(true);
    if (!schedule.ok) return;

    const firstInst = schedule.items[0]!;
    const res = await payInstallment(firstInst, '2026-12-15');
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.entry.type).toBe('PAYMENT');
    expect(res.entry.amountMinor).toBe(30000);

    const updatedInst = installmentsStore.get().find((i) => i.id === firstInst.id);
    expect(updatedInst?.paidAtIso).toBe('2026-12-15');

    const balances = partyBalances(entriesStore.get(), p.value.id);
    expect(balances).toHaveLength(1);
    expect(balances[0]?.balance).toBe(30000);

    const allocs = allocationsStore.get();
    expect(allocs).toHaveLength(1);
    expect(allocs[0]?.amountMinor).toBe(30000);
  });

  it('refuses to pay an installment that is already paid', async () => {
    const p = await addParty({
      name: 'سامي',
      phone: '',
      isCustomer: true,
      isSupplier: false,
    });
    expect(p.ok).toBe(true);
    if (!p.ok) return;

    const schedule = createInstallmentSchedule({
      partyId: p.value.id,
      side: 'RECEIVABLE',
      currency: 'YER',
      totalAmountText: '100',
      firstDueDateIso: '2026-12-15',
      count: 1,
      cadence: 'single',
      note: '',
    });
    expect(schedule.ok).toBe(true);
    if (!schedule.ok) return;

    const first = schedule.items[0]!;
    const once = await payInstallment(first, '2026-12-15');
    expect(once.ok).toBe(true);

    const paidAgain = await payInstallment({ ...first, paidAtIso: '2026-12-15' }, '2026-12-16');
    expect(paidAgain.ok).toBe(false);
    expect(entriesStore.get()).toHaveLength(1);
  });
});
