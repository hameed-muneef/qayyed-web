/**
 * Two deeper books, for the shapes a month-long book cannot reach: a whole year of trading, and a book that holds two
 * currencies at once.
 *
 * Every figure in the scenarios below is written as a literal that a person can add up from the rows above it, and the
 * `how` line says which rows were added. Nothing here is derived from the answerer, so a disagreement is a real one.
 *
 * The year book answers the questions a merchant asks after a year of trading - this month, last month, this week,
 * today, the year, the top category - and the two-currency book answers the ones where the second currency must never be
 * folded into the first: each currency prints on its own line, and the net names the currency it was computed in.
 */
import { minor } from '../../domain/money';
import type { LedgerEntry, Party } from '../../domain/types';
import type { AskCashRow } from '../ask';
import type { FixtureBook } from './books';

function cash(
  kind: 'INCOME' | 'EXPENSE',
  category: string,
  amountMinor: number,
  dateIso: string,
  currency = 'YER',
  note: string | null = null,
): AskCashRow {
  return {
    kind,
    category,
    currency,
    amountMinor: minor(amountMinor),
    dateIso,
    note,
    party: null,
    cancelled: false,
  };
}

function party(id: string, name: string): Party {
  return { id, name, phone: null, isCustomer: true, isSupplier: false, archivedAt: null, createdAt: 1 };
}

function entry(input: {
  readonly partyId: string;
  readonly side: 'RECEIVABLE' | 'PAYABLE';
  readonly amountMinor: number;
  readonly entryDate: string;
  readonly currency?: string;
}): LedgerEntry {
  return {
    id: 'y-' + input.partyId + '-' + input.entryDate,
    reference: 'D-' + input.partyId + input.entryDate,
    type: 'DEBT',
    partyId: input.partyId,
    side: input.side,
    currency: input.currency ?? 'YER',
    amountMinor: minor(input.amountMinor),
    entryDate: input.entryDate,
    dueDate: null,
    description: null,
    createdAt: 1,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'user',
    purpose: '',
  };
}

/**
 * A year of the same three rows a month: stock on the 5th, a day's sales on the 10th, transport on the 20th. Then two
 * more rows in the last week of December, so the week and the day are not the whole month by accident.
 */
const YEAR_MONTHS: readonly string[] = [
  '01',
  '02',
  '03',
  '04',
  '05',
  '06',
  '07',
  '08',
  '09',
  '10',
  '11',
  '12',
];

const yearCash: AskCashRow[] = YEAR_MONTHS.flatMap((month) => [
  cash('EXPENSE', 'بضاعة ومخزون', 10_000, '2026-' + month + '-05'),
  cash('INCOME', 'مبيعات', 15_000, '2026-' + month + '-10'),
  cash('EXPENSE', 'مواصلات', 5_000, '2026-' + month + '-20'),
]).concat([
  // The last week of December: a sale on the 24th and a small expense on the day he is asking (Saturday the 26th).
  cash('INCOME', 'مبيعات', 7_000, '2026-12-24'),
  cash('EXPENSE', 'طعام وشراب', 3_000, '2026-12-26'),
]);

export const YEAR: FixtureBook = {
  name: 'سنة كاملة',
  key: 'year',
  today: '2026-12-26',
  displayCurrency: 'YER',
  parties: [party('y-p1', 'أحمد الحميري')],
  entries: [entry({ partyId: 'y-p1', side: 'RECEIVABLE', amountMinor: 12_000, entryDate: '2026-12-02' })],
  cashRows: yearCash,
  about: 'سنة كاملة: ثلاثة صفوف كل شهر، ثم بيع ومصروف في آخر أسبوع من ديسمبر.',
};

/** Two currencies in the same month, and a party on each side, so nothing may be added across them. */
export const TWO_CURRENCY: FixtureBook = {
  name: 'دفتر بعملتين',
  key: 'two-currency',
  today: '2026-12-26',
  displayCurrency: 'YER',
  parties: [party('t-p1', 'محمد'), party('t-p2', 'سالم')],
  entries: [
    entry({ partyId: 't-p1', side: 'RECEIVABLE', amountMinor: 30_000, entryDate: '2026-12-05' }),
    entry({
      partyId: 't-p2',
      side: 'RECEIVABLE',
      amountMinor: 1_500,
      entryDate: '2026-12-06',
      currency: 'USD',
    }),
  ],
  cashRows: [
    cash('EXPENSE', 'بضاعة ومخزون', 20_000, '2026-12-10'),
    cash('INCOME', 'مبيعات', 50_000, '2026-12-12'),
    cash('EXPENSE', 'بضاعة ومخزون', 2_500, '2026-12-15', 'USD'),
    cash('INCOME', 'مبيعات', 4_000, '2026-12-16', 'USD'),
  ],
  about: 'دفتر بعملتين: ريال ودولار في نفس الشهر، وكل عميل بعملته.',
};
