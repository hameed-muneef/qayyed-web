/**
 * A reference corpus: the reading a careful reader gives each sentence, written down before the parser is asked, so the
 * difference between the two is a work list and not a score.
 *
 * The shape is the one we agreed on: what kind of movement, how much, which direction, who, which period, which
 * category, and whether the honest answer is to ask. `direction` uses the book's own two words — «لي» is money owed to
 * the merchant (RECEIVABLE), «عليّ» is money the merchant owes (PAYABLE).
 *
 * Every case here is generated from a template whose reading is fixed by the words in the template: a direction word
 * carries the direction, a category word carries the category, a figure carries the figure. Where a template could be
 * read two ways, the case is written with `needs_clarification: true` instead of a guessed answer.
 *
 * This file is build-time only. Nothing here ships in the app: the lexicon stays curated, and the runtime never calls
 * a model.
 */

export type ReferenceDialect = 'يمني' | 'مصري' | 'خليجي';

export type ReferenceKind = 'EXPENSE' | 'INCOME' | 'DEBT' | 'PAYMENT' | null;

export interface ReferenceReading {
  readonly text: string;
  readonly dialect: ReferenceDialect;
  readonly kind: ReferenceKind;
  readonly amount: string | null;
  readonly direction: 'لي' | 'عليّ' | null;
  readonly party: string | null;
  readonly period: 0 | -1 | null;
  readonly category: string | null;
  /** The currency the sentence names, when it names one; null when the book's own currency is meant. */
  readonly currency?: string | null;
  readonly needs_clarification: boolean;
  /** Why this case is in the corpus, so a failure can be read without guessing. */
  readonly note: string;
}

interface Spec {
  readonly kind: ReferenceKind;
  readonly amount?: string | null;
  readonly direction?: 'لي' | 'عليّ' | null;
  readonly party?: string | null;
  readonly period?: 0 | -1 | null;
  readonly category?: string | null;
  readonly ask?: boolean;
  readonly note: string;
}

/** The figure as it is said, and the figure the book must hold. */
const FIGURES: readonly { readonly said: string; readonly held: string }[] = [
  { said: '500', held: '500' },
  { said: '1,500', held: '1500' },
  { said: '٥٠٠', held: '500' },
  { said: 'ألفين', held: '2000' },
  { said: 'ثلاث آلاف', held: '3000' },
  { said: 'خمس مية', held: '500' },
  { said: 'ألف وخمسمية', held: '1500' },
  { said: '١٢٠٠', held: '1200' },
];

const NAMES: Readonly<Record<ReferenceDialect, readonly string[]>> = {
  يمني: ['سالم الحميري', 'أبو أحمد', 'عبده', 'صالح'],
  مصري: ['محمود', 'أحمد', 'عم علي', 'حسن'],
  خليجي: ['خالد', 'أبو فهد', 'مبارك', 'راشد'],
};

const SPEND_VERB: Readonly<Record<ReferenceDialect, readonly string[]>> = {
  يمني: ['صرفت', 'دفعت', 'شريت'],
  مصري: ['صرفت', 'دفعت', 'اشتريت'],
  خليجي: ['صرفت', 'دفعت', 'شريت'],
};

const THINGS: Readonly<Record<ReferenceDialect, readonly { word: string; category: string }[]>> = {
  يمني: [
    { word: 'بنزين', category: 'مواصلات' },
    { word: 'مقاضي', category: 'مقاضي ومنزل' },
    { word: 'إيجار', category: 'إيجار ومرافق' },
    { word: 'كهرباء', category: 'إيجار ومرافق' },
    { word: 'قهوة', category: 'طعام وشراب' },
  ],
  مصري: [
    { word: 'بنزين', category: 'مواصلات' },
    { word: 'خضار', category: 'مقاضي ومنزل' },
    { word: 'إيجار', category: 'إيجار ومرافق' },
    { word: 'كهربا', category: 'إيجار ومرافق' },
    { word: 'قهوة', category: 'طعام وشراب' },
  ],
  خليجي: [
    { word: 'بنزين', category: 'مواصلات' },
    { word: 'بقالة', category: 'مقاضي ومنزل' },
    { word: 'إيجار', category: 'إيجار ومرافق' },
    { word: 'كهرباء', category: 'إيجار ومرافق' },
    { word: 'غداء', category: 'طعام وشراب' },
  ],
};

const DIALECTS: readonly ReferenceDialect[] = ['يمني', 'مصري', 'خليجي'];

function build(dialect: ReferenceDialect, text: string, spec: Spec): ReferenceReading {
  return {
    text,
    dialect,
    kind: spec.kind,
    amount: spec.amount ?? null,
    direction: spec.direction ?? null,
    party: spec.party ?? null,
    period: spec.period ?? null,
    category: spec.category ?? null,
    needs_clarification: spec.ask === true,
    note: spec.note,
  };
}

/** «صرفت 500 بنزين»: a spend verb, a figure, and a thing. Nothing here is open. */
function expenseCases(dialect: ReferenceDialect): ReferenceReading[] {
  const out: ReferenceReading[] = [];
  for (const verb of SPEND_VERB[dialect]) {
    for (const thing of THINGS[dialect]) {
      for (const figure of FIGURES) {
        out.push(
          build(dialect, `${verb} ${figure.said} ${thing.word}`, {
            kind: 'EXPENSE',
            amount: figure.held,
            category: thing.category,
            note: 'spend verb + figure + thing',
          }),
        );
      }
    }
  }
  return out;
}

/** The same expense with a day on it: the period must survive, the rest must not change. */
function expenseWithPeriodCases(dialect: ReferenceDialect): ReferenceReading[] {
  const out: ReferenceReading[] = [];
  const thing = THINGS[dialect][0]!;
  for (const period of [
    { said: 'اليوم', value: 0 as const },
    { said: 'أمس', value: -1 as const },
  ]) {
    for (const figure of FIGURES.slice(0, 4)) {
      out.push(
        build(dialect, `${SPEND_VERB[dialect][0]} ${figure.said} ${thing.word} ${period.said}`, {
          kind: 'EXPENSE',
          amount: figure.held,
          category: thing.category,
          period: period.value,
          note: 'spend verb + figure + thing + day',
        }),
      );
    }
  }
  return out;
}

/** Money in that names no one: a sale or a collection is income either way. */
function incomeCases(dialect: ReferenceDialect): ReferenceReading[] {
  const out: ReferenceReading[] = [];
  const templates = ['بعت بضاعة', 'حصلت', 'وصلني', 'دخل'];
  for (const template of templates) {
    for (const figure of FIGURES) {
      out.push(
        build(dialect, `${template} ${figure.said}`, {
          kind: 'INCOME',
          amount: figure.held,
          note: 'income verb with no person named',
        }),
      );
    }
  }
  return out;
}

/** Money the named person owes the merchant, said with a direction word. */
function owedToMerchantCases(dialect: ReferenceDialect): ReferenceReading[] {
  const out: ReferenceReading[] = [];
  for (const name of NAMES[dialect]) {
    for (const figure of FIGURES.slice(0, 5)) {
      out.push(
        build(dialect, `${name} عليه ${figure.said}`, {
          kind: 'DEBT',
          amount: figure.held,
          direction: 'لي',
          party: name,
          note: '«عليه» puts the debt on the named person',
        }),
      );
      out.push(
        build(dialect, `باقي على ${name} ${figure.said}`, {
          kind: 'DEBT',
          amount: figure.held,
          direction: 'لي',
          party: name,
          note: '«باقي على» is an outstanding balance owed to the merchant',
        }),
      );
      out.push(
        build(dialect, `على حساب ${name} ${figure.said}`, {
          kind: 'DEBT',
          amount: figure.held,
          direction: 'لي',
          party: name,
          note: 'the figure sits on the named person account',
        }),
      );
    }
  }
  return out;
}

/** Money the merchant owes: «على حسابي» is his own account, and «لـ<name> عندي» is a named person's money with him. */
function merchantOwesCases(dialect: ReferenceDialect): ReferenceReading[] {
  const out: ReferenceReading[] = [];
  for (const figure of FIGURES.slice(0, 5)) {
    out.push(
      build(dialect, `على حسابي ${figure.said}`, {
        kind: 'DEBT',
        amount: figure.held,
        direction: 'عليّ',
        note: 'the merchant own account',
      }),
    );
  }
  for (const name of NAMES[dialect].slice(0, 3)) {
    for (const figure of FIGURES.slice(0, 3)) {
      out.push(
        build(dialect, `ل${name} عندي ${figure.said}`, {
          kind: 'DEBT',
          amount: figure.held,
          direction: 'عليّ',
          party: name,
          note: '«عندي لـ» is the named person money held by the merchant',
        }),
      );
    }
  }
  return out;
}

/** A payment received from a named person. */
function paymentReceivedCases(dialect: ReferenceDialect): ReferenceReading[] {
  const out: ReferenceReading[] = [];
  for (const name of NAMES[dialect]) {
    for (const figure of FIGURES.slice(0, 5)) {
      out.push(
        build(dialect, `${name} دفع لي ${figure.said}`, {
          kind: 'PAYMENT',
          amount: figure.held,
          direction: 'لي',
          party: name,
          note: 'a named person paying the merchant',
        }),
      );
      out.push(
        build(dialect, `دفعة من ${name} ${figure.said}`, {
          kind: 'PAYMENT',
          amount: figure.held,
          party: name,
          note: 'a payment from the named person',
        }),
      );
    }
  }
  return out;
}

/** A payment out to a named person, which is the opposite side of the same ledger. */
function paymentPaidOutCases(dialect: ReferenceDialect): ReferenceReading[] {
  const out: ReferenceReading[] = [];
  for (const name of NAMES[dialect].slice(0, 3)) {
    for (const figure of FIGURES.slice(0, 4)) {
      out.push(
        build(dialect, `سددت ل${name} ${figure.said}`, {
          kind: 'PAYMENT',
          amount: figure.held,
          direction: 'عليّ',
          party: name,
          note: 'a settlement out to a named person',
        }),
      );
    }
  }
  return out;
}

/** A correction in the middle: the figure after «لا» is the one the book must hold. */
function correctionCases(dialect: ReferenceDialect): ReferenceReading[] {
  const thing = THINGS[dialect][0]!;
  const verb = SPEND_VERB[dialect][0];
  return [
    build(dialect, `${verb} 500 لا 600 ${thing.word}`, {
      kind: 'EXPENSE',
      amount: '600',
      category: thing.category,
      note: 'the figure after «لا» replaces the one before it',
    }),
    build(dialect, `${verb} ${thing.word} 1200 مش 1000`, {
      kind: 'EXPENSE',
      amount: '1200',
      category: thing.category,
      note: 'the corrected figure comes first here',
    }),
    build(dialect, `بعت بضاعة 5000 لا 4500`, {
      kind: 'INCOME',
      amount: '4500',
      note: 'a corrected sale',
    }),
  ];
}

/** A recogniser that dropped or garbled a word: what survives must still be read. */
function noisyCases(dialect: ReferenceDialect): ReferenceReading[] {
  const thing = THINGS[dialect][0]!;
  const verb = SPEND_VERB[dialect][0];
  return [
    build(dialect, `${verb} 500 ${thing.word.slice(0, 2)}يم`, {
      kind: 'EXPENSE',
      amount: '500',
      note: 'the last letter of the thing is garbled',
    }),
    build(dialect, `${verb} ${thing.word}`, {
      kind: 'EXPENSE',
      amount: null,
      category: thing.category,
      note: 'the figure never arrived, so the screen must ask for the figure',
    }),
    build(dialect, `بعت ${thing.word}`, {
      kind: 'INCOME',
      amount: null,
      note: 'a sale with no figure: the screen must ask for the figure',
    }),
  ];
}

/** Sentences that fit two readings. The honest answer is a question, not a pick. */
function twoWayCases(dialect: ReferenceDialect): ReferenceReading[] {
  const name = NAMES[dialect][0]!;
  return [
    build(dialect, `${name} 5000`, {
      kind: null,
      amount: '5000',
      party: name,
      ask: true,
      note: 'a name and a figure with no verb: which way did the money go?',
    }),
    build(dialect, `أديت ل${name} 3000`, {
      kind: null,
      amount: '3000',
      party: name,
      ask: true,
      note: 'a hand-over to a name is a loan to a customer or a payment to a supplier',
    }),
    build(dialect, `أخدت من ${name} 1500`, {
      kind: null,
      amount: '1500',
      party: name,
      ask: true,
      note: 'he paid me, or I borrowed from him',
    }),
    build(dialect, `حساب ${name}`, {
      kind: null,
      party: name,
      ask: true,
      note: 'an account with nothing said about it',
    }),
  ];
}

export const VOICE_REFERENCE_CORPUS: readonly ReferenceReading[] = DIALECTS.flatMap((dialect) => [
  ...expenseCases(dialect),
  ...expenseWithPeriodCases(dialect),
  ...incomeCases(dialect),
  ...owedToMerchantCases(dialect),
  ...merchantOwesCases(dialect),
  ...paymentReceivedCases(dialect),
  ...paymentPaidOutCases(dialect),
  ...correctionCases(dialect),
  ...noisyCases(dialect),
  ...twoWayCases(dialect),
]);
