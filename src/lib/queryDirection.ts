/**
 * The direction of a money question, read before any figure is produced.
 *
 * A merchant asks «كم لي عند الناس» and «كم عليّ للناس» in the same breath, and the two answers are mirror images. The
 * ask layer used to read the words it recognised and default the rest, which is how a «لي» question could come back with
 * the payables. This module answers one question and only one — which way the money runs — from the pronouns, verbs and
 * set phrases of the dialects the merchant speaks, so the query that follows can be pointed at one side of the book.
 *
 * It reads questions, not recorded sentences: «جاب لي» here means the merchant is asking about money that came in, while
 * the recording layer treats the same words as a sentence whose type he must choose. The two never share a verdict.
 *
 * The order is his, from the specification of 1 January 2027: the party is found and taken out of the sentence first,
 * and the direction is read from what is left. A name that looks like a direction word («علي») is a name once the
 * sentence puts it where a person goes, and from that point on it cannot vote.
 *
 * The specification is the merchant's own, written 31 December 2026 and extended 1 January 2027, including the lists
 * below word for word.
 */

import { DIRECTION_PHRASES, type QueryDirection } from './moneyShapes';

export { DIRECTION_PHRASES };
export type { QueryDirection };

export interface DirectionMatch {
  readonly direction: Exclude<QueryDirection, 'NET'>;
  readonly phrase: string;
  /** Where the phrase sits in the residue, so a caller can see what follows it. */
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
  { from: 'عليه', to: 'عليه' },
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

/** Words that introduce a person: what follows them is a name, not a direction. */
const PARTY_INTRODUCERS: readonly string[] = [
  'عند',
  'مع',
  'من',
  'ل',
  'حق',
  'دين',
  'حساب',
  'رصيد',
  'كشف',
  'فاتوره',
  'صافي',
];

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

/**
 * «علي» before which the word makes it a pronoun of obligation: «كم علي دين» is money he owes.
 */
const OWE_BEFORE_ALI: readonly string[] = [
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

/** «علي» followed by one of these is the pronoun too: «علي دين»، «علي فلوس»، «علي لسالم». */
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

/** «علي» after one of these is a person: «عند علي»، «من علي»، «حق علي». */
const NAME_BEFORE_ALI: readonly string[] = [
  'عند',
  'مع',
  'من',
  'ل',
  'حق',
  'دين',
  'حساب',
  'رصيد',
  'كشف',
  'فاتوره',
  'صافي',
];

/** «علي» before one of these is a person: «علي دفع لي»، «علي له». */
const NAME_AFTER_ALI: readonly string[] = ['عليه', 'له', 'ليه', 'دفع', 'سدد', 'حول', 'جاب', 'اخذ', 'اشترى'];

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
  'عطيت',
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

/**
 * A phrase counts as a whole phrase: «علي» alone never matches «علي ل» or «كم علي».
 *
 * Two allowances, both of them the way Arabic is actually written: a phrase may be preceded by the conjunction «و»
 * («وكم علي»), and a phrase that ends on the preposition «ل» may carry its name attached («دفعت لأحمد»), which is how
 * the preposition is always written.
 */
function phraseMatches(normalizedText: string, phrase: string): { start: number; end: number }[] {
  const normalizedPhrase = normalizeForDirection(phrase);
  if (normalizedPhrase === '') return [];
  const endsOnAttachedLetter = normalizedPhrase.endsWith(' ل');
  const after = endsOnAttachedLetter ? '(?=\\s|$|[\\u0621-\\u064A])' : '(?=\\s|$)';
  const pattern = new RegExp(`(?:^|\\s)و?${escapeForRegex(normalizedPhrase)}${after}`, 'gu');
  const found: { start: number; end: number }[] = [];
  for (const match of normalizedText.matchAll(pattern)) {
    const start = match.index ?? 0;
    found.push({ start, end: start + match[0].length });
  }
  return found;
}

/**
 * Takes the person out of the question, and says who it was.
 *
 * Two things make a word a person here, in this order: the book's own names, written out in full; and the grammar of
 * «علي», which is a name after «عند» and a pronoun of obligation after «كم». Whatever is taken out is blanked, so no
 * direction phrase can fire on the letters of a name.
 */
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
      // Otherwise «علي» is left standing and the phrase list reads it: «كم علي» is the pronoun, and the list knows it.
      continue;
    }

    // An introducer followed by a word that is not a collective and not a direction word is a person the book may hold.
    if (PARTY_INTRODUCERS.includes(before) && token.length >= 3 && !COLLECTIVES.includes(token)) {
      party = party ?? token;
    }
  }

  return { party, residue };
}

export interface QueryDirectionOptions {
  /** The book's own party names: a marker that begins one of them is part of the name, not a marker. */
  readonly knownParties?: readonly string[];
}

/** Shapes whose asking word may sit inside them: «لية كام عندي» is «له كم عندي», and both are money he owes. */
const DIRECTION_PATTERNS: readonly {
  readonly direction: Exclude<QueryDirection, 'NET'>;
  readonly pattern: RegExp;
}[] = [
  { direction: 'I_OWE', pattern: /(?:^|\s)(?:له|ليه|لها|لهم|ليهم)\s(?:كم)\sعند(?:ي|نا)(?=\s|$)/u },
  {
    direction: 'I_OWE',
    pattern: new RegExp(`(?:^|\\s)(?:${OWE_BEFORE_ALI.join('|')})\\s${TRAP_NAME}(?=\\s|$)`, 'u'),
  },
  {
    direction: 'I_OWE',
    pattern: new RegExp(`(?:^|\\s)${TRAP_NAME}\\s(?:${OWE_AFTER_ALI.join('|')})(?=\\s|$)`, 'u'),
  },
  { direction: 'TO_ME', pattern: /(?:^|\s)(?:لي|لنا)\s(?:كم)\sعند(?=\s|$)/u },
];

/**
 * Reads the direction of a question.
 *
 * The party is taken out first, and every phrase is read on what remains. One direction matched is the answer. Two
 * different directions in one sentence («كم لي عند سالم وكم له عندي») is the ambiguous case, and it answers NET rather
 * than choosing a side the merchant did not choose.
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
    for (const rule of DIRECTION_PATTERNS) {
      if (rule.direction !== direction) continue;
      for (const found of residue.matchAll(new RegExp(rule.pattern.source, 'gu'))) {
        const start = found.index ?? 0;
        matches.push({ direction, phrase: found[0].trim(), start, end: start + found[0].length });
      }
    }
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
