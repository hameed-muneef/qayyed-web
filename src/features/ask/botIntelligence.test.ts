import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { LedgerEntry, Party } from '../../domain/types';
import type { AskAnswer, AskCashRow, AskData } from '../../lib/ask';
import {
  answerBotLocally,
  buildFollowupSuggestions,
  buildReplyActions,
  buildStarterPrompts,
  detectBotTopic,
  EMPTY_BOT_CONTEXT,
  findMatchingParties,
  nextBotContext,
  resolveQuestionWithContext,
  type BotContext,
} from './botIntelligence';

const TODAY = '2026-06-15';

function makeParty(overrides: Partial<Party> = {}): Party {
  return {
    id: 'p-salem',
    name: 'سالم العتيبي',
    phone: '+966501234567',
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 1735689600000,
    ...overrides,
  };
}

function makeEntry(overrides: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    id: 'e-1',
    reference: 'D-000001',
    type: 'DEBT',
    partyId: 'p-salem',
    side: 'RECEIVABLE',
    currency: 'SAR',
    amountMinor: minor(50000),
    entryDate: '2026-06-10',
    dueDate: null,
    description: 'فاتورة بضاعة',
    createdAt: 1749549600000,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'owner',
    purpose: '',
    ...overrides,
  };
}

function makeCashRow(overrides: Partial<AskCashRow> = {}): AskCashRow {
  return {
    kind: 'EXPENSE',
    category: 'مواصلات',
    currency: 'SAR',
    amountMinor: minor(15000),
    dateIso: '2026-06-12',
    note: null,
    party: null,
    cancelled: false,
    ...overrides,
  };
}

/** Realistic multi-currency, multi-party merchant book with overdue debts, reversals, suppliers, and custom categories. */
function makeRealisticMerchantData(): AskData {
  const parties: Party[] = [
    makeParty({
      id: 'p-salem',
      name: 'سالم العتيبي',
      phone: '+966501234567',
      isCustomer: true,
      isSupplier: true,
    }),
    makeParty({ id: 'p-m1', name: 'محمد صالح', phone: '+966502222222', isCustomer: true }),
    makeParty({ id: 'p-m2', name: 'محمد علي', phone: null, isCustomer: true }),
    makeParty({
      id: 'p-supplier',
      name: 'مؤسسة النور للتوريد',
      phone: '+966509999999',
      isCustomer: false,
      isSupplier: true,
    }),
    makeParty({ id: 'p-paid', name: 'فهد الدوسري', phone: null, isCustomer: true }),
  ];

  const entries: LedgerEntry[] = [
    // Salem owes 1,000 SAR - 300 SAR payment = 700 SAR (overdue since 2026-06-05)
    makeEntry({
      id: 'e-s1',
      partyId: 'p-salem',
      side: 'RECEIVABLE',
      type: 'DEBT',
      amountMinor: minor(100_000),
      entryDate: '2026-06-01',
      dueDate: '2026-06-05',
      createdAt: 100,
    }),
    makeEntry({
      id: 'e-s2',
      partyId: 'p-salem',
      side: 'RECEIVABLE',
      type: 'PAYMENT',
      amountMinor: minor(30_000),
      entryDate: '2026-06-10',
      createdAt: 200,
    }),
    // We also owe Salem 200 SAR on the payable side
    makeEntry({
      id: 'e-s3',
      partyId: 'p-salem',
      side: 'PAYABLE',
      type: 'DEBT',
      amountMinor: minor(20_000),
      entryDate: '2026-06-11',
      createdAt: 300,
    }),
    // Mohammed Saleh owes 450 SAR (due in future — NOT overdue)
    makeEntry({
      id: 'e-m1',
      partyId: 'p-m1',
      side: 'RECEIVABLE',
      type: 'DEBT',
      amountMinor: minor(45_000),
      entryDate: '2026-06-12',
      dueDate: '2026-06-25',
      createdAt: 400,
    }),
    // Mohammed Ali owes 250 SAR (due today — IS due/overdue)
    makeEntry({
      id: 'e-m2',
      partyId: 'p-m2',
      side: 'RECEIVABLE',
      type: 'DEBT',
      amountMinor: minor(25_000),
      entryDate: '2026-06-02',
      dueDate: TODAY,
      createdAt: 450,
    }),
    // Reversed erroneous debt on Mohammed Ali (500 SAR) — MUST be ignored everywhere!
    makeEntry({
      id: 'e-m2-bad',
      partyId: 'p-m2',
      side: 'RECEIVABLE',
      type: 'DEBT',
      amountMinor: minor(50_000),
      entryDate: '2026-06-03',
      dueDate: '2026-06-04',
      createdAt: 460,
    }),
    makeEntry({
      id: 'e-m2-rev',
      partyId: 'p-m2',
      side: 'RECEIVABLE',
      type: 'REVERSAL',
      amountMinor: minor(50_000),
      entryDate: '2026-06-03',
      reversesEntryId: 'e-m2-bad',
      createdAt: 470,
    }),
    // Supplier Al-Noor: we owe 1,500 SAR and 200 USD (multi-currency!)
    makeEntry({
      id: 'e-sup1',
      partyId: 'p-supplier',
      side: 'PAYABLE',
      type: 'DEBT',
      currency: 'SAR',
      amountMinor: minor(150_000),
      entryDate: '2026-06-08',
      createdAt: 500,
    }),
    makeEntry({
      id: 'e-sup2',
      partyId: 'p-supplier',
      side: 'PAYABLE',
      type: 'DEBT',
      currency: 'USD',
      amountMinor: minor(20_000),
      entryDate: '2026-06-09',
      createdAt: 550,
    }),
    // Fahad had an overdue debt of 600 SAR, but PAID it in full -> MUST NOT appear in overdue!
    makeEntry({
      id: 'e-f1',
      partyId: 'p-paid',
      side: 'RECEIVABLE',
      type: 'DEBT',
      amountMinor: minor(60_000),
      entryDate: '2026-05-20',
      dueDate: '2026-06-01',
      createdAt: 600,
    }),
    makeEntry({
      id: 'e-f2',
      partyId: 'p-paid',
      side: 'RECEIVABLE',
      type: 'PAYMENT',
      amountMinor: minor(60_000),
      entryDate: '2026-06-02',
      createdAt: 650,
    }),
  ];

  const cashRows: AskCashRow[] = [
    // This month SAR: Income 5,000 (3,500 on June 10 + 1,500 today)
    makeCashRow({ kind: 'INCOME', category: 'مبيعات', amountMinor: minor(350_000), dateIso: '2026-06-10' }),
    makeCashRow({ kind: 'INCOME', category: 'مبيعات', amountMinor: minor(150_000), dateIso: TODAY }),
    // This month SAR: Expenses 1,800 (1,000 بضاعة + 500 صيانة custom + 300 شحن وتوصيل custom yesterday)
    makeCashRow({
      kind: 'EXPENSE',
      category: 'بضاعة ومخزون',
      amountMinor: minor(100_000),
      dateIso: '2026-06-05',
    }),
    makeCashRow({ kind: 'EXPENSE', category: 'صيانة', amountMinor: minor(50_000), dateIso: '2026-06-11' }),
    makeCashRow({
      kind: 'EXPENSE',
      category: 'شحن وتوصيل',
      amountMinor: minor(30_000),
      dateIso: '2026-06-14',
    }),
    // Cancelled row (9,999 SAR) — MUST NOT affect any sum!
    makeCashRow({
      kind: 'EXPENSE',
      category: 'صيانة',
      amountMinor: minor(999_900),
      dateIso: TODAY,
      cancelled: true,
    }),
    // Last month (May 2026) SAR: Income 2,000, Expense 2,600 -> Deficit 600 SAR
    makeCashRow({ kind: 'INCOME', category: 'مبيعات', amountMinor: minor(200_000), dateIso: '2026-05-15' }),
    makeCashRow({
      kind: 'EXPENSE',
      category: 'إيجار ومرافق',
      amountMinor: minor(260_000),
      dateIso: '2026-05-20',
    }),
    // Multi-currency cash row in USD this month: Income 100 USD
    makeCashRow({
      kind: 'INCOME',
      category: 'مبيعات',
      currency: 'USD',
      amountMinor: minor(10_000),
      dateIso: '2026-06-12',
    }),
  ];

  return {
    today: TODAY,
    displayCurrency: 'SAR',
    parties,
    entries,
    cashRows,
  };
}

/** Simulates a multi-turn conversation through the exact same bot engine used by AskScreen. */
function runConversation(questions: readonly string[], data: AskData) {
  let ctx: BotContext = EMPTY_BOT_CONTEXT;
  return questions.map((q) => {
    const res = answerBotLocally(q, ctx, data);
    if (res !== null) {
      ctx = nextBotContext(ctx, res.topic, res.matchedParty, res.resolvedQuestion, data, res.period);
    }
    return { question: q, res, ctx };
  });
}

const SAMPLE_ANSWER: AskAnswer = {
  kind: 'answer',
  headline: '700 ر.س عند سالم العتيبي',
  period: 'حتى اليوم',
  lines: ['آخر حركة في 10 يونيو'],
  understoodAs: 'رصيد سالم العتيبي',
};

describe('botIntelligence — core helpers & context', () => {
  it('resolves period-only follow-ups using remembered topic', () => {
    const data = makeRealisticMerchantData();
    const expenseCtx: BotContext = { ...EMPTY_BOT_CONTEXT, topic: 'expenses' };

    const r1 = resolveQuestionWithContext('والشهر اللي فات؟', expenseCtx, data);
    expect(r1.usedContext).toBe(true);
    expect(r1.resolved).toContain('صرفت');
    expect(r1.resolved).toContain('الشهر اللي فات');

    const incomeCtx: BotContext = { ...EMPTY_BOT_CONTEXT, topic: 'income' };
    const r2 = resolveQuestionWithContext('وأمس؟', incomeCtx, data);
    expect(r2.usedContext).toBe(true);
    expect(r2.resolved).toContain('الدخل');

    const topCtx: BotContext = { ...EMPTY_BOT_CONTEXT, topic: 'top_expense' };
    const r3 = resolveQuestionWithContext('والأسبوع الماضي؟', topCtx, data);
    expect(r3.usedContext).toBe(true);
    expect(r3.resolved).toContain('أكثر بند صرفت عليه');
  });

  it('builds starter prompts using a real active party and falls back cleanly on empty books', () => {
    const data = makeRealisticMerchantData();
    const prompts = buildStarterPrompts(data);
    expect(prompts).toHaveLength(4);
    expect(prompts).toContain('كم باقي عند سالم العتيبي؟');
    expect(prompts).toContain('مين عليه دين؟');

    const emptyPrompts = buildStarterPrompts({ ...data, parties: [], entries: [], cashRows: [] });
    expect(emptyPrompts).toHaveLength(4);
    expect(emptyPrompts).toContain('كم الدخل هذا الشهر؟');
    expect(emptyPrompts).toContain('أكثر بند صرفت عليه؟');
  });

  it('builds one-tap reply actions for party, debts, payables, overdue, cashbox, and omits actions for greeting/unknown', () => {
    const partyWithPhone = makeParty();
    expect(buildReplyActions('party', partyWithPhone, SAMPLE_ANSWER).map((a) => a.kind)).toEqual([
      'export_party',
      'navigate',
      'whatsapp',
    ]);
    expect(buildReplyActions('party', makeParty({ phone: null }), SAMPLE_ANSWER).map((a) => a.kind)).toEqual([
      'export_party',
      'navigate',
    ]);
    expect(buildReplyActions('debts', null, SAMPLE_ANSWER).map((a) => a.kind)).toEqual([
      'navigate',
      'export_report',
    ]);
    expect(buildReplyActions('overdue', null, SAMPLE_ANSWER).map((a) => a.kind)).toEqual([
      'navigate',
      'export_report',
    ]);
    expect(buildReplyActions('payables', null, SAMPLE_ANSWER).map((a) => a.kind)).toEqual([
      'navigate',
      'export_report',
    ]);
    expect(buildReplyActions('net_summary', null, SAMPLE_ANSWER).map((a) => a.path)).toEqual(['/cashbook']);
    expect(buildReplyActions('greeting', null, SAMPLE_ANSWER)).toEqual([]);
    expect(buildReplyActions('unknown', null, { ...SAMPLE_ANSWER, kind: 'unknown' })).toEqual([]);
  });

  it('detects topics and builds contextual follow-up suggestions', () => {
    const data = makeRealisticMerchantData();
    expect(detectBotTopic('كم باقي عند سالم؟', SAMPLE_ANSWER, data.parties[0]!)).toBe('party');
    expect(buildFollowupSuggestions('expenses', EMPTY_BOT_CONTEXT, data)).toContain('والشهر اللي فات؟');
    expect(buildFollowupSuggestions('debts', EMPTY_BOT_CONTEXT, data)).toContain('الديون المتأخرة');
  });
});

describe('botIntelligence — practical real-world merchant scenarios', () => {
  const data = makeRealisticMerchantData();

  it('responds naturally to greetings, help, and thanks while refusing off-domain questions', () => {
    const greet = answerBotLocally('السلام عليكم', EMPTY_BOT_CONTEXT, data);
    expect(greet?.topic).toBe('greeting');
    expect(greet?.answer.headline).toContain('أهلاً');
    // Shows real current cashbox peek: 5000+2000-1800-2600 = 2,600 SAR
    expect(greet?.answer.lines.join(' ')).toContain('2,600');

    const help = answerBotLocally('ايش تقدر تسوي؟', EMPTY_BOT_CONTEXT, data);
    expect(help?.topic).toBe('help');
    expect(help?.answer.lines.length).toBeGreaterThanOrEqual(3);

    const thanks = answerBotLocally('يعطيك العافية', EMPTY_BOT_CONTEXT, data);
    expect(thanks?.topic).toBe('thanks');
    expect(thanks?.answer.headline).toContain('العفو');

    // Off-domain & unknown party MUST stay refused (null)
    expect(answerBotLocally('كيف حال السوق اليوم', EMPTY_BOT_CONTEXT, data)).toBeNull();
    expect(answerBotLocally('كم باقي عند خالد؟', EMPTY_BOT_CONTEXT, data)).toBeNull();
    expect(answerBotLocally('كم له عندي؟', EMPTY_BOT_CONTEXT, data)).toBeNull();
  });

  it('computes real Net Profit and Financial Summaries across periods (surplus, deficit, and multi-currency)', () => {
    // This month: SAR Income 5,000 - Expense 1,800 = +3,200 surplus (cancelled 9,999 excluded), plus 100 USD separate
    const thisMonth = answerBotLocally('ملخص هذا الشهر', EMPTY_BOT_CONTEXT, data);
    expect(thisMonth?.topic).toBe('net_summary');
    expect(thisMonth?.answer.headline).toContain('3,200');
    expect(thisMonth?.answer.lines.join('\n')).toContain('5,000');
    expect(thisMonth?.answer.lines.join('\n')).toContain('1,800');
    // Multi-currency kept strictly separate!
    expect(thisMonth?.answer.lines.join('\n')).toContain('100');
    // Cashbox included in summary (2,600 SAR)
    expect(thisMonth?.answer.lines.join('\n')).toContain('2,600');

    // Last month: SAR Income 2,000 - Expense 2,600 = 600 عجز
    const lastMonth = answerBotLocally('كم ربحت الشهر اللي فات؟', EMPTY_BOT_CONTEXT, data);
    expect(lastMonth?.topic).toBe('net_summary');
    expect(lastMonth?.answer.headline).toContain('600');
    expect(lastMonth?.answer.headline).toContain('عجز');
  });

  it('handles Payables (what I owe suppliers) and Total Receivables separately and accurately', () => {
    // Payables: Al-Noor 1,500 SAR + 200 USD, Salem 200 SAR -> Total 1,700 SAR + 200 USD
    const payables = answerBotLocally('مين له عندي فلوس؟', EMPTY_BOT_CONTEXT, data);
    expect(payables?.topic).toBe('payables');
    expect(payables?.answer.headline).toContain('1,700');
    expect(payables?.answer.lines.join('\n')).toContain('مؤسسة النور للتوريد');
    expect(payables?.answer.lines.join('\n')).toContain('سالم العتيبي');
    expect(payables?.answer.lines.join('\n')).toContain('200');

    const payablesAlt = answerBotLocally('كم عليّ ديون؟', EMPTY_BOT_CONTEXT, data);
    expect(payablesAlt?.topic).toBe('payables');
    expect(payablesAlt?.answer.headline).toContain('1,700');

    // Total Receivables: Salem 700 + Mohammed Saleh 450 + Mohammed Ali 250 = 1,400 SAR (Fahad paid 0, reversed excluded)
    const totalRec = answerBotLocally('إجمالي الديون اللي لي', EMPTY_BOT_CONTEXT, data);
    expect(totalRec?.topic).toBe('debts');
    expect(totalRec?.answer.headline).toContain('1,400');
    expect(totalRec?.answer.headline).toContain('3');
  });

  it('computes Overdue Debts accurately — excludes paid-off, reversed, and future-due accounts', () => {
    const overdue = answerBotLocally('مين متأخر في السداد؟', EMPTY_BOT_CONTEXT, data);
    expect(overdue?.topic).toBe('overdue');
    // Only Salem (700, due 2026-06-05) and Mohammed Ali (250, due today 2026-06-15) = 950 SAR
    expect(overdue?.answer.headline).toContain('950');
    expect(overdue?.answer.headline).toContain('2');
    const body = overdue?.answer.lines.join('\n') ?? '';
    expect(body).toContain('سالم العتيبي');
    expect(body).toContain('محمد علي');
    expect(body).not.toContain('فهد الدوسري'); // paid in full
    expect(body).not.toContain('محمد صالح'); // due in future (2026-06-25)
  });

  it('matches unique partial party names and disambiguates duplicate first names with clickable chips', () => {
    // Unique partial name «سالم» -> «سالم العتيبي»
    const salemMatch = findMatchingParties('كم باقي عند سالم؟', data.parties);
    expect(salemMatch.partial).toHaveLength(1);
    expect(salemMatch.partial[0]?.id).toBe('p-salem');

    const salemAns = answerBotLocally('كم باقي عند سالم؟', EMPTY_BOT_CONTEXT, data);
    expect(salemAns?.matchedParty?.id).toBe('p-salem');
    expect(salemAns?.answer.headline).toContain('سالم العتيبي');
    expect(salemAns?.answer.headline).toContain('700');

    // Full party profile via «حساب سالم» or bare «سالم» shows BOTH receivable & payable + last movement
    const salemProfile = answerBotLocally('حساب سالم', EMPTY_BOT_CONTEXT, data);
    expect(salemProfile?.matchedParty?.id).toBe('p-salem');
    expect(salemProfile?.answer.headline).toContain('700');
    expect(salemProfile?.answer.lines.join('\n')).toContain('200'); // payable side
    expect(salemProfile?.answer.lines.join('\n')).toContain('آخر حركة');

    // Ambiguous first name «محمد» -> lists BOTH «محمد صالح» (450) and «محمد علي» (250) + clickable chips!
    const mohammed = answerBotLocally('كم باقي عند محمد؟', EMPTY_BOT_CONTEXT, data);
    expect(mohammed?.answer.headline).toContain('2');
    expect(mohammed?.answer.lines.join('\n')).toContain('محمد صالح');
    expect(mohammed?.answer.lines.join('\n')).toContain('450');
    expect(mohammed?.answer.lines.join('\n')).toContain('محمد علي');
    expect(mohammed?.answer.lines.join('\n')).toContain('250');
    expect(mohammed?.customFollowups).toEqual(['كم باقي عند محمد صالح؟', 'كم باقي عند محمد علي؟']);
  });

  it('matches dynamic custom cashbook categories and colloquial dialect phrases', () => {
    // Custom category «صيانة» = 500 SAR (cancelled 9,999 SAR ignored!)
    const maint = answerBotLocally('كم صرفت على الصيانة؟', EMPTY_BOT_CONTEXT, data);
    expect(maint?.topic).toBe('category');
    expect(maint?.answer.headline).toContain('500');
    expect(maint?.answer.headline).toContain('صيانة');

    // Custom category «شحن وتوصيل» yesterday = 300 SAR
    const shipping = answerBotLocally('مصاريف الشحن أمس؟', EMPTY_BOT_CONTEXT, data);
    expect(shipping?.topic).toBe('category');
    expect(shipping?.answer.headline).toContain('300');

    // Colloquial cashbox, income, expenses, and top spending breakdown
    expect(answerBotLocally('كم رصيدي؟', EMPTY_BOT_CONTEXT, data)?.answer.headline).toContain('2,600');
    expect(answerBotLocally('كم معاي؟', EMPTY_BOT_CONTEXT, data)?.answer.headline).toContain('2,600');
    expect(answerBotLocally('مبيعات اليوم', EMPTY_BOT_CONTEXT, data)?.answer.headline).toContain('1,500');
    expect(answerBotLocally('مصاريفي أمس', EMPTY_BOT_CONTEXT, data)?.answer.headline).toContain('300');

    const topBreakdown = answerBotLocally('توزيع المصاريف هذا الشهر', EMPTY_BOT_CONTEXT, data);
    expect(topBreakdown?.topic).toBe('top_expense');
    expect(topBreakdown?.answer.headline).toContain('بضاعة ومخزون');
    expect(topBreakdown?.answer.headline).toContain('1,000');
    expect(topBreakdown?.answer.lines.join('\n')).toContain('صيانة');
    expect(topBreakdown?.answer.lines.join('\n')).toContain('شحن وتوصيل');
  });

  it('executes realistic multi-turn cashflow & party conversations seamlessly', () => {
    // Conversation 1: Expenses -> Last Month -> Income -> Net -> Top Category
    const conv1 = runConversation(['كم صرفت هذا الشهر؟', 'والشهر اللي فات؟', 'والدخل؟', 'والصافي؟'], data);
    expect(conv1[0]?.res?.answer.headline).toContain('1,800');
    expect(conv1[1]?.res?.answer.headline).toContain('2,600'); // May expenses
    expect(conv1[2]?.res?.answer.headline).toContain('2,000'); // May income (inherited LAST_MONTH!)
    expect(conv1[3]?.res?.answer.headline).toContain('600'); // May net deficit (inherited LAST_MONTH!)
    expect(conv1[3]?.res?.answer.headline).toContain('عجز');

    // Conversation 2: Party -> Flip to Payable -> Full Details -> Overdue
    const conv2 = runConversation(['كم باقي عند سالم؟', 'وكم له عندي؟', 'تفاصيله؟', 'والمتأخرين؟'], data);
    expect(conv2[0]?.res?.answer.headline).toContain('700');
    expect(conv2[1]?.res?.answer.headline).toContain('200');
    expect(conv2[1]?.res?.matchedParty?.id).toBe('p-salem');
    expect(conv2[2]?.res?.answer.lines.join('\n')).toContain('آخر حركة');
    expect(conv2[3]?.res?.topic).toBe('overdue');
    expect(conv2[3]?.res?.answer.headline).toContain('950');
  });

  it('handles a completely empty book gracefully without crashing or inventing numbers', () => {
    const emptyBook: AskData = {
      today: TODAY,
      displayCurrency: 'SAR',
      parties: [],
      entries: [],
      cashRows: [],
    };
    expect(answerBotLocally('كم في الصندوق؟', EMPTY_BOT_CONTEXT, emptyBook)?.answer.headline).toContain(
      'صفر',
    );
    expect(answerBotLocally('ملخص هذا الشهر', EMPTY_BOT_CONTEXT, emptyBook)?.answer.headline).toContain(
      'ما في',
    );
    expect(answerBotLocally('مين متأخر؟', EMPTY_BOT_CONTEXT, emptyBook)?.answer.headline).toContain(
      'ما في ديون متأخرة',
    );
    expect(answerBotLocally('مين له عندي فلوس؟', EMPTY_BOT_CONTEXT, emptyBook)?.answer.headline).toContain(
      'ما عليك',
    );
    expect(
      answerBotLocally('إجمالي الديون اللي لي', EMPTY_BOT_CONTEXT, emptyBook)?.answer.headline,
    ).toContain('ما لك');
  });
});
