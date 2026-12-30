import { readFileSync } from 'node:fs';
import { askLocally, matchAskQuery, gatedIntent, type AskCashRow, type AskData } from '../../src/lib/ask';
import { minor } from '../../src/domain/money';

/**
 * What the classifier gate buys, measured beside the rule engine on the same sentences.
 *
 * The set is his 154 minus the nine that are not independent: three are literal examples inside the trainer's own
 * buildAskTrainingData(), and six sit in the trainer's «unseen» evaluation sets. The gate only speaks where the rule
 * engine has nothing to say, so the comparison is exact: a row is correct, asked or wrong before the gate and after it.
 *
 * Run with: npx tsx audit/corpus/ask-gate-eval.ts
 */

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

const TODAY = '2026-12-27';

/** Which engine intent answers each of his ten labels, as the harness beside this one accepts them. */
const ACCEPTED: Record<string, readonly string[]> = {
  GET_CASHBOX_BALANCE: ['CASHBOX'],
  GET_PERIOD_SUMMARY: ['PERIOD_SUMMARY', 'NET'],
  GET_TOP_EXPENSES: ['TOP_CATEGORY'],
  COMPARE_PREVIOUS_PERIOD: ['COMPARE'],
  GET_CUSTOMER_BALANCE: ['PARTY_BALANCE'],
  GET_OVERDUE_DEBTS: ['DEBTS_OVERDUE'],
  GET_DEBTS_AGING: ['DEBTS_AGING'],
  GET_BUDGET_STATUS: ['BUDGET_STATUS'],
  GET_LAST_TRANSACTIONS: ['LAST_MOVEMENT'],
  GET_CLOSURE_DIFF: ['CLOSURE_DIFF'],
};
const CATEGORIES = ['بضاعة ومخزون', 'مبيعات', 'مواصلات', 'إيجار ومرافق', 'غير مصنّف من الديون'];

// Nine of his 154 were not independent of the trainer: three were literal examples inside its own
// buildAskTrainingData(), and six sit in its «unseen» evaluation sets. The three training examples have since been
// removed from the trainer, so the sets are measured three ways: everything, and everything minus the eval-set six.
const IN_TRAINER_EVAL_SETS: readonly string[] = [
  'كم الديون اللي قد لها اكثر من ثلاث شهور',
  'كم عاد باقي لي في ميزانية الأكل',
  'الميزانية عادها تكفي لآخر الشهر ولا قد خلصت',
  'ايش خبر ميزانية المواصلات',
  'بند الكهرباء قد تعدى حده ولا عاده',
  'عاد في مجال اصرف من بند المصروف الشخصي',
];

interface Line {
  readonly text: string;
  readonly intent: string;
}

const ALL: readonly Line[] = JSON.parse(readFileSync('audit/corpus/user-queries.json', 'utf8')) as Line[];

const data = askData();

type Bucket = 'correct' | 'asked' | 'wrong';

function measure(label: string, excluded: readonly string[]): void {
  const lines = ALL.filter((line) => !excluded.includes(line.text));
  const rows = lines.map((line) => {
    const matched = matchAskQuery(line.text, data.parties, CATEGORIES);
    const answer = askLocally(line.text, data, { gate: false });
    const accepted = ACCEPTED[line.intent] ?? [];
    const before: Bucket =
      answer.kind === 'unknown'
        ? 'asked'
        : matched !== null && accepted.includes(matched.intent)
          ? 'correct'
          : 'wrong';
    // The gate can only act where the rule engine answered with a question.
    const gated = before === 'asked' ? gatedIntent(line.text) : null;
    const after: Bucket = gated === null ? before : accepted.includes(gated) ? 'correct' : 'wrong';
    return {
      text: line.text,
      want: line.intent,
      matched: matched === null ? null : matched.intent,
      gated,
      before,
      after,
    };
  });
  const count = (key: 'before' | 'after', bucket: Bucket): number =>
    rows.filter((row) => row[key] === bucket).length;
  console.log('=== ' + label + ' (' + rows.length + ' sentences) ===');
  console.log(
    'RULE ENGINE ONLY: ' +
      count('before', 'correct') +
      ' correct / ' +
      count('before', 'asked') +
      ' asked / ' +
      count('before', 'wrong') +
      ' wrong of ' +
      rows.length,
  );
  console.log(
    'WITH THE GATE:  ' +
      count('after', 'correct') +
      ' correct / ' +
      count('after', 'asked') +
      ' asked / ' +
      count('after', 'wrong') +
      ' wrong of ' +
      rows.length,
  );
  console.log(
    'recovered by the gate: ' +
      rows.filter((row) => row.before === 'asked' && row.after === 'correct').length,
  );
  console.log(
    'turned wrong by the gate: ' +
      rows.filter((row) => row.before === 'asked' && row.after === 'wrong').length,
  );
  for (const row of rows.filter((r) => r.before === 'asked' && r.after === 'correct')) {
    const answer = askLocally(row.text, data);
    console.log(
      '  RECOVERED | ' +
        row.want +
        ' | ' +
        row.text +
        ' | gate ' +
        String(row.gated) +
        ' | said: ' +
        answer.headline,
    );
  }
  for (const row of rows.filter((r) => r.after === 'wrong')) {
    console.log('  WRONG     | ' + row.want + ' | ' + row.text + ' | ' + String(row.matched ?? row.gated));
  }
  for (const row of rows.filter((r) => r.before === 'correct' && r.after === 'wrong')) {
    console.log('  LOST      | ' + row.want + ' | ' + row.text);
  }
}

measure('his 154, all of it', []);
measure('his 154 minus the trainer eval-set six', IN_TRAINER_EVAL_SETS);
