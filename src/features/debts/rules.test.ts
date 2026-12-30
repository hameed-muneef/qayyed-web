import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { LedgerEntry, Party } from '../../domain/types';
import {
  checkAllocations,
  cleanName,
  nameKey,
  nextReference,
  normalizeNumberText,
  parsePositiveAmount,
  validateEntry,
  validateParty,
  validateReversal,
} from './rules';

const party = (over: Partial<Party> = {}): Party => ({
  id: 'p1',
  name: 'أحمد',
  phone: null,
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
  ...over,
});

const entry = (
  over: Partial<LedgerEntry> & Pick<LedgerEntry, 'id' | 'type' | 'amountMinor'>,
): LedgerEntry => ({
  reference: 'D-000001',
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

describe('amount input', () => {
  it('reads Latin and Arabic-Indic digits, and drops a grouping separator', () => {
    expect(normalizeNumberText('١٢٣٤')).toBe('1234');
    expect(normalizeNumberText('۱٬۲۳۴٫۵')).toBe('1234.5');
    expect(normalizeNumberText('1,234.50')).toBe('1234.50');
  });

  it('refuses more decimals than the currency has instead of rounding', () => {
    const refused = parsePositiveAmount('YER', '12.345');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('amountInvalid');
  });

  it('reads the currency its own exponent: 3 places for a dinar', () => {
    const ok = parsePositiveAmount('KWD', '1.234');
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value).toBe(1234);
  });

  it('refuses zero, empty and a grouped-in-wrong-place number', () => {
    expect(parsePositiveAmount('YER', '0').ok).toBe(false);
    expect(parsePositiveAmount('YER', '  ').ok).toBe(false);
    expect(parsePositiveAmount('YER', '1.2.3').ok).toBe(false);
  });

  it('refuses an unknown currency rather than guessing two decimals', () => {
    const refused = parsePositiveAmount('ZZZ', '10');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('currencyUnknown');
  });

  it('refuses an amount past the ceiling', () => {
    const refused = parsePositiveAmount('YER', '999999999999.99');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('amountTooLarge');
  });
});

describe('party names', () => {
  it('trims and collapses spaces', () => {
    const cleaned = cleanName('  أحمد   علي ');
    expect(cleaned.ok).toBe(true);
    if (cleaned.ok) expect(cleaned.value).toBe('أحمد علي');
  });

  it('refuses a hidden character that can make a name read as another', () => {
    const refused = cleanName('أحمد\u202e');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('nameHidden');
  });

  it('treats two spellings a reader calls the same as one name', () => {
    expect(nameKey('أحمد')).toBe(nameKey('احمد'));
    expect(nameKey('فاطمة')).toBe(nameKey('فاطمه'));
  });

  it('refuses a duplicate name and allows the same party to keep its name on edit', () => {
    const existing = [party()];
    const duplicate = validateParty(
      { name: 'احمد', phone: '', isCustomer: true, isSupplier: false },
      existing,
    );
    expect(duplicate.ok).toBe(false);

    const kept = validateParty(
      { name: 'أحمد', phone: '', isCustomer: true, isSupplier: false },
      existing,
      'p1',
    );
    expect(kept.ok).toBe(true);
  });

  it('needs at least one role', () => {
    const refused = validateParty({ name: 'سامي', phone: '', isCustomer: false, isSupplier: false }, []);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('roleRequired');
  });
});

describe('entry rules', () => {
  const base = {
    partyId: 'p1',
    type: 'DEBT' as const,
    side: 'RECEIVABLE' as const,
    currency: 'YER',
    amountText: '50.00',
    entryDate: '2026-12-20',
    dueDate: '',
    description: '',
  };

  it('accepts a plain debt', () => {
    const ok = validateEntry(base, [party()], '2026-12-23');
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.value.amountMinor).toBe(5000);
      expect(ok.value.dueDate).toBeNull();
    }
  });

  it('refuses a future entry date', () => {
    const refused = validateEntry({ ...base, entryDate: '2026-12-24' }, [party()], '2026-12-23');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('dateFuture');
  });

  it('refuses a due date before the entry date', () => {
    const refused = validateEntry({ ...base, dueDate: '2026-12-19' }, [party()], '2026-12-23');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('dueBeforeEntry');
  });

  it('refuses an archived party and a missing one', () => {
    const archived = validateEntry(base, [party({ archivedAt: 5 })], '2026-12-23');
    expect(archived.ok).toBe(false);
    if (!archived.ok) expect(archived.code).toBe('partyArchived');

    const missing = validateEntry({ ...base, partyId: 'nope' }, [party()], '2026-12-23');
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe('partyMissing');
  });

  it('numbers references without reusing one', () => {
    expect(nextReference(16)).toBe('D-000016');
    expect(nextReference(1)).toBe('D-000001');
  });
});

describe('reversal rules', () => {
  const debt = entry({ id: 'd1', type: 'DEBT', amountMinor: minor(100) });

  it('refuses a missing target', () => {
    const refused = validateReversal(undefined, [debt]);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('entryMissing');
  });

  it('refuses a reversal of a reversal', () => {
    const reversal = entry({
      id: 'r1',
      type: 'REVERSAL',
      amountMinor: minor(100),
      reversesEntryId: 'd1',
    });
    const refused = validateReversal(reversal, [debt, reversal]);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('reversalOfReversal');
  });

  it('refuses a row that is already cancelled', () => {
    const reversal = entry({
      id: 'r1',
      type: 'REVERSAL',
      amountMinor: minor(100),
      reversesEntryId: 'd1',
    });
    const refused = validateReversal(debt, [debt, reversal]);
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('alreadyReversed');
  });
});

describe('allocation caps', () => {
  const payment = entry({ id: 'pay1', type: 'PAYMENT', amountMinor: minor(100) });
  const debtA = entry({ id: 'a', type: 'DEBT', amountMinor: minor(60), createdAt: 1 });
  const debtB = entry({ id: 'b', type: 'DEBT', amountMinor: minor(60), createdAt: 2 });
  const entries = [payment, debtA, debtB];
  const remaining = (id: string): ReturnType<typeof minor> => (id === 'a' ? minor(60) : minor(60));

  it('accepts a split inside both caps', () => {
    const ok = checkAllocations(
      payment,
      entries,
      [
        { debtEntryId: 'a', amountMinor: minor(60) },
        { debtEntryId: 'b', amountMinor: minor(40) },
      ],
      remaining,
      minor(100),
    );
    expect(ok.ok).toBe(true);
  });

  it('refuses more than the payment still has', () => {
    const refused = checkAllocations(
      payment,
      entries,
      [
        { debtEntryId: 'a', amountMinor: minor(60) },
        { debtEntryId: 'b', amountMinor: minor(60) },
      ],
      remaining,
      minor(100),
    );
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('allocationExceedsPayment');
  });

  it('refuses more than the debt still owes', () => {
    const refused = checkAllocations(
      payment,
      entries,
      [{ debtEntryId: 'a', amountMinor: minor(61) }],
      remaining,
      minor(100),
    );
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('allocationExceedsDebt');
  });

  it('refuses duplicate rows for the same debt whose combined amount exceeds what it owes', () => {
    const refused = checkAllocations(
      payment,
      entries,
      [
        { debtEntryId: 'a', amountMinor: minor(40) },
        { debtEntryId: 'a', amountMinor: minor(30) },
      ],
      remaining,
      minor(100),
    );
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('allocationExceedsDebt');
  });

  it('refuses a debt on another currency, side or party', () => {
    const otherCurrency = entry({ id: 'x', type: 'DEBT', amountMinor: minor(10), currency: 'USD' });
    const refused = checkAllocations(
      payment,
      [...entries, otherCurrency],
      [{ debtEntryId: 'x', amountMinor: minor(10) }],
      () => minor(10),
      minor(100),
    );
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('allocationWrongAccount');
  });

  it('refuses a split that places nothing', () => {
    const refused = checkAllocations(payment, entries, [], remaining, minor(100));
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.code).toBe('allocationNothing');
  });
});
