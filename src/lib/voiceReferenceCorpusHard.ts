/**
 * The harder half of the reference corpus: the sentences the first reference set was too kind to include.
 *
 * Same shape and same rules as voiceReferenceCorpus.ts. What is new here is what a shop actually says: a long sentence
 * with filler around the movement, a day said as a word («أمس», «أول أمس», «الشهر الماضي»), a recogniser that changes a
 * letter of the thing, two movements in one breath, and names that open with a kinship word.
 *
 * Two movements in one breath are scored by the batch splitter rather than the single-entry parser, so they live in
 * their own list with their own expected split.
 */

import type { ReferenceDialect, ReferenceReading } from './voiceReferenceCorpus';

const DIALECTS: readonly ReferenceDialect[] = ['يمني', 'مصري', 'خليجي'];

const NAMES: Readonly<Record<ReferenceDialect, readonly string[]>> = {
  يمني: ['سالم الحميري', 'أبو أحمد', 'عم صالح'],
  مصري: ['محمود', 'عم علي', 'أم حسن'],
  خليجي: ['خالد', 'أبو فهد', 'خال راشد'],
};

const SPEND_VERB: Readonly<Record<ReferenceDialect, readonly string[]>> = {
  يمني: ['صرفت', 'دفعت'],
  مصري: ['صرفت', 'دفعت'],
  خليجي: ['صرفت', 'دفعت'],
};

const THINGS: Readonly<Record<ReferenceDialect, readonly { word: string; category: string }[]>> = {
  يمني: [
    { word: 'بنزين', category: 'مواصلات' },
    { word: 'خضار', category: 'مقاضي ومنزل' },
  ],
  مصري: [
    { word: 'بنزين', category: 'مواصلات' },
    { word: 'خضار', category: 'مقاضي ومنزل' },
  ],
  خليجي: [
    { word: 'بنزين', category: 'مواصلات' },
    { word: 'بقالة', category: 'مقاضي ومنزل' },
  ],
};

const FIGURES: readonly { readonly said: string; readonly held: string }[] = [
  { said: '700', held: '700' },
  { said: 'ألف وخمس مية', held: '1500' },
  { said: '٢٥٠٠', held: '2500' },
  { said: 'ثلاثة آلاف', held: '3000' },
];

const PERIODS: readonly { readonly said: string; readonly value: 0 | -1 | -2 | -7 | -30 }[] = [
  { said: 'اليوم', value: 0 },
  { said: 'أمس', value: -1 },
  { said: 'أول أمس', value: -2 },
  { said: 'الأسبوع الماضي', value: -7 },
  { said: 'الشهر الماضي', value: -30 },
];

function reading(
  dialect: ReferenceDialect,
  text: string,
  spec: {
    kind: ReferenceReading['kind'];
    amount?: string | null;
    direction?: 'لي' | 'عليّ' | null;
    party?: string | null;
    period?: 0 | -1 | -2 | -7 | -30 | null;
    category?: string | null;
    ask?: boolean;
    note: string;
  },
): ReferenceReading {
  return {
    text,
    dialect,
    kind: spec.kind,
    amount: spec.amount ?? null,
    direction: spec.direction ?? null,
    party: spec.party ?? null,
    // The reference type keeps the parser's day offsets, so the wider offsets are carried through as they are.
    period: (spec.period ?? null) as ReferenceReading['period'],
    category: spec.category ?? null,
    needs_clarification: spec.ask === true,
    note: spec.note,
  };
}

/** A long sentence with filler around the movement: the movement must still be found. */
function longSentenceCases(dialect: ReferenceDialect): ReferenceReading[] {
  const out: ReferenceReading[] = [];
  const verb = SPEND_VERB[dialect][0]!;
  const thing = THINGS[dialect][0]!;
  for (const figure of FIGURES) {
    out.push(
      reading(dialect, `يا خوي ${verb} ${figure.said} ${thing.word} للسيارة من محطة الأمانة`, {
        kind: 'EXPENSE',
        amount: figure.held,
        category: thing.category,
        note: 'filler before and after the movement',
      }),
    );
    out.push(
      reading(dialect, `بصراحة ${verb} ${figure.said} على ${thing.word} وما بقى شي`, {
        kind: 'EXPENSE',
        amount: figure.held,
        category: thing.category,
        note: 'filler after the figure',
      }),
    );
  }
  return out;
}

/** A day said as a word, on an expense and on a payment from a person. */
function periodCases(dialect: ReferenceDialect): ReferenceReading[] {
  const out: ReferenceReading[] = [];
  const thing = THINGS[dialect][0]!;
  const name = NAMES[dialect][0]!;
  for (const period of PERIODS) {
    out.push(
      reading(dialect, `${SPEND_VERB[dialect][0]} 800 ${thing.word} ${period.said}`, {
        kind: 'EXPENSE',
        amount: '800',
        category: thing.category,
        period: period.value,
        note: 'an expense on a named day',
      }),
    );
    out.push(
      reading(dialect, `${name} دفع لي 1200 ${period.said}`, {
        kind: 'PAYMENT',
        amount: '1200',
        direction: 'لي',
        party: name,
        period: period.value,
        note: 'a payment received on a named day',
      }),
    );
  }
  return out;
}

/** A recogniser that changed a letter of the thing, or dropped the verb entirely. */
function noisyCases(dialect: ReferenceDialect): ReferenceReading[] {
  const thing = THINGS[dialect][0]!;
  const verb = SPEND_VERB[dialect][0]!;
  return [
    reading(dialect, `${verb} 600 بزين`, {
      kind: 'EXPENSE',
      amount: '600',
      note: 'the thing is misspelt by one letter: the movement still holds, the category may not',
    }),
    // A figure and a thing with no verb reads as a purchase, so it is an expense rather than a question. I had written
    // this as an ask and corrected it: the thing is what makes the direction clear.
    reading(dialect, `٦٠٠ ${thing.word}`, {
      kind: 'EXPENSE',
      amount: '600',
      category: thing.category,
      note: 'the verb was never heard, but the thing names the direction',
    }),
    reading(dialect, `${verb} ${thing.word} ٩٠٠ ريال`, {
      kind: 'EXPENSE',
      amount: '900',
      category: thing.category,
      note: 'the figure comes after the thing',
    }),
  ];
}

/** Names that open with a kinship word: one person, not two words to drop. */
function kinshipNameCases(dialect: ReferenceDialect): ReferenceReading[] {
  const out: ReferenceReading[] = [];
  for (const name of NAMES[dialect]) {
    out.push(
      reading(dialect, `${name} عليه 2000`, {
        kind: 'DEBT',
        amount: '2000',
        direction: 'لي',
        party: name,
        note: 'a debt owed to the merchant by a kinship name',
      }),
    );
    out.push(
      reading(dialect, `${name} دفع لي 2000`, {
        kind: 'PAYMENT',
        amount: '2000',
        direction: 'لي',
        party: name,
        note: 'a payment received from a kinship name',
      }),
    );
  }
  return out;
}

/** Sentences that still fit two readings. */
function twoWayCases(dialect: ReferenceDialect): ReferenceReading[] {
  const name = NAMES[dialect][1]!;
  return [
    reading(dialect, `${name} 4000`, {
      kind: null,
      amount: '4000',
      party: name,
      ask: true,
      note: 'a name and a figure with no verb',
    }),
    reading(dialect, `حولت ${name} 4000`, {
      kind: null,
      amount: '4000',
      party: name,
      ask: true,
      note: 'a transfer to a name: paid a supplier or sent credit to a customer',
    }),
  ];
}

/**
 * The same movements said the way a shop says them over the counter: a greeting, the movement, a place, and a reason.
 * Every expectation here is carried by a word in the sentence, so nothing is invented.
 */
function counterTalkCases(dialect: ReferenceDialect): ReferenceReading[] {
  const out: ReferenceReading[] = [];
  const verb = SPEND_VERB[dialect][1]!;
  const thing = THINGS[dialect][1]!;
  const name = NAMES[dialect][2] ?? NAMES[dialect][0]!;
  const figures = [
    { said: '450', held: '450' },
    { said: '١٢٥٠', held: '1250' },
    { said: 'ألف وثلاث مية', held: '1300' },
  ];
  for (const figure of figures) {
    out.push(
      reading(dialect, `السلام عليكم ${verb} ${figure.said} ${thing.word} من الدكان`, {
        kind: 'EXPENSE',
        amount: figure.held,
        category: thing.category,
        note: 'a greeting, a movement, and a place',
      }),
    );
    out.push(
      reading(dialect, `${name} جاب ${figure.said} وسدد الباقي`, {
        kind: null,
        amount: figure.held,
        party: name,
        ask: true,
        note: '«جاب» and «سدد» in one breath: a payment or a sale, so it asks',
      }),
    );
    out.push(
      reading(dialect, `${name} عليه ${figure.said} من زمان`, {
        kind: 'DEBT',
        amount: figure.held,
        direction: 'لي',
        party: name,
        note: 'an old balance owed to the merchant',
      }),
    );
    out.push(
      reading(dialect, `سجل ${figure.said} ${thing.word} على ${name}`, {
        kind: 'DEBT',
        amount: figure.held,
        direction: 'لي',
        party: name,
        note: 'the figure goes on the named person account',
      }),
    );
  }
  return out;
}

/** A clause that contradicts the first: the figure after the correction is the one the book must hold. */
function correctionClauseCases(dialect: ReferenceDialect): ReferenceReading[] {
  const thing = THINGS[dialect][0]!;
  const other = THINGS[dialect][1]!;
  const verb = SPEND_VERB[dialect][0]!;
  return [
    reading(dialect, `${verb} 500 على ${thing.word}، لا 600`, {
      kind: 'EXPENSE',
      amount: '600',
      category: thing.category,
      note: 'a contradicting clause after the comma',
    }),
    reading(dialect, `${verb} 900 ${other.word}، قصدي 950`, {
      kind: 'EXPENSE',
      amount: '950',
      category: other.category,
      note: '«قصدي» takes the first figure back',
    }),
    reading(dialect, `بعت بضاعة 5000، لا 4500`, {
      kind: 'INCOME',
      amount: '4500',
      note: 'a corrected sale with a comma before the correction',
    }),
    reading(dialect, `${verb} ألفين ${thing.word}، بل ألف وخمس مية`, {
      kind: 'EXPENSE',
      amount: '1500',
      category: thing.category,
      note: 'the correction is said in words',
    }),
  ];
}

/** A word the recogniser could have heard as a name: the honest answer is a question, not a customer. */
function nameOrVerbCases(dialect: ReferenceDialect): ReferenceReading[] {
  return [
    reading(dialect, 'سلم 5000', {
      kind: null,
      amount: '5000',
      ask: true,
      note: '«سلم» is the verb handed, or the name سالم with a letter lost',
    }),
    reading(dialect, 'علي 5000', {
      kind: null,
      amount: '5000',
      party: 'علي',
      ask: true,
      note: '«علي» is a name, or «على» meaning on someone',
    }),
    // Two figures in one breath with no movement: the reference cannot name one figure, so it asks for it.
    reading(dialect, 'ميه 500', {
      kind: null,
      amount: null,
      ask: true,
      note: '«ميه» is a hundred or water, and a second figure follows: ask which one',
    }),
  ];
}

/** Figures said in the forms a merchant actually uses, including mixed digits and words. */
function amountFormsCases(dialect: ReferenceDialect): ReferenceReading[] {
  const thing = THINGS[dialect][0]!;
  const verb = SPEND_VERB[dialect][0]!;
  const forms: readonly { said: string; held: string }[] = [
    { said: 'سبع مية', held: '700' },
    { said: 'ألف وميتين', held: '1200' },
    { said: '٢٠٠٠', held: '2000' },
    { said: 'تسع مية وخمسين', held: '950' },
    { said: '1,750', held: '1750' },
    { said: 'ألفين وخمس مية', held: '2500' },
  ];
  return forms.map((form) =>
    reading(dialect, `${verb} ${form.said} ${thing.word}`, {
      kind: 'EXPENSE',
      amount: form.held,
      category: thing.category,
      note: 'a figure form a merchant uses',
    }),
  );
}

export const VOICE_REFERENCE_CORPUS_HARD: readonly ReferenceReading[] = DIALECTS.flatMap((dialect) => [
  ...longSentenceCases(dialect),
  ...periodCases(dialect),
  ...noisyCases(dialect),
  ...kinshipNameCases(dialect),
  ...twoWayCases(dialect),
  ...counterTalkCases(dialect),
  ...correctionClauseCases(dialect),
  ...nameOrVerbCases(dialect),
  ...amountFormsCases(dialect),
]);

/** Two movements in one breath, scored by the splitter: the amounts it must produce, in order. */
export interface SplitCase {
  readonly text: string;
  readonly dialect: ReferenceDialect;
  readonly amounts: readonly string[];
  readonly note: string;
}

export const VOICE_REFERENCE_SPLITS: readonly SplitCase[] = [
  {
    text: 'صرفت 500 بنزين ودفعت 900 إيجار',
    dialect: 'يمني',
    amounts: ['500', '900'],
    note: 'two expenses in one breath',
  },
  {
    text: 'بعت بضاعة 5000 وحصلت 2000 من سالم',
    dialect: 'مصري',
    amounts: ['5000', '2000'],
    note: 'a sale and a collection',
  },
  {
    // Not a split, on purpose: debt and payment sentences go to the review sheet, which shows both people and both
    // figures. Splitting them into two cash rows would lose who paid whom. Recorded here so the rule stays visible.
    text: 'دفع لي سالم 1000 وسدد محمود 1500',
    dialect: 'خليجي',
    amounts: [],
    note: 'two payments belong to the review sheet, not the batch splitter',
  },
  {
    text: 'صرفت 700 بنزين وصرفت 300 قهوة أمس',
    dialect: 'يمني',
    amounts: ['700', '300'],
    note: 'two expenses with a day at the end',
  },
];

/**
 * Periods a merchant says as a calendar day rather than as an offset: «أول الشهر», «من يوم الخميس».
 *
 * These are listed apart on purpose. The parser carries day offsets (-1, -2, -7, -30) and has no calendar date to
 * resolve «أول الشهر» or «يوم الخميس» against, so scoring them as a plain day would mean inventing the day the
 * sentence was said. The honest expectation is the one written here: ask which day, and never record today silently.
 */
export interface CalendarPeriodCase {
  readonly text: string;
  readonly dialect: ReferenceDialect;
  readonly note: string;
}

export const VOICE_REFERENCE_CALENDAR_PERIODS: readonly CalendarPeriodCase[] = [
  { text: 'صرفت 500 بنزين أول الشهر', dialect: 'يمني', note: '«أول الشهر» is a calendar day, not an offset' },
  { text: 'دفعت إيجار 3000 أول الشهر', dialect: 'مصري', note: 'the same day said with a different movement' },
  {
    text: 'صرفت 700 بنزين من يوم الخميس',
    dialect: 'خليجي',
    note: '«من يوم الخميس» needs a calendar to resolve',
  },
  { text: 'حصلت 2000 من سالم من يوم الخميس', dialect: 'يمني', note: 'a collection dated to a weekday' },
];

/**
 * A name that matches more than one customer. The parser is given the book's names, and the honest answer when two of
 * them fit is to ask which one: picking the first would put the money on the wrong customer's ledger.
 */
export interface AmbiguousNameCase {
  readonly text: string;
  readonly dialect: ReferenceDialect;
  readonly knownParties: readonly string[];
  readonly note: string;
}

export const VOICE_REFERENCE_AMBIGUOUS_NAMES: readonly AmbiguousNameCase[] = [
  {
    text: 'سالم عليه 5000',
    dialect: 'يمني',
    knownParties: ['سالم الحميري', 'سالم العمري'],
    note: 'two customers called سالم',
  },
  {
    text: 'دفع لي سالم 5000',
    dialect: 'يمني',
    knownParties: ['سالم الحميري', 'سالم العمري'],
    note: 'two customers called سالم, paying',
  },
  {
    text: 'خالد سدد 2000',
    dialect: 'خليجي',
    knownParties: ['خالد', 'خالد الشمري'],
    note: 'one name is a prefix of the other',
  },
];
