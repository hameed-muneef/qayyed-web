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

export interface AskQuery {
  readonly intent: AskIntent;
  readonly partyName?: string;
  readonly direction?: AskDirection;
  readonly category?: string;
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

  if (says(normalized, SPENT_PHRASES)) {
    return category === null ? { intent: 'MONTH_SPENT' } : { intent: 'MONTH_SPENT', category };
  }
  if (says(normalized, INCOME_PHRASES)) return { intent: 'MONTH_INCOME' };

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

function monthTotal(query: AskQuery, data: AskData, kind: 'INCOME' | 'EXPENSE'): AskAnswer {
  const period = monthPeriod(data.today);
  const totals = new Map<string, Minor>();
  for (const row of data.cashRows) {
    if (row.cancelled || row.kind !== kind) continue;
    if (row.dateIso < period.start || row.dateIso > period.end) continue;
    if (query.category !== undefined && row.category !== query.category) continue;
    addInto(totals, row.currency, row.amountMinor);
  }
  const lines = byCurrency(totals, data.displayCurrency);
  const label =
    kind === 'INCOME'
      ? query.category === undefined
        ? 'دخل هذا الشهر'
        : 'دخل «' + query.category + '» هذا الشهر'
      : query.category === undefined
        ? 'صرفت هذا الشهر'
        : 'صرفت على «' + query.category + '» هذا الشهر';
  if (lines.length === 0) {
    return {
      kind: 'answer',
      headline: label + ': ما في حركة مسجّلة.',
      period: monthPeriodText(data.today),
      lines: [],
      understoodAs: label,
    };
  }
  return {
    kind: 'answer',
    headline: label + ' ' + lines[0]!,
    period: monthPeriodText(data.today),
    lines: lines.slice(1),
    understoodAs: label,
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
  }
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
