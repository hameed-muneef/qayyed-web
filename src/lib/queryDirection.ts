/**
 * The direction of a money question, read before any figure is produced.
 *
 * A merchant asks «كم لي عند الناس» and «كم عليّ للناس» in the same breath, and the two answers are mirror images. The
 * ask layer used to read the words it recognised and default the rest, which is how a «لي» question could come back with
 * the payables.
 *
 * The direction is decided by a small grammar of particles, pronouns and the party slot — «ل» + pronoun + «عندي» is
 * money he owes, «لي» + «عند» + a person is money owed to him, «من» after a receipt verb is money coming in, «ل» after a
 * payment verb is money going out. His own phrase lists are the lexicon of surface forms that recognise the spellings of
 * those frames; the frame decides, the lexicon only says which frame a phrase is speaking. A sentence he has never
 * written but that follows a frame is read by the frame.
 *
 * It reads questions, not recorded sentences: «جاب لي» here means the merchant is asking about money that came in, while
 * the recording layer treats the same words as a sentence whose type he must choose. The two never share a verdict.
 *
 * The order is his: the party is found and taken out of the sentence first, and the direction is read from what is left.
 * A name that looks like a direction word («علي») is a name once the sentence puts it where a person goes, and from that
 * point on it cannot vote.
 */

import { DIRECTION_PHRASES, type QueryDirection } from './moneyShapes';

export { DIRECTION_PHRASES };
export type { QueryDirection };

export interface DirectionMatch {
  readonly direction: Exclude<QueryDirection, 'NET'>;
  /** The phrase that spoke, or the frame that read the sentence when no phrase did. */
  readonly phrase: string;
  /** Where it sits in the residue, so a caller can see what follows it. */
  readonly start: number;
  readonly end: number;
}

export interface QueryDirectionResult {
  readonly direction: QueryDirection;
  /** The phrase that decided it, or null when nothing did. */
  readonly phrase: string | null;
  /** Everything that matched, so a reader can see why an answer was held back. */
  readonly matches: readonly DirectionMatch[];
  /** The person the question names, as the sentence wrote it, or null when it names nobody. */
  readonly party: string | null;
  /** The question with the party's words blanked out: what the direction was read from. */
  readonly residue: string;
}

/** Diacritics, tanween, shadda, tatweel: the market writes none of them, and no rule here may need one. */
const DIACRITICS = /[\u064B-\u065F\u0670\u0640]/g;

/**
 * The same word written several ways, and the spelling this layer reads it as. Only whole words are rewritten, so
 * «اليوم» is never touched by «الي».
 */
const DIRECTION_VARIANTS: readonly { readonly from: string; readonly to: string }[] = [
  { from: 'كام', to: 'كم' },
  { from: 'الي', to: 'اللي' },
  { from: 'عليا', to: 'علي' },
  { from: 'علية', to: 'عليه' },
  { from: 'ليا', to: 'لي' },
  { from: 'لينا', to: 'لنا' },
  { from: 'لية', to: 'ليه' },
  { from: 'ايش', to: 'وش' },
  { from: 'شو', to: 'وش' },
  { from: 'ايه', to: 'وش' },
];

/**
 * The one normalizer for this layer.
 *
 * It is deliberately not the recorder's: the recorder reads sentences that are written down, and changing how it reads
 * them would move stored sentences. This one only ever decides which way a question runs.
 */
export function normalizeForDirection(text: string): string {
  const base = text
    .replace(DIACRITICS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0621-\u064A0-9\u0660-\u0669\u06F0-\u06F9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (base === '') return '';
  return base
    .split(' ')
    .map((word) => DIRECTION_VARIANTS.find((variant) => variant.from === word)?.to ?? word)
    .join(' ');
}

/* ----------------------------------------------------------------------------------------------------------------
 * The grammar: the frames a money question can have, each one a particle, a pronoun and the slot a person goes in.
 * -------------------------------------------------------------------------------------------------------------- */

export type FrameId =
  | 'li-at' // «لي» … «عند» → what people hold for him
  | 'lahu-at-me' // «له» … «عندي» → what he holds for people
  | 'lahu-quantity' // «له كم» / «كم له» → the same, with the asking word either side
  | 'remaining-at' // «باقي» … «عند» → what is still with a person
  | 'ala-pronoun' // a bare «علي» in the residue is the obligation, never a name
  | 'alayhim-quantity' // «عليه كم» → what is still on that person
  | 'alayna-to' // «علينا ل» → what is on us, owed to someone
  | 'ala-to' // «علي ل» → what is on him, owed to that person
  | 'receipt-from' // «استلمت» … «من» → money in from a person
  | 'receipt-to-me' // «دفع» … «لي» → money in to him
  | 'payment-to' // «دفعت» … «ل» + person → money out to a person
  | 'receipt-verb' // «عطاني»، «سلمني»، «دخلتلي» → money in
  | 'payment-verb' // «عطيت»، «وفيت» → money out
  | 'settled-account' // «سدد حسابه» → money in
  | 'whole-in' // «كم دخل» → money in, whole book
  | 'whole-out' // «كم صرفت» → money out, whole book
  | 'receipt-word' // «تحصيل»، «مقبوضات»، «وارد» → money in
  | 'asking-for' // «أطلب من»، «اطلبهم» → who he asks for the money
  | 'asked-by' // «يطلبني»، «يبيني»، «عايز مني» → who asks him for it
  | 'debts-of-people' // «ديون الناس» → what people owe
  | 'people-on-them' // «الناس عليهم» → the same, said the other way round
  | 'my-debts-to' // «ديوني للناس» → what he owes
  | 'outside' // «فلوسي بره» → money of his that is out
  | 'status-to-me' // «مدينين» → a standing word for what people owe
  | 'status-i-owe' // «دائنين»، «التزامات»، «للموردين» → a standing word for what he owes
  | 'out-in' // «طلع من الصندوق»، «سداد ديون» → a movement phrase with no slot
  | 'money-at' // «فلوسي عند» → his money, with a person
  | 'debtor-to' // «مدين ل» → what he owes that person
  | 'receipt-attached' // «دفعلي» → money in, the pronoun stuck to the verb
  | 'alayka-pronoun' // «كم عليك» → the obligation, said with the addressed pronoun
  | 'expense-category'; // «مصروفات»، «مصاريف» → spending, whole book

export interface Frame {
  readonly id: FrameId;
  readonly direction: Exclude<QueryDirection, 'NET'>;
}

export const FRAMES: readonly Frame[] = [
  { id: 'li-at', direction: 'TO_ME' },
  { id: 'lahu-at-me', direction: 'I_OWE' },
  { id: 'lahu-quantity', direction: 'I_OWE' },
  { id: 'remaining-at', direction: 'TO_ME' },
  { id: 'ala-pronoun', direction: 'I_OWE' },
  { id: 'alayhim-quantity', direction: 'TO_ME' },
  { id: 'alayna-to', direction: 'I_OWE' },
  { id: 'ala-to', direction: 'I_OWE' },
  { id: 'receipt-from', direction: 'INFLOW' },
  { id: 'receipt-to-me', direction: 'INFLOW' },
  { id: 'payment-to', direction: 'OUTFLOW' },
  { id: 'receipt-verb', direction: 'INFLOW' },
  { id: 'payment-verb', direction: 'OUTFLOW' },
  { id: 'settled-account', direction: 'INFLOW' },
  { id: 'whole-in', direction: 'INFLOW' },
  { id: 'whole-out', direction: 'OUTFLOW' },
  { id: 'receipt-word', direction: 'INFLOW' },
  { id: 'asking-for', direction: 'TO_ME' },
  { id: 'asked-by', direction: 'I_OWE' },
  { id: 'debts-of-people', direction: 'TO_ME' },
  { id: 'people-on-them', direction: 'TO_ME' },
  { id: 'my-debts-to', direction: 'I_OWE' },
  { id: 'outside', direction: 'TO_ME' },
  { id: 'status-to-me', direction: 'TO_ME' },
  { id: 'status-i-owe', direction: 'I_OWE' },
  { id: 'out-in', direction: 'OUTFLOW' },
  { id: 'money-at', direction: 'TO_ME' },
  { id: 'debtor-to', direction: 'I_OWE' },
  { id: 'receipt-attached', direction: 'INFLOW' },
  { id: 'alayka-pronoun', direction: 'I_OWE' },
  { id: 'expense-category', direction: 'OUTFLOW' },
];

const FRAME_BY_ID = new Map(FRAMES.map((frame) => [frame.id, frame]));

/** The words that fill the grammatical slots. */
const ASKING: readonly string[] = [
  'كم',
  'وش',
  'باقي',
  'عاد',
  'متبقي',
  'اللي',
  'انا',
  'نحن',
  'علينا',
  'مجموع',
  'اجمالي',
  'كل',
];
const MY_MONEY: readonly string[] = ['لي', 'لنا', 'ليك'];
const HIS_MONEY: readonly string[] = ['له', 'ليه', 'لها', 'لهم', 'ليهم'];
const AT_ME: readonly string[] = ['عندي', 'عندنا'];
// «الناس اللي عندهم ليك»: what people hold is said with «عندهم» as often as with «عليهم».
const ON_THEM: readonly string[] = ['عليه', 'عليها', 'عليهم', 'عليهن', 'عندهم', 'عندها'];
const RECEIPT_VERBS: readonly string[] = ['استلمت', 'قبضت', 'حصلت', 'وصلني', 'اخذت', 'خدت'];
const PAYMENT_VERBS: readonly string[] = ['دفعت', 'دفع', 'سددت', 'سدد', 'حولت', 'حول', 'سلمت', 'سلم'];
const RECEIPT_TO_ME_VERBS: readonly string[] = [...PAYMENT_VERBS, 'جاب', 'جابو'];
const FROM_WORDS: readonly string[] = ['من', 'منه', 'منها', 'منهم'];
const RECEIPT_WORDS: readonly string[] = ['عطاني', 'اعطاني', 'سلمني', 'دخلتلي', 'جابلي'];
const PAYMENT_WORDS: readonly string[] = ['عطيت', 'اعطيت', 'وفيت', 'سلمت'];
const WHOLE_IN: readonly string[] = ['دخل', 'قبضت', 'وارد', 'ايراد', 'تحصيل', 'مقبوضات', 'كسبت', 'ربحت'];
const WHOLE_OUT: readonly string[] = [
  'صرفت',
  'دفعت',
  'خرجت',
  'سددت',
  'مدفوعات',
  'مصروفات',
  'مصاريف',
  'طلع',
  'خرج',
];
const ASKING_FOR: readonly string[] = ['اطلب', 'اطلبه', 'اطلبهم', 'نطلب'];
const ASKED_BY: readonly string[] = ['يطلبني', 'يطلبنا', 'يبيني', 'يبغاني', 'عايز', 'بده'];
const STATUS_TO_ME: readonly string[] = ['مدينين', 'مدينون'];
const STATUS_I_OWE: readonly string[] = ['دائنين', 'دائنون', 'التزامات', 'للموردين', 'مديون'];
const COLLECTIVES_HERE: readonly string[] = ['الناس', 'الزباين', 'العملاء', 'الموزع', 'الموردين', 'الكل'];
const RECEIPT_NOUNS: readonly string[] = ['تحصيل', 'مقبوضات', 'وارد', 'ايراد'];
const OUT_IN_WORDS: readonly string[] = ['طلع', 'خرج', 'سداد'];
const EXPENSE_NOUNS: readonly string[] = ['مصروفات', 'مصاريف', 'مدفوعات'];

interface Span {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** Token spans of a sentence, so a frame can report where it read the direction. */
function tokenSpans(tokens: readonly string[]): Span[] {
  const spans: Span[] = [];
  let cursor = 0;
  for (const token of tokens) {
    spans.push({ start: cursor, end: cursor + token.length, text: token });
    cursor += token.length + 1;
  }
  return spans;
}

/** A frame is a first word, a second word, and at most one asking word between them. */
function pairSpans(spans: readonly Span[], first: readonly string[], second: readonly string[]): Span[] {
  const found: Span[] = [];
  for (let index = 0; index < spans.length; index += 1) {
    if (!first.includes(spans[index]!.text)) continue;
    const next = spans[index + 1];
    if (next !== undefined && second.includes(next.text)) {
      found.push({ start: spans[index]!.start, end: next.end, text: `${spans[index]!.text} ${next.text}` });
      continue;
    }
    const between = next;
    const after = spans[index + 2];
    if (
      between !== undefined &&
      after !== undefined &&
      ASKING.includes(between.text) &&
      second.includes(after.text)
    ) {
      found.push({
        start: spans[index]!.start,
        end: after.end,
        text: `${spans[index]!.text} ${between.text} ${after.text}`,
      });
    }
  }
  return found;
}

/** A frame is one word that names a side on its own. */
function wordSpans(spans: readonly Span[], words: readonly string[]): Span[] {
  return spans.filter((span) => words.includes(span.text)).map((span) => ({ ...span }));
}

/** The money words that make a following «علي» the obligation rather than a name. */
const OWE_AFTER_ALI: readonly string[] = [
  'دين',
  'ديون',
  'فلوس',
  'زلط',
  'بيس',
  'قروش',
  'مصاري',
  'ريال',
  'جنيه',
  'دولار',
  'حساب',
  'قسط',
  'مبلغ',
  'كم',
];

/**
 * «علي» as the obligation, by his own two tests: an asking word in front of it, or a money word after it.
 *
 * A bare «علي» with neither is not the pronoun — «علي 500 باقي عليه» is a sentence about a person called علي, and
 * reading its first word as «what I owe» would answer a question nobody asked.
 */
function aliPronounSpans(spans: readonly Span[]): Span[] {
  const found: Span[] = [];
  for (let index = 0; index < spans.length; index += 1) {
    if (spans[index]!.text !== TRAP_NAME) continue;
    const before = spans[index - 1]?.text ?? '';
    const after = spans[index + 1]?.text ?? '';
    if (ASKING.includes(before) || OWE_AFTER_ALI.includes(after)) found.push({ ...spans[index]! });
  }
  return found;
}

/** The frame reader: every frame the sentence itself realises, with the words it read. */
function frameMatches(tokens: readonly string[]): { frame: Frame; span: Span }[] {
  const spans = tokenSpans(tokens);
  const out: { frame: Frame; span: Span }[] = [];
  const push = (id: FrameId, found: Span[]): void => {
    const frame = FRAME_BY_ID.get(id);
    if (frame === undefined) return;
    for (const span of found) out.push({ frame, span });
  };

  push('li-at', pairSpans(spans, MY_MONEY, ['عند']));
  push('li-at', pairSpans(spans, ['كم'], MY_MONEY));
  push('lahu-at-me', pairSpans(spans, HIS_MONEY, AT_ME));
  push('lahu-quantity', pairSpans(spans, HIS_MONEY, ['كم']));
  push('lahu-quantity', pairSpans(spans, ['كم'], HIS_MONEY));
  push('remaining-at', pairSpans(spans, ['باقي', 'متبقي', 'عاد'], ['عند']));
  push('alayhim-quantity', pairSpans(spans, ON_THEM, ['كم']));
  // «كم عليه» and «وش عليهم»: the asking word in front, the pronoun of what is still on that person behind.
  push('alayhim-quantity', pairSpans(spans, ASKING, ON_THEM));
  push('alayna-to', pairSpans(spans, ['علينا'], ['ل']));
  push('ala-to', pairSpans(spans, [TRAP_NAME], ['ل']));
  push('receipt-from', pairSpans(spans, RECEIPT_VERBS, FROM_WORDS));
  push('receipt-to-me', pairSpans(spans, RECEIPT_TO_ME_VERBS, ['لي']));
  push('payment-to', pairSpans(spans, PAYMENT_VERBS, ['ل']));
  push('whole-in', pairSpans(spans, ['كم'], WHOLE_IN));
  push('whole-out', pairSpans(spans, ['كم'], WHOLE_OUT));
  push('settled-account', pairSpans(spans, ['سدد', 'سددت'], ['حسابه', 'حسابها', 'حسابهم']));
  push('debts-of-people', pairSpans(spans, ['ديون'], COLLECTIVES_HERE));
  push('people-on-them', pairSpans(spans, COLLECTIVES_HERE, ON_THEM));
  push('my-debts-to', pairSpans(spans, ['ديوني'], ['للناس', 'للموردين']));
  push('status-i-owe', pairSpans(spans, ['ديون'], [TRAP_NAME]));

  push('ala-pronoun', aliPronounSpans(spans));
  push('receipt-verb', wordSpans(spans, RECEIPT_WORDS));
  push('payment-verb', wordSpans(spans, PAYMENT_WORDS));
  push('asking-for', wordSpans(spans, ASKING_FOR));
  push('asked-by', wordSpans(spans, ASKED_BY));
  push('status-to-me', wordSpans(spans, STATUS_TO_ME));
  push('status-i-owe', wordSpans(spans, STATUS_I_OWE));
  push('receipt-word', wordSpans(spans, RECEIPT_NOUNS));
  push('outside', wordSpans(spans, ['بره']));
  push('money-at', pairSpans(spans, ['فلوسي'], ['عند']));
  push('debtor-to', pairSpans(spans, ['مدين', 'مديون'], ['ل']));
  push('receipt-attached', wordSpans(spans, ['دفعلي', 'دفعي']));
  push('alayka-pronoun', wordSpans(spans, ['عليك']));
  push('out-in', wordSpans(spans, OUT_IN_WORDS));
  push('expense-category', wordSpans(spans, EXPENSE_NOUNS));
  return out;
}

/**
 * Which frame a lexicon phrase speaks, or null when it speaks none.
 *
 * His lists are surface forms: «باقي عند» is the frame of «باقي» + «عند», «دفع لي» the frame of a payment verb and the
 * pronoun, «مدينين» a standing word with no grammar in it at all. The first frame a phrase realises is the one it means.
 */
export function frameOfPhrase(phrase: string): FrameId | null {
  const tokens = normalizeForDirection(phrase)
    .split(' ')
    .filter((token) => token !== '');
  if (tokens.length === 0) return null;
  const found = frameMatches(tokens);
  return found.length > 0 ? found[0]!.frame.id : null;
}

/** The direction a frame carries. */
export function directionOfFrame(id: FrameId): Exclude<QueryDirection, 'NET'> {
  return FRAME_BY_ID.get(id)?.direction ?? ('NET' as Exclude<QueryDirection, 'NET'>);
}

/* ----------------------------------------------------------------------------------------------------------------
 * The party: found first, taken out, and never allowed to vote.
 * -------------------------------------------------------------------------------------------------------------- */

/** Words that introduce a person: what follows them is a name, not a direction. */
const PARTY_INTRODUCERS: readonly string[] = [
  'عند',
  'مع',
  'من',
  'ل',
  // The nouns that introduce an account («حساب أحمد»، «رصيد خالد») are introducers too. What follows one of them is a
  // person only when it is written like a name: «من حساب الجملة» names the invoice, not a man.
  'حساب',
  'حق',
  'رصيد',
  'كشف',
  'فاتوره',
  'فاتورة',
  'صافي',
];

/** Nouns that introduce a person's account but are never a person themselves: «من حساب الجملة» names no one. */
const ACCOUNT_NOUNS: readonly string[] = ['حساب', 'دين', 'حق', 'رصيد', 'كشف', 'فاتوره', 'فاتورة', 'صافي'];

/** Collectives: what follows an introducer here is still the whole book, never a person. */
const COLLECTIVES: readonly string[] = [
  'الناس',
  'الكل',
  'العالم',
  'الجميع',
  'العملاء',
  'الموردين',
  'الزباين',
  'السوق',
];

/** «علي» after one of these is a person: «عند علي»، «من علي»، «حق علي». */
const NAME_BEFORE_ALI: readonly string[] = [
  'عند',
  'مع',
  'من',
  'ل',
  'حق',
  // «دين» is here: «كم دين علي» names علي when the book holds him. His label for that sentence is the net, and the net
  // is the direction this layer reads; the name is the person the answer is about, and the two are not the same thing.
  'دين',
  'حساب',
  'رصيد',
  'كشف',
  'فاتوره',
  'صافي',
];

/** «علي» before one of these is a person: «علي دفع لي»، «علي له». */
const NAME_AFTER_ALI: readonly string[] = [
  'عليه',
  'له',
  'ليه',
  'دفع',
  'سدد',
  'حول',
  'جاب',
  'اخذ',
  'اشترى',
  // «علي عطاني»: the verb of handing over makes the word before it a person, not the obligation.
  'عطاني',
  'عطوني',
  'سلمني',
  'ناولني',
];

/** A verb of paying or transferring: the «له» after it is «to him», not «he has». */
const TRANSFER_VERBS: readonly string[] = [
  'دفعت',
  'دفع',
  'حولت',
  'حول',
  'سددت',
  'سدد',
  'عطيت',
  'اعطيت',
  'سلمت',
  'سلم',
];

/** The name his own specification uses for the trap, and the only bare token this layer resolves by grammar. */
const TRAP_NAME = 'علي';

function escapeForRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Blanks a span without moving anything after it, so positions still line up with the question. */
function blank(text: string, start: number, end: number): string {
  return text.slice(0, start) + ' '.repeat(end - start) + text.slice(end);
}

function extractParty(
  normalized: string,
  knownParties: readonly string[],
): { party: string | null; residue: string } {
  let residue = normalized;
  let party: string | null = null;

  // The book's names first, longest first: «علي لطفي» is one person, and «علي ل» must not fire inside him.
  const names = knownParties
    .map((name) => normalizeForDirection(name))
    .filter((name) => name !== '')
    .sort((a, b) => b.length - a.length);
  for (const name of names) {
    // «علي» on his own is left to the grammar below: in a book that has a customer called علي, «كم علي ديون» is still
    // the pronoun, and only «عند علي» or «علي دفع» makes him a person.
    if (name === TRAP_NAME) continue;
    let at = residue.indexOf(name);
    while (at !== -1) {
      residue = blank(residue, at, at + name.length);
      party = party ?? name;
      at = residue.indexOf(name, at + name.length);
    }
  }

  // «حولت له كم»: after a verb of paying, «له» is «to him» and not «he has», so it cannot vote for the payables.
  const residueTokens = residue.split(' ');
  for (let index = 1; index < residueTokens.length; index += 1) {
    if (!TRANSFER_VERBS.includes(residueTokens[index - 1] ?? '')) continue;
    if (!['له', 'ليه', 'لها', 'لهم'].includes(residueTokens[index] ?? '')) continue;
    // Only the pronoun goes: the «ل» stays, because «حولت ل» is the phrase that carries the direction.
    const token = residueTokens[index]!;
    residueTokens[index] = `${token.slice(0, 1)}${' '.repeat(token.length - 1)}`;
  }
  residue = residueTokens.join(' ');

  const tokens = residue.split(' ');
  const offsets: number[] = [];
  let cursor = 0;
  for (const token of tokens) {
    offsets.push(cursor);
    cursor += token.length + 1;
  }

  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index]!;
    if (token === '') continue;
    const before = tokens[index - 1] ?? '';
    const after = tokens[index + 1] ?? '';

    // «لعلي»، «لأحمد»: the preposition is always written onto the name.
    if (token.length > 2 && token.startsWith('ل')) {
      const rest = token.slice(1);
      const known = names.some((name) => rest === name || rest.startsWith(`${name} `));
      if (known || rest === TRAP_NAME) {
        residue = blank(residue, offsets[index]! + 1, offsets[index]! + token.length);
        party = party ?? rest;
        continue;
      }
    }

    if (token === TRAP_NAME) {
      const isName = NAME_BEFORE_ALI.includes(before) || NAME_AFTER_ALI.includes(after);
      if (isName) {
        residue = blank(residue, offsets[index]!, offsets[index]! + token.length);
        party = party ?? TRAP_NAME;
      }
      // Otherwise «علي» is left standing and the grammar reads it: a bare «علي» in the residue is the obligation.
      continue;
    }

    // An introducer followed by a word that is not a collective and not a direction word is a person the book may hold.
    // An introducer word itself is never the person: «من حساب الجملة» and «حق البضاعة» name no one.
    if (
      PARTY_INTRODUCERS.includes(before) &&
      token.length >= 3 &&
      !COLLECTIVES.includes(token) &&
      !PARTY_INTRODUCERS.includes(token) &&
      !ACCOUNT_NOUNS.includes(token) &&
      // After an account noun, a word carrying «ال» is a thing the book has («من حساب الجملة»), never a person.
      !(ACCOUNT_NOUNS.includes(before) && token.startsWith('ال'))
    ) {
      party = party ?? token;
    }
  }

  return { party, residue };
}

export interface QueryDirectionOptions {
  /** The book's own party names: a marker that begins one of them is part of the name, not a marker. */
  readonly knownParties?: readonly string[];
}

/**
 * A phrase counts as a whole phrase: «علي» alone never matches «علي ل» or «كم علي».
 *
 * Two allowances, both of them the way Arabic is actually written: a phrase may be preceded by the conjunction «و»
 * («وكم علي»), and a phrase that ends on the preposition «ل» may carry its name attached («دفعت لأحمد»), which is how
 * the preposition is always written.
 */
function phraseMatches(normalizedText: string, phrase: string): Span[] {
  const normalizedPhrase = normalizeForDirection(phrase);
  if (normalizedPhrase === '') return [];
  const endsOnAttachedLetter = normalizedPhrase.endsWith(' ل');
  const after = endsOnAttachedLetter ? '(?=\\s|$|[\\u0621-\\u064A])' : '(?=\\s|$)';
  const pattern = new RegExp(`(?:^|\\s)و?${escapeForRegex(normalizedPhrase)}${after}`, 'gu');
  const found: Span[] = [];
  for (const match of normalizedText.matchAll(pattern)) {
    const start = match.index ?? 0;
    found.push({ start, end: start + match[0].length, text: phrase });
  }
  return found;
}

/**
 * Reads the direction of a question.
 *
 * The party is taken out first, and every phrase and every frame is read on what remains. His lexicon says which frame
 * a spelling speaks; the grammar reads the sentences his lists have never seen. One direction is the answer; two
 * different directions in one sentence («كم لي عند سالم وكم له عندي») answer NET rather than choosing a side he did not
 * choose.
 */
export function detectQueryDirection(rawText: string, options?: QueryDirectionOptions): QueryDirectionResult {
  const normalized = normalizeForDirection(rawText.trim().replace(/\s+/g, ' '));
  const { party, residue } = extractParty(normalized, options?.knownParties ?? []);
  const matches: DirectionMatch[] = [];

  for (const direction of ['TO_ME', 'I_OWE', 'INFLOW', 'OUTFLOW'] as const) {
    for (const phrase of DIRECTION_PHRASES[direction]) {
      for (const found of phraseMatches(residue, phrase)) {
        matches.push({ direction, phrase, start: found.start, end: found.end });
      }
    }
  }

  // The grammar, on the residue: the frames a sentence realises even when none of his phrases is in it.
  const residueTokens = residue.split(' ').filter((token) => token !== '');
  for (const { frame, span } of frameMatches(residueTokens)) {
    matches.push({ direction: frame.direction, phrase: span.text, start: span.start, end: span.end });
  }

  // Longest match first: «له عندي» decides before «كم له» would, and the phrase reported is the one that did.
  matches.sort((a, b) => normalizeForDirection(b.phrase).length - normalizeForDirection(a.phrase).length);
  const directions = [...new Set(matches.map((match) => match.direction))];
  if (directions.length === 1) {
    return { direction: directions[0]!, phrase: matches[0]?.phrase ?? null, matches, party, residue };
  }
  return { direction: 'NET', phrase: null, matches, party, residue };
}

/** True when the direction is one of the two debt sides: the question is about a balance, not about a movement. */
export function isDebtDirection(direction: QueryDirection): boolean {
  return direction === 'TO_ME' || direction === 'I_OWE';
}
