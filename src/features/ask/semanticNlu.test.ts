import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { LedgerEntry, Party } from '../../domain/types';
import type { AskCashRow, AskData } from '../../lib/ask';
import { answerBotLocally, EMPTY_BOT_CONTEXT } from './botIntelligence';
import { editDistance, stemArabicWord } from './semanticNlu';

const TODAY = '2026-06-15';

function makeParty(overrides: Partial<Party> = {}): Party {
  return {
    id: 'p-1',
    name: 'أحمد',
    phone: null,
    isCustomer: true,
    isSupplier: false,
    archivedAt: null,
    createdAt: 1,
    ...overrides,
  };
}

function makeEntry(overrides: Partial<LedgerEntry> = {}): LedgerEntry {
  return {
    id: 'e-1',
    reference: 'D-000001',
    type: 'DEBT',
    partyId: 'p-1',
    side: 'RECEIVABLE',
    currency: 'EGP',
    amountMinor: minor(2_000_000),
    entryDate: '2026-06-01',
    dueDate: null,
    description: null,
    createdAt: 1,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'owner',
    purpose: '',
    ...overrides,
  };
}

function makeRow(overrides: Partial<AskCashRow> = {}): AskCashRow {
  return {
    kind: 'EXPENSE',
    category: 'بضاعة ومخزون',
    currency: 'EGP',
    amountMinor: minor(100_000),
    dateIso: TODAY,
    note: null,
    party: null,
    cancelled: false,
    ...overrides,
  };
}

function makeBook(): AskData {
  return {
    today: TODAY,
    displayCurrency: 'EGP',
    parties: [
      makeParty({ id: 'p-ahmed', name: 'أحمد' }),
      makeParty({ id: 'p-salem', name: 'سالم العتيبي' }),
      makeParty({ id: 'p-ali', name: 'علي', isCustomer: false, isSupplier: true }),
    ],
    entries: [
      // Ahmed owes us 20,000 EGP (overdue on 2026-06-10)
      makeEntry({
        id: 'd-ahmed',
        partyId: 'p-ahmed',
        side: 'RECEIVABLE',
        amountMinor: minor(2_000_000),
        dueDate: '2026-06-10',
      }),
      // We owe Ali 30,000 EGP
      makeEntry({
        id: 'd-ali',
        partyId: 'p-ali',
        side: 'PAYABLE',
        amountMinor: minor(3_000_000),
      }),
    ],
    cashRows: [
      // This month (June 1..15 = 15 elapsed days):
      // Income: 30,000 EGP (20,000 + 10,000 today)
      makeRow({ kind: 'INCOME', category: 'مبيعات', amountMinor: minor(2_000_000), dateIso: '2026-06-05' }),
      makeRow({ kind: 'INCOME', category: 'مبيعات', amountMinor: minor(1_000_000), dateIso: TODAY }),
      // Expenses: 15,000 EGP (12,000 goods + 3,000 transport) => daily avg = 1,000 EGP/day, net = +15,000 (50% profit, 50% expense ratio)
      makeRow({
        kind: 'EXPENSE',
        category: 'بضاعة ومخزون',
        amountMinor: minor(1_200_000),
        dateIso: '2026-06-08',
      }),
      makeRow({ kind: 'EXPENSE', category: 'مواصلات', amountMinor: minor(300_000), dateIso: '2026-06-12' }),
    ],
  };
}

describe('Arabic light-stemmer & bounded editDistance', () => {
  it('stems common Arabic prefixes and possessive/plural suffixes to core roots', () => {
    expect(stemArabicWord('مصروفاتي')).toBe('مصروف');
    expect(stemArabicWord('مصاريفنا')).toBe('مصاريف');
    expect(stemArabicWord('إيراداتنا')).toBe('ايراد');
    expect(stemArabicWord('المبيعات')).toBe('مبيع');
    expect(stemArabicWord('مديونياتي')).toBe('مديون');
    expect(stemArabicWord('المتأخرين')).toBe('متاخر');
  });

  it('computes bounded Levenshtein distance accurately for typos', () => {
    expect(editDistance('صندوق', 'صندوق', 1)).toBe(0);
    expect(editDistance('صندوف', 'صندوق', 1)).toBe(1);
    expect(editDistance('ديوت', 'ديون', 1)).toBe(1);
    expect(editDistance('احممد', 'احمد', 1)).toBe(1);
    expect(editDistance('مختلف', 'صندوق', 1)).toBeGreaterThan(1);
  });
});

describe('Root-level Semantic NLU via answerBotLocally', () => {
  it('tolerates realistic typing typos for cashbox, debts, expenses, and party names', () => {
    const book = makeBook();

    const boxTypo = answerBotLocally('كم في الصندوف؟', EMPTY_BOT_CONTEXT, book);
    expect(boxTypo?.topic).toBe('cashbox');
    expect(boxTypo?.answer.headline).toContain('15,000');

    const debtTypo = answerBotLocally('كم عندي ديوت؟', EMPTY_BOT_CONTEXT, book);
    expect(debtTypo?.topic).toBe('debts');
    expect(debtTypo?.answer.headline).toContain('20,000');
    expect(debtTypo?.answer.headline).toContain('30,000');

    const spentTypo = answerBotLocally('كم مصرروف هذا الشهر؟', EMPTY_BOT_CONTEXT, book);
    expect(spentTypo?.topic).toBe('expenses');
    expect(spentTypo?.answer.headline).toContain('15,000');

    const partyTypo = answerBotLocally('كم باقي عند احممد؟', EMPTY_BOT_CONTEXT, book);
    expect(partyTypo?.topic).toBe('party');
    expect(partyTypo?.matchedParty?.name).toBe('أحمد');
    expect(partyTypo?.answer.headline).toContain('20,000');
  });

  it('understands inflected & creative Arabic root phrasings', () => {
    const book = makeBook();

    const inflectedExp = answerBotLocally('مصاريفنا هذا الشهر', EMPTY_BOT_CONTEXT, book);
    expect(inflectedExp?.topic).toBe('expenses');
    expect(inflectedExp?.answer.headline).toContain('15,000');

    const inflectedInc = answerBotLocally('إيراداتنا اليوم', EMPTY_BOT_CONTEXT, book);
    expect(inflectedInc?.topic).toBe('income');
    expect(inflectedInc?.answer.headline).toContain('10,000');

    const inflectedDebt = answerBotLocally('مديونياتنا', EMPTY_BOT_CONTEXT, book);
    expect(inflectedDebt?.topic).toBe('debts');
    expect(inflectedDebt?.answer.headline).toContain('20,000');

    const catRoot = answerBotLocally('تكاليف المواصلات هذا الشهر', EMPTY_BOT_CONTEXT, book);
    expect(catRoot?.topic).toBe('category');
    expect(catRoot?.answer.headline).toContain('3,000');

    const owedToMe = answerBotLocally('كم لي ديون', EMPTY_BOT_CONTEXT, book);
    expect(owedToMe?.topic).toBe('debts');
    expect(owedToMe?.answer.headline).toContain('20,000');
  });

  it('computes daily averages, profit/expense ratios, and grounded financial health checks', () => {
    const book = makeBook();

    // 15,000 EGP across 15 days (June 1..15) = 1,000 EGP / day
    const avgExp = answerBotLocally('كم متوسط مصروفي اليومي هذا الشهر؟', EMPTY_BOT_CONTEXT, book);
    expect(avgExp?.topic).toBe('expenses');
    expect(avgExp?.answer.headline).toContain('1,000');

    // 30,000 EGP across 15 days = 2,000 EGP / day
    const avgInc = answerBotLocally('معدل دخلي اليومي هذا الشهر', EMPTY_BOT_CONTEXT, book);
    expect(avgInc?.topic).toBe('income');
    expect(avgInc?.answer.headline).toContain('2,000');

    // Net 15,000 / Income 30,000 = 50%
    const profitRatio = answerBotLocally('كم نسبة الربح هذا الشهر؟', EMPTY_BOT_CONTEXT, book);
    expect(profitRatio?.topic).toBe('net_summary');
    expect(profitRatio?.answer.headline).toContain('50%');

    // Expense 15,000 / Income 30,000 = 50%
    const expenseRatio = answerBotLocally('نسبة المصروف من الدخل هذا الشهر', EMPTY_BOT_CONTEXT, book);
    expect(expenseRatio?.topic).toBe('net_summary');
    expect(expenseRatio?.answer.headline).toContain('50%');

    // Health check: Net = +15,000 EGP -> positive surplus
    const health = answerBotLocally('وضعي كويس الشهر ده؟', EMPTY_BOT_CONTEXT, book);
    expect(health?.topic).toBe('net_summary');
    expect(health?.answer.headline).toContain('فائض');
    expect(health?.answer.headline).toContain('15,000');
  });

  it('understands English and Arabizi financial queries accurately', () => {
    const book = makeBook();

    const enBalance = answerBotLocally('what is my balance?', EMPTY_BOT_CONTEXT, book);
    expect(enBalance?.topic).toBe('cashbox');
    expect(enBalance?.answer.headline).toContain('15,000');

    const enSpent = answerBotLocally('how much did I spend this month?', EMPTY_BOT_CONTEXT, book);
    expect(enSpent?.topic).toBe('expenses');
    expect(enSpent?.answer.headline).toContain('15,000');

    const enIncome = answerBotLocally('income today', EMPTY_BOT_CONTEXT, book);
    expect(enIncome?.topic).toBe('income');
    expect(enIncome?.answer.headline).toContain('10,000');

    const enProfit = answerBotLocally('profit summary this month', EMPTY_BOT_CONTEXT, book);
    expect(enProfit?.topic).toBe('net_summary');
    expect(enProfit?.answer.headline).toContain('15,000');

    const enDebts = answerBotLocally('debts', EMPTY_BOT_CONTEXT, book);
    expect(enDebts?.topic).toBe('debts');
    expect(enDebts?.answer.headline).toContain('20,000');

    const enOverdue = answerBotLocally('overdue debts', EMPTY_BOT_CONTEXT, book);
    expect(enOverdue?.topic).toBe('overdue');
    expect(enOverdue?.answer.headline).toContain('20,000');

    const enAvg = answerBotLocally('average daily spend this month', EMPTY_BOT_CONTEXT, book);
    expect(enAvg?.topic).toBe('expenses');
    expect(enAvg?.answer.headline).toContain('1,000');

    const enMargin = answerBotLocally('profit margin this month', EMPTY_BOT_CONTEXT, book);
    expect(enMargin?.topic).toBe('net_summary');
    expect(enMargin?.answer.headline).toContain('50%');

    const arabiziBox = answerBotLocally('kam fel sando2', EMPTY_BOT_CONTEXT, book);
    expect(arabiziBox?.topic).toBe('cashbox');
    expect(arabiziBox?.answer.headline).toContain('15,000');

    const arabiziDebt = answerBotLocally('kam 3ndi doyon', EMPTY_BOT_CONTEXT, book);
    expect(arabiziDebt?.topic).toBe('debts');
    expect(arabiziDebt?.answer.headline).toContain('20,000');

    const arabiziSpent = answerBotLocally('kam saraft this month', EMPTY_BOT_CONTEXT, book);
    expect(arabiziSpent?.topic).toBe('expenses');
    expect(arabiziSpent?.answer.headline).toContain('15,000');
  });

  it('preserves strict guardrails against off-domain, unknown party, and bare pronoun queries', () => {
    const book = makeBook();

    expect(answerBotLocally('كيف حال السوق اليوم', EMPTY_BOT_CONTEXT, book)).toBeNull();
    expect(answerBotLocally('كم باقي عند خالد؟', EMPTY_BOT_CONTEXT, book)).toBeNull();
    expect(answerBotLocally('كم له عندي؟', EMPTY_BOT_CONTEXT, book)).toBeNull();

    // Party named «علي» must not hijack «كم علي ديون»
    const aliPayables = answerBotLocally('كم علي ديون', EMPTY_BOT_CONTEXT, book);
    expect(aliPayables?.topic).toBe('payables');
    expect(aliPayables?.answer.headline).toContain('30,000');
  });
});
