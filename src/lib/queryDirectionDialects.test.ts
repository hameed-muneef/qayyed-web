import { describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import type { Party } from '../domain/types';
import { askLocally, type AskData } from './ask';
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

/** A book with one customer and one debt on each side, so a side question has something to answer. */
const BOOK: AskData = {
  today: '2026-12-26',
  cashRows: [],
  entries: [],
  parties: [
    {
      id: 'p1',
      name: 'محمد',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
  ] as readonly Party[],
  displayCurrency: 'YER',
  openDebts: [
    {
      partyId: 'p1',
      partyName: 'محمد',
      currency: 'YER',
      receivableMinor: minor(30_000),
      payableMinor: minor(0),
      oldestEntryDate: '2026-12-05',
      dueDateIso: null,
    },
  ],
} as unknown as AskData;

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

/**
 * Three sentences from his own dialect lists that the reader did not answer, each fixed by a frame or a reader:
 * «كم عليك» (the obligation with the addressed pronoun), «الناس اللي عندهم ليك كام» (what people hold, said with
 * «عندهم» and «ليك»), and «كم الفرق بين اللي لك واللي عليك» (both sides of the debts, which a comparison rule must not
 * take for a month-against-month question).
 */
describe('three dialect sentences that used to fall through', () => {
  it('reads «كم عليك» as the obligation', () => {
    // Frame: alayka-pronoun (I_OWE). The addressed pronoun is the same question as «كم علي» said to his face.
    expect(detectQueryDirection('كم عليك').direction).toBe('I_OWE');
    const answer = askLocally('كم عليك', BOOK);
    expect(answer.headline).toContain('عليك');
    expect(answer.headline).not.toContain('ما فهمت');
  });

  it('reads «الناس اللي عندهم ليك كام» as what people hold for him', () => {
    // Frame: people-on-them (TO_ME) with «عندهم» added to the pronoun set, and «ليك» as his own money.
    expect(detectQueryDirection('الناس اللي عندهم ليك كام').direction).toBe('TO_ME');
    const answer = askLocally('الناس اللي عندهم ليك كام', BOOK);
    expect(answer.headline).toContain('لك');
    expect(answer.headline).not.toContain('ما فهمت');
  });

  it('answers «كم الفرق بين اللي لك واللي عليك» with both sides, never a spend figure', () => {
    // Both sides named: the debts' own three figures. Before this, the comparison rule read «الفرق» and answered
    // «صرفت هذا الشهر …», which is a figure from a different question.
    const answer = askLocally('كم الفرق بين اللي لك واللي عليك', BOOK);
    expect(answer.headline).toContain('الصافي');
    expect(answer.headline).not.toContain('صرفت');
    expect(answer.lines.join(' ')).toContain('لك عليه');
    expect(answer.lines.join(' ')).toContain('له عندك');
  });
});
