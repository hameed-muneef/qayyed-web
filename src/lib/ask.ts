/**
 * The ask screen's brain: six fixed questions, answered from the app's own books and nothing else.
 *
 * The dictionary matches first and always, and a matched question never touches the network. A number here is only
 * ever summed from stored rows - a model may, at most, pick which of the six questions a free phrasing meant, and a
 * choice it makes is still computed here. Nothing in this file can invent an amount, a party or a period.
 */

import { currencyOf } from '../domain/currencies';
import { addAmounts, formatDisplayIn, minor, type Minor } from '../domain/money';
import { balanceOf, accountKeyOf } from '../domain/ledger';
import type { LedgerEntry, Party, Side } from '../domain/types';
import { addDays, monthPeriod, todayIso } from './dates';
import { isPhraseIn, normalizeSpeech } from './voiceLexicon';

/** The six shapes the screen answers. Everything else is refused with three examples. */
export type AskIntent =
  'PARTY_BALANCE' | 'MONTH_SPENT' | 'MONTH_INCOME' | 'CASHBOX' | 'WHO_OWES' | 'LAST_MOVEMENT';

export type AskDirection = 'OWED_TO_ME' | 'OWED_BY_ME';

/** The spans a question can name. A spending or income question with no span means this month, as it always did. */
export type AskPeriod =
  'TODAY' | 'YESTERDAY' | 'THIS_WEEK' | 'LAST_WEEK' | 'THIS_MONTH' | 'LAST_MONTH' | 'THIS_YEAR';

export interface AskQuery {
  readonly intent: AskIntent;
  readonly partyName?: string;
  readonly direction?: AskDirection;
  readonly category?: string;
  readonly period?: AskPeriod;
}

/** A row as the cashbook holds it, without the feature module that owns it. */
export interface AskCashRow {
  readonly kind: 'INCOME' | 'EXPENSE';
  readonly category: string;
  readonly currency: string;
  readonly amountMinor: Minor;
  readonly dateIso: string;
  readonly note: string | null;
  readonly party: string | null;
  readonly cancelled: boolean;
}

export interface AskData {
  readonly today: string;
  readonly cashRows: readonly AskCashRow[];
  readonly entries: readonly LedgerEntry[];
  readonly parties: readonly Party[];
  /** The currency the screen shows first; the rest follow if the book holds more than one. */
  readonly displayCurrency: string;
}

export interface AskAnswer {
  /** «answer» has a figure from the book; «unknown» says plainly that the question was not understood. */
  readonly kind: 'answer' | 'unknown';
  readonly headline: string;
  /** The period, always present on an answer, so no number is ever shown without the span it covers. */
  readonly period: string;
  /** Further lines: one per extra currency, or the parties who owe. */
  readonly lines: readonly string[];
  /** The question that was understood, for the small print above the answer. */
  readonly understoodAs: string | null;
}

const QUESTION_OPENERS: readonly string[] = ['كم', 'كام', 'قديش', 'بكم', 'شو', 'ايش', 'مين', 'منو', 'وش'];

function words(text: string): readonly string[] {
  return normalizeSpeech(text)
    .split(' ')
    .filter((word) => word !== '');
}

/** True when any of these phrases is in the question. */
function says(normalized: string, phrases: readonly string[]): boolean {
  return phrases.some((phrase) => isPhraseIn(normalized, phrase));
}

const LAST_MOVEMENT_PHRASES = [
  'اخر حركه',
  'اخر حركة',
  'اخر قيد',
  'اخر عمليه',
  'اخر عملية',
  'اخر شي',
  'اخر شي صار',
  'اخر مدخول',
  'اخر ما سجلت',
];

const CASHBOX_PHRASES = [
  'في الصندوق',
  'بالصندوق',
  'الصندوق',
  'في الدرج',
  'رصيد الصندوق',
  'كام في الصندوق',
  'كم عندي في الصندوق',
  'كم معي',
  'السيوله',
];

const TOP_CATEGORY_PHRASES = [
  'اكثر شي صرفت عليه',
  'اكثر شيء صرفت عليه',
  'اكثر ما صرفت عليه',
  'اكثر مصروف',
  'اكثر بند',
  'على ايش صرفت اكثر',
  'على شنو صرفت اكثر',
  'وين راح اكثر',
  'اكثر صرف',
  'اكبر مصروف',
];

const WHO_OWES_PHRASES = [
  'مين عليه دين',
  'مين عليهم دين',
  'مين مديون',
  'مين عليه فلوس',
  'مين لي عليه',
  'منو عليه دين',
  'من عليه دين',
  'مين ما سدد',
  'الدين عند مين',
];

const SPENT_PHRASES = [
  'كم صرفت',
  'كم اصرفت',
  'كم مصروف',
  'كم المصروف',
  'كم مصروفي',
  'كم صرفي',
  'كم صرفنا',
  'شو صرفت',
  'ايش صرفت',
  'قديش صرفت',
  'كام صرفت',
  'كم خرجت',
];

const INCOME_PHRASES = [
  'كم دخل',
  'كم الدخل',
  'كم دخلني',
  'كم قبضت',
  'كم استلمت',
  'كم المبيعات',
  'كم بعت',
  'شو دخل',
  'ايش دخل',
  'قديش دخل',
  'كام دخل',
];

const BALANCE_OWED_TO_ME = [
  'باقي عند',
  'باقي علي',
  'باقي عليه',
  'باقي عليهم',
  'عليه',
  'عليها',
  'عليهم',
  'لي عنده',
  'لي عند',
  'مطلوب من',
  'كم عليه',
  'كم عند',
];

const BALANCE_OWED_BY_ME = ['له عندي', 'لها عندي', 'له علي', 'عليه لي', 'انا عليه', 'باقي له عندي', 'كم له'];

/** The categories the cashbook writes, so a question about one maps to a real bucket. */
const CATEGORY_WORDS: readonly { readonly category: string; readonly phrases: readonly string[] }[] = [
  { category: 'بضاعة ومخزون', phrases: ['البضاعه', 'بضاعه', 'المخزون', 'مخزون', 'المشتريات', 'مشتريات'] },
  { category: 'إيجار ومرافق', phrases: ['الايجار', 'ايجار', 'الكهرباء', 'كهرباء', 'المياه', 'مياه'] },
  { category: 'رواتب وأجور', phrases: ['الرواتب', 'رواتب', 'الاجور', 'اجور', 'العمال', 'عمال'] },
  { category: 'مواصلات', phrases: ['المواصلات', 'مواصلات', 'البنزين', 'بنزين', 'الديزل', 'ديزل'] },
  { category: 'طعام وشراب', phrases: ['الاكل', 'اكل', 'الطعام', 'طعام', 'القهوه', 'قهوه'] },
];

function categoryIn(normalized: string): string | null {
  for (const entry of CATEGORY_WORDS) {
    if (entry.phrases.some((phrase) => isPhraseIn(normalized, phrase))) return entry.category;
  }
  return null;
}

/** The words that name a span, longest first so «الشهر اللي فات» is not read as «الشهر». */
const PERIOD_PHRASES: readonly { readonly period: AskPeriod; readonly phrases: readonly string[] }[] = [
  {
    period: 'LAST_MONTH',
    phrases: ['الشهر اللي فات', 'الشهر الماضي', 'الشهر اللي مضى', 'شهر فات', 'الشهر السابق'],
  },
  { period: 'THIS_WEEK', phrases: ['هذا الاسبوع', 'الاسبوع ده', 'الاسبوع الحالي', 'هذا الاسبوع'] },
  { period: 'LAST_WEEK', phrases: ['اخر اسبوع', 'اخر 7 ايام', 'اخر سبع ايام', 'الاسبوع اللي فات'] },
  { period: 'THIS_YEAR', phrases: ['هذه السنه', 'هذا العام', 'السنه دي', 'هذه السنة', 'السنه الحاليه'] },
  { period: 'TODAY', phrases: ['اليوم', 'النهارده', 'النهاردة', 'اليوم ده'] },
  { period: 'YESTERDAY', phrases: ['امس', 'امبارح', 'البارح', 'البارحه'] },
  { period: 'THIS_MONTH', phrases: ['هذا الشهر', 'الشهر ده', 'الشهر الحالي'] },
];

/** Which span the question names, or null when it names none. */
export function periodIn(raw: string): AskPeriod | null {
  const normalized = normalizeSpeech(raw);
  for (const entry of PERIOD_PHRASES) {
    if (entry.phrases.some((phrase) => isPhraseIn(normalized, phrase))) return entry.period;
  }
  return null;
}

export interface ResolvedPeriod {
  readonly start: string;
  readonly end: string;
  readonly label: string;
}

const MONTH_NAMES: readonly string[] = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

function dayLabel(iso: string): string {
  return String(Number(iso.slice(8, 10))) + ' ' + (MONTH_NAMES[Number(iso.slice(5, 7)) - 1] ?? '');
}

/** Saturday starts the week where this book is kept, so the span he means by «هذا الأسبوع» starts then. */
function weekStart(iso: string): string {
  const weekday = new Date(iso + 'T00:00:00Z').getUTCDay();
  const back = (weekday + 1) % 7;
  return addDays(iso, -back);
}

function yearStart(iso: string): string {
  return iso.slice(0, 4) + '-01-01';
}

function yearEnd(iso: string): string {
  return iso.slice(0, 4) + '-12-31';
}

/** The span and the words the answer prints for it. Every answer carries one. */
export function resolvePeriod(period: AskPeriod | undefined, today: string): ResolvedPeriod {
  switch (period) {
    case 'TODAY':
      return { start: today, end: today, label: 'اليوم ' + dayLabel(today) };
    case 'YESTERDAY': {
      const day = addDays(today, -1);
      return { start: day, end: day, label: 'أمس ' + dayLabel(day) };
    }
    case 'THIS_WEEK': {
      const start = weekStart(today);
      return { start, end: today, label: 'هذا الأسبوع: من ' + dayLabel(start) + ' إلى ' + dayLabel(today) };
    }
    case 'LAST_WEEK': {
      const start = addDays(today, -6);
      return { start, end: today, label: 'آخر 7 أيام: من ' + dayLabel(start) + ' إلى ' + dayLabel(today) };
    }
    case 'LAST_MONTH': {
      const previous = monthPeriod(addDays(monthPeriod(today).start, -1));
      return {
        start: previous.start,
        end: previous.end,
        label: 'الشهر الماضي: من ' + dayLabel(previous.start) + ' إلى ' + dayLabel(previous.end),
      };
    }
    case 'THIS_YEAR':
      return {
        start: yearStart(today),
        end: yearEnd(today),
        label: 'هذه السنة: من 1 يناير إلى ' + dayLabel(today),
      };
    case 'THIS_MONTH':
    case undefined:
    default: {
      const month = monthPeriod(today);
      return {
        start: month.start,
        end: month.end,
        label: 'هذا الشهر: من ' + dayLabel(month.start) + ' إلى ' + dayLabel(month.end),
      };
    }
  }
}

/** The party he named, as the book spells it. The longest name that appears wins, so «أبو أحمد» beats «أحمد». */
export function partyInQuestion(raw: string, parties: readonly Party[]): Party | null {
  const normalized = normalizeSpeech(raw);
  let best: Party | null = null;
  let bestLength = 0;
  for (const party of parties) {
    const name = normalizeSpeech(party.name).trim();
    if (name === '') continue;
    if (!isPhraseIn(normalized, name)) continue;
    if (name.length > bestLength) {
      best = party;
      bestLength = name.length;
    }
  }
  return best;
}

/**
 * The dictionary's reading of a question, or null when it does not recognise one. Order matters: a question about
 * last movement is not a question about spending, and «كم صرفت على البضاعة» is spending with a category.
 */
export function matchAskQuery(raw: string, parties: readonly Party[] = []): AskQuery | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const normalized = normalizeSpeech(trimmed);
  const party = partyInQuestion(trimmed, parties);
  const category = categoryIn(normalized);

  if (says(normalized, LAST_MOVEMENT_PHRASES)) return { intent: 'LAST_MOVEMENT' };

  // «مين عليه دين» is asked about the book, not about one person, so it is read before the balance phrases.
  if (says(normalized, WHO_OWES_PHRASES)) return { intent: 'WHO_OWES' };

  // «كم له عندي» asks what he is owed by me; «كم باقي عند أحمد» asks what Ahmed still owes me. Without a name
  // neither can be answered, and the screen says so instead of guessing who he meant.
  if (party !== null && says(normalized, BALANCE_OWED_BY_ME)) {
    return { intent: 'PARTY_BALANCE', direction: 'OWED_BY_ME', partyName: party.name };
  }
  if (party !== null && says(normalized, BALANCE_OWED_TO_ME)) {
    return { intent: 'PARTY_BALANCE', direction: 'OWED_TO_ME', partyName: party.name };
  }

  const period = periodIn(trimmed) ?? undefined;

  if (says(normalized, TOP_CATEGORY_PHRASES)) {
    return period === undefined ? { intent: 'TOP_CATEGORY' } : { intent: 'TOP_CATEGORY', period };
  }

  if (says(normalized, SPENT_PHRASES)) {
    if (category !== null) return { intent: 'MONTH_SPENT', category, period };
    return period === undefined ? { intent: 'MONTH_SPENT' } : { intent: 'MONTH_SPENT', period };
  }
  if (says(normalized, INCOME_PHRASES)) {
    return period === undefined ? { intent: 'MONTH_INCOME' } : { intent: 'MONTH_INCOME', period };
  }

  if (says(normalized, CASHBOX_PHRASES)) return { intent: 'CASHBOX' };

  // A bare «كم باقي عند أحمد» with no verb still asks about the party.
  if (party !== null && QUESTION_OPENERS.some((word) => words(trimmed).includes(word))) {
    return { intent: 'PARTY_BALANCE', direction: 'OWED_TO_ME', partyName: party.name };
  }
  return null;
}

function currencyName(code: string): string {
  return currencyOf(code)?.nameAr ?? code;
}

function money(amount: Minor, currency: string): string {
  return formatDisplayIn(currency, amount) + ' ' + currencyName(currency);
}

/** Sums by currency, display currency first, and drops the ones with nothing in them. */
function byCurrency(totals: ReadonlyMap<string, Minor>, displayCurrency: string): readonly string[] {
  const codes = [...totals.keys()].filter((code) => totals.get(code) !== 0);
  codes.sort((a, b) => (a === displayCurrency ? -1 : b === displayCurrency ? 1 : a < b ? -1 : 1));
  return codes.map((code) => money(totals.get(code)!, code));
}

function addInto(totals: Map<string, Minor>, currency: string, amount: Minor): void {
  totals.set(currency, addAmounts(totals.get(currency) ?? minor(0), amount));
}

/** The span and the words the answer prints for it. Every answer carries one. */
export function resolvePeriod(period: AskPeriod | undefined, today: string): ResolvedPeriod {
  switch (period) {
    case 'TODAY':
      return { start: today, end: today, label: 'اليوم ' + dayLabel(today) };
    case 'YESTERDAY': {
      const day = addDays(today, -1);
      return { start: day, end: day, label: 'أمس ' + dayLabel(day) };
    }
    case 'THIS_WEEK': {
      const start = weekStart(today);
      return { start, end: today, label: 'هذا الأسبوع: من ' + dayLabel(start) + ' إلى ' + dayLabel(today) };
    }
    case 'LAST_WEEK': {
      const start = addDays(today, -6);
      return { start, end: today, label: 'آخر 7 أيام: من ' + dayLabel(start) + ' إلى ' + dayLabel(today) };
    }
    case 'LAST_MONTH': {
      const previous = monthPeriod(addDays(monthPeriod(today).start, -1));
      return {
        start: previous.start,
        end: previous.end,
        label: 'الشهر الماضي: من ' + dayLabel(previous.start) + ' إلى ' + dayLabel(previous.end),
      };
    }
    case 'THIS_YEAR':
      return {
        start: yearStart(today),
        end: yearEnd(today),
        label: 'هذه السنة: من 1 يناير إلى ' + dayLabel(today),
      };
    case 'THIS_MONTH':
    case undefined:
    default: {
      const month = monthPeriod(today);
      return {
        start: month.start,
        end: month.end,
        label: 'هذا الشهر: من ' + dayLabel(month.start) + ' إلى ' + dayLabel(month.end),
      };
    }
  }
}

/** The party he named, as the book spells it. The longest name that appears wins, so «أبو أحمد» beats «أحمد». */
export function partyInQuestion(raw: string, parties: readonly Party[]): Party | null {
  const normalized = normalizeSpeech(raw);
  let best: Party | null = null;
  let bestLength = 0;
  for (const party of parties) {
    const name = normalizeSpeech(party.name).trim();
    if (name === '') continue;
    if (!isPhraseIn(normalized, name)) continue;
    if (name.length > bestLength) {
      best = party;
      bestLength = name.length;
    }
  }
  return best;
}

/**
 * The dictionary's reading of a question, or null when it does not recognise one. Order matters: a question about
 * last movement is not a question about spending, and «كم صرفت على البضاعة» is spending with a category.
 */
export function matchAskQuery(raw: string, parties: readonly Party[] = []): AskQuery | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const normalized = normalizeSpeech(trimmed);
  const party = partyInQuestion(trimmed, parties);
  const category = categoryIn(normalized);

  if (says(normalized, LAST_MOVEMENT_PHRASES)) return { intent: 'LAST_MOVEMENT' };

  // «مين عليه دين» is asked about the book, not about one person, so it is read before the balance phrases.
  if (says(normalized, WHO_OWES_PHRASES)) return { intent: 'WHO_OWES' };

  // «كم له عندي» asks what he is owed by me; «كم باقي عند أحمد» asks what Ahmed still owes me. Without a name
  // neither can be answered, and the screen says so instead of guessing who he meant.
  if (party !== null && says(normalized, BALANCE_OWED_BY_ME)) {
    return { intent: 'PARTY_BALANCE', direction: 'OWED_BY_ME', partyName: party.name };
  }
  if (party !== null && says(normalized, BALANCE_OWED_TO_ME)) {
    return { intent: 'PARTY_BALANCE', direction: 'OWED_TO_ME', partyName: party.name };
  }

  const period = periodIn(trimmed) ?? undefined;

  if (says(normalized, TOP_CATEGORY_PHRASES)) {
    return period === undefined ? { intent: 'TOP_CATEGORY' } : { intent: 'TOP_CATEGORY', period };
  }

  if (says(normalized, SPENT_PHRASES)) {
    if (category !== null) return { intent: 'MONTH_SPENT', category, period };
    return period === undefined ? { intent: 'MONTH_SPENT' } : { intent: 'MONTH_SPENT', period };
  }
  if (says(normalized, INCOME_PHRASES)) {
    return period === undefined ? { intent: 'MONTH_INCOME' } : { intent: 'MONTH_INCOME', period };
  }

  if (says(normalized, CASHBOX_PHRASES)) return { intent: 'CASHBOX' };

  // A bare «كم باقي عند أحمد» with no verb still asks about the party.
  if (party !== null && QUESTION_OPENERS.some((word) => words(trimmed).includes(word))) {
    return { intent: 'PARTY_BALANCE', direction: 'OWED_TO_ME', partyName: party.name };
  }
  return null;
}

function currencyName(code: string): string {
  return currencyOf(code)?.nameAr ?? code;
}

function money(amount: Minor, currency: string): string {
  return formatDisplayIn(currency, amount) + ' ' + currencyName(currency);
}

/** Sums by currency, display currency first, and drops the ones with nothing in them. */
function byCurrency(totals: ReadonlyMap<string, Minor>, displayCurrency: string): readonly string[] {
  const codes = [...totals.keys()].filter((code) => totals.get(code) !== 0);
  codes.sort((a, b) => (a === displayCurrency ? -1 : b === displayCurrency ? 1 : a < b ? -1 : 1));
  return codes.map((code) => money(totals.get(code)!, code));
}

function addInto(totals: Map<string, Minor>, currency: string, amount: Minor): void {
  totals.set(currency, addAmounts(totals.get(currency) ?? minor(0), amount));
}

function monthName(today: string): string {
  const months = [
    'يناير',
    'فبراير',
    'مارس',
    'أبريل',
    'مايو',
    'يونيو',
    'يوليو',
    'أغسطس',
    'سبتمبر',
    'أكتوبر',
    'نوفمبر',
    'ديسمبر',
  ];
  const month = Number(today.slice(5, 7));
  return months[month - 1] ?? '';
}

/** The span a month answer covers, spelled out: «من 1 ديسمبر إلى 26 ديسمبر». */
function monthPeriodText(today: string): string {
  const period = monthPeriod(today);
  const name = monthName(today);
  const from = Number(period.start.slice(8, 10));
  const to = Number(period.end.slice(8, 10));
  return 'من ' + String(from) + ' ' + name + ' إلى ' + String(to) + ' ' + name;
}

function lastMovement(data: AskData): AskAnswer {
  const rows = data.cashRows.filter((row) => !row.cancelled);
  let latest: AskCashRow | null = null;
  for (const row of rows) {
    if (latest === null || row.dateIso > latest.dateIso) latest = row;
  }
  if (latest === null) {
    return {
      kind: 'answer',
      headline: 'ما في حركة مسجّلة بعد.',
      period: 'من البداية حتى اليوم',
      lines: [],
      understoodAs: 'آخر حركة',
    };
  }
  const kindWord = latest.kind === 'INCOME' ? 'دخل' : 'مصروف';
  const what = latest.note !== null && latest.note.trim() !== '' ? latest.note.trim() : latest.category;
  const who = latest.party !== null && latest.party.trim() !== '' ? ' — ' + latest.party.trim() : '';
  return {
    kind: 'answer',
    headline: 'آخر حركة: ' + kindWord + ' ' + money(latest.amountMinor, latest.currency) + ' — ' + what + who,
    period: 'بتاريخ ' + latest.dateIso,
    lines: [],
    understoodAs: 'آخر حركة',
  };
}

function partyBalance(query: AskQuery, data: AskData): AskAnswer {
  const name = query.partyName ?? '';
  const party = data.parties.find((p) => normalizeSpeech(p.name) === normalizeSpeech(name));
  if (party === undefined) {
    return {
      kind: 'unknown',
      headline: 'ما لقيت حساباً باسم ' + (name === '' ? 'هذا الشخص' : name) + '.',
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  const side: Side = query.direction === 'OWED_BY_ME' ? 'PAYABLE' : 'RECEIVABLE';
  const totals = new Map<string, Minor>();
  // One balance per account: a party with a debt and a payment on it has one account, not two.
  const seen = new Set<string>();
  for (const entry of data.entries) {
    if (entry.partyId !== party.id) continue;
    const account = accountKeyOf(entry);
    if (account.side !== side) continue;
    const key = account.side + '|' + account.currency;
    if (seen.has(key)) continue;
    seen.add(key);
    addInto(totals, account.currency, balanceOf(data.entries, account));
  }
  const lines = byCurrency(totals, data.displayCurrency);
  const owed = query.direction === 'OWED_BY_ME' ? 'له عندك' : 'باقي عليه';
  if (lines.length === 0) {
    return {
      kind: 'answer',
      headline: query.direction === 'OWED_BY_ME' ? 'ما لك عنده شيء.' : 'ما بقي على ' + party.name + ' شيء.',
      period: 'حتى اليوم',
      lines: [],
      understoodAs: (query.direction === 'OWED_BY_ME' ? 'كم له عندي — ' : 'كم باقي عند ') + party.name,
    };
  }
  return {
    kind: 'answer',
    headline: party.name + ' ' + owed + ' ' + lines[0]!,
    period: 'حتى اليوم',
    lines: lines.slice(1),
    understoodAs: (query.direction === 'OWED_BY_ME' ? 'كم له عندي — ' : 'كم باقي عند ') + party.name,
  };
}

/** The words the answer opens with, for the span it covers: «صرفت أمس»، «دخلت هذه السنة». */
function spanWord(period: AskPeriod | undefined): string {
  switch (period) {
    case 'TODAY':
      return 'اليوم';
    case 'YESTERDAY':
      return 'أمس';
    case 'THIS_WEEK':
      return 'هذا الأسبوع';
    case 'LAST_WEEK':
      return 'في آخر 7 أيام';
    case 'LAST_MONTH':
      return 'الشهر الماضي';
    case 'THIS_YEAR':
      return 'هذه السنة';
    case 'THIS_MONTH':
    case undefined:
    default:
      return 'هذا الشهر';
  }
}

function monthTotal(query: AskQuery, data: AskData, kind: 'INCOME' | 'EXPENSE'): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const totals = new Map<string, Minor>();
  for (const row of data.cashRows) {
    if (row.cancelled || row.kind !== kind) continue;
    if (row.dateIso < span.start || row.dateIso > span.end) continue;
    if (query.category !== undefined && row.category !== query.category) continue;
    addInto(totals, row.currency, row.amountMinor);
  }
  const lines = byCurrency(totals, data.displayCurrency);
  const word = spanWord(query.period);
  const label =
    kind === 'INCOME'
      ? query.category === undefined
        ? 'دخل ' + word
        : 'دخل «' + query.category + '» ' + word
      : query.category === undefined
        ? 'صرفت ' + word
        : 'صرفت على «' + query.category + '» ' + word;
  if (lines.length === 0) {
    return {
      kind: 'answer',
      headline: label + ': ما في حركة مسجّلة.',
      period: span.label,
      lines: [],
      understoodAs: label,
    };
  }
  return {
    kind: 'answer',
    headline: label + ' ' + lines[0]!,
    period: span.label,
    lines: lines.slice(1),
    understoodAs: label,
  };
}

/** The category he spent the most on in the span, with its figure. Never a category with nothing in it. */
function topCategory(query: AskQuery, data: AskData): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const totals = new Map<string, Minor>();
  for (const row of data.cashRows) {
    if (row.cancelled || row.kind !== 'EXPENSE') continue;
    if (row.currency !== data.displayCurrency) continue;
    if (row.dateIso < span.start || row.dateIso > span.end) continue;
    addInto(totals, row.category, row.amountMinor);
  }
  let best: { category: string; amount: Minor } | null = null;
  for (const [category, amount] of totals) {
    if (amount <= 0) continue;
    if (best === null || amount > best.amount) best = { category, amount };
  }
  const word = spanWord(query.period);
  if (best === null) {
    return {
      kind: 'answer',
      headline: 'ما في مصروف مسجّل ' + word + '.',
      period: span.label,
      lines: [],
      understoodAs: 'أكثر شيء صرفت عليه ' + word,
    };
  }
  return {
    kind: 'answer',
    headline:
      'أكثر شيء صرفت عليه ' + word + ': ' + best.category + ' — ' + money(best.amount, data.displayCurrency),
    period: span.label,
    lines: [],
    understoodAs: 'أكثر شيء صرفت عليه ' + word,
  };
}

function cashbox(data: AskData): AskAnswer {
  const totals = new Map<string, Minor>();
  for (const row of data.cashRows) {
    if (row.cancelled) continue;
    const signed = row.kind === 'INCOME' ? row.amountMinor : (-row.amountMinor as Minor);
    addInto(totals, row.currency, signed);
  }
  const lines = byCurrency(totals, data.displayCurrency);
  if (lines.length === 0) {
    return {
      kind: 'answer',
      headline: 'الصندوق صفر — ما في حركة مسجّلة.',
      period: 'من البداية حتى اليوم',
      lines: [],
      understoodAs: 'كم في الصندوق',
    };
  }
  return {
    kind: 'answer',
    headline: 'في الصندوق ' + lines[0]!,
    period: 'من البداية حتى اليوم',
    lines: lines.slice(1),
    understoodAs: 'كم في الصندوق',
  };
}

function whoOwes(data: AskData): AskAnswer {
  const owed = new Map<string, Map<string, Minor>>();
  const counted = new Set<string>();
  for (const entry of data.entries) {
    const account = accountKeyOf(entry);
    if (account.side !== 'RECEIVABLE') continue;
    const key = account.partyId + '|' + account.currency;
    if (counted.has(key)) continue;
    counted.add(key);
    const balance = balanceOf(data.entries, account);
    if (balance <= 0) continue;
    const perParty = owed.get(entry.partyId) ?? new Map<string, Minor>();
    perParty.set(account.currency, balance);
    owed.set(entry.partyId, perParty);
  }
  const names: string[] = [];
  for (const [partyId, perCurrency] of owed) {
    const party = data.parties.find((p) => p.id === partyId);
    if (party === undefined) continue;
    const amounts = byCurrency(perCurrency, data.displayCurrency);
    if (amounts.length === 0) continue;
    names.push(party.name + ' ' + amounts[0]!);
  }
  if (names.length === 0) {
    return {
      kind: 'answer',
      headline: 'ما في أحد عليه دين.',
      period: 'حتى اليوم',
      lines: [],
      understoodAs: 'مين عليه دين',
    };
  }
  return {
    kind: 'answer',
    headline: 'عليهم دين: ' + names.join(' · '),
    period: 'حتى اليوم',
    lines: [],
    understoodAs: 'مين عليه دين',
  };
}

/** Answers a matched question from the books, or refuses plainly when the party is not in them. */
export function answerAsk(query: AskQuery, data: AskData): AskAnswer {
  switch (query.intent) {
    case 'PARTY_BALANCE':
      return partyBalance(query, data);
    case 'MONTH_SPENT':
      return monthTotal(query, data, 'EXPENSE');
    case 'MONTH_INCOME':
      return monthTotal(query, data, 'INCOME');
    case 'CASHBOX':
      return cashbox(data);
    case 'WHO_OWES':
      return whoOwes(data);
    case 'LAST_MOVEMENT':
      return lastMovement(data);
    case 'TOP_CATEGORY':
      return topCategory(query, data);
  }
}

/** One figure as the screen would print it, as a number the model can echo and the check can compare. */
function plainNumber(amount: Minor, currency: string): number {
  return Number(formatDisplayIn(currency, amount).replace(/,/g, ''));
}

function periodTotals(data: AskData): Record<string, { income: number; expense: number }> {
  const spans: readonly AskPeriod[] = ['TODAY', 'YESTERDAY', 'THIS_WEEK', 'THIS_MONTH', 'THIS_YEAR'];
  const out: Record<string, { income: number; expense: number }> = {};
  for (const period of spans) {
    const span = resolvePeriod(period, data.today);
    let income = 0;
    let expense = 0;
    for (const row of data.cashRows) {
      if (row.cancelled || row.currency !== data.displayCurrency) continue;
      if (row.dateIso < span.start || row.dateIso > span.end) continue;
      const value = plainNumber(row.amountMinor, row.currency);
      if (row.kind === 'INCOME') income += value;
      else expense += value;
    }
    out[period.toLowerCase()] = { income, expense };
  }
  return out;
}

function categoryTotals(data: AskData, period: AskPeriod): readonly { name: string; amount: number }[] {
  const span = resolvePeriod(period, data.today);
  const totals = new Map<string, number>();
  for (const row of data.cashRows) {
    if (row.cancelled || row.kind !== 'EXPENSE' || row.currency !== data.displayCurrency) continue;
    if (row.dateIso < span.start || row.dateIso > span.end) continue;
    totals.set(row.category, (totals.get(row.category) ?? 0) + plainNumber(row.amountMinor, row.currency));
  }
  return [...totals.entries()]
    .map(([name, amount]) => ({ name, amount }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);
}

/**
 * What a free-form question is allowed to see: aggregates and names, never a raw row, and small enough that one
 * question costs one short request. The figures are the ones the screen would print, so an answer can be checked
 * against them exactly.
 */
export interface AskSnapshot {
  readonly currency: string;
  readonly today: string;
  readonly cashbox: number;
  readonly totals: Record<string, { income: number; expense: number }>;
  readonly categories: {
    thisMonth: readonly { name: string; amount: number }[];
    thisYear: readonly { name: string; amount: number }[];
  };
  readonly parties: readonly { name: string; owedToMe: number; owedByMe: number }[];
  readonly lastMovements: readonly { date: string; kind: string; amount: number; party: string | null }[];
}

export function buildAskSnapshot(data: AskData): AskSnapshot {
  const parties: { name: string; owedToMe: number; owedByMe: number }[] = [];
  const seen = new Set<string>();
  for (const entry of data.entries) {
    if (entry.currency !== data.displayCurrency) continue;
    const key = entry.partyId;
    if (seen.has(key)) continue;
    seen.add(key);
    const party = data.parties.find((p) => p.id === entry.partyId);
    if (party === undefined) continue;
    let owedToMe = 0;
    let owedByMe = 0;
    const accounts = new Set<string>();
    for (const other of data.entries) {
      if (other.partyId !== entry.partyId || other.currency !== data.displayCurrency) continue;
      const account = accountKeyOf(other);
      const accountKey = account.side + '|' + account.currency;
      if (accounts.has(accountKey)) continue;
      accounts.add(accountKey);
      const balance = balanceOf(data.entries, account);
      if (balance === 0) continue;
      if (account.side === 'RECEIVABLE') owedToMe += plainNumber(balance, account.currency);
      else owedByMe += plainNumber(balance, account.currency);
    }
    if (owedToMe === 0 && owedByMe === 0) continue;
    parties.push({ name: party.name, owedToMe, owedByMe });
  }
  parties.sort((a, b) => b.owedToMe + b.owedByMe - (a.owedToMe + a.owedByMe));

  const movements = data.cashRows
    .filter((row) => !row.cancelled && row.currency === data.displayCurrency)
    .slice()
    .sort((a, b) => (a.dateIso < b.dateIso ? 1 : a.dateIso > b.dateIso ? -1 : 0))
    .slice(0, 10)
    .map((row) => ({
      date: row.dateIso,
      kind: row.kind === 'INCOME' ? 'دخل' : 'مصروف',
      amount: plainNumber(row.amountMinor, row.currency),
      party: row.party,
    }));

  const cashboxTotal = data.cashRows
    .filter((row) => !row.cancelled && row.currency === data.displayCurrency)
    .reduce(
      (sum, row) => sum + (row.kind === 'INCOME' ? 1 : -1) * plainNumber(row.amountMinor, row.currency),
      0,
    );

  return {
    currency: data.displayCurrency,
    today: data.today,
    cashbox: cashboxTotal,
    totals: periodTotals(data),
    categories: {
      thisMonth: categoryTotals(data, 'THIS_MONTH'),
      thisYear: categoryTotals(data, 'THIS_YEAR'),
    },
    parties: parties.slice(0, 15),
    lastMovements: movements,
  };
}

/** Every figure in the snapshot, so an answer can be refused when it says one that is not there. */
export function snapshotNumbers(snapshot: AskSnapshot): ReadonlySet<string> {
  const numbers = new Set<string>();
  const add = (value: number): void => {
    numbers.add(String(Math.abs(Math.round(value))));
  };
  add(snapshot.cashbox);
  for (const totals of Object.values(snapshot.totals)) {
    add(totals.income);
    add(totals.expense);
  }
  for (const list of [snapshot.categories.thisMonth, snapshot.categories.thisYear]) {
    for (const item of list) add(item.amount);
  }
  for (const party of snapshot.parties) {
    add(party.owedToMe);
    add(party.owedByMe);
  }
  for (const movement of snapshot.lastMovements) add(movement.amount);
  // Day numbers and week lengths are part of naming a period, not figures of the book.
  for (let day = 1; day <= 31; day += 1) numbers.add(String(day));
  return numbers;
}

/** The three questions offered when a question is not understood, in the words the screen shows them. */
export const ASK_EXAMPLES: readonly string[] = ['كم باقي عند أحمد؟', 'كم صرفت الشهر ده؟', 'كم في الصندوق؟'];

export const ASK_UNKNOWN_HEADLINE = 'ما فهمت السؤال. جرّب واحداً من هذه:';

/** The whole path for a typed question: match locally, answer locally, and never guess. */
export function askLocally(raw: string, data: AskData): AskAnswer {
  const query = matchAskQuery(raw, data.parties);
  if (query === null) {
    return {
      kind: 'unknown',
      headline: ASK_UNKNOWN_HEADLINE,
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  return answerAsk(query, data);
}

/** Today's date as the screen passes it, so a test can freeze the day. */
export function askToday(now: Date = new Date()): string {
  return todayIso(now);
}

/** Yesterday, for a caller that wants a second period without importing the date helpers. */
export function askYesterday(today: string): string {
  return addDays(today, -1);
}
