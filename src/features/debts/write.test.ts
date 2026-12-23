import { beforeEach, describe, expect, it } from 'vitest';
import { balancesOfParty, openDebtsToday, recordPaymentAndAllocate, remainingOfDebt } from './public';
import { addEntry, addParty, allocatePayment, reverseEntry, setPartyArchived } from './write';
import { allocationsStore, auditStore, countersStore, entriesStore, partiesStore } from './store';
import { firstBroken } from './audit';
import { debtRemaining, paymentRemaining } from './selectors';

const TODAY = '2026-12-23';

beforeEach(() => {
  partiesStore.clear();
  entriesStore.clear();
  allocationsStore.clear();
  auditStore.clear();
  countersStore.clear();
});

async function aCustomer(name = 'أحمد'): Promise<string> {
  const created = await addParty({ name, phone: '', isCustomer: true, isSupplier: false });
  if (!created.ok) throw new Error('party refused: ' + created.code);
  return created.value.id;
}

describe('parties', () => {
  it('stores a party, numbers nothing, and appends one audit row', async () => {
    const id = await aCustomer();
    expect(partiesStore.get()).toHaveLength(1);
    expect(auditStore.get()).toHaveLength(1);
    expect(partiesStore.get()[0]?.id).toBe(id);
    expect(await firstBroken(auditStore.get())).toBe(-1);
  });

  it('refuses a duplicate and writes nothing at all', async () => {
    await aCustomer();
    const before = auditStore.get().length;
    const second = await addParty({ name: 'احمد', phone: '', isCustomer: true, isSupplier: false });
    expect(second.ok).toBe(false);
    expect(partiesStore.get()).toHaveLength(1);
    expect(auditStore.get()).toHaveLength(before);
  });

  it('archiving keeps the history and blocks a new entry until restored', async () => {
    const partyId = await aCustomer();
    await addEntry({
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '10.00',
      entryDate: '2026-12-01',
      dueDate: '',
      description: '',
    });
    await setPartyArchived(partyId, true);

    const refused = await addEntry({
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '0.10',
      entryDate: '2026-12-02',
      dueDate: '',
      description: '',
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('partyArchived');
    expect(entriesStore.get()).toHaveLength(1);

    await setPartyArchived(partyId, false);
    const allowed = await addEntry({
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '0.10',
      entryDate: '2026-12-02',
      dueDate: '',
      description: '',
    });
    expect(allowed.ok).toBe(true);
  });
});

describe('entries', () => {
  it('numbers references in order and keeps the balance right', async () => {
    const partyId = await aCustomer();
    const first = await addEntry({
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '500.00',
      entryDate: '2026-12-01',
      dueDate: '',
      description: 'بضاعة',
    });
    const second = await addEntry({
      partyId,
      type: 'PAYMENT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '200.00',
      entryDate: '2026-12-05',
      dueDate: '',
      description: '',
    });
    expect(first.ok && first.value.reference).toBe('D-000001');
    expect(second.ok && second.value.reference).toBe('D-000002');

    const balances = balancesOfParty(partyId);
    expect(balances[0]?.balance).toBe(30_000);
    expect(await firstBroken(auditStore.get())).toBe(-1);
  });

  it('refuses a future date and stores nothing', async () => {
    const partyId = await aCustomer();
    const refused = await addEntry({
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '1.00',
      entryDate: '2030-01-01',
      dueDate: '',
      description: '',
    });
    expect(refused.ok).toBe(false);
    expect(entriesStore.get()).toHaveLength(0);
    expect(auditStore.get().length).toBe(1);
  });
});

describe('allocation', () => {
  it('places a payment on the oldest debt and leaves the rest unallocated', async () => {
    const partyId = await aCustomer();
    const older = await addEntry({
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '300.00',
      entryDate: '2026-12-01',
      dueDate: '',
      description: '',
    });
    const newer = await addEntry({
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '500.00',
      entryDate: '2026-12-10',
      dueDate: '',
      description: '',
    });
    const payment = await addEntry({
      partyId,
      type: 'PAYMENT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '400.00',
      entryDate: '2026-12-20',
      dueDate: '',
      description: '',
    });
    if (!older.ok || !newer.ok || !payment.ok) throw new Error('fixture refused');

    const placed = await allocatePayment(payment.value.id, [
      { debtEntryId: older.value.id, amountMinor: 30000 as never },
      { debtEntryId: newer.value.id, amountMinor: 10000 as never },
    ]);
    expect(placed.ok).toBe(true);
    expect(remainingOfDebt(older.value.id)).toBe(0);
    expect(remainingOfDebt(newer.value.id)).toBe(40_000);
    expect(paymentRemaining(entriesStore.get(), allocationsStore.get(), payment.value.id)).toBe(0);
  });

  it('refuses a second split past what the payment still has, and writes nothing', async () => {
    const partyId = await aCustomer();
    const debt = await addEntry({
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '1000.00',
      entryDate: '2026-12-01',
      dueDate: '',
      description: '',
    });
    const payment = await addEntry({
      partyId,
      type: 'PAYMENT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '100.00',
      entryDate: '2026-12-02',
      dueDate: '',
      description: '',
    });
    if (!debt.ok || !payment.ok) throw new Error('fixture refused');

    const first = await allocatePayment(payment.value.id, [
      { debtEntryId: debt.value.id, amountMinor: 8000 as never },
    ]);
    expect(first.ok).toBe(true);
    const countBefore = allocationsStore.get().length;

    const second = await allocatePayment(payment.value.id, [
      { debtEntryId: debt.value.id, amountMinor: 5000 as never },
    ]);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.code).toBe('allocationExceedsPayment');
    expect(allocationsStore.get()).toHaveLength(countBefore);
  });

  it('refuses more than the debt owes', async () => {
    const partyId = await aCustomer();
    const debt = await addEntry({
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '50.00',
      entryDate: '2026-12-01',
      dueDate: '',
      description: '',
    });
    const payment = await addEntry({
      partyId,
      type: 'PAYMENT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '90.00',
      entryDate: '2026-12-02',
      dueDate: '',
      description: '',
    });
    if (!debt.ok || !payment.ok) throw new Error('fixture refused');

    const refused = await allocatePayment(payment.value.id, [
      { debtEntryId: debt.value.id, amountMinor: 6000 as never },
    ]);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('allocationExceedsDebt');
    expect(allocationsStore.get()).toHaveLength(0);
  });

  it('recordPaymentAndAllocate splits a counter payment over the oldest debts', async () => {
    const partyId = await aCustomer();
    const debt = await addEntry({
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '300.00',
      entryDate: '2026-12-01',
      dueDate: '',
      description: '',
    });
    if (!debt.ok) throw new Error('fixture refused');

    const payment = await recordPaymentAndAllocate({
      partyId,
      type: 'PAYMENT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '200.00',
      entryDate: '2026-12-20',
      dueDate: '',
      description: '',
    });
    expect(payment.ok).toBe(true);
    expect(remainingOfDebt(debt.value.id)).toBe(10_000);
    expect(openDebtsToday(TODAY)).toHaveLength(1);
    expect(await firstBroken(auditStore.get())).toBe(-1);
  });
});

describe('reversal', () => {
  it('cancels a payment, voids its allocations and restores the debt', async () => {
    const partyId = await aCustomer();
    const debt = await addEntry({
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '400.00',
      entryDate: '2026-12-01',
      dueDate: '',
      description: '',
    });
    const payment = await addEntry({
      partyId,
      type: 'PAYMENT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '150.00',
      entryDate: '2026-12-02',
      dueDate: '',
      description: '',
    });
    if (!debt.ok || !payment.ok) throw new Error('fixture refused');
    await allocatePayment(payment.value.id, [{ debtEntryId: debt.value.id, amountMinor: 15000 as never }]);
    expect(debtRemaining(entriesStore.get(), allocationsStore.get(), debt.value.id)).toBe(25_000);

    const reversed = await reverseEntry(payment.value.id, 'خطأ في المبلغ');
    expect(reversed.ok).toBe(true);
    expect(debtRemaining(entriesStore.get(), allocationsStore.get(), debt.value.id)).toBe(40_000);
    expect(allocationsStore.get().every((row) => row.voidedAt !== null)).toBe(true);

    const again = await reverseEntry(payment.value.id, '');
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.code).toBe('alreadyReversed');

    expect(await firstBroken(auditStore.get())).toBe(-1);
  });

  it('refuses to reverse a reversal', async () => {
    const partyId = await aCustomer();
    const debt = await addEntry({
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '1.00',
      entryDate: '2026-12-01',
      dueDate: '',
      description: '',
    });
    if (!debt.ok) throw new Error('fixture refused');
    const reversal = await reverseEntry(debt.value.id, '');
    if (!reversal.ok) throw new Error('fixture refused');

    const refused = await reverseEntry(reversal.value.id, '');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('reversalOfReversal');
  });
});

describe('the edit log', () => {
  it('notices a row changed after the fact', async () => {
    const partyId = await aCustomer();
    await addEntry({
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '10.00',
      entryDate: '2026-12-01',
      dueDate: '',
      description: '',
    });
    const chain = auditStore.get();
    expect(await firstBroken(chain)).toBe(-1);

    const tampered = chain.map((row, index) =>
      index === 1 ? { ...row, afterJson: '{"amount":9999}' } : row,
    );
    expect(await firstBroken(tampered)).toBe(1);
  });

  it('a hash that does not match its own fields is caught', async () => {
    const partyId = await aCustomer();
    await addEntry({
      partyId,
      type: 'DEBT',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountText: '10.00',
      entryDate: '2026-12-01',
      dueDate: '',
      description: '',
    });
    const chain = auditStore.get();
    expect(await firstBroken(chain, async () => 'not-the-hash')).toBe(0);
  });
});
