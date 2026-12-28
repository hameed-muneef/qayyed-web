import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { LedgerEntry, Party } from '../../domain/types';
import { allocationsStore, entriesStore, partiesStore } from '../debts/store';
import { ledgerItems, LEDGER_ID_PREFIX, readLedgerItems } from './ledgerRows';
import { isDebtCash } from './selectors';
import {
  isReservedCategory,
  LEDGER_CATEGORIES,
  ledgerKindOf,
  ledgerSourceOf,
  NEUTRAL_LEDGER_CATEGORY,
  normalizeCategory,
  RESERVED_NAMES,
} from './reserved';

const TODAY = '2026-12-23';

function party(over: Partial<Party> = {}): Party {
  return {
    id: over.id ?? 'p1',
    name: over.name ?? 'سالم',
    phone: null,
    isCustomer: over.isCustomer ?? true,
    isSupplier: over.isSupplier ?? false,
    archivedAt: over.archivedAt ?? null,
    createdAt: over.createdAt ?? 1,
  };
}

function entry(
  over: Omit<Partial<LedgerEntry>, 'amountMinor'> & {
    readonly type: LedgerEntry['type'];
    readonly amountMinor?: number;
  },
): LedgerEntry {
  return {
    id: over.id ?? 'e-' + Math.random().toString(36).slice(2, 8),
    reference: over.reference ?? 'P-000001',
    type: over.type,
    partyId: over.partyId ?? 'p1',
    side: over.side ?? 'RECEIVABLE',
    currency: over.currency ?? 'SAR',
    amountMinor: minor(over.amountMinor ?? 50_000),
    entryDate: over.entryDate ?? TODAY,
    dueDate: over.dueDate ?? null,
    description: over.description ?? null,
    createdAt: over.createdAt ?? 1,
    reversesEntryId: over.reversesEntryId ?? null,
    correctionOfId: over.correctionOfId ?? null,
    actor: over.actor ?? 'merchant',
    purpose: over.purpose ?? '',
  };
}

describe('a payment the ledger recorded, seen through the cashbook', () => {
  it('turns a receivable payment into income from a customer', () => {
    const [row] = ledgerItems([entry({ type: 'PAYMENT', side: 'RECEIVABLE' })], [party()]);
    expect(row?.kind).toBe('INCOME');
    expect(row?.source).toBe('AUTO_CUSTOMER');
    // The row says what it is: a debt collected, not the placeholder it used to carry.
    expect(row?.category).toBe(LEDGER_CATEGORIES.RECEIVABLE);
    expect(row?.partyName).toBe('سالم');
    expect(row?.linkedEntryId).toBe(row?.id.replace(LEDGER_ID_PREFIX, ''));
  });

  it('turns a payable payment into an expense to a supplier', () => {
    const [row] = ledgerItems(
      [entry({ type: 'PAYMENT', side: 'PAYABLE', amountMinor: 12_500 })],
      [party({ name: 'مورد الخضار' })],
    );
    expect(row?.kind).toBe('EXPENSE');
    expect(row?.source).toBe('AUTO_SUPPLIER');
    expect(row?.category).toBe(LEDGER_CATEGORIES.PAYABLE);
    expect(row?.amountMinor).toBe(12_500);
    expect(row?.partyName).toBe('مورد الخضار');
  });

  it('names each side for what it is, in a name the merchant may still type', () => {
    const rows = ledgerItems(
      [entry({ type: 'PAYMENT', side: 'RECEIVABLE' }), entry({ type: 'PAYMENT', side: 'PAYABLE' })],
      [party()],
    );
    expect(rows.map((row) => row.category)).toEqual([
      LEDGER_CATEGORIES.RECEIVABLE,
      LEDGER_CATEGORIES.PAYABLE,
    ]);
    // Not one of the app's reserved names: those belong to the book's mode, and the mode is not readable here.
    for (const reserved of RESERVED_NAMES) expect(rows.map((row) => row.category)).not.toContain(reserved);
    // And each of them is still recognised as debt cash, so no total counts it as income or spending.
    for (const row of rows) expect(isDebtCash(row)).toBe(true);
  });

  it('carries the entry date, currency, note and reference so the row can be placed', () => {
    const [row] = ledgerItems(
      [
        entry({
          type: 'PAYMENT',
          entryDate: '2026-12-01',
          currency: 'KWD',
          description: 'دفعة أولى',
          reference: 'P-000042',
        }),
      ],
      [party()],
    );
    expect(row?.dateIso).toBe('2026-12-01');
    expect(row?.currency).toBe('KWD');
    expect(row?.note).toBe('دفعة أولى');
    expect(row?.reference).toBe('P-000042');
    expect(row?.transactionType).toBe('PAYMENT');
  });

  it('counts every payment, including one into a customer wallet', () => {
    const rows = ledgerItems([entry({ type: 'PAYMENT', purpose: 'wallet_deposit' })], [party()]);
    expect(rows).toHaveLength(1);
  });

  it('shows a reversed payment as cancelled instead of dropping it', () => {
    const payment = entry({ id: 'pay-1', type: 'PAYMENT' });
    const reversal = entry({ id: 'rev-1', type: 'REVERSAL', reversesEntryId: 'pay-1' });
    const rows = ledgerItems([payment, reversal], [party()]);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(LEDGER_ID_PREFIX + 'pay-1');
    expect(rows[0]?.cancelled).toBe(true);
  });

  it('never makes a row of a debt or of the reversal itself', () => {
    const debt = entry({ type: 'DEBT' });
    const payment = entry({ id: 'pay-2', type: 'PAYMENT' });
    const reversal = entry({ type: 'REVERSAL', reversesEntryId: 'pay-2' });
    const rows = ledgerItems([debt, payment, reversal], [party()]);
    expect(rows.map((row) => row.id)).toEqual([LEDGER_ID_PREFIX + 'pay-2']);
  });

  it('keeps the row when the party is gone from the list, with no name rather than a wrong one', () => {
    const [row] = ledgerItems([entry({ type: 'PAYMENT' })], []);
    expect(row?.partyName).toBeNull();
  });

  it('gives each row an id that cannot collide with a typed row', () => {
    const [row] = ledgerItems([entry({ id: 'abc', type: 'PAYMENT' })], [party()]);
    expect(row?.id).toBe('ledger:abc');
    expect(row?.id.startsWith(LEDGER_ID_PREFIX)).toBe(true);
  });
});

describe('the names the ledger owns', () => {
  it('reserves both pairs, so neither book can take one', () => {
    expect(RESERVED_NAMES).toEqual(['تحصيل عملاء', 'سداد موردين', 'تحصيل ديون', 'سداد ديون']);
    for (const name of RESERVED_NAMES) expect(isReservedCategory(name)).toBe(true);
  });

  it('matches on the words, not on the spacing around them', () => {
    expect(normalizeCategory('  تحصيل   عملاء ')).toBe('تحصيل عملاء');
    expect(isReservedCategory('  تحصيل   عملاء ')).toBe(true);
    expect(isReservedCategory('تحصيل عملاء ')).toBe(true);
  });

  it('leaves a name that only starts the same way alone', () => {
    expect(isReservedCategory('تحصيل عملاء آجل')).toBe(false);
    expect(isReservedCategory('سداد')).toBe(false);
    expect(isReservedCategory('')).toBe(false);
  });

  it('picks the kind and the source from the side', () => {
    expect(ledgerKindOf('RECEIVABLE')).toBe('INCOME');
    expect(ledgerKindOf('PAYABLE')).toBe('EXPENSE');
    expect(ledgerSourceOf('RECEIVABLE')).toBe('AUTO_CUSTOMER');
    expect(ledgerSourceOf('PAYABLE')).toBe('AUTO_SUPPLIER');
  });

  it('keeps the neutral bucket out of the reserved names, so a merchant may type it', () => {
    expect(RESERVED_NAMES).not.toContain(NEUTRAL_LEDGER_CATEGORY);
    expect(isReservedCategory(NEUTRAL_LEDGER_CATEGORY)).toBe(false);
  });
});

/**
 * The edge that tells an empty ledger from an unreadable one.
 *
 * `debts/public.ts` answers with a read state, and this folder must not turn a damaged ledger into "no payments": a
 * zero standing in for rows nobody could read is the one figure a merchant would act on.
 */
describe('a ledger the cashbook cannot read', () => {
  const disk = new Map<string, string>();

  beforeEach(() => {
    disk.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string): string | null => disk.get(key) ?? null,
        setItem: (key: string, value: string): void => {
          disk.set(key, value);
        },
        removeItem: (key: string): void => {
          disk.delete(key);
        },
      },
    });
  });

  afterEach(() => {
    entriesStore.clear();
    partiesStore.clear();
    allocationsStore.clear();
    Reflect.deleteProperty(globalThis, 'localStorage');
  });

  it('is a failed read, not an empty ledger', () => {
    disk.set(entriesStore.key, 'not json at all');

    const read = readLedgerItems();

    expect(read.failed).toBe(true);
    expect(read.items).toEqual([]);
  });

  it('is a genuine empty ledger when nobody has written one', () => {
    const read = readLedgerItems();

    expect(read.failed).toBe(false);
    expect(read.items).toEqual([]);
  });

  it('reads the payments when the ledger is readable', () => {
    entriesStore.set([entry({ type: 'PAYMENT', side: 'RECEIVABLE' })]);
    partiesStore.set([party()]);

    const read = readLedgerItems();

    expect(read.failed).toBe(false);
    expect(read.items).toHaveLength(1);
    expect(read.items[0]?.partyName).toBe('سالم');
  });
});
