import { describe, expect, it } from 'vitest';
import { detectQueryDirection } from './queryDirection';

/**
 * The direction questions in his three dialects, pinned so a dialect regression fails the build.
 *
 * «كم لي عند أحمد» and «كم عليّ لأحمد» are the same question on opposite sides, and every dialect says both of them its
 * own way: «دفعلي» with the pronoun attached, «خدت من», «سلمت أحمد» with no preposition, «فلوسي عند», «أنا مدين ل».
 * Each of those was a sentence the reader returned NET for - a book-wide net instead of the party's side - until it was
 * written down here. Two at least per dialect per direction; the third line of a cell is the one that used to fail.
 */
type Direction = 'INFLOW' | 'OUTFLOW' | 'TO_ME' | 'I_OWE';

const CASES: readonly {
  readonly dialect: string;
  readonly direction: Direction;
  readonly texts: readonly string[];
}[] = [
  {
    dialect: 'يمني',
    direction: 'INFLOW',
    texts: ['أحمد دفع لي كم', 'كم قبضت من أحمد', 'كم استلمت من أحمد'],
  },
  {
    dialect: 'يمني',
    direction: 'OUTFLOW',
    texts: ['دفعت لأحمد كم', 'كم سلمت لأحمد', 'كم عطيت أحمد'],
  },
  {
    dialect: 'يمني',
    direction: 'TO_ME',
    texts: ['كم لي عند أحمد', 'كم باقي عند أحمد'],
  },
  {
    dialect: 'يمني',
    direction: 'I_OWE',
    texts: ['كم عليّ لأحمد', 'كم له عندي', 'كم أنا مدين لأحمد'],
  },
  {
    dialect: 'مصري',
    direction: 'INFLOW',
    texts: ['أحمد دفعلي كام', 'كام خدت من أحمد', 'كام قبضت من أحمد'],
  },
  {
    dialect: 'مصري',
    direction: 'OUTFLOW',
    texts: ['دفعت لأحمد كام', 'كام سلمت لأحمد', 'كام عطيت أحمد'],
  },
  {
    dialect: 'مصري',
    direction: 'TO_ME',
    texts: ['كام ليا عند أحمد', 'كام باقي عند أحمد'],
  },
  {
    dialect: 'مصري',
    direction: 'I_OWE',
    texts: ['كام عليا لأحمد', 'كام أنا مديون لأحمد', 'كام له عندي'],
  },
  {
    dialect: 'خليجي',
    direction: 'INFLOW',
    texts: ['كم وصلني من أحمد', 'كم استلمت من أحمد', 'أحمد دفع لي كم'],
  },
  {
    dialect: 'خليجي',
    direction: 'OUTFLOW',
    texts: ['كم عطيت أحمد', 'كم سلمت أحمد', 'دفعت لأحمد كم'],
  },
  {
    dialect: 'خليجي',
    direction: 'TO_ME',
    texts: ['كم فلوسي عند أحمد', 'كم باقي عند أحمد'],
  },
  {
    dialect: 'خليجي',
    direction: 'I_OWE',
    texts: ['كم علي لأحمد', 'كم له عندي', 'كم أنا مدين لأحمد'],
  },
];

describe('the direction of a money question, in his three dialects', () => {
  for (const entry of CASES) {
    it('reads ' + entry.direction + ' in ' + entry.dialect, () => {
      const wrong = entry.texts
        .map((text) => ({ text, got: detectQueryDirection(text).direction }))
        .filter((row) => row.got !== entry.direction);
      // The failing sentences are named, with what the reader said instead: a NET here is a book-wide figure where the
      // merchant asked about one person.
      expect(wrong, entry.dialect + ' ' + entry.direction).toEqual([]);
    });
  }

  it('holds at least two sentences per dialect per direction', () => {
    const thin = CASES.filter((entry) => entry.texts.length < 2);
    expect(thin.map((entry) => entry.dialect + ' ' + entry.direction)).toEqual([]);
    const covered = new Set(CASES.map((entry) => entry.dialect + ' ' + entry.direction));
    for (const dialect of ['يمني', 'مصري', 'خليجي']) {
      for (const direction of ['INFLOW', 'OUTFLOW', 'TO_ME', 'I_OWE']) {
        expect(covered.has(dialect + ' ' + direction), dialect + ' ' + direction).toBe(true);
      }
    }
  });

  it('does not let one dialect’s phrase carry another direction', () => {
    // The same words with the preposition moved must land on the other side: this is the check that a phrase added for
    // one direction did not start speaking for its opposite.
    expect(detectQueryDirection('أحمد دفعلي كام').direction).toBe('INFLOW');
    expect(detectQueryDirection('دفعت لأحمد كام').direction).toBe('OUTFLOW');
    expect(detectQueryDirection('كام ليا عند أحمد').direction).toBe('TO_ME');
    expect(detectQueryDirection('كام عليا لأحمد').direction).toBe('I_OWE');
  });
});
