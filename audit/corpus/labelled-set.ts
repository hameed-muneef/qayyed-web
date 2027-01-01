/**
 * His 56 labelled sentences: a second acceptance set, beside the 154.
 *
 * The sentences, their directions and their scopes are his own and are read from audit/corpus/labelled-set.json, which is
 * byte-identical to what he sent. Nothing here edits a line: the file records what the app made of each one, so a wrong
 * direction and a missing surface can be told apart.
 *
 * Run with: npx tsx audit/corpus/labelled-set.ts
 */
import { readFileSync } from 'node:fs';
import { askLocally, gatedIntent, matchAskQuery, type AskCashRow, type AskData } from '../../src/lib/ask';
import { minor } from '../../src/domain/money';
import type { LedgerEntry, Party } from '../../src/domain/types';

interface LabelledLine {
  readonly text: string;
  readonly direction: 'TO_ME' | 'I_OWE' | 'INFLOW' | 'OUTFLOW' | 'NET';
  readonly scope: string;
}

const LINES: readonly LabelledLine[] = JSON.parse(
  readFileSync('audit/corpus/labelled-set.json', 'utf8'),
) as readonly LabelledLine[];

const TODAY = '2026-12-27';

/** His categories, as the book holds them. */
const CATEGORIES = ['بضاعة ومخزون', 'مبيعات', 'مواصلات', 'إيجار ومرافق', 'فواتير', 'غير مصنّف من الديون'];

function party(id: string, name: string, kind: 'customer' | 'supplier' | 'both'): Party {
  return {
    id,
    name,
    phone: null,
    isCustomer: kind !== 'supplier',
    isSupplier: kind !== 'customer',
    archivedAt: null,
    createdAt: 1,
  } as Party;
}

const PARTIES: readonly Party[] = [
  party('p-ahmad', 'احمد', 'customer'),
  party('p-ali', 'علي', 'customer'),
  party('p-salem', 'سالم', 'supplier'),
  party('p-khaled', 'خالد', 'customer'),
  party('p-hasan', 'حسن', 'supplier'),
  party('p-mohammad', 'محمد', 'customer'),
  party('p-nasser', 'ناصر', 'supplier'),
  party('p-fahd', 'فهد', 'customer'),
  party('p-omar', 'عمر', 'customer'),
  party('p-rashed', 'راشد', 'supplier'),
  party('p-saeed', 'سعيد', 'both'),
  party('p-abuhasan', 'ابو حسن', 'customer'),
  party('p-abumohammad', 'ابو محمد', 'customer'),
  party('p-abuyousef', 'ابو يوسف', 'supplier'),
  party('p-abusaleh', 'ابو صالح', 'customer'),
  party('p-fares', 'فارس', 'customer'),
];

/** One debt per party, in the side he would keep it on, so every name in his sentences has a balance. */
const BALANCES: readonly (readonly [string, 'RECEIVABLE' | 'PAYABLE', number])[] = [
  ['p-ahmad', 'RECEIVABLE', 20_000],
  ['p-ali', 'RECEIVABLE', 5_000],
  ['p-salem', 'PAYABLE', 7_000],
  ['p-salem', 'RECEIVABLE', 2_000],
  ['p-khaled', 'RECEIVABLE', 3_000],
  ['p-hasan', 'PAYABLE', 2_000],
  ['p-mohammad', 'RECEIVABLE', 4_000],
  ['p-nasser', 'PAYABLE', 6_000],
  ['p-fahd', 'RECEIVABLE', 1_000],
  ['p-omar', 'RECEIVABLE', 500],
  ['p-rashed', 'PAYABLE', 1_500],
  ['p-saeed', 'RECEIVABLE', 2_500],
  ['p-abuhasan', 'RECEIVABLE', 800],
  ['p-abumohammad', 'RECEIVABLE', 900],
  ['p-abuyousef', 'PAYABLE', 1_200],
  ['p-abusaleh', 'RECEIVABLE', 700],
  ['p-fares', 'RECEIVABLE', 1_100],
];

function book(): AskData {
  const entries: LedgerEntry[] = BALANCES.map(([partyId, side, amount], index) => ({
    id: 'e' + String(index),
    reference: 'D-' + String(100 + index),
    type: 'DEBT',
    partyId,
    side,
    currency: 'YER',
    amountMinor: minor(amount * 100),
    entryDate: '2026-11-20',
    dueDate: null,
    description: null,
    createdAt: index,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'merchant',
    purpose: '',
  })) as unknown as LedgerEntry[];
  // سعيد holds both ways, so «له كم وعليه كم» has two figures to name.
  entries.push({
    id: 'e-saeed-payable',
    reference: 'D-200',
    type: 'DEBT',
    partyId: 'p-saeed',
    side: 'PAYABLE',
    currency: 'YER',
    amountMinor: minor(1_000),
    entryDate: '2026-11-25',
    dueDate: null,
    description: null,
    createdAt: 200,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'merchant',
    purpose: '',
  } as unknown as LedgerEntry);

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
      cash({ kind: 'INCOME', category: 'مبيعات', amountMinor: minor(1_500_000) }),
      cash({ kind: 'INCOME', category: 'مبيعات', amountMinor: minor(500_000), party: 'احمد' }),
      cash({ amountMinor: minor(300_000) }),
      cash({ category: 'مواصلات', amountMinor: minor(200_000), dateIso: '2026-12-26' }),
      cash({ category: 'إيجار ومرافق', amountMinor: minor(120_000), dateIso: '2026-12-10' }),
      cash({ category: 'فواتير', amountMinor: minor(80_000), dateIso: '2026-12-11' }),
      cash({
        kind: 'INCOME',
        category: 'غير مصنّف من الديون',
        amountMinor: minor(200_000),
        party: 'محمد',
        dateIso: '2026-12-15',
      }),
      cash({ category: 'مواصلات', amountMinor: minor(150_000), dateIso: '2026-12-22' }),
    ],
    entries,
    parties: PARTIES,
    displayCurrency: 'YER',
    openDebts: [
      {
        partyName: 'احمد',
        side: 'RECEIVABLE',
        currency: 'YER',
        remainingMinor: minor(2_000_000),
        entryDate: '2026-11-20',
        dueDate: '2026-12-01',
      },
      {
        partyName: 'سالم',
        side: 'PAYABLE',
        currency: 'YER',
        remainingMinor: minor(700_000),
        entryDate: '2026-11-20',
        dueDate: '2026-12-20',
      },
    ],
    budget: {
      name: 'ميزانية الشهر',
      currency: 'YER',
      periodLabel: 'ديسمبر 2026',
      periodStartIso: '2026-12-01',
      plannedMinor: minor(10_000_000),
      spentMinor: minor(5_000_000),
      remainingMinor: minor(5_000_000),
      percent: 50,
      status: 'ok',
      periodEndIso: '2026-12-31',
      availableTodayMinor: minor(125_000),
      ended: false,
      lines: [
        {
          category: 'بضاعة ومخزون',
          budgetedMinor: minor(6_000_000),
          spentMinor: minor(3_000_000),
          remainingMinor: minor(3_000_000),
          percent: 50,
          overLimit: false,
        },
        {
          category: 'إيجار ومرافق',
          budgetedMinor: minor(300_000),
          spentMinor: minor(120_000),
          remainingMinor: minor(180_000),
          percent: 40,
          overLimit: false,
        },
        {
          category: 'فواتير',
          budgetedMinor: minor(200_000),
          spentMinor: minor(80_000),
          remainingMinor: minor(120_000),
          percent: 40,
          overLimit: false,
        },
        {
          category: 'مواصلات',
          budgetedMinor: minor(4_000_000),
          spentMinor: minor(2_000_000),
          remainingMinor: minor(2_000_000),
          percent: 50,
          overLimit: false,
        },
      ],
    },
    closing: {
      dateIso: '2026-12-26',
      currency: 'YER',
      expectedMinor: minor(1_000_000),
      countedMinor: minor(950_000),
      differenceMinor: minor(-50_000),
      revision: 1,
    },
  } as unknown as AskData;
}

/**
 * The direction each engine intent answers in, and the surface it answers on.
 *
 * These are the app's own words, written down here so a mismatch is a fact about the app and not about this file: the
 * intent that answered is the one the harness judges, and the gate's classifier is asked when the rule engine has no
 * reading of its own.
 */
const APP_DIRECTION: Record<string, LabelledLine['direction'] | null> = {
  DEBTS_TO_ME: 'TO_ME',
  DEBTS_I_OWE: 'I_OWE',
  DEBTS_BOTH: 'NET',
  DEBTS_AGING: 'TO_ME',
  DEBTS_OVERDUE: 'TO_ME',
  PARTY_COLLECTED: 'INFLOW',
  PARTY_PAID: 'OUTFLOW',
  PARTY_BOTH: 'NET',
  MONTH_INCOME: 'INFLOW',
  MONTH_SPENT: 'OUTFLOW',
  PERIOD_SUMMARY: 'NET',
  NET: 'NET',
  CASHBOX: 'NET',
  CLOSURE_DIFF: 'NET',
  BUDGET_STATUS: 'NET',
  TOP_CATEGORY: 'OUTFLOW',
  BUDGET_CATEGORY_SPEND: 'OUTFLOW',
  CATEGORY_SPEND: 'OUTFLOW',
  PAID_TO_SUPPLIERS: 'OUTFLOW',
  DEBT_REPAYMENTS: 'OUTFLOW',
  SMALLEST_CATEGORY: 'OUTFLOW',
  TOP_DAY: 'OUTFLOW',
  LAST_MOVEMENT: 'NET',
  COUNT: 'NET',
  COMPARE: 'NET',
  TOP_PARTY: 'NET',
  CREDIT_LIMIT: 'NET',
  // A party balance reads whichever way that party's account points; the direction is filled in per answer below.
  PARTY_BALANCE: null,
  PARTY_NEEDED: null,
  PARTY_AMBIGUOUS: null,
};

const APP_SCOPE: Record<string, string> = {
  BUDGET_CATEGORY_SPEND: 'budgets',
  CATEGORY_SPEND: 'cashbook',
  PAID_TO_SUPPLIERS: 'cashbook',
  DEBT_REPAYMENTS: 'cashbook',
  DEBTS_TO_ME: 'debts',
  DEBTS_I_OWE: 'debts',
  DEBTS_BOTH: 'debts',
  DEBTS_AGING: 'debts',
  DEBTS_OVERDUE: 'debts',
  PARTY_BALANCE: 'debts',
  PARTY_BOTH: 'debts',
  PARTY_COLLECTED: 'cashbook',
  PARTY_PAID: 'cashbook',
  MONTH_INCOME: 'cashbook',
  MONTH_SPENT: 'cashbook',
  PERIOD_SUMMARY: 'cashbook',
  NET: 'cashbook',
  LAST_MOVEMENT: 'cashbook',
  COUNT: 'cashbook',
  COMPARE: 'cashbook',
  TOP_PARTY: 'cashbook',
  TOP_DAY: 'cashbook',
  CASHBOX: 'cashbox',
  CLOSURE_DIFF: 'closure',
  BUDGET_STATUS: 'budgets',
  TOP_CATEGORY: 'budgets',
  SMALLEST_CATEGORY: 'budgets',
  CREDIT_LIMIT: 'debts',
};

/** The scopes this app has a surface for. Anything else is missing, and missing is not the same as wrong. */
const SURFACES = new Set(['debts', 'cashbook', 'budgets', 'cashbox', 'closure']);

type Bucket = 'ok' | 'wrong-direction' | 'wrong-scope' | 'no-surface' | 'refused';

interface Row {
  readonly index: number;
  readonly text: string;
  readonly wantDirection: string;
  readonly wantScope: string;
  readonly engine: string | null;
  readonly appDirection: string | null;
  readonly appScope: string | null;
  readonly answer: string;
  readonly bucket: Bucket;
}

const data = book();

function directionOfPartyAnswer(text: string, answerText: string): LabelledLine['direction'] | null {
  // «كم له عندي» asks the payable side; «كم باقي عند» asks the receivable one. The answer says which it read.
  if (answerText.includes('له عندك')) return 'I_OWE';
  if (answerText.includes('باقي عليه') || answerText.includes('لك عنده')) return 'TO_ME';
  if (text.includes('عندي') || text.includes('عليه')) return null;
  return null;
}

function judge(line: LabelledLine, index: number): Row {
  const matched = matchAskQuery(
    line.text,
    data.parties,
    CATEGORIES,
    (data.budget?.lines ?? []).map((row) => row.category),
  );
  const answer = askLocally(line.text, data);
  const engine = matched === null ? gatedIntent(line.text) : matched.intent;
  const appDirection =
    engine === 'PARTY_BALANCE'
      ? directionOfPartyAnswer(line.text, answer.headline)
      : engine === null
        ? null
        : (APP_DIRECTION[engine] ?? null);
  const appScope = engine === null ? null : (APP_SCOPE[engine] ?? null);
  let bucket: Bucket;
  if (!SURFACES.has(line.scope)) bucket = 'no-surface';
  else if (appScope === null) bucket = 'refused';
  else if (appDirection !== line.direction) bucket = 'wrong-direction';
  else if (appScope !== line.scope) bucket = 'wrong-scope';
  else bucket = 'ok';
  // A refusal on a surface that exists is not a wrong direction: the app read nothing at all. It is kept apart rather
  // than counted as a reading, and named as its own group in the report.
  return {
    index,
    text: line.text,
    wantDirection: line.direction,
    wantScope: line.scope,
    engine,
    appDirection,
    appScope: appScope ?? 'no surface',
    answer: answer.kind === 'unknown' ? 'رفض: ' + answer.headline : answer.headline,
    bucket,
  };
}

const rows = LINES.map((line, index) => judge(line, index + 1));

const pad = (value: string, width: number): string => value + ' '.repeat(Math.max(0, width - value.length));

for (const row of rows) {
  console.log(
    [
      pad(String(row.index) + '.', 4),
      pad(row.wantDirection + '/' + row.wantScope, 22),
      'app ' + pad(String(row.appDirection) + '/' + row.appScope, 20),
      pad(row.bucket, 17),
      row.text,
      '| ' + row.answer.slice(0, 90),
    ].join(' '),
  );
}

function tally(pick: (row: Row) => string): void {
  const counts = new Map<string, { ok: number; total: number }>();
  for (const row of rows) {
    const key = pick(row);
    const cell = counts.get(key) ?? { ok: 0, total: 0 };
    cell.total += 1;
    if (row.bucket === 'ok') cell.ok += 1;
    counts.set(key, cell);
  }
  for (const [key, cell] of [...counts.entries()].sort()) {
    console.log('  ' + pad(key, 18) + cell.ok + '/' + cell.total);
  }
}

console.log('\n=== BY HIS DIRECTION (right direction and right scope / total) ===');
tally((row) => row.wantDirection);
console.log('\n=== BY HIS SCOPE ===');
tally((row) => row.wantScope);

const buckets = new Map<Bucket, Row[]>();
for (const row of rows) {
  const list = buckets.get(row.bucket) ?? [];
  list.push(row);
  buckets.set(row.bucket, list);
}
console.log('\n=== BUCKETS ===');
for (const [bucket, list] of buckets) {
  console.log(bucket + ': ' + String(list.length));
  for (const row of list) console.log('  ' + String(row.index) + '. ' + row.text);
}
