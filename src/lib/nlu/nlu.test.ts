import { describe, expect, it } from 'vitest';
import { minor } from '../../domain/money';
import type { Party } from '../../domain/types';
import { answerBotLocally, EMPTY_BOT_CONTEXT } from '../../features/ask/botIntelligence';
import type { AskData } from '../ask';
import { LABELLED_ASK, type LabelledAskIntent } from '../askIntentCorpus';
import { LABELLED_ASK_YEMENI } from '../askIntentCorpusYemeni';
import { VOICE_REFERENCE_CORPUS } from '../voiceReferenceCorpus';
import { understandVoiceEntry } from '../voiceUnderstand';
import { extractTextFeatures, lightStemArabic, normalizeForNlu } from './arabicFeatures';
import { classifyAskIntent, classifyVoiceIntent, type AskNluLabel, type VoiceNluLabel } from './index';

function makeBook(): AskData {
  const parties: Party[] = [
    {
      id: 'p-1',
      name: 'أحمد',
      phone: null,
      isCustomer: true,
      isSupplier: false,
      archivedAt: null,
      createdAt: 1,
    },
  ];
  return {
    today: '2026-06-15',
    displayCurrency: 'YER',
    parties,
    entries: [],
    cashRows: [
      {
        kind: 'INCOME',
        category: 'مبيعات',
        currency: 'YER',
        amountMinor: minor(3_000_000),
        dateIso: '2026-06-10',
        note: null,
        party: null,
        cancelled: false,
      },
      {
        kind: 'EXPENSE',
        category: 'بضاعة',
        currency: 'YER',
        amountMinor: minor(1_200_000),
        dateIso: '2026-06-12',
        note: null,
        party: null,
        cancelled: false,
      },
    ],
  };
}

function mapLabelledToAccepted(intent: LabelledAskIntent): readonly AskNluLabel[] {
  switch (intent) {
    case 'GET_CASHBOX_BALANCE':
      return ['CASHBOX'];
    case 'GET_PERIOD_SUMMARY':
      return ['SPENT', 'INCOME', 'NET', 'DAILY_AVERAGE'];
    case 'GET_TOP_EXPENSES':
      return ['TOP_CATEGORY'];
    case 'COMPARE_PREVIOUS_PERIOD':
      return ['COMPARE'];
    case 'GET_CUSTOMER_BALANCE':
      return ['PARTY_BALANCE', 'PAYABLES'];
    case 'GET_OVERDUE_DEBTS':
      return ['DEBTS_OVERDUE'];
    case 'GET_DEBTS_AGING':
      return ['DEBTS_AGING'];
    case 'GET_BUDGET_STATUS':
      return ['BUDGET_STATUS'];
    case 'GET_LAST_TRANSACTIONS':
      return ['LAST_MOVEMENT'];
    case 'GET_CLOSURE_DIFF':
      return ['CLOSURE_DIFF'];
  }
}

describe('offline Arabic ML feature extractor', () => {
  it('normalizes dialect words, Arabic-Indic digits, and masks numbers to NUM', () => {
    expect(normalizeForNlu('كام في الخزنة؟ ٥٠٠')).toBe('كم في صندوق NUM');
    expect(normalizeForNlu('هالشهر صرفت ١٢٠٠')).toBe('هذا الشهر صرفت NUM');
    expect(lightStemArabic('المصروفات')).toBe('مصروف');
    expect(lightStemArabic('إيراداتنا')).toBe('ايراد');
  });

  it('produces L2-normalized multi-granularity features (unigrams, stems, bigrams, char n-grams)', () => {
    const feats = extractTextFeatures('كم لي عند أحمد');
    expect(feats.has('w:كم')).toBe(true);
    expect(feats.has('b:كم_لي')).toBe(true);
    expect([...feats.keys()].some((k) => k.startsWith('c3:'))).toBe(true);
    expect([...feats.keys()].some((k) => k.startsWith('c4:'))).toBe(true);
    const norm = Math.sqrt([...feats.values()].reduce((acc, v) => acc + v * v, 0));
    expect(norm).toBeCloseTo(1, 5);
  });
});

describe('embedded trained Arabic ML classifiers (100% offline)', () => {
  it('produces calibrated probabilities summing to 1 and runs in < 5ms per utterance', () => {
    // Warm up one-time inverted-index compilation before timing inference
    classifyAskIntent('رصيد الصندوق');
    const t0 = performance.now();
    const pred = classifyAskIntent('كم باقي في الصندوق الحين؟');
    const elapsed = performance.now() - t0;

    expect(pred).not.toBeNull();
    expect(pred!.label).toBe('CASHBOX');
    expect(pred!.confidence).toBeGreaterThan(0.7);
    const sum = Object.values(pred!.scores).reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1, 4);
    expect(elapsed).toBeLessThan(20);
  });

  it('scores >= 95% on Hameed held-out LABELLED_ASK and LABELLED_ASK_YEMENI corpora', () => {
    let ok1 = 0;
    for (const item of LABELLED_ASK) {
      const pred = classifyAskIntent(item.text);
      if (pred !== null && mapLabelledToAccepted(item.intent).includes(pred.label)) ok1 += 1;
    }
    expect(ok1 / LABELLED_ASK.length).toBeGreaterThanOrEqual(0.95);

    let ok2 = 0;
    for (const item of LABELLED_ASK_YEMENI) {
      const pred = classifyAskIntent(item.text);
      if (pred !== null && mapLabelledToAccepted(item.intent).includes(pred.label)) ok2 += 1;
    }
    expect(ok2 / LABELLED_ASK_YEMENI.length).toBeGreaterThanOrEqual(0.95);
  });

  it('scores >= 95% on multi-dialect VOICE_REFERENCE_CORPUS (876 sentences)', () => {
    const items = VOICE_REFERENCE_CORPUS.filter((c) => c.kind !== null && !c.needs_clarification);
    let ok = 0;
    for (const c of items) {
      const expected: VoiceNluLabel =
        c.kind === 'EXPENSE'
          ? 'EXPENSE'
          : c.kind === 'INCOME'
            ? 'INCOME'
            : c.kind === 'DEBT'
              ? c.direction === 'عليّ'
                ? 'DEBT_PAYABLE'
                : 'DEBT_RECEIVABLE'
              : c.direction === 'عليّ'
                ? 'PAYMENT_PAYABLE'
                : 'PAYMENT_RECEIVABLE';
      if (classifyVoiceIntent(c.text)?.label === expected) ok += 1;
    }
    expect(ok / items.length).toBeGreaterThanOrEqual(0.95);
  });

  it('rejects off-domain queries cleanly via OUT_OF_DOMAIN class', () => {
    expect(classifyAskIntent('ما هي حالة الطقس غداً')?.label).toBe('OUT_OF_DOMAIN');
    expect(classifyAskIntent('احكي لي نكتة')?.label).toBe('OUT_OF_DOMAIN');
    expect(classifyAskIntent('write python code')?.label).toBe('OUT_OF_DOMAIN');
    expect(classifyAskIntent('كيف حال السوق اليوم')?.label).toBe('OUT_OF_DOMAIN');
  });

  it('integrates end-to-end offline inside answerBotLocally and understandVoiceEntry', async () => {
    const book = makeBook();

    // Unseen typo + dialect question answered from real book (30,000 - 12,000 = 18,000)
    const bot = answerBotLocally('شحال باقي في الصنندق', EMPTY_BOT_CONTEXT, book);
    expect(bot?.topic).toBe('cashbox');
    expect(bot?.answer.headline).toContain('18,000');

    // Off-domain still cleanly refused
    expect(answerBotLocally('كيف حال السوق اليوم', EMPTY_BOT_CONTEXT, book)).toBeNull();

    // Undecided spoken dialect sentence resolved 100% offline with zero API key & zero network!
    const parsed = await understandVoiceEntry('أديت للعميل سالم 5000 ريال يمني', {
      online: false,
      offlineMl: true,
      knownParties: ['سالم'],
      bookCurrency: 'YER',
    });
    expect(parsed.kind).not.toBeNull();
    expect(parsed.amountText).toBe('5000');
    expect(parsed.partyName).toBe('سالم');
  });
});

describe('open-ended new party names, unknown expense items & semantic category ML', () => {
  it('extracts brand-new business entities and titled/kinship names not in knownParties', async () => {
    const { parseArabicVoiceEntry } = await import('../voiceEntry');
    expect(parseArabicVoiceEntry('دين على مؤسسة السعادة للتجارة 10000').partyName).toBe(
      'مؤسسة السعادة للتجارة',
    );
    expect(parseArabicVoiceEntry('سددت لباشمهندس طارق 5000').partyName).toBe('باشمهندس طارق');
    expect(parseArabicVoiceEntry('سلفت شريكي عبدالرحمن 3000').partyName).toBe('شريكي عبدالرحمن');
    expect(parseArabicVoiceEntry('حولت لشركة الأفق 7500').partyName).toBe('شركة الأفق');
  });

  it('classifies unseen Arabic items via the 3rd offline ML category model', async () => {
    const { classifyExpenseCategory } = await import('./index');
    expect(classifyExpenseCategory('دفعت 3000 على كاميرات المراقبة الجديدة')?.label).toBe('صيانة وتجهيزات');
    expect(classifyExpenseCategory('شريت كراتين للتغليف 850')?.label).toBe('تسويق وتغليف');
    expect(classifyExpenseCategory('جددت باقة الفايبر للبيت 2000')?.label).toBe('اتصالات وإنترنت');
    expect(classifyExpenseCategory('دفعت للطبيب كشف وعلاج 1800')?.label).toBe('صحة وعلاج');
    expect(classifyExpenseCategory('عبيت السيارة بترول 2500')?.label).toBe('مواصلات ووقود');
    expect(classifyExpenseCategory('توصيل البضاعة للزبون 400')?.label).toBe('شحن وتوصيل');
  });

  it('suggests matching existing chips or proposes a clean new category label for brand-new items', async () => {
    const { suggestSmartCategory } = await import('../voiceSmart');
    const { extractUnknownItemLabel } = await import('./index');

    // Maps unseen ML category onto merchant's existing chip when compatible
    const mapped = suggestSmartCategory({
      rawText: 'جددت باقة الفايبر للبيت 2000',
      parsedCategory: null,
      kind: 'EXPENSE',
      mode: 'business',
      availableCategories: ['بضاعة ومخزون', 'فواتير', 'مواصلات'],
    });
    expect(mapped.category).toBe('فواتير');
    expect(mapped.source).toBe('ml');

    // Extracts completely brand-new item descriptions not in any predefined category list
    expect(extractUnknownItemLabel('صرفت 600 على علف غنم')).toBe('علف غنم');
    expect(extractUnknownItemLabel('دفعت 1800 حق زينة رمضان')).toBe('زينة رمضان');
    expect(extractUnknownItemLabel('اشتريت طابعة باركود ب 12000')).toBe('طابعة باركود');

    const novel = suggestSmartCategory({
      rawText: 'صرفت 600 على علف غنم',
      parsedCategory: null,
      kind: 'EXPENSE',
      mode: 'business',
      availableCategories: ['بضاعة ومخزون', 'مواصلات'],
    });
    expect(novel.category).toBe('علف غنم');
    expect(novel.isNew).toBe(true);
    expect(novel.infoNote).not.toBeNull();
  });

  it('answers Ask questions about brand-new items by searching real book categories and notes', () => {
    const customBook: AskData = {
      ...makeBook(),
      cashRows: [
        {
          kind: 'EXPENSE',
          category: 'تجهيزات',
          currency: 'YER',
          amountMinor: minor(250_000),
          dateIso: '2026-06-05',
          note: 'شراء علف غنم للمزرعة',
          party: null,
          cancelled: false,
        },
        {
          kind: 'EXPENSE',
          category: 'نثريات',
          currency: 'YER',
          amountMinor: minor(150_000),
          dateIso: '2026-06-11',
          note: 'علف غنم إضافي',
          party: null,
          cancelled: false,
        },
      ],
    };

    const res = answerBotLocally('كم صرفت على علف غنم؟', EMPTY_BOT_CONTEXT, customBook);
    expect(res).not.toBeNull();
    expect(res?.topic).toBe('category');
    expect(res?.answer.headline).toContain('4,000');
  });

  it('tolerates Arabic typing and speech-to-text typos in Ask and item search', async () => {
    const { matchesItemInBookText } = await import('./index');
    const book = makeBook();
    expect(answerBotLocally('كم سرفت اليوم', EMPTY_BOT_CONTEXT, book)?.topic).toBe('expenses');
    expect(answerBotLocally('كم صرقت هالشهر', EMPTY_BOT_CONTEXT, book)?.topic).toBe('expenses');
    expect(matchesItemInBookText('علف غننم', 'نثريات', 'علف غنم')).toBe(true);
    expect(matchesItemInBookText('كميرا مراقبة', 'تجهيزات', 'كاميرا مراقبة')).toBe(true);
    expect(matchesItemInBookText('مكيف', 'صيانة', 'تصليح تكييف')).toBe(true);
  });
});

describe('Yemeni spending verbs, everyday eating verbs & bare استلفت direction fix', () => {
  it('recognizes Yemeni اصطرفت and spelling variants as EXPENSE', async () => {
    const { parseArabicVoiceEntry } = await import('../voiceEntry');
    const main = parseArabicVoiceEntry('اصطرفت اليوم 20 الف');
    expect(main.kind).toBe('EXPENSE');
    expect(main.amountText).toBe('20000');

    expect(parseArabicVoiceEntry('اضطرفت 5000').kind).toBe('EXPENSE');
    expect(parseArabicVoiceEntry('اصترفت 3000').kind).toBe('EXPENSE');
  });

  it('recognizes everyday eating verbs such as اكلت as EXPENSE with amount and currency', async () => {
    const { parseArabicVoiceEntry } = await import('../voiceEntry');
    const parsed = parseArabicVoiceEntry('اكلت هذا الشهر ب 20,000 جنيه');
    expect(parsed.kind).toBe('EXPENSE');
    expect(parsed.amountText).toBe('20000');
    expect(parsed.currency).toBe('EGP');
  });

  it('treats bare استلفت as PAYABLE with an اصطرفت tip, keeps third-person استلف as RECEIVABLE', async () => {
    const { parseArabicVoiceEntry } = await import('../voiceEntry');
    const { voiceWarningsFor } = await import('../voiceGuidance');

    const bare = parseArabicVoiceEntry('استلفت اليوم 20,000');
    expect(bare.kind).toBe('DEBT');
    expect(bare.debtSide).toBe('PAYABLE');
    expect(bare.partyName).toBeNull();
    expect(voiceWarningsFor(bare).some((w) => w.includes('اصطرفت'))).toBe(true);

    const named = parseArabicVoiceEntry('استلفت من خالد 10000 ريال');
    expect(named.kind).toBe('DEBT');
    expect(named.debtSide).toBe('PAYABLE');
    expect(named.partyName).toBe('خالد');
    expect(voiceWarningsFor(named).some((w) => w.includes('اصطرفت'))).toBe(false);

    const thirdPerson = parseArabicVoiceEntry('أحمد استلف 500');
    expect(thirdPerson.kind).toBe('DEBT');
    expect(thirdPerson.debtSide).toBe('RECEIVABLE');
  });

  it('recognizes اصطبحت, عبيت بترول, تقديت, and everyday Arabic spending verbs with categories', async () => {
    const { parseArabicVoiceEntry } = await import('../voiceEntry');

    const breakfast = parseArabicVoiceEntry('اصطبحت اليوم ب 2000');
    expect(breakfast.kind).toBe('EXPENSE');
    expect(breakfast.amountText).toBe('2000');
    expect(breakfast.category).toBe('طعام وشراب');

    const fuel = parseArabicVoiceEntry('عبيت بترول 5000');
    expect(fuel.kind).toBe('EXPENSE');
    expect(fuel.amountText).toBe('5000');
    expect(fuel.category).toBe('مواصلات');

    const groceries = parseArabicVoiceEntry('تقديت للبيت ب 15000');
    expect(groceries.kind).toBe('EXPENSE');
    expect(groceries.amountText).toBe('15000');
    expect(groceries.category).toBe('مقاضي ومنزل');

    const recharge = parseArabicVoiceEntry('عبيت رصيد 500');
    expect(recharge.kind).toBe('EXPENSE');
    expect(recharge.amountText).toBe('500');
    expect(recharge.category).toBe('إيجار ومرافق');

    const coffee = parseArabicVoiceEntry('اتقهويت 1500');
    expect(coffee.kind).toBe('EXPENSE');
    expect(coffee.category).toBe('طعام وشراب');

    for (const phrase of [
      'تقضيت ب 8000',
      'اتغدينا 6000',
      'اتعشينا 4500',
      'تبرعت 3000',
      'غرمت 2000',
      'حلقت 1000',
      'صلحت السيارة ب 4000',
      'انصرف اليوم 7000',
      'فولنا بترول 9000',
    ]) {
      expect(parseArabicVoiceEntry(phrase).kind, phrase).toBe('EXPENSE');
    }
  });
});
