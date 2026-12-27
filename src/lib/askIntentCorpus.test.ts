/**
 * What the app does with Hameed's own labelled questions, measured rather than described.
 *
 * Every sentence goes through the same call the ask screen makes, against a small synthetic book that holds one
 * customer and a few rows. Each sentence lands in exactly one bucket, and the buckets are the point:
 *
 *  - answered: the engine read the label's intent, so the figure it prints is the one he asked for.
 *  - wrong intent: the engine answered something else. This is the dangerous bucket, because the answer is a real
 *    figure from the book to a question he did not ask.
 *  - refused, named: the app said plainly what it cannot answer and named what he can ask instead.
 *  - refused, generic: the app said it did not understand. Honest, and the weakest kind of refusal.
 *  - no intent yet: the label has no engine intent at all and the app refused. Correct today, and the backlog.
 *
 * The test prints one line per label and one line per sentence in the wrong-intent and refusal buckets, so a fix can be
 * checked against the exact sentence it was meant to move.
 */
import { describe, expect, it } from 'vitest';
import { askLocally, matchAskQuery, type AskCashRow, type AskData } from './ask';
import {
  ACCEPTED_ENGINE_INTENTS,
  LABELLED_ASK,
  LABELLED_ASK_PARTIES,
  type LabelledAskIntent,
} from './askIntentCorpus';
import { LABELLED_ASK_YEMENI } from './askIntentCorpusYemeni';
import { minor } from '../domain/money';

type Bucket = 'answered' | 'wrong-intent' | 'refused-named' | 'refused-generic';

interface Row {
  readonly text: string;
  readonly label: LabelledAskIntent;
  readonly engine: string | null;
  readonly bucket: Bucket;
}

const TODAY = '2026-12-27';

function parties(): AskData['parties'] {
  return LABELLED_ASK_PARTIES.map((name, index) => ({
    id: 'p' + String(index),
    name,
    phone: null,
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 1,
  }));
}

function row(overrides: Partial<AskCashRow>): AskCashRow {
  return {
    kind: overrides.kind ?? 'EXPENSE',
    category: overrides.category ?? 'بضاعة',
    currency: overrides.currency ?? 'YER',
    amountMinor: overrides.amountMinor ?? minor(10_000),
    dateIso: overrides.dateIso ?? TODAY,
    note: overrides.note ?? null,
    party: overrides.party ?? null,
    cancelled: overrides.cancelled ?? false,
  };
}

const DATA: AskData = {
  today: TODAY,
  cashRows: [
    row({ amountMinor: minor(50_000) }),
    row({ kind: 'INCOME', category: 'مبيعات', amountMinor: minor(90_000) }),
  ],
  entries: [],
  parties: parties(),
  displayCurrency: 'YER',
  creditLimits: [
    { partyName: 'أحمد', currency: 'YER', limitMinor: minor(500_000), usedMinor: minor(400_000) },
    { partyName: 'سعود', currency: 'YER', limitMinor: minor(200_000), usedMinor: minor(250_000) },
  ],
  closing: {
    dateIso: '2026-12-26',
    currency: 'YER',
    expectedMinor: minor(500_000),
    countedMinor: minor(480_000),
    differenceMinor: minor(-20_000),
    revision: 1,
  },
  budget: {
    name: 'ميزانية ديسمبر',
    currency: 'YER',
    periodLabel: 'من 2026-12-01 إلى 2026-12-31',
    periodEndIso: '2026-12-31',
    availableTodayMinor: minor(10_000),
    ended: false,
    plannedMinor: minor(200_000),
    spentMinor: minor(150_000),
    remainingMinor: minor(50_000),
    percent: 75,
    status: 'ok',
    lines: [
      {
        category: 'الأكل',
        budgetedMinor: minor(80_000),
        spentMinor: minor(60_000),
        remainingMinor: minor(20_000),
        percent: 75,
        overLimit: false,
      },
      {
        category: 'المواصلات',
        budgetedMinor: minor(40_000),
        spentMinor: minor(10_000),
        remainingMinor: minor(30_000),
        percent: 25,
        overLimit: false,
      },
      {
        category: 'الفواتير',
        budgetedMinor: minor(80_000),
        spentMinor: minor(80_000),
        remainingMinor: minor(0),
        percent: 100,
        overLimit: false,
      },
    ],
  },
  openDebts: [
    {
      partyName: 'أحمد',
      side: 'RECEIVABLE',
      currency: 'YER',
      remainingMinor: minor(120_000),
      entryDate: '2026-10-01',
      dueDate: '2026-10-20',
    },
    {
      partyName: 'محمد',
      side: 'RECEIVABLE',
      currency: 'YER',
      remainingMinor: minor(80_000),
      entryDate: '2026-12-10',
      dueDate: '2026-12-20',
    },
  ],
};

/** The wording the app uses when it simply does not understand: the weakest refusal, counted apart. */
const GENERIC = askLocally('قققققققق', DATA).headline;

function measure(corpus: readonly { text: string; intent: LabelledAskIntent }[]): readonly Row[] {
  return corpus.map((sentence) => {
    const answer = askLocally(sentence.text, DATA);
    const query = matchAskQuery(sentence.text, DATA.parties, []);
    const engine = query === null ? null : query.intent;
    const accepted = ACCEPTED_ENGINE_INTENTS[sentence.intent];

    if (answer.kind === 'unknown') {
      const named = answer.headline !== GENERIC;
      return {
        text: sentence.text,
        label: sentence.intent,
        engine,
        bucket: named ? 'refused-named' : 'refused-generic',
      };
    }
    const ok = engine !== null && accepted.some((intent) => intent === engine);
    return {
      text: sentence.text,
      label: sentence.intent,
      engine,
      bucket: ok ? 'answered' : 'wrong-intent',
    };
  });
}

/** Both sets are scored every run: a gain on one must not hide a regression on the other. */
const CORPORA: readonly { name: string; rows: readonly { text: string; intent: LabelledAskIntent }[] }[] = [
  { name: 'FIRST', rows: LABELLED_ASK },
  { name: 'YEMENI', rows: LABELLED_ASK_YEMENI },
];

describe("Hameed's labelled questions", () => {
  it('scores both sets, and prints the tables', () => {
    const totals: string[] = [];
    for (const corpus of CORPORA) {
      const rows = measure(corpus.rows);
      const labels = [...new Set(rows.map((row) => row.label))];
      const count = (mine: readonly Row[], bucket: Bucket): number =>
        mine.filter((row) => row.bucket === bucket).length;

      for (const label of labels) {
        const mine = rows.filter((row) => row.label === label);
        console.log(
          corpus.name +
            ' INTENT ' +
            label +
            ' total=' +
            String(mine.length) +
            ' answered=' +
            String(count(mine, 'answered')) +
            ' wrong=' +
            String(count(mine, 'wrong-intent')) +
            ' refused-named=' +
            String(count(mine, 'refused-named')) +
            ' refused-generic=' +
            String(count(mine, 'refused-generic')),
        );
      }

      for (const row of rows.filter((item) => item.bucket === 'wrong-intent')) {
        console.log(corpus.name + ' WRONG [' + row.label + ' -> ' + String(row.engine) + '] ' + row.text);
      }
      for (const row of rows.filter((item) => item.bucket === 'refused-generic')) {
        console.log(corpus.name + ' GENERIC [' + row.label + '] ' + row.text);
      }
      for (const row of rows.filter((item) => item.bucket === 'refused-named')) {
        console.log(corpus.name + ' NAMED [' + row.label + '] ' + row.text);
      }

      totals.push(
        corpus.name +
          ' TOTAL ' +
          String(rows.length) +
          ' answered=' +
          String(count(rows, 'answered')) +
          ' wrong=' +
          String(count(rows, 'wrong-intent')) +
          ' refused-named=' +
          String(count(rows, 'refused-named')) +
          ' refused-generic=' +
          String(count(rows, 'refused-generic')),
      );
      expect(rows.length).toBe(corpus.rows.length);
    }
    for (const line of totals) console.log(line);
  });
});
