import { describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import type { LedgerEntry } from '../domain/types';
import { askLocally, type AskCashRow, type AskData } from './ask';

/**
 * Spending by category, and the two totals with nobody named.
 *
 * His own words: «كم طلع ايجار وكهرباء» is a budget line, «كم صرفت حق الاكل والمواصلات» is a line the book has and a
 * word it does not, «كم دفعت للمورد هذا الشهر» is what he paid his suppliers and «كم سددت من ديوني هذا الشهر» is what he
 * settled of his own debt. Each answer says back the question he asked, and none of them falls back to the whole outflow.
 */
const cash = (over: Partial<AskCashRow>): AskCashRow => ({
  kind: over.kind ?? 'EXPENSE',
  category: over.category ?? 'بضاعة ومخزون',
  currency: over.currency ?? 'YER',
  amountMinor: over.amountMinor ?? minor(100_000),
  dateIso: over.dateIso ?? '2026-12-20',
  note: null,
  party: over.party ?? null,
  cancelled: over.cancelled ?? false,
});

function book(entries: readonly LedgerEntry[] = []): AskData {
  return {
    today: '2026-12-27',
    cashRows: [
      cash({ category: 'إيجار ومرافق', amountMinor: minor(120_000), dateIso: '2026-12-10' }),
      cash({ category: 'مواصلات', amountMinor: minor(200_000), dateIso: '2026-12-26' }),
      cash({ category: 'مواصلات', amountMinor: minor(150_000), dateIso: '2026-12-22' }),
      cash({ category: 'بضاعة ومخزون', amountMinor: minor(300_000), dateIso: '2026-12-05' }),
    ],
    entries,
    parties: [],
    displayCurrency: 'YER',
    openDebts: [],
    budget: {
      name: 'ميزانية الشهر',
      currency: 'YER',
      periodLabel: 'ديسمبر 2026',
      periodStartIso: '2026-12-01',
      plannedMinor: minor(10_000_000),
      spentMinor: minor(6_200_000),
      remainingMinor: minor(3_800_000),
      percent: 62,
      status: 'ok',
      periodEndIso: '2026-12-31',
      availableTodayMinor: minor(125_000),
      ended: false,
      lines: [
        {
          category: 'إيجار ومرافق',
          budgetedMinor: minor(300_000),
          spentMinor: minor(120_000),
          remainingMinor: minor(180_000),
          percent: 40,
          overLimit: false,
        },
        {
          category: 'مواصلات',
          budgetedMinor: minor(400_000),
          spentMinor: minor(350_000),
          remainingMinor: minor(50_000),
          percent: 88,
          overLimit: false,
        },
      ],
    },
  } as unknown as AskData;
}

const payment = (over: Partial<LedgerEntry>): LedgerEntry =>
  ({
    id: 'e1',
    reference: 'P-000001',
    type: 'PAYMENT',
    partyId: 'p1',
    side: 'PAYABLE',
    currency: 'YER',
    amountMinor: minor(700_000),
    entryDate: '2026-12-15',
    dueDate: null,
    description: null,
    createdAt: 1,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'merchant',
    purpose: '',
    ...over,
  }) as LedgerEntry;

describe('a budget category he names', () => {
  it('answers «كم طلع ايجار وكهرباء» from the budget line, in the budget words', () => {
    const answer = askLocally('كم طلع ايجار وكهرباء', book());
    expect(answer.headline).toBe('صرفت على «إيجار ومرافق» ديسمبر 2026: 1,200 ريال يمني');
  });

  it('answers a category the budget does not carry from the cashbook, and names the word it could not map', () => {
    const answer = askLocally('كم صرفت حق الاكل والمواصلات', book());
    expect(answer.headline).toContain('مواصلات');
    expect(answer.lines.join(' ')).toContain('«الاكل»');
    expect(answer.lines.join(' ')).toContain('البنود اللي عندك');
  });

  it('names the categories the book has instead of picking one when nothing maps', () => {
    const answer = askLocally('كم صرفت على الاكل', book());
    expect(answer.kind).toBe('unknown');
    expect(answer.headline).toContain('البنود اللي عندك');
    expect(answer.headline).toContain('مواصلات');
  });
});

describe('the two totals with nobody named', () => {
  it('answers «كم دفعت للمورد هذا الشهر» with what he paid suppliers, not the whole outflow', () => {
    const answer = askLocally('كم دفعت للمورد هذا الشهر', book([payment({})]));
    expect(answer.headline).toBe('دفعت للموردين هذا الشهر: 7,000 ريال يمني');
  });

  it('answers «كم سددت من ديوني هذا الشهر» in its own words, from the same rows', () => {
    const answer = askLocally('كم سددت من ديوني هذا الشهر', book([payment({})]));
    expect(answer.headline).toBe('سددت من ديونك هذا الشهر: 7,000 ريال يمني');
  });

  it('says there is none rather than showing the month spending when nothing was paid', () => {
    const answer = askLocally('كم دفعت للمورد هذا الشهر', book());
    expect(answer.headline).toBe('ما في سداد للموردين مسجّل هذا الشهر.');
  });

  it('leaves a payment from another month out of this month', () => {
    const answer = askLocally('كم سددت من ديوني هذا الشهر', book([payment({ entryDate: '2026-11-15' })]));
    expect(answer.headline).toBe('ما في سداد من ديونك مسجّل هذا الشهر.');
  });
});
