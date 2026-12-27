/**
 * A harder corpus for the entry parser: the same three dialects, with the things a phone actually does.
 *
 * voiceCorpus.ts is the first stick, and the parser already scores 100% on it, which means it stopped measuring. This
 * one adds what that corpus does not say: figures spoken as words, Arabic-Indic digits, grouped digits, names behind
 * several markers, colloquial category words, a correction in the middle of the sentence, a recogniser that drops or
 * garbles a word, and sentences that genuinely fit two entries and must be left open rather than guessed.
 *
 * Each case names its family, so a failure can be reported as "numbers" or "party" instead of one flat percentage.
 */

export type ExtendedDialect = 'يمني' | 'مصري' | 'خليجي';

export type ExtendedFamily =
  'numbers' | 'currency' | 'party' | 'category' | 'correction' | 'mangled' | 'ambiguity';

export interface ExtendedCase {
  readonly text: string;
  readonly dialect: ExtendedDialect;
  readonly family: ExtendedFamily;
  /** The kind a merchant means. null means the sentence must not decide one. */
  readonly kind: 'EXPENSE' | 'INCOME' | 'DEBT' | 'PAYMENT' | null;
  readonly side?: 'RECEIVABLE' | 'PAYABLE';
  readonly amount?: string;
  readonly currency?: string;
  readonly party?: string;
  /** True when the right behaviour is to ask, not to pick. */
  readonly mustNotDecide?: boolean;
  /**
   * True when the sentence names the kind but not the figure: the screen must ask for the amount and record nothing.
   * An amount-less row in a ledger is worse than a question, so the figure must stay absent here.
   */
  readonly mustAskAmount?: boolean;
}

/** The figure as a merchant says it, and the figure the book must hold. */
const NUMBER_FORMS: readonly { readonly said: string; readonly amount: string }[] = [
  { said: '500', amount: '500' },
  { said: '1,500', amount: '1500' },
  { said: '٥٠٠', amount: '500' },
  { said: 'ألفين', amount: '2000' },
  { said: 'ثلاث آلاف', amount: '3000' },
  { said: 'خمس مية', amount: '500' },
  { said: 'ألف وخمسمية', amount: '1500' },
];

/** A colloquial word for what the money went on, per dialect. */
const CATEGORY_WORDS: Readonly<Record<ExtendedDialect, readonly string[]>> = {
  يمني: ['بنزين', 'مقاضي', 'إيجار', 'كهرباء', 'قهوة'],
  مصري: ['بنزين', 'سوق', 'إيجار', 'كهربا', 'قهوة'],
  خليجي: ['بنزين', 'بضاعة', 'إيجار', 'كهرباء', 'غداء'],
};

/** The verb each dialect uses for money going out. */
const SPEND_VERB: Readonly<Record<ExtendedDialect, string>> = {
  يمني: 'صرفت',
  مصري: 'صرفت',
  خليجي: 'دفعت',
};

function numberCases(): ExtendedCase[] {
  const out: ExtendedCase[] = [];
  for (const dialect of ['يمني', 'مصري', 'خليجي'] as const) {
    for (const form of NUMBER_FORMS) {
      out.push({
        text: `${SPEND_VERB[dialect]} ${form.said} بنزين`,
        dialect,
        family: 'numbers',
        kind: 'EXPENSE',
        amount: form.amount,
      });
    }
  }
  return out;
}

function categoryCases(): ExtendedCase[] {
  const out: ExtendedCase[] = [];
  for (const dialect of ['يمني', 'مصري', 'خليجي'] as const) {
    for (const word of CATEGORY_WORDS[dialect]) {
      out.push({
        text: `${SPEND_VERB[dialect]} 700 ${word}`,
        dialect,
        family: 'category',
        kind: 'EXPENSE',
        amount: '700',
      });
    }
  }
  return out;
}

function currencyCases(): ExtendedCase[] {
  const out: ExtendedCase[] = [];
  const said: readonly { readonly text: string; readonly currency: string }[] = [
    { text: 'ريال يمني', currency: 'YER' },
    { text: 'ريال سعودي', currency: 'SAR' },
    { text: 'دولار', currency: 'USD' },
  ];
  for (const dialect of ['يمني', 'مصري', 'خليجي'] as const) {
    for (const form of said) {
      out.push({
        text: `${SPEND_VERB[dialect]} 1200 ${form.text} بضاعة`,
        dialect,
        family: 'currency',
        kind: 'EXPENSE',
        amount: '1200',
        currency: form.currency,
      });
    }
  }
  return out;
}

const PARTY_CASES: readonly ExtendedCase[] = [
  {
    text: 'أديت للعميل سالم 5000 ريال يمني',
    dialect: 'يمني',
    family: 'ambiguity',
    kind: null,
    mustNotDecide: true,
  },
  {
    text: 'على حساب أبو أحمد 3000',
    dialect: 'يمني',
    family: 'party',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '3000',
    party: 'أبو أحمد',
  },
  {
    text: 'دين على سالم 2500 ريال',
    dialect: 'يمني',
    family: 'party',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '2500',
    currency: 'YER',
    party: 'سالم',
  },
  {
    text: 'دفع لي سالم 2000 ريال',
    dialect: 'يمني',
    family: 'party',
    kind: 'PAYMENT',
    side: 'RECEIVABLE',
    amount: '2000',
    currency: 'YER',
    party: 'سالم',
  },
  // «أخدت من أحمد 1500» is genuinely two things: he paid me, or I borrowed from him. The honest ground truth is to ask,
  // so this case moved to the ambiguity family rather than teaching the parser a guess.
  { text: 'أخدت من أحمد 1500', dialect: 'مصري', family: 'ambiguity', kind: null, mustNotDecide: true },
  {
    text: 'على حساب محمود 4000 جنيه',
    dialect: 'مصري',
    family: 'party',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '4000',
    party: 'محمود',
  },
  { text: 'أديت لمحمد 800 ريال', dialect: 'خليجي', family: 'ambiguity', kind: null, mustNotDecide: true },
  {
    text: 'دفع لي خالد 3000 ريال سعودي',
    dialect: 'خليجي',
    family: 'party',
    kind: 'PAYMENT',
    side: 'RECEIVABLE',
    amount: '3000',
    currency: 'SAR',
    party: 'خالد',
  },
];

const CORRECTION_CASES: readonly ExtendedCase[] = [
  {
    text: 'صرفت 500 لا 600 بنزين',
    dialect: 'يمني',
    family: 'correction',
    kind: 'EXPENSE',
    amount: '600',
  },
  {
    text: 'دفعت 2000 قصدي 2500 إيجار',
    dialect: 'مصري',
    family: 'correction',
    kind: 'EXPENSE',
    amount: '2500',
  },
  {
    text: 'شريت بضاعة بـ 3000 لا 3500',
    dialect: 'خليجي',
    family: 'correction',
    kind: 'EXPENSE',
    amount: '3500',
  },
];

const MANGLED_CASES: readonly ExtendedCase[] = [
  // The recogniser dropped the figure: the kind is still clear, and the amount must not be invented.
  { text: 'صرفت بنزين', dialect: 'يمني', family: 'mangled', kind: 'EXPENSE', mustAskAmount: true },
  { text: 'دفعت إيجار', dialect: 'مصري', family: 'mangled', kind: 'EXPENSE', mustAskAmount: true },
  // The recogniser garbled one word: the figure and the kind survive.
  { text: 'صرفت 500 بنزيم', dialect: 'يمني', family: 'mangled', kind: 'EXPENSE', amount: '500' },
  { text: 'دفعت 1200 كهربا', dialect: 'مصري', family: 'mangled', kind: 'EXPENSE', amount: '1200' },
  // Two figures, no kind word at all: the parser may read an amount but must not decide where the money went.
  { text: 'خمسمية وألفين', dialect: 'يمني', family: 'mangled', kind: null, mustNotDecide: true },
];

/**
 * The direction pairs, added with the party fix. A payment put on the wrong side changes a merchant's balance, so each
 * fix ships with the mirror phrasing that must land on the other side. If one of these breaks, the bug was flipped
 * rather than closed.
 */
const DIRECTION_CASES: readonly ExtendedCase[] = [
  // The mirror: the same named person handing money to the merchant is a payment received, never a debt.
  {
    text: 'سالم أدى لي 5000',
    dialect: 'خليجي',
    family: 'party',
    kind: 'PAYMENT',
    side: 'RECEIVABLE',
    amount: '5000',
    party: 'سالم',
  },
  // And the opposite side of the same person: money out to settle what he owed.
  {
    text: 'سددت لسالم 5000',
    dialect: 'مصري',
    family: 'party',
    kind: 'PAYMENT',
    side: 'PAYABLE',
    amount: '5000',
    party: 'سالم',
  },
  // «على حساب سالم» puts the figure on Salem's account; «على حسابي» puts it on the merchant's own.
  {
    text: 'على حساب سالم 5000',
    dialect: 'يمني',
    family: 'party',
    kind: 'DEBT',
    side: 'RECEIVABLE',
    amount: '5000',
    party: 'سالم',
  },
  {
    text: 'على حسابي 5000',
    dialect: 'مصري',
    family: 'party',
    kind: 'DEBT',
    side: 'PAYABLE',
    amount: '5000',
  },
  // «أديت لسالم 5000» is left open on purpose: the sentence does not say whether the named person is a customer holding
  // the merchant's money or a supplier being paid, and that difference is the balance. When the person is known the party
  // ledger answers it (inspectPartyLedgerContext); when not, the sheet asks. Recorded here as an ask, not a guess.
  { text: 'أديت لسالم 5000 ريال', dialect: 'يمني', family: 'ambiguity', kind: null, mustNotDecide: true },

  // A spend verb aimed at a person is still money out, not a debt owed to the merchant.
  {
    text: 'دفعت لمحمد 800 ريال',
    dialect: 'خليجي',
    family: 'party',
    kind: 'EXPENSE',
    amount: '800',
    party: 'محمد',
  },
  // «أديت له» names no one, so it must stay undecided: the pair for «أديت لسالم».
  { text: 'أديت له 5000 ريال يمني', dialect: 'يمني', family: 'ambiguity', kind: null, mustNotDecide: true },
];

const AMBIGUITY_CASES: readonly ExtendedCase[] = [
  { text: '500 ريال', dialect: 'يمني', family: 'ambiguity', kind: null, mustNotDecide: true },
  { text: 'سالم 5000', dialect: 'يمني', family: 'ambiguity', kind: null, mustNotDecide: true },
  { text: 'دفعة 2000', dialect: 'مصري', family: 'ambiguity', kind: null, mustNotDecide: true },
  { text: 'ألفين ريال يمني', dialect: 'يمني', family: 'ambiguity', kind: null, mustNotDecide: true },
  { text: 'حساب سالم', dialect: 'خليجي', family: 'ambiguity', kind: null, mustNotDecide: true },
];

export const VOICE_CORPUS_EXTENDED: readonly ExtendedCase[] = [
  ...DIRECTION_CASES,
  ...numberCases(),
  ...categoryCases(),
  ...currencyCases(),
  ...PARTY_CASES,
  ...CORRECTION_CASES,
  ...MANGLED_CASES,
  ...AMBIGUITY_CASES,
];

/** A sentence that becomes more than one entry, with the figures the batch must hold. */
export interface ExtendedBatchCase {
  readonly text: string;
  readonly dialect: ExtendedDialect;
  readonly amounts: readonly string[];
}

export const VOICE_BATCH_EXTENDED: readonly ExtendedBatchCase[] = [
  {
    text: 'صرفت 2000 بنزين و3000 غداء و1500 قهوة',
    dialect: 'يمني',
    amounts: ['2000', '3000', '1500'],
  },
  { text: 'دفعت 500 بنزين و700 قهوة', dialect: 'خليجي', amounts: ['500', '700'] },
  {
    text: 'صرفت 1000 سوق و2000 إيجار و500 كهربا',
    dialect: 'مصري',
    amounts: ['1000', '2000', '500'],
  },
  { text: 'صرفت 3000 مقاضي و1200 بنزين', dialect: 'يمني', amounts: ['3000', '1200'] },
  { text: 'شريت بضاعة 4000 ودفعت إيجار 900', dialect: 'خليجي', amounts: ['4000', '900'] },
];
