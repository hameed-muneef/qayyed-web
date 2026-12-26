import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { LedgerEntry, Party } from '../../domain/types';
import type { AskCashRow, AskData } from '../../lib/ask';
import { answerBotLocally, EMPTY_BOT_CONTEXT } from './botIntelligence';
import { dialectPeriodIn, normalizeDialect } from './dialectEngine';
import {
  clearLearnedPhrases,
  countLearnedPhrases,
  learnPhraseMapping,
  lookupLearnedPhrase,
} from './phraseMemory';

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
    entryDate: '2026-06-10',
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

function makeDialectBook(): AskData {
  return {
    today: TODAY,
    displayCurrency: 'EGP',
    parties: [
      makeParty({ id: 'p-ahmed', name: 'أحمد' }),
      makeParty({ id: 'p-sup', name: 'شركة النيل', isCustomer: false, isSupplier: true }),
    ],
    entries: [
      // Ahmed owes us 20,000 EGP
      makeEntry({ id: 'd1', partyId: 'p-ahmed', side: 'RECEIVABLE', amountMinor: minor(2_000_000) }),
      // We owe Al-Nile 5,000 EGP
      makeEntry({ id: 'd2', partyId: 'p-sup', side: 'PAYABLE', amountMinor: minor(500_000) }),
    ],
    cashRows: [
      // This month: Income 15,000 (10,000 from أحمد + 5,000 today)
      makeRow({
        kind: 'INCOME',
        category: 'مبيعات',
        amountMinor: minor(1_000_000),
        dateIso: '2026-06-10',
        party: 'أحمد',
      }),
      makeRow({
        kind: 'INCOME',
        category: 'مبيعات',
        amountMinor: minor(500_000),
        dateIso: TODAY,
        party: 'محل الأمل',
      }),
      // This month: Expense 6,000 (4,000 goods on June 10, 1,500 rent on June 12, 500 transport yesterday)
      makeRow({
        kind: 'EXPENSE',
        category: 'بضاعة ومخزون',
        amountMinor: minor(400_000),
        dateIso: '2026-06-10',
      }),
      makeRow({
        kind: 'EXPENSE',
        category: 'إيجار ومرافق',
        amountMinor: minor(150_000),
        dateIso: '2026-06-12',
      }),
      makeRow({ kind: 'EXPENSE', category: 'مواصلات', amountMinor: minor(50_000), dateIso: '2026-06-14' }),
      // Last month (May): Expense 3,000, Income 8,000
      makeRow({
        kind: 'EXPENSE',
        category: 'بضاعة ومخزون',
        amountMinor: minor(300_000),
        dateIso: '2026-05-15',
      }),
      makeRow({ kind: 'INCOME', category: 'مبيعات', amountMinor: minor(800_000), dateIso: '2026-05-20' }),
    ],
  };
}

function makeMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
  };
}

describe('dialectEngine — normalization & multi-dialect comprehension', () => {
  const data = makeDialectBook();

  it('normalizes dialect contractions, elongations, and polite filler prefixes', () => {
    expect(normalizeDialect('لو سمحت ورّيني كممم في الصندوق هالشهر؟')).toBe('كم في الصندوق هذا الشهر');
    expect(normalizeDialect('الشهر اللي طاف')).toBe('الشهر الماضي');
    expect(normalizeDialect('امبارح')).toBe('امس');
    expect(normalizeDialect('قديش معي مصاري')).toBe('كم معي فلوس');
    expect(dialectPeriodIn('شكثر صرفت هالشهر')).toBe('THIS_MONTH');
    expect(dialectPeriodIn('الشهر اللي طاف')).toBe('LAST_MONTH');
    expect(dialectPeriodIn('امبارح')).toBe('YESTERDAY');
  });

  it('answers «كم عندي ديون» and general debt phrases with BOTH receivables and payables', () => {
    for (const phrase of [
      'كم عندي ديون',
      'كممم عندي ديووون؟',
      'عندي كم دين؟',
      'وضع الديون',
      'الديون كلها',
      'كم سلف',
      'اللي لي واللي علي',
      'الناس عليها كام؟',
    ]) {
      const res = answerBotLocally(phrase, EMPTY_BOT_CONTEXT, data);
      expect(res, `Failed on phrase: ${phrase}`).not.toBeNull();
      expect(res?.topic).toBe('debts');
      const fullText = `${res?.answer.headline ?? ''}\n${(res?.answer.lines ?? []).join('\n')}`;
      expect(fullText).toContain('20,000'); // Ahmed owes us
      expect(fullText).toContain('5,000'); // We owe Al-Nile
    }

    // Receivable-specific semantic combinations («كم لي ديون», «كم لي فلوس», «كم باقي لي», «كم لنا ديون»)
    for (const phrase of ['كم لي ديون', 'ديون لي', 'كم لي فلوس', 'كم باقي لي', 'كم لنا ديون', 'كم لي']) {
      const res = answerBotLocally(phrase, EMPTY_BOT_CONTEXT, data);
      expect(res, `Receivable failed on: ${phrase}`).not.toBeNull();
      expect(res?.topic).toBe('debts');
      expect(res?.answer.headline).toContain('20,000');
    }

    // Payable-specific semantic combinations — even when a party is literally named «علي»!
    const dataWithAli: AskData = {
      ...data,
      parties: [
        ...data.parties,
        makeParty({ id: 'p-ali', name: 'علي', isCustomer: false, isSupplier: true }),
      ],
    };
    for (const phrase of ['كم علي ديون', 'كم علينا ديون', 'كم للموردين', 'كم للناس عندي']) {
      const res = answerBotLocally(phrase, EMPTY_BOT_CONTEXT, dataWithAli);
      expect(res, `Payable failed on: ${phrase}`).not.toBeNull();
      expect(res?.topic).toBe('payables');
      expect(res?.answer.headline).toContain('5,000');
    }
  });

  it('understands Gulf, Egyptian, Yemeni, Levantine, Maghrebi, and MSA phrasing', () => {
    // Expenses this month = 6,000
    for (const q of [
      'صرفت كام الشهر ده؟',
      'شكثر صرفت هالشهر؟',
      'قديش صرفت هالشهر؟',
      'شحال صرفت هذا الشهر؟',
      'بدي أعرف كم صرفت هذا الشهر',
      'إجمالي المصروفات هذا الشهر',
    ]) {
      const res = answerBotLocally(q, EMPTY_BOT_CONTEXT, data);
      expect(res, `Expenses failed on: ${q}`).not.toBeNull();
      expect(res?.answer.headline).toContain('6,000');
    }

    // Expenses yesterday = 500
    expect(answerBotLocally('امبارح صرفت كام؟', EMPTY_BOT_CONTEXT, data)?.answer.headline).toContain('500');

    // Expenses last month = 3,000
    expect(answerBotLocally('كم صرفت الشهر اللي طاف؟', EMPTY_BOT_CONTEXT, data)?.answer.headline).toContain(
      '3,000',
    );

    // Income this month = 15,000
    for (const q of [
      'الدخل كام الشهر ده؟',
      'شو دخلي هالشهر؟',
      'إجمالي الإيرادات هذا الشهر',
      'وريني مبيعات هالشهر',
    ]) {
      const res = answerBotLocally(q, EMPTY_BOT_CONTEXT, data);
      expect(res, `Income failed on: ${q}`).not.toBeNull();
      expect(res?.answer.headline).toContain('15,000');
    }

    // Cashbox = 15,000 + 8,000 - 6,000 - 3,000 = 14,000
    for (const q of [
      'قد إيه في الصندوق؟',
      'جم في الصندوق؟',
      'أديش معي مصاري؟',
      'شحال عندي فلوس؟',
      'الرصيد المتاح',
      'لو سمحت ورّيني كم بالدرج',
    ]) {
      const res = answerBotLocally(q, EMPTY_BOT_CONTEXT, data);
      expect(res, `Cashbox failed on: ${q}`).not.toBeNull();
      expect(res?.answer.headline).toContain('14,000');
    }

    // Top expense in dialect word order = بضاعة ومخزون (4,000)
    const topEgy = answerBotLocally('أكبر بند صرفت عليه إيه؟', EMPTY_BOT_CONTEXT, data);
    expect(topEgy?.answer.headline).toContain('بضاعة ومخزون');
    expect(topEgy?.answer.headline).toContain('4,000');
  });

  it('computes complex analytical plans locally (comparisons, counts, busiest day, lowest category, top customer)', () => {
    // Period comparison: this month 6,000 vs last month 3,000
    const cmp = answerBotLocally('قارن صرف هذا الشهر بالشهر الماضي', EMPTY_BOT_CONTEXT, data);
    expect(cmp).not.toBeNull();
    expect(cmp?.answer.headline).toContain('6,000');
    expect(cmp?.answer.lines.join(' ')).toContain('3,000');

    // Transaction count this month: 5 rows (2 income + 3 expense)
    const cnt = answerBotLocally('كم عدد الحركات هذا الشهر؟', EMPTY_BOT_CONTEXT, data);
    expect(cnt).not.toBeNull();
    expect(cnt?.answer.headline).toContain('5');

    // Busiest spending day this month: 2026-06-10 (4,000)
    const busyDay = answerBotLocally('أي يوم صرفت فيه أكثر هذا الشهر؟', EMPTY_BOT_CONTEXT, data);
    expect(busyDay).not.toBeNull();
    expect(busyDay?.answer.headline).toContain('2026-06-10');

    // Lowest spending category this month: مواصلات (500)
    const lowCat = answerBotLocally('أقل بند صرفت عليه هذا الشهر؟', EMPTY_BOT_CONTEXT, data);
    expect(lowCat).not.toBeNull();
    expect(lowCat?.answer.headline).toContain('مواصلات');

    // Top customer by sales this month: أحمد (10,000)
    const topCust = answerBotLocally('مين أكثر عميل اشترى مني؟', EMPTY_BOT_CONTEXT, data);
    expect(topCust).not.toBeNull();
    expect(topCust?.answer.headline).toContain('أحمد');
  });

  it('keeps strict off-domain guardrails intact', () => {
    expect(answerBotLocally('كيف حال السوق اليوم', EMPTY_BOT_CONTEXT, data)).toBeNull();
    expect(answerBotLocally('كم باقي عند خالد؟', EMPTY_BOT_CONTEXT, data)).toBeNull();
  });
});

describe('phraseMemory — local on-device phrase learning', () => {
  it('learns custom dialect mappings, looks them up normalized, and clears cleanly', () => {
    const storage = makeMemoryStorage();
    expect(countLearnedPhrases(storage)).toBe(0);

    const saved = learnPhraseMapping('الحصالة فيها كم؟', 'كم في الصندوق؟', storage);
    expect(saved).toBe(true);
    expect(countLearnedPhrases(storage)).toBe(1);

    // Matches even with different hamza/punctuation/elongation
    expect(lookupLearnedPhrase('الحصاله فيها كام', storage)).toBe('كم في الصندوق؟');

    // Refuses empty or self-mapping
    expect(learnPhraseMapping('كم في الصندوق؟', 'كم في الصندوق؟', storage)).toBe(false);

    clearLearnedPhrases(storage);
    expect(countLearnedPhrases(storage)).toBe(0);
    expect(lookupLearnedPhrase('الحصالة فيها كم؟', storage)).toBeNull();
  });
});
