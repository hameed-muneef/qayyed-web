/**
 * The ask screen's brain: six fixed questions, answered from the app's own books and nothing else.
 *
 * The dictionary matches first and always, and a matched question never touches the network. A number here is only
 * ever summed from stored rows - a model may, at most, pick which of the six questions a free phrasing meant, and a
 * choice it makes is still computed here. Nothing in this file can invent an amount, a party or a period.
 */

import { formatDisplayIn, type Minor } from '../domain/money';
import { balanceOf, accountKeyOf } from '../domain/ledger';
import { minor } from '../domain/money';
import type { LedgerEntry, Party, Side } from '../domain/types';
import { addDays, monthPeriod, todayIso } from './dates';
import {
  cashboxSums,
  cashRowsOf,
  groupedSums,
  lastCashRow,
  moneyText,
  netOf,
  orderedTotals,
  partyAccountSums,
  sumsOf,
} from './compute';
import { normalizeCategoryName } from './categoryName';
import { isPhraseIn, normalizeSpeech } from './voiceLexicon';

/** The six shapes the screen answers. Everything else is refused with three examples. */
export type AskIntent =
  | 'PARTY_BALANCE'
  | 'MONTH_SPENT'
  | 'MONTH_INCOME'
  | 'CASHBOX'
  | 'WHO_OWES'
  | 'LAST_MOVEMENT'
  | 'TOP_CATEGORY'
  | 'SMALLEST_CATEGORY'
  | 'TOP_DAY'
  | 'COUNT'
  | 'NET'
  | 'COMPARE'
  | 'TOP_PARTY'
  /** The name fits more than one customer: the answer is the question «which one», never a guess. */
  | 'PARTY_AMBIGUOUS';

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
  // «أكبر» and «أكتر» are the same question, and both are said with and without «بند».
  'اكبر بند',
  'أكبر بند',
  'اكتر بند',
  'أكتر بند',
  'اكثر بند صرفت',
  'اكتر شي صرفت',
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
  // The figure word comes after the verb in Egyptian and in much of the Gulf: «صرفت كام الشهر ده».
  'صرفت كام',
  'صرفت كم',
  'صرفت قديش',
  'صرفت ايش',
  'صرفت إيه',
  // The day or the thing can sit between the verb and the figure word: «صرفت امبارح كام»، «صرفت على البضاعة كام».
  'صرفت امبارح كام',
  'صرفت امس كام',
  'صرفت اليوم كام',
  'صرفت على',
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
  // The same word order for income: «الدخل كام الشهر ده».
  'دخل كام',
  'الدخل كام',
  'دخل كم',
  'الدخل كم',
  'قبضت كام',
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

/** The questions the layer answers from a different shape than a single total. */
const COUNT_PHRASES = ['عدد الحركات', 'عدد القيود', 'كم حركه', 'كم حركة', 'كم قيد', 'كم قيود'];
const NET_PHRASES = [
  'صافي',
  'الصافي',
  'صافي الشهر',
  'الصافي الشهر',
  'كم صافي',
  'كم الصافي',
  // «الربح» is what is left after spending: the same figure the book already computes as the net.
  'ربح',
  'الربح',
  'كم ربح',
  'كم الربح',
  'شكثر الربح',
];
const COMPARE_PHRASES = ['قارن', 'مقارنه', 'مقارنة', 'الفرق بين', 'كم الفرق'];
const TOP_DAY_PHRASES = ['اي يوم', 'أي يوم', 'اكثر يوم', 'أكثر يوم', 'يوم صرفت فيه'];
const SMALLEST_CATEGORY_PHRASES = [
  'اقل بند',
  'أقل بند',
  'اقل شي صرفت',
  'أقل شيء صرفت',
  'اقل مصروف',
  // The words are split by «صرفت عليه» in the way people say it: «أي بند صرفت عليه أقل شيء».
  'اقل شي',
  'أقل شيء',
  'اقل بند صرفت',
];
const TOP_PARTY_PHRASES = [
  'اكثر عميل',
  'أكثر عميل',
  'اكثر زبون',
  'أكثر زبون',
  'مين اشترى اكثر',
  'مين اشترى أكثر',
];

/** The categories the cashbook writes, so a question about one maps to a real bucket. */
const CATEGORY_WORDS: readonly { readonly category: string; readonly phrases: readonly string[] }[] = [
  { category: 'بضاعة ومخزون', phrases: ['البضاعه', 'بضاعه', 'المخزون', 'مخزون', 'المشتريات', 'مشتريات'] },
  { category: 'إيجار ومرافق', phrases: ['الايجار', 'ايجار', 'الكهرباء', 'كهرباء', 'المياه', 'مياه'] },
  { category: 'رواتب وأجور', phrases: ['الرواتب', 'رواتب', 'الاجور', 'اجور', 'العمال', 'عمال'] },
  { category: 'مواصلات', phrases: ['المواصلات', 'مواصلات', 'البنزين', 'بنزين', 'الديزل', 'ديزل'] },
  { category: 'طعام وشراب', phrases: ['الاكل', 'اكل', 'الطعام', 'طعام', 'القهوه', 'قهوه'] },
];

function categoryIn(normalized: string, known: readonly string[] = []): string | null {
  // The book's own categories come first, longest name first, so «مواد بناء» is not read as «بناء» by a shorter word.
  const direct = known
    .map((name) => ({ name, form: normalizeCategoryName(name) }))
    .filter((row) => row.form !== '' && isPhraseIn(normalized, row.form))
    .sort((a, b) => b.form.length - a.form.length)[0];
  if (direct !== undefined) return direct.name;
  for (const entry of CATEGORY_WORDS) {
    if (entry.phrases.some((phrase) => isPhraseIn(normalized, phrase))) return entry.category;
  }
  return null;
}

/** The words that name a span, longest first so «الشهر اللي فات» is not read as «الشهر». */
const PERIOD_PHRASES: readonly { readonly period: AskPeriod; readonly phrases: readonly string[] }[] = [
  {
    period: 'LAST_MONTH',
    phrases: [
      'الشهر اللي فات',
      'الشهر الماضي',
      'الشهر اللي مضى',
      'شهر فات',
      'الشهر السابق',
      'الشهر اللي طاف',
      'هالشهر اللي طاف',
      'الشهر الي طاف',
    ],
  },
  { period: 'THIS_WEEK', phrases: ['هذا الاسبوع', 'الاسبوع ده', 'الاسبوع الحالي', 'هذا الاسبوع'] },
  { period: 'LAST_WEEK', phrases: ['اخر اسبوع', 'اخر 7 ايام', 'اخر سبع ايام', 'الاسبوع اللي فات'] },
  { period: 'THIS_YEAR', phrases: ['هذه السنه', 'هذا العام', 'السنه دي', 'هذه السنة', 'السنه الحاليه'] },
  { period: 'TODAY', phrases: ['اليوم', 'النهارده', 'النهاردة', 'اليوم ده'] },
  { period: 'YESTERDAY', phrases: ['امس', 'امبارح', 'البارح', 'البارحه'] },
  { period: 'THIS_MONTH', phrases: ['هذا الشهر', 'الشهر ده', 'الشهر الحالي', 'هالشهر', 'الشهر هذا'] },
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
/** Words too common to be someone's name on their own: «باقي عند أبو كام» is not a question about أبو أحمد. */
const NAME_WORD_STOP: readonly string[] = [
  'عند',
  'باقي',
  'كام',
  'كم',
  'قديش',
  'عليه',
  'له',
  'من',
  'على',
  'في',
  'دين',
];

/**
 * Every party one of whose name words was said. Only used for a balance question: there, a name is the whole question,
 * and an aggregate question that happens to contain a name word must not be turned into a party question.
 */
function partyCandidatesByWord(normalized: string, parties: readonly Party[]): readonly Party[] {
  const said = normalized
    .split(' ')
    .map((word) => word.trim())
    .filter((word) => word.length >= 3 && !NAME_WORD_STOP.includes(word));
  if (said.length === 0) return [];
  return parties.filter((party) => {
    // The given name is the first word: «أحمد» belongs to «أحمد الحميري», not to «أبو أحمد», whose first word is the
    // kunya. Matching any word would make every «أحمد» question ambiguous in a book that has both.
    const given = normalizeSpeech(party.name).split(' ')[0]?.trim() ?? '';
    return given !== '' && said.includes(given);
  });
}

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
export function matchAskQuery(
  raw: string,
  parties: readonly Party[] = [],
  knownCategories: readonly string[] = [],
): AskQuery | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const normalized = normalizeSpeech(trimmed);
  const party = partyInQuestion(trimmed, parties);
  const category = categoryIn(normalized, knownCategories);

  if (says(normalized, LAST_MOVEMENT_PHRASES)) return { intent: 'LAST_MOVEMENT' };

  // «مين عليه دين» is asked about the book, not about one person, so it is read before the balance phrases.
  if (says(normalized, WHO_OWES_PHRASES)) return { intent: 'WHO_OWES' };

  // «كم له عندي» asks what he is owed by me; «كم باقي عند أحمد» asks what Ahmed still owes me. Without a name
  // neither can be answered, and the screen says so instead of guessing who he meant.
  // A merchant says the first name and the book holds the full one: «باقي عند أحمد كام» against «أحمد الحميري».
  // One match answers; two ask which customer, because answering about the wrong one is worse than asking.
  const partial = party === null ? partyCandidatesByWord(normalized, parties) : [];
  const resolved = party ?? (partial.length === 1 ? partial[0]! : null);
  const ambiguous = party === null && partial.length > 1;

  if (ambiguous && (says(normalized, BALANCE_OWED_BY_ME) || says(normalized, BALANCE_OWED_TO_ME))) {
    return { intent: 'PARTY_AMBIGUOUS', partyName: partial.map((candidate) => candidate.name).join('، ') };
  }
  if (resolved !== null && says(normalized, BALANCE_OWED_BY_ME)) {
    return { intent: 'PARTY_BALANCE', direction: 'OWED_BY_ME', partyName: resolved.name };
  }
  if (resolved !== null && says(normalized, BALANCE_OWED_TO_ME)) {
    return { intent: 'PARTY_BALANCE', direction: 'OWED_TO_ME', partyName: resolved.name };
  }

  // This month is what a question with no span means, so naming it adds nothing.
  const named = periodIn(trimmed);
  const period = named === null || named === 'THIS_MONTH' ? undefined : named;

  if (says(normalized, COMPARE_PHRASES)) {
    return period === undefined ? { intent: 'COMPARE' } : { intent: 'COMPARE', period };
  }
  if (says(normalized, COUNT_PHRASES)) {
    return period === undefined ? { intent: 'COUNT' } : { intent: 'COUNT', period };
  }
  if (says(normalized, NET_PHRASES)) {
    return period === undefined ? { intent: 'NET' } : { intent: 'NET', period };
  }
  if (says(normalized, TOP_DAY_PHRASES)) {
    return period === undefined ? { intent: 'TOP_DAY' } : { intent: 'TOP_DAY', period };
  }
  if (says(normalized, SMALLEST_CATEGORY_PHRASES)) {
    return period === undefined ? { intent: 'SMALLEST_CATEGORY' } : { intent: 'SMALLEST_CATEGORY', period };
  }
  if (says(normalized, TOP_PARTY_PHRASES)) {
    return period === undefined ? { intent: 'TOP_PARTY' } : { intent: 'TOP_PARTY', period };
  }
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
  if (resolved !== null && QUESTION_OPENERS.some((word) => words(trimmed).includes(word))) {
    return { intent: 'PARTY_BALANCE', direction: 'OWED_TO_ME', partyName: resolved.name };
  }
  return null;
}

function money(amount: Minor, currency: string): string {
  return moneyText(amount, currency);
}

/**
 * The same figure for a total that can honestly be below zero: the drawer, and a party's balance read both ways. The
 * app shows no sign on any amount (domain/money.ts, formatDisplayIn), so a deficit is carried by the word «عجز» - the
 * mechanism formatMarkedIn already gives a printed summary. A cashbox shown as a plain figure while it is short is the
 * one number a merchant would act on wrongly.
 */
function markedMoney(amount: Minor, currency: string): string {
  return moneyText(amount, currency, true);
}

/** Sums by currency, display currency first, and drops the ones with nothing in them. */
function byCurrency(
  totals: ReadonlyMap<string, Minor>,
  displayCurrency: string,
  print: (amount: Minor, currency: string) => string = money,
): readonly string[] {
  return orderedTotals(totals, displayCurrency).map((total) => print(total.amountMinor, total.currency));
}

/** The span and the words the answer prints for it. Every answer carries one. */
function lastMovement(data: AskData): AskAnswer {
  const latest = lastCashRow(data);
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
  // One balance per account: a party with a debt and a payment on it has one account, not two (compute.ts).
  const totals = partyAccountSums(data, party.id, side);
  const lines = byCurrency(totals, data.displayCurrency);
  const owed = query.direction === 'OWED_BY_ME' ? 'له عندك' : 'باقي عليه';
  if (lines.length === 0) {
    return {
      kind: 'answer',
      headline: query.direction === 'OWED_BY_ME' ? 'ما له عندك شيء.' : 'ما بقي على ' + party.name + ' شيء.',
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
export function spanWord(period: AskPeriod | undefined): string {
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
  const totals = sumsOf(cashRowsOf(data, { kind, span, category: query.category }));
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
  const totals = groupedSums(data, span, 'EXPENSE', data.displayCurrency, (row) => row.category);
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

/** The category he spent the least on in the span, ignoring the ones with nothing in them. */
function smallestCategory(query: AskQuery, data: AskData): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const totals = groupedSums(data, span, 'EXPENSE', data.displayCurrency, (row) => row.category);
  let least: { category: string; amount: Minor } | null = null;
  for (const [category, amount] of totals) {
    if (amount <= 0) continue;
    if (least === null || amount < least.amount) least = { category, amount };
  }
  const word = spanWord(query.period);
  if (least === null) {
    return {
      kind: 'answer',
      headline: 'ما في مصروف مسجّل ' + word + '.',
      period: span.label,
      lines: [],
      understoodAs: 'أقل شيء صرفت عليه ' + word,
    };
  }
  return {
    kind: 'answer',
    headline:
      'أقل شيء صرفت عليه ' + word + ': ' + least.category + ' — ' + money(least.amount, data.displayCurrency),
    period: span.label,
    lines: [],
    understoodAs: 'أقل شيء صرفت عليه ' + word,
  };
}

/** The day he spent the most on in the span, with its figure. */
function topDay(query: AskQuery, data: AskData): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const totals = groupedSums(data, span, 'EXPENSE', data.displayCurrency, (row) => row.dateIso);
  let best: { day: string; amount: Minor } | null = null;
  for (const [day, amount] of totals) {
    if (amount <= 0) continue;
    if (best === null || amount > best.amount) best = { day, amount };
  }
  const word = spanWord(query.period);
  if (best === null) {
    return {
      kind: 'answer',
      headline: 'ما في مصروف مسجّل ' + word + '.',
      period: span.label,
      lines: [],
      understoodAs: 'أكثر يوم صرفت فيه ' + word,
    };
  }
  return {
    kind: 'answer',
    headline:
      'أكثر يوم صرفت فيه ' +
      word +
      ': ' +
      dayLabel(best.day) +
      ' — ' +
      money(best.amount, data.displayCurrency),
    period: span.label,
    lines: [],
    understoodAs: 'أكثر يوم صرفت فيه ' + word,
  };
}

/** How many movements the span holds. A count is not money, so it does not split by currency. */
function movementCount(query: AskQuery, data: AskData): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const rows = cashRowsOf(data, { span });
  const word = spanWord(query.period);
  if (rows.length === 0) {
    return {
      kind: 'answer',
      headline: 'عدد الحركات ' + word + ': ما في حركة مسجّلة.',
      period: span.label,
      lines: [],
      understoodAs: 'عدد الحركات ' + word,
    };
  }
  return {
    kind: 'answer',
    headline: 'عدد الحركات ' + word + ': ' + String(rows.length),
    period: span.label,
    lines: [],
    understoodAs: 'عدد الحركات ' + word,
  };
}

/** Income minus spending over the span, in the display currency. A short month is said with «عجز», never a minus. */
function netTotal(query: AskQuery, data: AskData): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const totals = netOf(cashRowsOf(data, { span }));
  const word = spanWord(query.period);
  const amount = totals.get(data.displayCurrency) ?? minor(0);
  const others = orderedTotals(totals, data.displayCurrency)
    .filter((total) => total.currency !== data.displayCurrency)
    .map((total) => moneyText(total.amountMinor, total.currency, true));
  return {
    kind: 'answer',
    headline: 'صافي ' + word + ': ' + markedMoney(amount, data.displayCurrency),
    period: span.label,
    lines: others,
    understoodAs: 'صافي ' + word,
  };
}

/** The span the question compares against, or null when there is no earlier span of the same length. */
function previousPeriodOf(period: AskPeriod | undefined): AskPeriod | null {
  switch (period) {
    case 'TODAY':
      return 'YESTERDAY';
    case 'THIS_WEEK':
      return 'LAST_WEEK';
    case 'THIS_MONTH':
    case undefined:
      return 'LAST_MONTH';
    default:
      return null;
  }
}

/** Two spans side by side, and the difference between them said in words when it is a deficit. */
function comparePeriods(query: AskQuery, data: AskData): AskAnswer {
  const now = resolvePeriod(query.period, data.today);
  const previous = previousPeriodOf(query.period);
  if (previous === null) {
    return {
      kind: 'unknown',
      headline: 'ما عندي فترة سابقة أقارن بها هذه الفترة. اسأل عن اليوم أو الأسبوع أو الشهر.',
      period: now.label,
      lines: [],
      understoodAs: null,
    };
  }
  const before = resolvePeriod(previous, data.today);
  const nowTotals = sumsOf(cashRowsOf(data, { kind: 'EXPENSE', span: now, currency: data.displayCurrency }));
  const beforeTotals = sumsOf(
    cashRowsOf(data, { kind: 'EXPENSE', span: before, currency: data.displayCurrency }),
  );
  const nowAmount = nowTotals.get(data.displayCurrency) ?? minor(0);
  const beforeAmount = beforeTotals.get(data.displayCurrency) ?? minor(0);
  const word = spanWord(query.period);
  const previousWord = spanWord(previous);
  return {
    kind: 'answer',
    headline:
      'صرفت ' +
      word +
      ' ' +
      money(nowAmount, data.displayCurrency) +
      '، و' +
      previousWord +
      ' ' +
      money(beforeAmount, data.displayCurrency),
    period: now.label + ' مقابل ' + before.label,
    lines: ['الفرق: ' + markedMoney(minor(nowAmount - beforeAmount), data.displayCurrency)],
    understoodAs: 'صرفت ' + word + ' مقابل ' + previousWord,
  };
}

/** The customer who brought in the most, with the figure. */
function topParty(query: AskQuery, data: AskData): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const totals = groupedSums(data, span, 'INCOME', data.displayCurrency, (row) => row.party ?? '');
  let best: { party: string; amount: Minor } | null = null;
  for (const [party, amount] of totals) {
    if (amount <= 0) continue;
    if (best === null || amount > best.amount) best = { party, amount };
  }
  const word = spanWord(query.period);
  if (best === null) {
    return {
      kind: 'answer',
      headline: 'ما في مبيعات مسجّلة باسم عميل ' + word + '.',
      period: span.label,
      lines: [],
      understoodAs: 'أكثر عميل اشترى ' + word,
    };
  }
  return {
    kind: 'answer',
    headline:
      'أكثر عميل اشترى ' + word + ': ' + best.party + ' — ' + money(best.amount, data.displayCurrency),
    period: span.label,
    lines: [],
    understoodAs: 'أكثر عميل اشترى ' + word,
  };
}

/** The name fits more than one customer: say so and name them, rather than answering about one of them. */
function partyAmbiguous(query: AskQuery): AskAnswer {
  const names = (query.partyName ?? '').split('، ').filter((name) => name !== '');
  return {
    kind: 'unknown',
    headline: 'الاسم ينطبق على أكثر من عميل: ' + names.join(' أو ') + '. أي واحد تقصد؟',
    period: '',
    lines: [],
    understoodAs: null,
  };
}

function cashbox(data: AskData): AskAnswer {
  const totals = cashboxSums(data);
  // A drawer that is short is said in words, not printed as if it were full: see markedMoney.
  const lines = byCurrency(totals, data.displayCurrency, markedMoney);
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
  // The parties in the order their first receivable row appears, each with its balance read once (compute.ts).
  const owed = new Map<string, Map<string, Minor>>();
  const seenParties = new Set<string>();
  for (const entry of data.entries) {
    if (entry.side !== 'RECEIVABLE') continue;
    if (seenParties.has(entry.partyId)) continue;
    seenParties.add(entry.partyId);
    owed.set(entry.partyId, partyAccountSums(data, entry.partyId, 'RECEIVABLE'));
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
    case 'SMALLEST_CATEGORY':
      return smallestCategory(query, data);
    case 'TOP_DAY':
      return topDay(query, data);
    case 'COUNT':
      return movementCount(query, data);
    case 'NET':
      return netTotal(query, data);
    case 'COMPARE':
      return comparePeriods(query, data);
    case 'TOP_PARTY':
      return topParty(query, data);
    case 'PARTY_AMBIGUOUS':
      return partyAmbiguous(query);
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
/**
 * A question that asks the book to predict.
 *
 * The book records what happened; it has nothing to say about next month. Answering a forecast with this month's
 * figure is the worst kind of wrong answer, because it looks like an answer: a merchant reading «صرفت هذا الشهر» to
 * «توقع لي صرف الشهر الجاي» would plan on last month's number believing it was a projection.
 */
const ASK_FORECAST = /(توقع|توقعات|بتوقع|توقّع|متوقع|تنبؤ|predict|forecast)/;

const ASK_FORECAST_HEADLINE =
  'ما أقدر أتوقع. دفترك فيه اللي صار، وأنا أحسب منه: اسألني «كم صرفت هذا الشهر» أو «قارن صرف هذا الشهر بالشهر الماضي».';

/**
 * A ratio or a share of two figures is not something the book computes, and answering it as one of its two halves
 * would be a wrong answer rather than a refusal: «نسبة المصروف من الدخل كام؟» is not «كم الدخل».
 */
const ASK_RATIO = /(?:^|\s)(?:نسبه|نسبة|النسبه|النسبة|نسب)(?=\s|$)/;

const ASK_RATIO_HEADLINE =
  'النسبة بين رقمين ما يحسبها الدفتر. اسأل عن مبلغ واحد: «كم صرفت هذا الشهر» أو «كم دخل هذا الشهر».';

/** An average or a rate needs a divisor the book does not agree on, so it is refused with the total he can ask for. */
const ASK_AVERAGE = /(?:^|\s)(?:متوسط|متوسطه|معدل|معدله)(?=\s|$)/;
const ASK_AVERAGE_HEADLINE =
  'المتوسط ما أحسبه، لأني ما أعرف على أي عدد أيام نقسم. أقدر أعطيك المجموع: «كم صرفت هذا الشهر» أو «كم صرفت اليوم».';

/** A projection into the future is not in the book at all. */
const ASK_PROJECTION =
  /(?:لو صرفت|لو استمريت|اخر السنه|آخر السنة|هتوصل|هنوصل|الشهر الجاي كم|الشهر القادم كم)/;
const ASK_PROJECTION_HEADLINE =
  'ما أتوقع المستقبل. أقدر أقولك اللي صار: «كم صرفت هذا الشهر» أو «قارن صرف هذا الشهر بالشهر الماضي».';

export function askLocally(raw: string, data: AskData): AskAnswer {
  if (ASK_RATIO.test(normalizeSpeech(raw))) {
    return {
      kind: 'unknown',
      headline: ASK_RATIO_HEADLINE,
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  if (ASK_AVERAGE.test(normalizeSpeech(raw))) {
    return { kind: 'unknown', headline: ASK_AVERAGE_HEADLINE, period: '', lines: [], understoodAs: null };
  }
  if (ASK_PROJECTION.test(normalizeSpeech(raw))) {
    return { kind: 'unknown', headline: ASK_PROJECTION_HEADLINE, period: '', lines: [], understoodAs: null };
  }
  if (ASK_FORECAST.test(normalizeSpeech(raw))) {
    return {
      kind: 'unknown',
      headline: ASK_FORECAST_HEADLINE,
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  const knownCategories = [...new Set(data.cashRows.map((row) => row.category))];
  const query = matchAskQuery(raw, data.parties, knownCategories);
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
