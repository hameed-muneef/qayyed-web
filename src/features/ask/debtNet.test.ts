import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { LedgerEntry, Party } from '../../domain/types';
import type { AskCashRow, AskData } from '../../lib/ask';
import { resolveAskTurn } from './askTurn';

/**
 * «صافي الديون» is the debts screen's figure, and «تحصيل» is the cashbook's own line.
 *
 * The merchant has both screens in front of him. An answer that prints the month's cash net under the debts name, or
 * the income figure under the collections name, is a figure from a different question wearing the right words.
 */

const TODAY = '2026-12-26';

function party(id: string, name: string): Party {
  return { id, name, phone: null, isCustomer: true, isSupplier: false, archivedAt: null, createdAt: 1 };
}

function cashRow(kind: 'INCOME' | 'EXPENSE', category: string, amount: number): AskCashRow {
  return {
    kind,
    category,
    currency: 'YER',
    amountMinor: minor(amount * 100),
    dateIso: '2026-12-05',
    note: null,
    party: null,
    cancelled: false,
  };
}

function book(): AskData {
  const entries = [
    {
      id: 'd1',
      reference: 'D-1',
      type: 'DEBT',
      partyId: 'p1',
      side: 'RECEIVABLE',
      currency: 'YER',
      amountMinor: minor(657_700 * 100),
      entryDate: TODAY,
      dueDate: null,
      description: null,
      createdAt: 1,
      reversesEntryId: null,
      correctionOfId: null,
      actor: 'user',
      purpose: '',
    } as unknown as LedgerEntry,
    {
      id: 'd2',
      reference: 'D-2',
      type: 'DEBT',
      partyId: 'p2',
      side: 'PAYABLE',
      currency: 'YER',
      amountMinor: minor(453_000 * 100),
      entryDate: TODAY,
      dueDate: null,
      description: null,
      createdAt: 1,
      reversesEntryId: null,
      correctionOfId: null,
      actor: 'user',
      purpose: '',
    } as unknown as LedgerEntry,
  ];
  return {
    today: TODAY,
    parties: [party('p1', 'أحمد'), party('p2', 'سالم')],
    entries,
    cashRows: [
      // A month of trade: sales income, a collection against debts, and spend.
      cashRow('INCOME', 'مبيعات', 170_100),
      cashRow('INCOME', 'تحصيل دين', 194_300),
      cashRow('EXPENSE', 'بضاعة ومخزون', 210_200),
    ],
    displayCurrency: 'YER',
    openDebts: [
      {
        partyName: 'أحمد',
        side: 'RECEIVABLE',
        currency: 'YER',
        remainingMinor: minor(657_700 * 100),
        entryDate: TODAY,
        dueDate: null,
      },
      {
        partyName: 'سالم',
        side: 'PAYABLE',
        currency: 'YER',
        remainingMinor: minor(453_000 * 100),
        entryDate: TODAY,
        dueDate: null,
      },
    ],
  } as unknown as AskData;
}

function ask(question: string): string {
  const turn = resolveAskTurn({ question, context: { topic: 'none' } as never, data: book() });
  return [turn.reply.headline, ...(turn.reply.lines ?? [])].join(' | ');
}

describe('the debts net', () => {
  it('answers «صافي الديون» with the debts screen net, not the month cash net', () => {
    const answer = ask('صافي الديون');
    expect(answer).toContain('204,700');
    expect(answer).toContain('فائض');
    // The month's cash net is a different figure and must not wear this name.
    expect(answer).not.toContain('39,800');
  });
});

describe('collections', () => {
  it('answers «كم تحصيل الشهر ده» with the collections line, not the income figure', () => {
    const answer = ask('كم تحصيل الشهر ده');
    expect(answer).toContain('194,300');
    expect(answer).not.toContain('364,400');
  });
});
