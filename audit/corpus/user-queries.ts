/**
 * His own query corpus, run line for line. 154 sentences he wrote, each labelled with the intent it must produce.
 *
 * Kept separate from the movements corpus, and not edited: the file audit/corpus/user-queries.json is byte-identical to
 * the one he sent. Where a label looks wrong to me, the note goes in the report, never in the line.
 *
 * Run with: npx tsx audit/corpus/user-queries.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import {
  askLocally,
  gatedIntent,
  matchAskQuery,
  type AskCashRow,
  type AskData,
  type AskPeriod,
} from '../../src/lib/ask';
import { minor } from '../../src/domain/money';

interface UserLine {
  readonly text: string;
  readonly intent: string;
}

const LINES: readonly UserLine[] = JSON.parse(readFileSync('audit/corpus/user-queries.json', 'utf8'));

/** Which engine intent answers each of his ten labels. More than one is accepted where his label allows it. */
const ACCEPTED: Record<string, readonly string[]> = {
  GET_CASHBOX_BALANCE: ['CASHBOX'],
  // What he spent in a period is the period summary too: «كم صرفت هذا الشهر» is answered by the spending total, not
  // by the wider summary, and both readings answer the question he asked.
  GET_PERIOD_SUMMARY: ['PERIOD_SUMMARY', 'NET', 'MONTH_SPENT'],
  GET_TOP_EXPENSES: ['TOP_CATEGORY'],
  COMPARE_PREVIOUS_PERIOD: ['COMPARE'],
  // His 56-line set labels «سعيد له كم وعليه كم» as both sides, so a both-sides answer is accepted for a customer
  // balance too: «عبدالله له كم وعليه كم» in this set is the same shape, and his newer label is the one that stands.
  GET_CUSTOMER_BALANCE: ['PARTY_BALANCE', 'PARTY_BOTH'],
  GET_OVERDUE_DEBTS: ['DEBTS_OVERDUE'],
  GET_DEBTS_AGING: ['DEBTS_AGING'],
  GET_BUDGET_STATUS: ['BUDGET_STATUS'],
  GET_LAST_TRANSACTIONS: ['LAST_MOVEMENT'],
  GET_CLOSURE_DIFF: ['CLOSURE_DIFF'],
};

const TODAY = '2026-12-27';

function askData(): AskData {
  const parties = [
    {
      id: 'p0',
      name: 'أحمد علي',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'p1',
      name: 'سالم',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'p2',
      name: 'أبو بكر',
      phone: null,
      isCustomer: false,
      isSupplier: true,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'x0',
      name: 'محمد',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'x1',
      name: 'علي',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'x2',
      name: 'خالد',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'x3',
      name: 'فهد',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'x4',
      name: 'سعيد',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'x5',
      name: 'حسن',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'x6',
      name: 'عمر',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'x7',
      name: 'أبو صالح',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'x8',
      name: 'يوسف',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'x9',
      name: 'ناصر',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'x10',
      name: 'قاسم',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
    {
      id: 'x11',
      name: 'عبدالله',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
  ];
  const cash = (over: Partial<AskCashRow>): AskCashRow => ({
    kind: over.kind ?? 'EXPENSE',
    category: over.category ?? 'بضاعة ومخزون',
    currency: over.currency ?? 'YER',
    amountMinor: over.amountMinor ?? minor(30_000),
    dateIso: over.dateIso ?? TODAY,
    note: null,
    party: over.party ?? null,
    cancelled: false,
  });
  return {
    today: TODAY,
    cashRows: [
      cash({ kind: 'INCOME', category: 'مبيعات', amountMinor: minor(150_000) }),
      cash({ amountMinor: minor(30_000) }),
      cash({ kind: 'EXPENSE', category: 'مواصلات', amountMinor: minor(20_000), dateIso: '2026-12-20' }),
      cash({ kind: 'INCOME', category: 'غير مصنّف من الديون', amountMinor: minor(50_000), party: 'سالم' }),
    ],
    entries: [
      {
        id: 'e1',
        reference: 'D-000001',
        type: 'DEBT',
        partyId: 'p0',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(1_500_000),
        entryDate: '2026-11-01',
        dueDate: '2026-12-01',
        description: null,
        createdAt: 1,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
      {
        id: 'e2',
        reference: 'P-000002',
        type: 'PAYMENT',
        partyId: 'p0',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(300_000),
        entryDate: '2026-12-10',
        dueDate: null,
        description: null,
        createdAt: 2,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
      {
        id: 'e3',
        reference: 'D-000003',
        type: 'DEBT',
        partyId: 'p2',
        side: 'PAYABLE',
        currency: 'YER',
        amountMinor: minor(500_000),
        entryDate: '2026-11-20',
        dueDate: '2026-12-20',
        description: null,
        createdAt: 3,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
    ].concat(
      {
        id: 'xe0',
        reference: 'D-000100',
        type: 'DEBT',
        partyId: 'x0',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(100000),
        entryDate: '2026-11-15',
        dueDate: null,
        description: null,
        createdAt: 10 + 0,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
      {
        id: 'xe1',
        reference: 'D-000101',
        type: 'DEBT',
        partyId: 'x1',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(110000),
        entryDate: '2026-11-15',
        dueDate: null,
        description: null,
        createdAt: 10 + 1,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
      {
        id: 'xe2',
        reference: 'D-000102',
        type: 'DEBT',
        partyId: 'x2',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(120000),
        entryDate: '2026-11-15',
        dueDate: null,
        description: null,
        createdAt: 10 + 2,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
      {
        id: 'xe3',
        reference: 'D-000103',
        type: 'DEBT',
        partyId: 'x3',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(130000),
        entryDate: '2026-11-15',
        dueDate: null,
        description: null,
        createdAt: 10 + 3,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
      {
        id: 'xe4',
        reference: 'D-000104',
        type: 'DEBT',
        partyId: 'x4',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(140000),
        entryDate: '2026-11-15',
        dueDate: null,
        description: null,
        createdAt: 10 + 4,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
      {
        id: 'xe5',
        reference: 'D-000105',
        type: 'DEBT',
        partyId: 'x5',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(150000),
        entryDate: '2026-11-15',
        dueDate: null,
        description: null,
        createdAt: 10 + 5,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
      {
        id: 'xe6',
        reference: 'D-000106',
        type: 'DEBT',
        partyId: 'x6',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(160000),
        entryDate: '2026-11-15',
        dueDate: null,
        description: null,
        createdAt: 10 + 6,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
      {
        id: 'xe7',
        reference: 'D-000107',
        type: 'DEBT',
        partyId: 'x7',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(170000),
        entryDate: '2026-11-15',
        dueDate: null,
        description: null,
        createdAt: 10 + 7,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
      {
        id: 'xe8',
        reference: 'D-000108',
        type: 'DEBT',
        partyId: 'x8',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(180000),
        entryDate: '2026-11-15',
        dueDate: null,
        description: null,
        createdAt: 10 + 8,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
      {
        id: 'xe9',
        reference: 'D-000109',
        type: 'DEBT',
        partyId: 'x9',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(190000),
        entryDate: '2026-11-15',
        dueDate: null,
        description: null,
        createdAt: 10 + 9,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
      {
        id: 'xe10',
        reference: 'D-000110',
        type: 'DEBT',
        partyId: 'x10',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(200000),
        entryDate: '2026-11-15',
        dueDate: null,
        description: null,
        createdAt: 10 + 10,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
      {
        id: 'xe11',
        reference: 'D-000111',
        type: 'DEBT',
        partyId: 'x11',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: minor(210000),
        entryDate: '2026-11-15',
        dueDate: null,
        description: null,
        createdAt: 10 + 11,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
    ) as unknown as AskData['entries'],
    parties,
    displayCurrency: 'YER',
    openDebts: [
      {
        partyName: 'أحمد علي',
        side: 'RECEIVABLE',
        currency: 'YER',
        remainingMinor: minor(1_200_000),
        entryDate: '2026-11-01',
        dueDate: '2026-12-01',
      },
      {
        partyName: 'أبو بكر',
        side: 'PAYABLE',
        currency: 'YER',
        remainingMinor: minor(500_000),
        entryDate: '2026-11-20',
        dueDate: '2026-12-20',
      },
    ],
    budget: {
      name: 'ميزانية الشهر',
      currency: 'YER',
      periodLabel: 'ديسمبر 2026',
      periodStartIso: '2026-12-01',
      plannedMinor: minor(100_000),
      spentMinor: minor(50_000),
      remainingMinor: minor(50_000),
      percent: 50,
      status: 'ok',
      periodEndIso: '2026-12-31',
      availableTodayMinor: minor(50_000 / 4),
      ended: false,
      lines: [
        {
          category: 'بضاعة ومخزون',
          budgetedMinor: minor(60_000),
          spentMinor: minor(30_000),
          remainingMinor: minor(30_000),
          percent: 50,
          overLimit: false,
        },
        {
          category: 'مواصلات',
          budgetedMinor: minor(40_000),
          spentMinor: minor(20_000),
          remainingMinor: minor(20_000),
          percent: 50,
          overLimit: false,
        },
      ],
    },
    closing: {
      dateIso: '2026-12-26',
      currency: 'YER',
      expectedMinor: minor(170_000),
      countedMinor: minor(165_000),
      differenceMinor: minor(-5_000),
      revision: 1,
    },
  };
}

const CATEGORIES = ['بضاعة ومخزون', 'مبيعات', 'مواصلات', 'إيجار ومرافق', 'غير مصنّف من الديون'];

type Bucket = 'correct' | 'asked' | 'wrong';

interface Row {
  readonly text: string;
  readonly want: string;
  readonly engine: string | null;
  readonly direction: string | null;
  readonly answerKind: string;
  readonly headline: string;
  readonly period: string;
  readonly understoodAs: string | null;
  readonly bucket: Bucket;
  /** The span the sentence asks for, and the span the answer says it covers. Both null when neither names one. */
  readonly spanAsked: AskPeriod | null;
  readonly spanAnswered: AskPeriod | null;
  /**
   * What the span check made of the two: they agree, the answer named another day and said the asked one has no closing,
   * or they disagree. Carried so the counts and the verdict cannot drift apart.
   */
  readonly spanVerdict: 'agree' | 'named-other-day' | 'mismatch' | 'unchecked';
  /** True when dropping one word of the sentence changes the intent: the match leans on that single cue. */
  readonly fragileCue: string | null;
}

const data = askData();

/**
 * The span the sentence asks for, read here rather than by the app.
 *
 * The set has always judged the intent and never the span, which is how two of his sentences («كم قد صرفنا خلال الأسبوع
 * هذا» and «كم دخلنا فلوس من الصباح») sat here marked correct while the answer named the month. A right reading with the
 * wrong span is a wrong figure, so the span in the answer is compared with the span in the sentence.
 *
 * The sentence's span is read by this table and not by the app's own reader on purpose: asking the app what the sentence
 * asks would let the same miss count as correct on both sides. This is his vocabulary written down a second time, so the
 * two readings can disagree.
 */
const ASKED_SPANS: readonly (readonly [string, AskPeriod])[] = [
  ['الشهر الماضي', 'LAST_MONTH'],
  // «بالشهر الماضي» carries the preposition on the noun, which is how the comparison sentences say it.
  ['بالشهر الماضي', 'LAST_MONTH'],
  ['بالشهر هذا', 'THIS_MONTH'],
  ['بالاسبوع هذا', 'THIS_WEEK'],
  ['بالاسبوع الماضي', 'LAST_WEEK'],
  ['الشهر اللي فات', 'LAST_MONTH'],
  ['الشهر السابق', 'LAST_MONTH'],
  ['اخر اسبوع', 'LAST_WEEK'],
  ['اخر 7 ايام', 'LAST_WEEK'],
  ['هذه السنه', 'THIS_YEAR'],
  ['هذا العام', 'THIS_YEAR'],
  ['هذا الاسبوع', 'THIS_WEEK'],
  ['الاسبوع هذا', 'THIS_WEEK'],
  ['الاسبوع ده', 'THIS_WEEK'],
  ['الاسبوع الحالي', 'THIS_WEEK'],
  ['هذا الشهر', 'THIS_MONTH'],
  ['الشهر هذا', 'THIS_MONTH'],
  ['الشهر الحالي', 'THIS_MONTH'],
  ['هالشهر', 'THIS_MONTH'],
  ['الشهر ده', 'THIS_MONTH'],
  ['النهارده', 'TODAY'],
  ['اليوم', 'TODAY'],
  ['من الصباح', 'TODAY'],
  ['الصباح', 'TODAY'],
  ['امبارح', 'YESTERDAY'],
  ['امس', 'YESTERDAY'],
];

/** His sentence with the marks that vary between his spellings taken out, so «الأسبوع» and «الاسبوع» read the same. */
function flat(text: string): string {
  return (
    text
      .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
      .replace(/[أإآٱ]/g, 'ا')
      .replace(/ى/g, 'ي')
      // Punctuation and quotes become spaces: «هذا الشهر:» must read as «هذا الشهر», or the span is there and unseen.
      .replace(/[^\p{L}\p{N}\s]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

/** Whether the phrase appears as whole words: «تقفيلة اليومية» is the daily closing, not a question about today. */
function saysWords(flatText: string, phrase: string): boolean {
  const words = flatText.split(' ');
  const target = flat(phrase).split(' ');
  for (let start = 0; start + target.length <= words.length; start += 1) {
    if (target.every((word, offset) => words[start + offset] === word)) return true;
  }
  return false;
}

function spanAskedIn(text: string): AskPeriod | null {
  // «اصرف في اليوم» is a rate, not a span: the budget question asks about the budget's month, and reading the rate as
  // today made a right answer look like a wrong span.
  // Arabic letters are not word characters to a regex \b, so the rate phrases are cut on spaces instead.
  const flatText = flat(text).replace(/(?:^|\s)في (?:اليوم|الشهر|الاسبوع)(?=\s|$)/g, ' ');
  for (const [phrase, span] of ASKED_SPANS) {
    if (saysWords(flatText, phrase)) return span;
  }
  return null;
}

/**
 * The span an answer says it covers, read from the span line the answer itself prints.
 */
const SPAN_LABELS: readonly (readonly [string, AskPeriod])[] = [
  ['الشهر الماضي', 'LAST_MONTH'],
  ['آخر 7 أيام', 'LAST_WEEK'],
  ['هذا الأسبوع', 'THIS_WEEK'],
  ['هذا الشهر', 'THIS_MONTH'],
  ['هذه السنة', 'THIS_YEAR'],
  ['اليوم', 'TODAY'],
  ['أمس', 'YESTERDAY'],
];

function spanInAnswer(period: string): AskPeriod | null {
  // «حتى اليوم» dates the reading, it does not name a span of the figure.
  if (period.startsWith('حتى اليوم')) return null;
  for (const [prefix, span] of SPAN_LABELS) {
    if (period.startsWith(prefix)) return span;
  }
  return null;
}

function judge(text: string, want: string): Row {
  const matched = matchAskQuery(text, data.parties, CATEGORIES);
  const answer = askLocally(text, data);
  // The app answers through the classifier gate when the rule engine has no reading, so the harness judges the intent
  // that actually answered — otherwise a sentence the app now answers correctly is scored as wrong.
  const engine = matched === null ? gatedIntent(text) : matched.intent;
  const direction =
    matched !== null && 'direction' in matched
      ? String((matched as { direction?: string }).direction ?? '')
      : null;
  const accepted = ACCEPTED[want] ?? [];
  const spanAsked = spanAskedIn(text);
  // An answer that names one span is answering about that span. One that names two is comparing them, which is a
  // different question and is left to its own label.
  // The span the answer names is read from its span line, not its headline: «حتى اليوم» on a debts answer is the date it
  // was read, and «= 125 في اليوم» in a budget headline is a rate, neither of them the span of the figure.
  const spanAnswered = spanInAnswer(answer.period ?? '');
  let bucket: Bucket;
  if (answer.kind === 'unknown') bucket = 'asked';
  else if (engine !== null && accepted.includes(engine)) bucket = 'correct';
  else bucket = 'wrong';
  // The intent being right is not enough when the answer names a span of its own: a week question answered with the
  // month's figures is a wrong figure, whatever engine produced it.
  // An answer that says there is no closing for the day asked, and then names the day of the last one, is not answering
  // about the wrong span: it is saying the asked day has none. Any other disagreement is a wrong span.
  const namesAnotherDay =
    /ما في تقفيل (لليوم|لأمس)/.test(answer.headline) &&
    spanAsked !== null &&
    spanAnswered !== null &&
    spanAsked !== spanAnswered;
  // A comparison answers about two spans by design: its single span line is the first of them, not the span of the
  // figure, so it is left to its own label rather than called a disagreement.
  const spanMismatch =
    bucket !== 'asked' &&
    want !== 'COMPARE_PREVIOUS_PERIOD' &&
    spanAsked !== null &&
    spanAnswered !== null &&
    spanAsked !== spanAnswered &&
    !namesAnotherDay;
  // A comparison answers about two spans by design, so its single span line is not the span of its figure.
  const spanVerdict: Row['spanVerdict'] =
    spanAsked === null || spanAnswered === null || want === 'COMPARE_PREVIOUS_PERIOD'
      ? 'unchecked'
      : spanAsked === spanAnswered
        ? 'agree'
        : namesAnotherDay
          ? 'named-other-day'
          : 'mismatch';
  if (spanMismatch) bucket = 'wrong';

  // Which single word, if dropped, changes the intent. A match that survives nothing is a keyword hit, not a reading.
  let fragileCue: string | null = null;
  if (bucket === 'correct') {
    const tokens = text.split(/\s+/).filter((t) => t.length > 0);
    if (tokens.length > 1) {
      for (let index = 0; index < tokens.length; index += 1) {
        const shorter = tokens.filter((_, i) => i !== index).join(' ');
        const again = matchAskQuery(shorter, data.parties, CATEGORIES);
        const shorterAnswer = askLocally(shorter, data);
        if (again === null || again.intent !== engine || shorterAnswer.kind === 'unknown') {
          fragileCue = tokens[index] ?? null;
          break;
        }
      }
    }
  }

  return {
    text,
    want,
    engine,
    direction,
    answerKind: answer.kind,
    headline: answer.headline,
    period: answer.period,
    understoodAs: answer.understoodAs,
    bucket,
    spanAsked,
    spanAnswered,
    spanVerdict,
    fragileCue,
  };
}

/**
 * Lines set aside from the count because his label is looser than the sentence. Empty, and it stays empty by default: the
 * two lines that were parked here («كم صرفت هذا الشهر يا خبير», «كم خرجت زلط هذا الأسبوع») were answering correctly and the
 * scoring was what called them wrong, so the reading is accepted in ACCEPTED instead. A line parked here is a line not
 * being counted, so it is printed as its own count and a test pins the answers it would hide.
 */
const KNOWN_LABEL_DISPUTES: readonly string[] = [];

const rows = LINES.map((line) => judge(line.text, line.intent));

// The comparison lines are refused because this book has no earlier period, which is the correct answer. To prove the
// answering path too, the same sentences run against the same book with last month's rows in it.
const lastMonthData: AskData = (() => {
  const base = askData();
  const previous = base.cashRows.map((row) => ({
    ...row,
    dateIso: '2026-11-15',
    amountMinor: minor(Math.round(row.amountMinor / 2)),
  }));
  return { ...base, cashRows: [...base.cashRows, ...previous] };
})();
const comparisonLines = rows.filter((row) => row.want === 'COMPARE_PREVIOUS_PERIOD');
const comparisonWithHistory = comparisonLines.map((row) => {
  const answer = askLocally(row.text, lastMonthData);
  return { text: row.text, kind: answer.kind, headline: answer.headline };
});
const disputes = rows.filter((row) => row.bucket === 'wrong' && KNOWN_LABEL_DISPUTES.includes(row.text));
const countedWrong = rows.filter((row) => row.bucket === 'wrong' && !KNOWN_LABEL_DISPUTES.includes(row.text));

const byIntent = new Map<string, Row[]>();
for (const row of rows) {
  const list = byIntent.get(row.want) ?? [];
  list.push(row);
  byIntent.set(row.want, list);
}

const counts = (list: readonly Row[]) => ({
  total: list.length,
  correct: list.filter((r) => r.bucket === 'correct').length,
  asked: list.filter((r) => r.bucket === 'asked').length,
  wrong: list.filter((r) => r.bucket === 'wrong').length,
});

console.log('=== HIS LINES ===');
for (const row of rows) {
  console.log(
    row.bucket.toUpperCase().padEnd(6) +
      ' | ' +
      row.want.padEnd(24) +
      ' | engine ' +
      String(row.engine).padEnd(16) +
      ' ' +
      String(row.direction ?? '').padEnd(12) +
      ' | ' +
      row.text +
      (row.fragileCue === null ? '' : ' | leans on «' + row.fragileCue + '»') +
      ' | ' +
      row.headline,
  );
}
console.log('=== BY INTENT ===');
for (const [intent, list] of byIntent) {
  const c = counts(list);
  console.log(intent.padEnd(26) + JSON.stringify(c));
}
console.log('=== TOTAL ===');
console.log(JSON.stringify(counts(rows)));

const md: string[] = [];
md.push('| bucket | his intent | engine intent | sentence | what the app said |');
md.push('| --- | --- | --- | --- | --- |');
for (const row of rows) {
  md.push(
    '| ' +
      row.bucket +
      ' | ' +
      row.want +
      ' | ' +
      String(row.engine) +
      ' | ' +
      row.text +
      ' | ' +
      row.headline +
      (row.period === '' ? '' : ' (' + row.period + ')') +
      ' |',
  );
}
writeFileSync('/tmp/user-queries-rows.md', md.join('\n'));
writeFileSync(
  '/tmp/user-queries-rows.json',
  JSON.stringify(
    { rows, byIntent: Object.fromEntries([...byIntent].map(([k, v]) => [k, counts(v)])) },
    null,
    2,
  ),
);

// The gate. A wrong line is fatal: it prints a real figure to a question he did not ask. A refusal is a coverage
// failure and is counted, never hidden, so the number can be watched falling without buying a pass with a wrong answer.
// The fragility measure, split in two. Removing «الصندوق» from «كم عاد معي زلط في الصندوق» leaves no question at all:
// that word is the subject, and a reader that answered without it would be inventing one. Removing «وريني» leaves the
// question intact, so a line that stops matching there was matched by the phrasing rather than the shape. Only the second
// number says anything about whether the reader survives the next 154 sentences he writes.

/**
 * The words that carry no meaning of their own in his dialect: remove one and the question is still the question. A line
 * that stops matching when one of THESE is removed was matched by the phrasing. Everything else the measure flags is a
 * content word — the subject, the asking word, the verb — and a reader that answered without it would be inventing.
 */
const FILLER_WORDS: ReadonlySet<string> = new Set([
  'يا',
  'خبير',
  'دحين',
  'عاد',
  'عاده',
  'حق',
  'حقي',
  'هذا',
  'هذه',
  'هذي',
  'اللي',
  'يعني',
  'والله',
  'طيب',
  'بس',
  'كذا',
  'هنا',
  'الان',
  'الآن',
  'لي',
  'لنا',
  'عندنا',
  'عندي',
  'معي',
  'بيدي',
]);
const fragile = rows.filter((row) => row.bucket === 'correct' && row.fragileCue !== null);
const isShapeWord = (word: string | null): boolean => !FILLER_WORDS.has((word ?? '').trim());
const fragileSubject = fragile.filter((row) => isShapeWord(row.fragileCue));
const fragileCue = fragile.filter((row) => !isShapeWord(row.fragileCue));
console.log('=== COMPARISONS, AGAINST A BOOK WITH LAST MONTH IN IT ===');
console.log(
  JSON.stringify({
    total: comparisonWithHistory.length,
    answered: comparisonWithHistory.filter((row) => row.kind === 'answer').length,
    sample: comparisonWithHistory.filter((row) => row.kind === 'answer').slice(0, 2),
  }),
);
console.log('=== FRAGILE (a correct line that leans on one word) ===');
console.log(
  JSON.stringify({
    correct: rows.filter((row) => row.bucket === 'correct').length,
    fragile: fragile.length,
    // A subject word carries the question and an asking word is the shape of it; what is left is a cue he happens to use,
    // and only that number says whether the reader is reading the shape rather than memorising his phrasing.
    subject: fragileSubject.length,
    cue: fragileCue.length,
    cueShare:
      Math.round(
        (fragileCue.length / Math.max(1, rows.filter((row) => row.bucket === 'correct').length)) * 100,
      ) + '%',
    cueExamples: fragileCue.slice(0, 5).map((row) => row.fragileCue),
  }),
);
// The synonym swap. The deletion test says a line needs its subject, which is true of every sentence ever written. This
// asks the question that predicts the next 154: does the reader know that «الصندوق» and «الخزنة» are the same thing in
// his mouth? The swaps come from his own corpus — «الزلط», «البيس», «دحين» are words he wrote — not from a dictionary.
const SYNONYM_GROUPS: Readonly<Record<string, readonly string[]>> = {
  // A swap only makes sense inside the intent the word belongs to: «الزلط» is money in a spending question, and swapping
  // it for «الصندوق» there produces «على ايش قد طارت الصندوق», which is not a sentence he would say.
  GET_CASHBOX_BALANCE: [
    'الصندوق',
    'الخزنة',
    'الخزنه',
    'الصناديق',
    'الكاش',
    'الفلوس',
    'البيس',
    'المحفظة',
    'المحفظه',
    'الدرج',
  ],
  GET_TOP_EXPENSES: ['المصروف', 'المصروفات', 'مصاريف', 'الصرف', 'الخرج', 'الزلط', 'الفلوس'],
  GET_PERIOD_SUMMARY: ['الدخل', 'الوارد', 'المبيعات', 'الايراد', 'الإيراد', 'المصروف', 'مصاريف', 'الصرف'],
  GET_DEBTS_AGING: ['الديون', 'دين', 'المديونيات', 'الآجل', 'الاجل'],
  GET_OVERDUE_DEBTS: ['الديون', 'دين', 'المديونيات', 'الآجل', 'الاجل'],
  GET_BUDGET_STATUS: ['الميزانية', 'الميزانيه', 'البودجت', 'بند', 'بنود'],
  GET_LAST_TRANSACTIONS: ['حركة', 'حركه', 'عملية', 'عمليه', 'حركات', 'عمليات'],
};
const swapResults = rows
  .filter((row) => row.bucket === 'correct')
  .flatMap((row) => {
    const group = SYNONYM_GROUPS[row.want];
    if (group === undefined) return [];
    // Whole words only, and the same definiteness: replacing «المصروف» inside «المصروفات» produced «المصروفاتات», which
    // is not a sentence anyone said, and «الديون» → «دين» changes the grammar rather than the word.
    const words = row.text.split(/\s+/);
    const used = group.find((word) => words.includes(word));
    if (used === undefined) return [];
    const alternative = group.find(
      (word) => word !== used && word.startsWith('ال') === used.startsWith('ال'),
    );
    if (alternative === undefined) return [];
    const swapped = words.map((word) => (word === used ? alternative : word)).join(' ');
    const answer = askLocally(swapped, data);
    const matched = matchAskQuery(swapped, data.parties, CATEGORIES);
    const engine = matched === null ? null : matched.intent;
    const accepted = ACCEPTED[row.want] ?? [];
    const survives = answer.kind !== 'unknown' && engine !== null && accepted.includes(engine);
    return [{ text: row.text, swapped, used, alternative, survives }];
  });
const swapSurvives = swapResults.filter((row) => row.survives);
console.log('=== SYNONYM SWAP (his words for the same thing) ===');
console.log(
  JSON.stringify({
    swapped: swapResults.length,
    survives: swapSurvives.length,
    rate: Math.round((swapSurvives.length / Math.max(1, swapResults.length)) * 100) + '%',
    failures: swapResults
      .filter((row) => !row.survives)
      .slice(0, 6)
      .map((row) => row.used + ' → ' + row.alternative + ' : ' + row.swapped),
  }),
);
const spanChecked = rows.filter((row) => row.spanVerdict === 'agree' || row.spanVerdict === 'mismatch');
const spanSkipped = rows.filter((row) => row.spanVerdict === 'unchecked' && row.spanAsked !== null);
const spanWrong = rows.filter((row) => row.spanVerdict === 'mismatch');
console.log('=== SPAN CHECK (the span the sentence asks for against the span the answer names) ===');
console.log(
  JSON.stringify({
    checked: spanChecked.length,
    mismatched: spanWrong.length,
    // Answers that named another day and said so: the asked day has no closing, which is the honest answer.
    namedAnotherDay: rows.filter((row) => row.spanVerdict === 'named-other-day').length,
    // Sentences that name a span whose answer names none, or names more than one: printed so the coverage is visible.
    notChecked: spanSkipped.map((row) => row.text),
    lines: spanWrong.map(
      (row) => row.text + ' | asks ' + String(row.spanAsked) + ' | answers ' + String(row.spanAnswered),
    ),
  }),
);
console.log('=== LABEL DISPUTES (not counted) ===');
console.log(JSON.stringify({ disputed: disputes.length, sentences: disputes.map((row) => row.text) }));
if (countedWrong.length > 0) {
  console.error('WRONG lines: ' + String(countedWrong.length) + ' of ' + String(rows.length));
  for (const row of countedWrong) {
    console.error(
      '  ' +
        row.text +
        ' | he says ' +
        row.want +
        ' | engine ' +
        String(row.engine) +
        ' | asks ' +
        String(row.spanAsked) +
        ' answers ' +
        String(row.spanAnswered) +
        ' | ' +
        row.headline,
    );
  }
  process.exit(1);
}
