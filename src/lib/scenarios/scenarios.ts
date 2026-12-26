/**
 * The questions asked of each fixture book, and the figures they must be answered with - added up here, by hand,
 * from the book's own rows.
 *
 * Nothing in this file imports the answerer. A figure is computed by walking the book's rows and adding integers,
 * and the span each question covers is written as two literal days rather than derived from the app's own date
 * helpers. That is the point of the layer: the app and this file arrive at the same number by two different routes,
 * so a bug in either one shows up as a disagreement instead of as a green test.
 */

import { currencyOf } from '../../domain/currencies';
import type { AskCashRow } from '../ask';
import { askDataOf, HOUSEHOLD, SHOP, WHOLESALE, type FixtureBook } from './books';

/** A span of days, written out. The app must resolve the same span for the same words. */
export interface Span {
  readonly start: string;
  readonly end: string;
}

export interface Scenario {
  readonly book: FixtureBook;
  readonly question: string;
  /** What the answer's headline must contain: the figure as the screen prints it, with its currency's name. */
  readonly expected: readonly string[];
  /** Further lines the answer must carry, for a book that holds a second currency. */
  readonly expectedLines: readonly string[];
  /** The span the answer must print. No figure is ever shown without one. */
  readonly period: string;
  /** How the figure was reached, so a failing row can be checked without opening the code. */
  readonly how: string;
}

/**
 * An amount in minor units, printed the way the screen prints it: grouped, no fraction when there is none, and no sign
 * in front - the app shows a magnitude and carries a direction in words (domain/money.ts, formatDisplayIn).
 */
function printed(amountMinor: number): string {
  const absolute = Math.abs(amountMinor);
  const whole = Math.floor(absolute / 100);
  const fraction = absolute % 100;
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const tail = fraction === 0 ? '' : '.' + String(fraction).padStart(2, '0');
  return grouped + tail;
}

/** A figure with the name of its currency, which is how a headline carries it. A short drawer says «عجز». */
function withCurrency(amountMinor: number, currency: string): string {
  const name = currencyOf(currency)?.nameAr ?? currency;
  return printed(amountMinor) + (amountMinor < 0 ? ' عجز ' : ' ') + name;
}

/** A total of nothing is not a figure of zero: the screen says plainly that no row was recorded. */
function figureOrNothing(amountMinor: number, currency: string): readonly string[] {
  return amountMinor === 0 ? ['ما في حركة مسجّلة'] : [withCurrency(amountMinor, currency)];
}

function inSpan(row: AskCashRow, span: Span): boolean {
  return row.dateIso >= span.start && row.dateIso <= span.end;
}

/** Every row that still stands, in one currency, of one kind, in one span, in one category if one is named. */
function rows(
  book: FixtureBook,
  options: {
    kind?: 'INCOME' | 'EXPENSE';
    span?: Span;
    category?: string;
    currency?: string;
  } = {},
): readonly AskCashRow[] {
  const currency = options.currency ?? book.displayCurrency;
  return book.cashRows.filter(
    (row) =>
      !row.cancelled &&
      row.currency === currency &&
      (options.kind === undefined || row.kind === options.kind) &&
      (options.span === undefined || inSpan(row, options.span)) &&
      (options.category === undefined || row.category === options.category),
  );
}

function total(list: readonly AskCashRow[]): number {
  let sum = 0;
  for (const row of list) sum += row.amountMinor;
  return sum;
}

/** The rows the ledger left for one party, on one side, in one currency, with a reversal read as a cancellation. */
function partyRows(book: FixtureBook, partyName: string, side: 'RECEIVABLE' | 'PAYABLE', currency: string) {
  const party = book.parties.find((candidate) => candidate.name === partyName);
  if (party === undefined) throw new Error('no such party in ' + book.key + ': ' + partyName);
  const reversed = new Set(book.entries.map((entry) => entry.reversesEntryId).filter((id) => id !== null));
  return book.entries.filter(
    (entry) =>
      entry.partyId === party.id &&
      entry.side === side &&
      entry.currency === currency &&
      entry.type !== 'REVERSAL' &&
      !reversed.has(entry.id),
  );
}

/** What one party still owes, or is still owed: a debt adds, a payment subtracts, a reversed row is gone. */
function partyBalance(
  book: FixtureBook,
  partyName: string,
  side: 'RECEIVABLE' | 'PAYABLE',
  currency: string,
): number {
  let balance = 0;
  for (const entry of partyRows(book, partyName, side, currency)) {
    balance += entry.type === 'PAYMENT' ? -entry.amountMinor : entry.amountMinor;
  }
  return balance;
}

/** Every party who still owes the book money, in the display currency, in the order the ledger holds them. */
function whoOwes(book: FixtureBook): readonly { name: string; amountMinor: number }[] {
  const out: { name: string; amountMinor: number }[] = [];
  for (const party of book.parties) {
    const balance = partyBalance(book, party.name, 'RECEIVABLE', book.displayCurrency);
    if (balance > 0) out.push({ name: party.name, amountMinor: balance });
  }
  return out;
}

/** The cashbook net: money in minus money out, per currency, from the first row to the last. */
function cashbox(book: FixtureBook, currency: string): number {
  let net = 0;
  for (const row of book.cashRows) {
    if (row.cancelled || row.currency !== currency) continue;
    net += row.kind === 'INCOME' ? row.amountMinor : -row.amountMinor;
  }
  return net;
}

/** The category he spent the most on in the display currency over a span: the largest sum, never a tie invented. */
function topCategory(book: FixtureBook, span: Span): { name: string; amountMinor: number } {
  const totals = new Map<string, number>();
  for (const row of rows(book, { kind: 'EXPENSE', span })) {
    totals.set(row.category, (totals.get(row.category) ?? 0) + row.amountMinor);
  }
  let best: { name: string; amountMinor: number } | null = null;
  for (const [name, amountMinor] of totals) {
    if (best === null || amountMinor > best.amountMinor) best = { name, amountMinor };
  }
  if (best === null) throw new Error('no spending in ' + book.key);
  return best;
}

/** The row the answer calls «آخر حركة»: the latest day, and on that day the first row the book holds. */
function lastMovement(book: FixtureBook): AskCashRow {
  let latest: AskCashRow | null = null;
  for (const row of book.cashRows) {
    if (row.cancelled) continue;
    if (latest === null || row.dateIso > latest.dateIso) latest = row;
  }
  if (latest === null) throw new Error('no rows in ' + book.key);
  return latest;
}

const THIS_MONTH: Span = { start: '2026-12-01', end: '2026-12-31' };
const LAST_MONTH: Span = { start: '2026-11-01', end: '2026-11-30' };
const YESTERDAY: Span = { start: '2026-12-25', end: '2026-12-25' };

const THIS_MONTH_LABEL = 'هذا الشهر: من 1 ديسمبر إلى 31 ديسمبر';
const LAST_MONTH_LABEL = 'الشهر الماضي: من 1 نوفمبر إلى 30 نوفمبر';
const YESTERDAY_LABEL = 'أمس 25 ديسمبر';
const CASHBOX_LABEL = 'من البداية حتى اليوم';
const BALANCE_LABEL = 'حتى اليوم';

/** The questions every book is asked, in the words the screen offers, plus the ones this book can answer. */
export function scenariosFor(book: FixtureBook): readonly Scenario[] {
  const currency = book.displayCurrency;
  const spent = total(rows(book, { kind: 'EXPENSE', span: THIS_MONTH }));
  const income = total(rows(book, { kind: 'INCOME', span: THIS_MONTH }));
  const lastMonthSpent = total(rows(book, { kind: 'EXPENSE', span: LAST_MONTH }));
  const yesterdaySpent = total(rows(book, { kind: 'EXPENSE', span: YESTERDAY }));
  const top = topCategory(book, THIS_MONTH);
  const last = lastMovement(book);
  const owes = whoOwes(book);
  const base: Scenario[] = [
    {
      book,
      question: 'كم صرفت الشهر ده؟',
      expected: figureOrNothing(spent, currency),
      expectedLines: [],
      period: THIS_MONTH_LABEL,
      how: 'كل مصروف في ديسمبر، بلا المقيد الملغى وبلا مصروف نوفمبر',
    },
    {
      book,
      question: 'كم دخل الشهر ده؟',
      expected: figureOrNothing(income, currency),
      expectedLines: [],
      period: THIS_MONTH_LABEL,
      how: 'كل دخل في ديسمبر بالعملة المعروضة',
    },
    {
      book,
      question: 'كم صرفت أمس؟',
      expected: figureOrNothing(yesterdaySpent, currency),
      expectedLines: [],
      period: YESTERDAY_LABEL,
      how: 'مصروف يوم 25 ديسمبر وحده',
    },
    {
      book,
      question: 'كم صرفت الشهر الماضي؟',
      expected: figureOrNothing(lastMonthSpent, currency),
      expectedLines: [],
      period: LAST_MONTH_LABEL,
      how: 'مصروف نوفمبر، وهو لا يدخل في سؤال هذا الشهر',
    },
    {
      book,
      question: 'كم في الصندوق؟',
      expected: [withCurrency(cashbox(book, currency), currency)],
      expectedLines: [],
      period: CASHBOX_LABEL,
      how: 'الدخل ناقص المصروف من أول قيد إلى آخره، بلا المقيد الملغى',
    },
    {
      book,
      question: 'أيش أكثر شيء صرفت عليه؟',
      expected: [top.name, withCurrency(top.amountMinor, currency)],
      expectedLines: [],
      period: THIS_MONTH_LABEL,
      how: 'أكبر مجموع لبند واحد في ديسمبر',
    },
    {
      book,
      question: 'آخر حركة',
      expected: [withCurrency(last.amountMinor, currency)],
      expectedLines: [],
      period: 'بتاريخ ' + last.dateIso,
      how: 'آخر يوم فيه قيد، وأول قيد في ذلك اليوم',
    },
  ];

  if (owes.length > 0) {
    base.push({
      book,
      question: 'مين عليه دين؟',
      expected: owes.map((row) => row.name + ' ' + withCurrency(row.amountMinor, currency)),
      expectedLines: [],
      period: BALANCE_LABEL,
      how: 'كل حساب مفتوح على جهة العميل، بعد خصم الدفعات',
    });
  }

  return [...base, ...extraScenarios(book)];
}

/** The questions that depend on what a particular book holds: a name, a second currency, a category. */
function extraScenarios(book: FixtureBook): readonly Scenario[] {
  const currency = book.displayCurrency;
  const out: Scenario[] = [];

  if (book.key === SHOP.key) {
    const balance = partyBalance(book, 'أحمد الحميري', 'RECEIVABLE', currency);
    out.push({
      book,
      question: 'كم باقي عند أحمد الحميري؟',
      expected: ['أحمد الحميري', withCurrency(balance, currency)],
      expectedLines: [],
      period: BALANCE_LABEL,
      how: 'دين 1,200 ناقص دفعة 500',
    });
    const owedByMe = partyBalance(book, 'أبو أحمد', 'PAYABLE', currency);
    out.push({
      book,
      question: 'كم له عندي أبو أحمد؟',
      expected: [withCurrency(owedByMe, currency)],
      expectedLines: [],
      period: BALANCE_LABEL,
      how: 'دين 2,000 على المخزون ناقص دفعة 800',
    });
    const goods = total(rows(book, { kind: 'EXPENSE', span: THIS_MONTH, category: 'بضاعة ومخزون' }));
    out.push({
      book,
      question: 'كم صرفت على البضاعة؟',
      expected: [withCurrency(goods, currency)],
      expectedLines: [],
      period: THIS_MONTH_LABEL,
      how: 'بند «بضاعة ومخزون» في ديسمبر، بلا القيد الملغى',
    });
  }

  if (book.key === WHOLESALE.key) {
    // Ali's 900,000 debt was reversed the same day; only the 90,000 that replaced it is his.
    const ali = partyBalance(book, 'علي عبدالله', 'RECEIVABLE', currency);
    out.push({
      book,
      question: 'كم باقي عند علي عبدالله؟',
      expected: ['علي عبدالله', withCurrency(ali, currency)],
      expectedLines: [],
      period: BALANCE_LABEL,
      how: 'القيد المعكوس لا يبقى: 90,000 هي الباقية',
    });
    const usdIncome = total(rows(book, { kind: 'INCOME', span: THIS_MONTH, currency: 'USD' }));
    out.push({
      book,
      question: 'كم دخل الشهر ده؟',
      expected: [withCurrency(total(rows(book, { kind: 'INCOME', span: THIS_MONTH })), currency)],
      expectedLines: [withCurrency(usdIncome, 'USD')],
      period: THIS_MONTH_LABEL,
      how: 'الريال في السطر الأول، والدولار في سطر ثانٍ، ولا يجمعان',
    });
  }

  if (book.key === HOUSEHOLD.key) {
    const food = total(rows(book, { kind: 'EXPENSE', span: THIS_MONTH, category: 'طعام وشراب' }));
    out.push({
      book,
      question: 'كم صرفت على الأكل؟',
      expected: [withCurrency(food, currency)],
      expectedLines: [],
      period: THIS_MONTH_LABEL,
      how: 'بند «طعام وشراب» في ديسمبر، بلا الطلب الملغى',
    });
    const rent = partyBalance(book, 'صاحب الشقة', 'PAYABLE', currency);
    out.push({
      book,
      question: 'كم له عندي صاحب الشقة؟',
      // Nothing is owed to him, so the answer is the sentence, in his direction: not a figure of zero.
      expected: rent === 0 ? ['ما له عندك شيء'] : [withCurrency(rent, currency)],
      expectedLines: [],
      period: BALANCE_LABEL,
      how: 'إيجار 600 ثم سُدّد كاملاً، فالباقي صفر',
    });
  }

  return out;
}

export const ALL_SCENARIOS: readonly Scenario[] = [SHOP, WHOLESALE, HOUSEHOLD].flatMap((book) =>
  scenariosFor(book),
);

/** The books, for a caller that wants to run them all. */
export const SCENARIO_BOOKS = [SHOP, WHOLESALE, HOUSEHOLD] as const;

/** A book as the answerer reads it, exported so a caller does not have to know the mapping. */
export { askDataOf };
