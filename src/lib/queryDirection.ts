/**
 * The direction of a money question, read before any figure is produced.
 *
 * A merchant asks «كم لي عند الناس» and «كم عليّ للناس» in the same breath, and the two answers are mirror images. The
 * ask layer used to read the words it recognised and default the rest, which is how a «لي» question could come back with
 * the payables. This module answers one question and only one — which way the money runs — from the pronouns, verbs and
 * set phrases of the three dialects the merchant speaks, so the query that follows can be pointed at one side of the book.
 *
 * It reads questions, not recorded sentences: «جاب لي» here means the merchant is asking about money that came in, while
 * the recording layer treats the same words as a sentence whose type he must choose. The two never share a verdict.
 *
 * The specification is the merchant's own, written 31 December 2026, including the lists below word for word.
 */

import { DIRECTION_PHRASES, type QueryDirection } from './moneyShapes';
import { normalizeSpeech } from './voiceLexicon';

export { DIRECTION_PHRASES };
export type { QueryDirection };

export interface DirectionMatch {
  readonly direction: Exclude<QueryDirection, 'NET'>;
  readonly phrase: string;
  /** Where the phrase sits in the normalized question, so a caller can see what follows it. */
  readonly start: number;
  readonly end: number;
}

export interface QueryDirectionResult {
  readonly direction: QueryDirection;
  /** The phrase that decided it, or null when nothing did. */
  readonly phrase: string | null;
  /** Everything that matched, so a reader can see why an answer was held back. */
  readonly matches: readonly DirectionMatch[];
}

function escapeForRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A phrase counts as a whole phrase: «علي» alone never matches «علي ل» or «كم علي».
 *
 * Two allowances, both of them the way Arabic is actually written: a phrase may be preceded by the conjunction «و»
 * («وكم علي»), and a phrase that ends on the preposition «ل» may carry its name attached («دفعت لأحمد»), which is how
 * the preposition is always written.
 */
function phraseMatches(normalizedText: string, phrase: string): { start: number; end: number }[] {
  const normalizedPhrase = normalizeSpeech(phrase);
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

/** True when a match sits inside a name the book already knows: «علي ل» must not fire inside «علي لطفي». */
function insideKnownName(
  start: number,
  end: number,
  normalizedText: string,
  partyNames: readonly string[],
): boolean {
  for (const name of partyNames) {
    let at = normalizedText.indexOf(name);
    while (at !== -1) {
      if (at < end && at + name.length > start) return true;
      at = normalizedText.indexOf(name, at + 1);
    }
  }
  return false;
}

export interface QueryDirectionOptions {
  /** The book's own party names: a marker that begins one of them is part of the name, not a marker. */
  readonly knownParties?: readonly string[];
}

/**
 * Reads the direction of a question.
 *
 * One direction matched is the answer. Two different directions in one sentence («كم لي عند سالم وكم له عندي») is the
 * ambiguous case, and it answers NET rather than choosing a side the merchant did not choose.
 */
export function detectQueryDirection(rawText: string, options?: QueryDirectionOptions): QueryDirectionResult {
  const normalized = normalizeSpeech(rawText.trim().replace(/\s+/g, ' '));
  const partyNames = (options?.knownParties ?? [])
    .map((name) => normalizeSpeech(name))
    .filter((name) => name !== '');
  const matches: DirectionMatch[] = [];
  for (const direction of ['TO_ME', 'I_OWE', 'INFLOW', 'OUTFLOW'] as const) {
    for (const phrase of DIRECTION_PHRASES[direction]) {
      for (const found of phraseMatches(normalized, phrase)) {
        if (insideKnownName(found.start, found.end, normalized, partyNames)) continue;
        matches.push({ direction, phrase, start: found.start, end: found.end });
      }
    }
  }
  // Longest match first: «له عندي» decides before «كم له» would, and the phrase reported is the one that did.
  matches.sort((a, b) => normalizeSpeech(b.phrase).length - normalizeSpeech(a.phrase).length);
  const directions = [...new Set(matches.map((match) => match.direction))];
  if (directions.length === 1) {
    return { direction: directions[0]!, phrase: matches[0]?.phrase ?? null, matches };
  }
  return { direction: 'NET', phrase: null, matches };
}

/** True when the direction is one of the two debt sides: the question is about a balance, not about a movement. */
export function isDebtDirection(direction: QueryDirection): boolean {
  return direction === 'TO_ME' || direction === 'I_OWE';
}
