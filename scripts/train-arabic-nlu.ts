/**
 * Build-time training & evaluation pipeline for Qayyed's offline Arabic ML intent classifiers.
 *
 * Run: `npx tsx scripts/train-arabic-nlu.ts`
 *
 * Produces three compact quantized sparse JSON models (zero runtime dependencies, 100% offline):
 *  - `src/lib/nlu/askIntentModel.json`      (16 classes: 15 financial intents + OUT_OF_DOMAIN refusal)
 *  - `src/lib/nlu/voiceIntentModel.json`    (6 classes: EXPENSE, INCOME, DEBT/PAYMENT × RECEIVABLE/PAYABLE)
 *  - `src/lib/nlu/categoryIntentModel.json` (14 classes: semantic merchant & personal categories)
 *
 * Evaluates strictly WITHOUT data leakage:
 *  - Held-out 20% validation split from generated multi-dialect data
 *  - Hameed's verbatim unseen `LABELLED_ASK` (154 sentences) & `LABELLED_ASK_YEMENI` (105 sentences)
 *  - Multi-dialect `voiceReferenceCorpus` (888 sentences)
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { LABELLED_ASK, type LabelledAskIntent } from '../src/lib/askIntentCorpus';
import { LABELLED_ASK_YEMENI } from '../src/lib/askIntentCorpusYemeni';
import { compileClassifier, trainQuantizedModel, type TrainExample } from '../src/lib/nlu/linearClassifier';
import { VOICE_REFERENCE_CORPUS } from '../src/lib/voiceReferenceCorpus';

export const ASK_NLU_LABELS = [
  'CASHBOX',
  'SPENT',
  'INCOME',
  'NET',
  'TOP_CATEGORY',
  'COMPARE',
  'PARTY_BALANCE',
  'DEBTS_OVERDUE',
  'DEBTS_AGING',
  'BUDGET_STATUS',
  'LAST_MOVEMENT',
  'CLOSURE_DIFF',
  'ALL_DEBTS',
  'PAYABLES',
  'DAILY_AVERAGE',
  'OUT_OF_DOMAIN',
] as const;

export type AskNluLabel = (typeof ASK_NLU_LABELS)[number];

export const VOICE_NLU_LABELS = [
  'EXPENSE',
  'INCOME',
  'DEBT_RECEIVABLE',
  'DEBT_PAYABLE',
  'PAYMENT_RECEIVABLE',
  'PAYMENT_PAYABLE',
] as const;

export type VoiceNluLabel = (typeof VOICE_NLU_LABELS)[number];

export const CATEGORY_NLU_LABELS = [
  'طعام وشراب',
  'مواصلات ووقود',
  'إيجار وسكن',
  'فواتير وخدمات',
  'اتصالات وإنترنت',
  'بضاعة ومخزون',
  'صيانة وتجهيزات',
  'رواتب وعمالة',
  'تسويق وتغليف',
  'شحن وتوصيل',
  'صحة وعلاج',
  'تعليم واشتراكات',
  'مبيعات',
  'أخرى',
] as const;

export type CategoryNluLabel = (typeof CATEGORY_NLU_LABELS)[number];

// Deterministic RNG for reproducible datasets & splits
function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = makeRng(20261228);

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)]!;
}

const PHONETIC_SLIPS: readonly (readonly [string, string])[] = [
  ['ص', 'س'],
  ['س', 'ص'],
  ['ض', 'د'],
  ['ط', 'ت'],
  ['ظ', 'ذ'],
  ['ذ', 'ز'],
  ['ث', 'ت'],
  ['ق', 'ك'],
];

/** Realistic Arabic typing & speech-to-text noise (drop / swap / duplicate / phonetic slip). */
function injectTypo(sentence: string): string {
  const words = sentence.split(' ');
  const candidates = words
    .map((w, i) => ({ w, i }))
    .filter(({ w }) => w.length >= 4 && /^[\u0621-\u064A]+$/.test(w));
  if (candidates.length === 0) return sentence;
  const target = pick(candidates);
  const w = target.w;
  const mode = Math.floor(rng() * 4);
  const pos = 1 + Math.floor(rng() * Math.max(1, w.length - 2));
  let mutated = w;
  if (mode === 0) {
    mutated = w.slice(0, pos) + w.slice(pos + 1);
  } else if (mode === 1 && pos + 1 < w.length) {
    mutated = w.slice(0, pos) + w[pos + 1]! + w[pos]! + w.slice(pos + 2);
  } else if (mode === 2) {
    mutated = w.slice(0, pos) + w[pos]! + w.slice(pos);
  } else {
    const matching = PHONETIC_SLIPS.filter(([from]) => w.includes(from));
    if (matching.length > 0) {
      const [from, to] = pick(matching);
      mutated = w.replace(from, to);
    } else {
      mutated = w.slice(0, pos) + w[pos]! + w.slice(pos);
    }
  }
  const out = [...words];
  out[target.i] = mutated;
  return out.join(' ');
}

const PERIOD_SUFFIXES = [
  '',
  'اليوم',
  'أمس',
  'هذا الأسبوع',
  'الأسبوع الماضي',
  'هذا الشهر',
  'هالشهر',
  'الشهر ده',
  'الشهر الماضي',
  'الشهر اللي فات',
  'هذه السنة',
  'السنة دي',
  'من بداية الشهر',
  'الحين',
  'دلوقتي',
  'هلق',
  'الان',
] as const;

const POLITE_PREFIXES = [
  '',
  'وريني',
  'اعرض',
  'عطني',
  'هات لي',
  'لو سمحت',
  'ممكن',
  'عايز اعرف',
  'بدي اعرف',
  'ابي اعرف',
  'بغيت اعرف',
  'أبغى أعرف',
  'قول لي',
  'قل لي',
  'بشوف',
] as const;

const PARTY_NAMES = [
  'أحمد',
  'محمد',
  'سالم',
  'خالد',
  'علي',
  'حسن',
  'عمر',
  'فهد',
  'سعيد',
  'يوسف',
  'طارق',
  'ماجد',
  'فيصل',
  'راشد',
  'عبدالله',
  'سعود',
  'عبده',
  'صالح',
  'محمود',
  'مبارك',
  'ناصر',
  'ابو أحمد',
  'ابو فهد',
  'ابو محمد',
  'ابو علي',
  'ابو بندر',
  'ابو يوسف',
  'عم علي',
  'شركة النيل',
  'مؤسسة النور',
  'التاجر سالم',
  'عبدالرحمن',
  'ابراهيم',
  'اسماعيل',
  'مصطفى',
  'حسام',
  'وليد',
  'أمين',
  'زياد',
  'رامي',
  'بلال',
  'عادل',
  'مكتب الأمانة',
  'متجر الخير',
  'معرض الهدى',
  'شركة الأفق',
  'مؤسسة السعادة',
  'أخوي عمر',
  'شريكي عادل',
  'باشمهندس طارق',
  'الدكتور خالد',
  'الحاج ابراهيم',
] as const;

const CATEGORIES = [
  'الأكل',
  'الطعام',
  'المواصلات',
  'البنزين',
  'الإيجار',
  'الكهرباء',
  'الفواتير',
  'البضاعة',
  'المقاضي',
  'المحل',
  'البيت',
  'الرواتب',
  'الصيانة',
  'الاتصالات',
  'الشحن',
  'التغليف',
  'الإعلانات',
  'الإنترنت',
  'الصحة',
] as const;

const ITEMS = [
  'بنزين',
  'ديزل',
  'مقاضي',
  'بضاعة',
  'إيجار',
  'كهرباء',
  'ماء',
  'قهوة',
  'غداء',
  'فطور',
  'عشاء',
  'خضار',
  'بقالة',
  'شحن',
  'انترنت',
  'مواصلات',
  'أغراض المحل',
  'فواتير',
  'صيانة',
  'رواتب',
  'نقل',
  'كاميرا مراقبة',
  'طابعة باركود',
  'تصليح مكيف',
  'كراتين تغليف',
  'أكياس مطبوعة',
  'اشتراك نت',
  'توصيل طلبية',
  'دواء',
  'أتعاب محامي',
  'قرطاسية',
  'لوحة إعلان',
  'تغيير زيت',
  'بطارية سيارة',
  'اسطوانة غاز',
] as const;

const AMOUNTS = [
  '50',
  '100',
  '250',
  '500',
  '750',
  '1000',
  '1500',
  '2000',
  '3500',
  '5000',
  '10000',
  '25000',
  '٥٠٠',
  '١٢٠٠',
  'ألفين',
  'خمسة آلاف',
  'ثلاث آلاف',
] as const;

const CURRENCIES = [
  '',
  'ريال',
  'ريال يمني',
  'ريال سعودي',
  'درهم',
  'جنيه',
  'دولار',
  'دينار',
  'ر.س',
  'ر.ي',
] as const;

function expandSeeds(
  label: AskNluLabel,
  seeds: readonly string[],
  withPeriods = false,
  withTypos = true,
  typoCount = 30,
): TrainExample<AskNluLabel>[] {
  const out: TrainExample<AskNluLabel>[] = [];
  const seen = new Set<string>();
  const push = (text: string) => {
    const t = text.replace(/\s+/g, ' ').trim();
    if (t === '' || seen.has(t)) return;
    seen.add(t);
    out.push({ text: t, label });
  };

  for (const s of seeds) {
    push(s);
    // Add polite prefix variations
    for (let i = 0; i < 2; i += 1) {
      const pre = pick(POLITE_PREFIXES);
      if (pre !== '' && !s.startsWith(pre) && /^[أ-ي]/.test(s)) {
        push(`${pre} ${s}`);
      }
    }
    if (withPeriods) {
      for (let i = 0; i < 2; i += 1) {
        const per = pick(PERIOD_SUFFIXES);
        if (per !== '' && !s.includes(per) && /^[أ-ي]/.test(s)) {
          push(`${s} ${per}`);
        }
      }
    }
  }

  // Add realistic Arabic typos
  if (withTypos) {
    const arabicSeeds = seeds.filter((s) => /[\u0621-\u064A]/.test(s));
    for (let i = 0; i < typoCount && arabicSeeds.length > 0; i += 1) {
      push(injectTypo(pick(arabicSeeds)));
    }
  }

  return out;
}

function buildAskTrainingData(): TrainExample<AskNluLabel>[] {
  const data: TrainExample<AskNluLabel>[] = [];

  data.push(
    ...expandSeeds(
      'CASHBOX',
      [
        'كم في الصندوق',
        'رصيد الصندوق',
        'كم رصيدي الحالي',
        'كم باقي في الصندوق',
        'كم فلوس معي',
        'معي كم كاش',
        'كم بالخزنة',
        'كم في الدرج',
        'ايش رصيد المحفظة',
        'كم السيولة المتاحة',
        'كم الرصيد الكلي',
        'كم عندي نقد الحين',
        'كم في الكاش الآن',
        'كم في حساب البنك',
        'وريني رصيد الصناديق',
        'الفلوس اللي بالخزنة كام',
        'كم متبقي معاي فلوس',
        'رصيد المحل كم',
        'كم معي بالريال',
        'كم معي بالدولار',
        'السيولة عندي كم',
        'الصندوق فيه كم',
        'فلوس الصندوق كم وصلت',
        'كاش الدرج كم',
        'مجموع الفلوس اللي معي',
        'الرصيد المتاح الحين',
        'شحال باقي في الصندوق',
        'قديش معي كاش',
        'كام في الدرج دلوقتي',
        'كم صافي الكاش الموجود',
        'كم باقي بالدرج',
        'كم باقي في الخزنة',
        'كم باقي في المحفظة',
        'كم باقي بالصندوق',
        'كم باقي معي فلوس',
        'كم نقدي بالمحل',
        'cashbox balance',
        'what is my balance',
        'how much cash do I have',
        'available cash',
        'money in drawer',
        'wallet balance',
        'kam fel sando2',
        'kam ma3i flos',
        'rasid el sando2',
        'el kash kam',
      ],
      false,
      true,
      36,
    ),
  );

  data.push(
    ...expandSeeds(
      'SPENT',
      [
        'كم صرفت',
        'كم دفعت',
        'كم انفقت',
        'اجمالي المصروفات',
        'مجموع المصاريف',
        'مصاريفي كم',
        'مصروفاتي كم',
        'ملخص مصاريفي',
        'تقرير مصروفاتي',
        'كم خرجت فلوس',
        'كم طلعت من الصندوق',
        'مصاريف هذا الشهر',
        'صرفياتي',
        'كم اشتريت',
        'كم انصرفت فلوس',
        'اجمالي النفقات',
        'تكاليف المحل',
        'كم صرفت على البضاعة',
        'كم دفعت كهرباء',
        'كم صرفت بنزين',
        'كم صرفت إيجار',
        'مصاريف البيت كم',
        'اللي صرفته كام',
        'قديش صرفت',
        'شكثر صرفت',
        'شحال صرفت',
        'كام دفعت',
        'خرج مني كم',
        'طار مني كم فلوس',
        'نفقات الشهر',
        'ايش مصاريفي',
        'كم مجموع الصرف',
        'كم كلفتني المشتريات',
        'مصاريفنا هذا الشهر',
        'how much did I spend',
        'total expenses',
        'my spending this month',
        'expenses today',
        'kam saraft',
        'masarif el shahr',
        'masroofati',
      ],
      true,
      true,
      40,
    ),
  );

  data.push(
    ...expandSeeds(
      'INCOME',
      [
        'كم دخلي',
        'كم الدخل',
        'اجمالي الدخل',
        'كم بعت',
        'كم مبيعاتي',
        'اجمالي المبيعات',
        'كم قبضت',
        'كم استلمت',
        'كم حصلت',
        'كم إيراداتي',
        'الإيرادات كم',
        'مدخولي كم',
        'كم دخل علي',
        'اللي دخلني كام',
        'دخل المحل كم',
        'مبيعات الأسبوع',
        'مبيعات اليوم',
        'كم دخل الصندوق',
        'إيراداتنا اليوم',
        'تحصيل هذا الشهر',
        'قديش قبضت',
        'شكثر بعت',
        'شحال دخلت',
        'كام دخل المحل',
        'كم عوائد هذا الشهر',
        'مقبوضاتي اليوم',
        'دخلت كم فلوس',
        'how much did I earn',
        'total income',
        'sales today',
        'revenue this month',
        'money received',
        'kam da5l',
        'dakhl el shahr',
        'mabi3at',
        'iradati',
      ],
      true,
      true,
      36,
    ),
  );

  data.push(
    ...expandSeeds(
      'NET',
      [
        'كم ربحت',
        'صافي الربح',
        'كم أرباحي',
        'الربح كم',
        'كم الصافي',
        'صافي التدفق النقدي',
        'ملخص مالي للشهر',
        'كم دخل وكم خرج',
        'الفرق بين الدخل والمصروف',
        'وضعي المالي كيف',
        'هل ربحت ولا خسرت',
        'هل عندي فائض أو عجز',
        'تقرير الربح والخسارة',
        'نتيجة الشهر',
        'ايش وضع الدخل والمصروف',
        'كيف أداء المحل',
        'وضعي كويس الشهر ده',
        'صافي أرباحنا',
        'خسرت ولا ربحت',
        'ملخص الشهر كامل',
        'ملخص اليوم المالي',
        'كم طلعت ربح',
        'مكسب هذا الشهر كام',
        'كم كسبت اليوم',
        'هل أنا ربحان',
        'هل أنا خسران',
        'ربحنا كم',
        'كم صافي المحل',
        'profit summary',
        'net profit this month',
        'did I make money',
        'profit and loss',
        'financial summary',
        'how am I doing financially',
        'kam reb7',
        'safi el rebh',
      ],
      true,
      true,
      36,
    ),
  );

  data.push(
    ...expandSeeds(
      'TOP_CATEGORY',
      [
        'أكثر بند صرفت عليه',
        'أعلى بند إنفاق',
        'وين تروح فلوسي',
        'فين بتروح الفلوس',
        'أكبر مصروف عندي',
        'أعلى الفئات صرفا',
        'توزيع المصروفات',
        'وش أكثر بند يستهلك فلوس',
        'أهم بنود الصرف',
        'على ايش صرفت أكثر شي',
        'ترتيب المصروفات حسب الأعلى',
        'أكبر 5 مصروفات',
        'وين انصرفت الفلوس',
        'أكثر فئة صرفت فيها',
        'وش أكثر شي آكل الفلوس',
        'إيه أكتر حاجة صرفت عليها',
        'أكثر مصروفات الشهر',
        'أعلى صرفية عندي',
        'وين راحت مصاريفنا',
        'أكثر شي ضيع الفلوس',
        'تصنيف المصاريف الأعلى',
        'بأي بند صرفت أكثر',
        'top expense category',
        'biggest expense',
        'where does my money go',
        'most spent category',
        'expense breakdown',
        'akthar band saraft 3aleh',
      ],
      true,
      true,
      36,
    ),
  );

  data.push(
    ...expandSeeds(
      'COMPARE',
      [
        'قارن مصروفاتي بالشهر الماضي',
        'هل صرفت أكثر من الشهر اللي فات',
        'الفرق بين هذا الشهر والماضي',
        'مقارنة مع الشهر السابق',
        'هل وضعي تحسن عن الشهر اللي فات',
        'مصاريفي زادت ولا قلت',
        'قارن الدخل بالشهر الماضي',
        'نسبة التغير عن الشهر اللي فات',
        'الشهر دا أحسن من اللي فات',
        'مقارنة الشهر الحالي بالسابق',
        'هل مبيعاتي زادت عن أول',
        'الفرق في الصرف بين الشهرين',
        'ترند المصروفات مقارنة بالماضي',
        'كم فرق الدخل عن الشهر الفائت',
        'صرت أصرف أكثر ولا أقل',
        'قارن اليوم بأمس',
        'قارن الأسبوع بالأسبوع الماضي',
        'زيادة ولا نقص عن الشهر السابق',
        'الفرق بين دخلي هذا الشهر والماضي',
        'مبيعاتي ارتفعت ولا نزلت',
        'أقارن الصرف الشهري',
        'مقارنة الأرباح بالماضي',
        'compare spending to last month',
        'vs last month',
        'compare income with previous month',
        'did I spend more than last month',
        'month over month comparison',
        'qaren masarifi',
      ],
      false,
      true,
      36,
    ),
  );

  // PARTY_BALANCE: substitute diverse party names heavily so the classifier generalizes to ANY customer name!
  const partyTemplates = [
    'كم دين {P}',
    '{P} عليه كم فلوس',
    'كم باقي عند {P}',
    'كم باقي على العميل {P}',
    'كشف حساب {P}',
    'كم له وكم عليه {P}',
    'رصيد المورد {P}',
    'كم أطلب من {P}',
    'كم يطلب مني {P}',
    'ايش وضع حساب {P}',
    'ديون الزبون {P}',
    '{P} كم دينه',
    'تفاصيل حساب {P}',
    'كم وصل دين {P}',
    'هل تجاوز {P} سقف الائتمان',
    'كم عاد عند {P} فلوس',
    'كم لي عند {P}',
    'كم يطلبنا التاجر {P}',
    'حساب {P} قد وصل كم',
    'ايش باقي على العميل {P}',
    'كم سدد {P} وكم عاد عليه',
    'سقف الدين حق {P} قد امتلى',
    'هل أقدر أسلف {P} ولا تجاوز السقف',
    'فاضل كام على العميل {P}',
    'حساب المورد {P} وصل كام',
    '{P} ليه كام عندي',
    'هاتلي كشف حساب {P}',
    'باقي كام فلوس بره عند {P}',
    'كم باقي على {P}',
    'وش وضع حساب {P}',
    'كم المبلغ المتبقي عند {P}',
    'اجمالي اللي على {P} كم',
    'هل في فواتير مفتوحة على {P}',
    'حساب {P} كم واصل',
    'رصيد دين {P}',
    'عطني رصيد دين {P}',
    'كم رصيد دين {P}',
    'وريني رصيد {P}',
    'how much does {P} owe',
    '{P} balance',
    'statement for {P}',
    'kam baqi 3nd {P}',
  ];
  const partyExamples: string[] = [];
  for (const tpl of partyTemplates) {
    for (let i = 0; i < 3; i += 1) {
      partyExamples.push(tpl.replace('{P}', pick(PARTY_NAMES)));
    }
  }
  // Generic unnamed party queries
  partyExamples.push(
    'ايش وضع حساب فلان',
    'كم باقي علي لصاحب المحل',
    'ديون فلان عندي كام',
    'الزبون ده عليه كام بالظبط',
    'كم يطلبني المورد',
    'وريني حساب العميل',
    'كشف حساب الزبون',
  );
  data.push(...expandSeeds('PARTY_BALANCE', partyExamples, false, true, 30));

  data.push(
    ...expandSeeds(
      'DEBTS_OVERDUE',
      [
        'من المتأخر عن السداد',
        'مين عليه ديون قديمة',
        'العملاء المتأخرين',
        'من ما سدد منذ فترة',
        'قائمة الديون المتأخرة',
        'مين اللي اتأخر في الدفع',
        'الناس اللي عليهم فلوس متأخرة',
        'من لازم أطالبه بالسداد',
        'الديون المتعثرة',
        'عملاء تعدوا موعد السداد',
        'مين له أكثر من شهر ما دفع',
        'وريني المتأخرين في السداد',
        'الزباين المتأخرين',
        'من تأخر في تسديد دينه',
        'تقرير المتأخرات',
        'من اللي قد طول ما سدد',
        'من عليهم ديون من زمان',
        'من المفروض أتصل به يوفي دينه',
        'أسماء المتأخرين عن السداد',
        'الناس اللي عدى معاد دفعهم',
        'مين عليه فلوس قديمة ومش بيدفع',
        'لستة العملاء المتأخرين',
        'ديون مين اللي اتأخرت',
        'من صار له شهر ما حول',
        'وش الديون المتأخرة اللي لازم أتابعها',
        'من العملاء اللي طوفوا موعد الدفع',
        'فواتير فات موعدها',
        'الاستحقاقات المتأخرة',
        'ديون واجبة السداد',
        'overdue debts',
        'who is late paying',
        'late customers',
        'unpaid due debts',
        'el mota2e5erin',
      ],
      false,
      true,
      36,
    ),
  );

  data.push(
    ...expandSeeds(
      'DEBTS_AGING',
      [
        'أعمار الديون',
        'توزيع الديون حسب المدة',
        'الديون اللي عدت 90 يوم',
        'تقرير أعمار الديون',
        'كم ديون لها أكثر من 60 يوم',
        'كم ديون لها أكثر من شهر',
        'تحليل فترات الديون',
        'ملخص أعمار الديون',
        'توزيع الديون 30 60 90',
        'الديون القديمة والجديدة',
        'نسبة الديون المتأخرة جداً',
        'اعرض أعمار المديونيات',
        'إجمالي الديون فوق 30 يوم',
        'كم لي عند الناس حسب العمر',
        'تقسيم الديون زمنياً',
        'قسم لي الديون حسب مدتها',
        'ايش قديم الديون وايش جديدها',
        'الفلوس اللي بره كم عمرها',
        'الديون اللي عدت شهرين كم',
        'وزع لي الديون على حسب القديم والجديد',
        'ديون فات عليها 90 يوم بكام',
        'الفلوس اللي في السوق بقالها قد ايه',
        'وزع لي الديون حسب العمر',
        'كم ديوننا اللي طافت ثلاث شهور',
        'نسبة الديون القديمة من الإجمالي',
        'توزيع الفلوس عند الناس بالشهور',
        'aging report',
        'debt aging',
        'debts older than 30 days',
        'debts over 90 days',
        'a3mar el doyon',
      ],
      false,
      true,
      36,
    ),
  );

  // BUDGET_STATUS with varied categories
  const budgetSeeds = [
    'حالة الميزانية',
    'هل تجاوزت الميزانية',
    'كم متبقي لي في الميزانية',
    'ايش وضع ميزانية الشهر',
    'هل الميزانية تكفي لآخر الشهر',
    'البنود اللي تعدت الميزانية',
    'كم نسبة استهلاك الميزانية',
    'ملخص الميزانية الحالية',
    'هل أنا ماشي صح في الميزانية',
    'كم مسموح لي أصرف في اليوم',
    'متى تخلص الميزانية',
    'فحص حدود الميزانية',
    'الميزانية عادها تكفي ولا قد خلصت',
    'كم قد صرفت من الميزانية',
    'ميزانيتي لهذا الشهر كيف وضعها',
    'استهلكت كام في المية من الميزانية',
    'الميزانية هتصفر امتى',
    'وش وضع الميزانية الحين',
    'هل أنا متعدي الميزانية',
    'كم أقدر أصرف يومياً حسب الميزانية',
    'نسبة الصرف من الميزانية كم وصلت',
    'عطني ملخص الميزانية كامل',
    'البنود اللي ضربت الميزانية',
    'الحد المسموح للصرف',
    'كم مسموح اصرف اليوم عشان ما تخلص الفلوس',
    'باقي في بند المواصلات كم',
    'باقي كام في بند',
    'budget status',
    'am I over budget',
    'remaining budget',
    'how much budget is left',
    'hal el mizaniya tkafi',
  ];
  for (let i = 0; i < 6; i += 1) {
    const cat = pick(CATEGORIES);
    budgetSeeds.push(`كم باقي في ميزانية ${cat}`);
    budgetSeeds.push(`وضع ميزانية ${cat}`);
    budgetSeeds.push(`متبقي ميزانية ${cat}`);
    budgetSeeds.push(`بند ${cat} تعدى حده`);
  }
  data.push(...expandSeeds('BUDGET_STATUS', budgetSeeds, false, true, 36));

  data.push(
    ...expandSeeds(
      'LAST_MOVEMENT',
      [
        'آخر الحركات',
        'آخر 5 عمليات',
        'ايش آخر شي سجلته',
        'وريني آخر القيود',
        'آخر مصروف سجلته',
        'آخر عملية دخل',
        'السجل الأخير',
        'آخر تحويلات تمت',
        'ايه آخر حاجة ضفتها',
        'عرض آخر المعاملات',
        'آخر سداد دين',
        'آخر حركات الصندوق',
        'ايش اللي تسجل اليوم',
        'هات لي آخر 10 حركات',
        'آخر عمليات تمت',
        'آخر قيد مالي',
        'آخر حركة',
        'أحدث المعاملات',
        'وش آخر شي دخلته',
        'آخر تسجيل في الدفتر',
        'آخر فاتورة سجلتها',
        'last transaction',
        'recent movements',
        'latest entries',
        'last 5 transactions',
        'a5er 7araka',
        'a5er 3amalya',
      ],
      false,
      true,
      36,
    ),
  );

  data.push(
    ...expandSeeds(
      'CLOSURE_DIFF',
      [
        'هل في عجز في الصندوق',
        'ملخص آخر إغلاق يومي',
        'فروقات الجرد',
        'كم الفرق بين الدفتري والفعلي',
        'هل يوجد زيادة أو عجز',
        'نتيجة آخر إغلاق للصندوق',
        'تقرير فروقات الصندوق',
        'متى كان آخر إغلاق متطابق',
        'هل الجرد مطابق',
        'كم عجز اليوم',
        'فيه نقص في الصندوق',
        'راجع آخر إغلاق',
        'حالة تقفيل اليومية',
        'كم طلع الفرق في الجرد',
        'سجل الفروقات والعجز',
        'جرد الصندوق اليوم',
        'هل القفلة مطابقة',
        'تقرير تقفيل اليوم',
        'نقص أو زيادة بالدرج',
        'إغلاق اليومية كم فرق',
        'الفعلي مقابل الدفتري',
        'مراجعة جرد الكاش',
        'cash closing difference',
        'daily closing report',
        'cash drawer shortage',
        'reconciliation diff',
      ],
      false,
      true,
      36,
    ),
  );

  data.push(
    ...expandSeeds(
      'ALL_DEBTS',
      [
        'كم عندي ديون',
        'إجمالي الديون',
        'ملخص الديون',
        'الديون كلها كم',
        'كم الديون اللي لي واللي علي',
        'مديونياتنا كم',
        'كم سلف عندي',
        'مين عليه دين',
        'وضع الديون بشكل عام',
        'كشف الديون كلها',
        'تقرير الديون',
        'ديون المحل كم',
        'حسابات الديون',
        'كم فلوسي بره عند الناس',
        'كم أطلب الناس',
        'إجمالي الذمم',
        'قائمة المدينين',
        'مين اللي عليا ومين اللي ليا',
        'ديوني كلها',
        'كم لي ديون',
        'total debts',
        'all debts summary',
        'who owes me money',
        'debts overview',
        'kam 3ndi doyon',
        'egmali el doyon',
      ],
      false,
      true,
      30,
    ),
  );

  data.push(
    ...expandSeeds(
      'PAYABLES',
      [
        'كم علي ديون',
        'كم علينا ديون',
        'كم للموردين',
        'مين له عندي فلوس',
        'اللي مطلوب مني كم',
        'الفلوس اللي علي للغير',
        'ديون الموردين كم',
        'كم لازم أدفع للموردين',
        'كم علي للناس',
        'مستحقات الموردين',
        'من له عندي',
        'التزاماتي كم',
        'إجمالي اللي علي',
        'كم يطلبني الناس',
        'ديوننا للموردين',
        'how much do I owe suppliers',
        'my payables',
        'who do I owe',
        'debts I owe',
        'kam 3laya doyon',
      ],
      false,
      true,
      30,
    ),
  );

  data.push(
    ...expandSeeds(
      'DAILY_AVERAGE',
      [
        'كم متوسط مصروفي اليومي',
        'معدل الصرف اليومي',
        'متوسط دخلي اليومي',
        'معدل المبيعات اليومي',
        'كم أصرف باليوم تقريباً',
        'متوسط الإنفاق باليوم',
        'كم متوسط الإيراد اليومي',
        'المعدل اليومي للمصاريف',
        'نسبة المصروف من الدخل',
        'كم نسبة الربح هذا الشهر',
        'هامش الربح كم',
        'كم بالمية ربح',
        'average daily spend',
        'daily expense average',
        'average daily income',
        'profit margin percentage',
        'expense to income ratio',
      ],
      true,
      true,
      30,
    ),
  );

  data.push(
    ...expandSeeds(
      'OUT_OF_DOMAIN',
      [
        'كيف حال السوق اليوم',
        'كم سعر الدولار عالمياً',
        'توقع لي ربح الشهر الجاي',
        'ما هي حالة الطقس غداً',
        'هل سيمطر اليوم',
        'اكتب لي قصيدة قصيرة',
        'احكي لي نكتة',
        'من فاز بالمباراة أمس',
        'أفضل مطعم في المدينة',
        'كيف أطبخ الكبسة',
        'ترجم لي هذه الجملة للإنجليزية',
        'ما هو علاج الصداع',
        'أخبار العالم اليوم',
        'متى تشرق الشمس',
        'هل تنصحني أشتري ذهب',
        'كيف أبدأ مشروع جديد',
        'أعطني وصفة شاي بالنعناع',
        'ما عاصمة فرنسا',
        'اكتب كود بايثون',
        'سعر البترول اليوم',
        'موعد أذان المغرب',
        'كم الساعة الآن',
        'من أنت ومن صنعك',
        'السلام عليكم كيف حالك',
        'صباح الخير',
        'شكراً جزيلاً يعطيك العافية',
        'توقع مبيعات السنة القادمة',
        'هل بيرتفع سعر الصرف بكرة',
        'كيف أصلح شاشة الجوال',
        'رشح لي فيلم حلو',
        'what is the weather today',
        'tell me a joke',
        'predict next month profit',
        'who won the match',
        'how to cook pasta',
        'write python code',
        'bitcoin price today',
        'news headlines',
        'good morning how are you',
      ],
      false,
      false,
      0,
    ),
  );

  return data;
}

function buildVoiceTrainingData(): TrainExample<VoiceNluLabel>[] {
  const examples: TrainExample<VoiceNluLabel>[] = [];
  const pushMany = (label: VoiceNluLabel, templates: readonly string[], repeat = 4) => {
    const seen = new Set<string>();
    for (const tpl of templates) {
      for (let i = 0; i < repeat; i += 1) {
        const text = tpl
          .replace('{P}', pick(PARTY_NAMES))
          .replace('{A}', pick(AMOUNTS))
          .replace('{I}', pick(ITEMS))
          .replace('{C}', pick(CURRENCIES))
          .replace(/\s+/g, ' ')
          .trim();
        if (seen.has(text)) continue;
        seen.add(text);
        examples.push({ text, label });
      }
      // Inject 1 typo copy on 1 out of 3 templates for ASR noise robustness
      if (rng() < 0.35) {
        const base = tpl
          .replace('{P}', pick(PARTY_NAMES))
          .replace('{A}', pick(AMOUNTS))
          .replace('{I}', pick(ITEMS))
          .replace('{C}', pick(CURRENCIES))
          .replace(/\s+/g, ' ')
          .trim();
        const noisy = injectTypo(base);
        if (!seen.has(noisy)) {
          seen.add(noisy);
          examples.push({ text: noisy, label });
        }
      }
    }
  };

  pushMany(
    'EXPENSE',
    [
      'صرفت {A} {C} {I}',
      'دفعت {A} {C} {I}',
      'شريت {I} ب {A} {C}',
      'اشتريت {I} {A} {C}',
      'خرجت {A} {C} حق {I}',
      'سجّل مصروف {A} {C} {I}',
      'مصروف {I} {A} {C}',
      'أديت {A} {C} حق {I}',
      'حط مصروف {A} {C} عشان {I}',
      'صرف {A} {C} {I}',
      'طلعت {A} {C} ل {I}',
      'دفع {I} بمبلغ {A} {C}',
      'فورة {I} {A} {C}',
      'فاتورة {I} ب {A} {C}',
      'تعبئة {I} ب {A} {C}',
      'خسرت {A} {C} على {I}',
      'مصاريف {I} {A} {C}',
      'أخذت {I} كاش ب {A} {C}',
      'سجلت فاتورة {I} {A} {C}',
      'صرفت {A} {C} على {I} اليوم',
      'دفعت إيجار المحل {A} {C}',
      'شريت أغراض ب {A} {C}',
      'صرفت {A} {C} على {I}',
      'دفعت {A} {C} حق {I}',
      'طلعت {A} {C} عشان {I}',
      'سجلت مصروف {I} بمبلغ {A} {C}',
      'دفعت رسوم {I} {A} {C}',
      'تصليح {I} كلفني {A} {C}',
      'أتعاب {I} {A} {C}',
      'spent {A} on {I}',
      'paid {A} for {I}',
    ],
    6,
  );

  pushMany(
    'EXPENSE',
    [
      'اصطرفت {A} {C}',
      'اصطرفت اليوم {A}',
      'اصطرفت اليوم {A} {C}',
      'اضطرفت {A} {C}',
      'اصترفت {A}',
      'اصطرفنا {A} {C}',
      'اكلت {A} {C}',
      'اكلت هذا الشهر ب {A} {C}',
      'اكلنا ب {A} {C}',
      'تغديت ب {A} {C}',
      'اتغديت ب {A} {C}',
      'تعشيت {A} {C}',
      'اتعشيت ب {A} {C}',
      'فطرت ب {A} {C}',
      'افطرت {A} {C}',
      'تسوقت ب {A} {C}',
      'اتسوقت {A} {C}',
      'عبيت {A} {C}',
      'عبيت بترول {A} {C}',
      'عبيت بنزين {A}',
      'فولت {A} {C}',
      'فولنا بترول {A}',
      'اصطبحت {A} {C}',
      'اصطبحت اليوم ب {A}',
      'اتصبحت {A} {C}',
      'تقديت {A} {C}',
      'تقضيت ب {A} {C}',
      'اتقهويت ب {A}',
      'اتغدينا {A} {C}',
      'اتعشينا {A} {C}',
      'تبرعت {A} {C}',
      'تصدقت {A} {C}',
      'غرمت {A} {C}',
      'حلقت ب {A}',
      'صلحت {I} ب {A} {C}',
      'انصرف اليوم {A} {C}',
      'شحنت رصيد {A} {C}',
    ],
    1,
  );

  pushMany(
    'INCOME',
    [
      'قبضت {A} {C} مبيعات',
      'بعت {I} ب {A} {C}',
      'دخل {A} {C} اليوم',
      'دخلت {A} {C} مبيعات',
      'مبيعات اليوم {A} {C}',
      'استلمت {A} {C} نقداً',
      'حصلت {A} {C} كاش',
      'إيراد {A} {C}',
      'إيرادات اليوم {A} {C}',
      'سجل دخل {A} {C}',
      'بعت بضاعة {A} {C}',
      'وصلني {A} {C} مبيع',
      'دخل للصندوق {A} {C}',
      'أرباح اليوم {A} {C}',
      'ربح {A} {C}',
      'دخل {A} {C} من {P}',
      'استلمت مبلغ {A} {C} بيع',
      'قبض نقدي {A} {C}',
      'تحصيل مبيعات {A} {C}',
      'بعت ب {A} {C} كاش',
      'earned {A} sales',
      'income {A}',
      'sold {I} for {A}',
    ],
    6,
  );

  pushMany(
    'DEBT_RECEIVABLE',
    [
      'دين على {P} {A} {C}',
      'على {P} {A} {C}',
      'سلفت {P} {A} {C}',
      'سلفة ل {P} {A} {C}',
      'بعت ل {P} آجل ب {A} {C}',
      'آجل على {P} {A} {C}',
      'لي عند {P} {A} {C}',
      'عند {P} لي {A} {C}',
      'أخذ مني {P} {A} {C} دين',
      'أعطيت {P} {A} {C} دين',
      'أديت ل {P} {A} {C} سلفة',
      'سجل دين على {P} بمبلغ {A} {C}',
      '{P} أخذ بضاعة آجل ب {A} {C}',
      'فلوس لي عند {P} {A} {C}',
      'سلف {P} {A} {C}',
      'دينت {P} {A} {C}',
      '{P} استدان مني {A} {C}',
      'باقي لي عند {P} {A} {C}',
      '{P} عليه دين {A} {C}',
      'لي عند العميل {P} {A} {C}',
      'على حساب {P} {A} {C}',
      'على حساب العميل {P} {A} {C}',
      'سجل على حساب {P} {A} {C}',
      'سلفة للعميل {P} {A} {C}',
      'أديت للعميل {P} {A} {C} دين',
      'أعطيت العميل {P} {A} {C}',
      '{P} owes me {A}',
      'loan to {P} {A}',
    ],
    7,
  );

  pushMany(
    'DEBT_PAYABLE',
    [
      'دين علي ل {P} {A} {C}',
      'علي ل {P} {A} {C}',
      'ل {P} عندي {A} {C}',
      'عندي ل {P} {A} {C}',
      'أخذت من {P} {A} {C} دين',
      'استلفت من {P} {A} {C}',
      'استلفت {A} {C}',
      'استلفت اليوم {A}',
      'اتسلفت {A} {C}',
      'شريت من {P} آجل ب {A} {C}',
      'اشتريت بضاعة آجل من {P} {A} {C}',
      'آجل للمورد {P} {A} {C}',
      'سجل دين علي ل {P} {A} {C}',
      'علي دين للمورد {P} {A} {C}',
      'تسلفت {A} {C} من {P}',
      'استدنت من {P} {A} {C}',
      'مطلوب مني ل {P} {A} {C}',
      'على حسابي {A} {C}',
      'على حسابي عند {P} {A} {C}',
      'حق المورد {P} آجل {A} {C}',
      'أمانة ل {P} عندي {A} {C}',
      'علي حق {P} {A} {C}',
      'I owe {P} {A}',
      'borrowed {A} from {P}',
    ],
    7,
  );

  pushMany(
    'PAYMENT_RECEIVABLE',
    [
      'سدد لي {P} {A} {C}',
      'دفع لي {P} {A} {C} من الدين',
      'استلمت من {P} {A} {C} سداد',
      'قبضت من {P} {A} {C} من حسابه',
      'تحصيل دين من {P} {A} {C}',
      'حول لي {P} {A} {C} حق الدين',
      'رجع لي {P} {A} {C}',
      'أوفاني {P} {A} {C}',
      '{P} سدد من دينه {A} {C}',
      'واصلني من {P} {A} {C} دفعة',
      'دفعة من {P} {A} {C}',
      'دفعة وصلت من {P} {A} {C}',
      '{P} دفع دفعة {A} {C} من حسابه',
      'استرديت {A} {C} من {P}',
      'تحصيل من العميل {P} {A} {C}',
      'وصل حوالة من {P} {A} {C} سداد',
      'سداد عميل {P} {A} {C}',
      '{P} paid me back {A}',
      'received debt payment {A} from {P}',
    ],
    7,
  );

  pushMany(
    'PAYMENT_PAYABLE',
    [
      'سددت ل {P} {A} {C}',
      'سددت للمورد {P} {A} {C}',
      'دفعت ل {P} {A} {C} من الدين',
      'دفعت للمورد {P} {A} {C}',
      'أوفيت {P} {A} {C}',
      'رجعت ل {P} {A} {C} دينه',
      'حولت ل {P} {A} {C} حق الدين',
      'سداد دين ل {P} {A} {C}',
      'سداد للمورد {P} بمبلغ {A} {C}',
      'سلمت {P} {A} {C} دفعة من حسابه',
      'دفعة دين للمورد {P} {A} {C}',
      'أديت ل {P} {A} {C} من الدين',
      'صفيت جزء من حساب {P} {A} {C}',
      'paid {P} back {A}',
      'settled supplier {P} {A}',
    ],
    7,
  );

  return examples;
}

function buildCategoryTrainingData(): TrainExample<CategoryNluLabel>[] {
  const examples: TrainExample<CategoryNluLabel>[] = [];
  const addItems = (label: CategoryNluLabel, phrases: readonly string[], typoCopies = 14) => {
    const seen = new Set<string>();
    const verbs = ['', 'صرفت {A} على', 'دفعت {A} حق', 'اشتريت', 'شريت', 'فاتورة', 'قيمة'];
    const push = (text: string) => {
      const clean = text.replace(/\s+/g, ' ').trim();
      if (clean === '' || seen.has(clean)) return;
      seen.add(clean);
      examples.push({ text: clean, label });
    };
    for (const p of phrases) {
      push(p);
      const v = pick(verbs);
      if (v !== '' && !/^[a-zA-Z]/.test(p)) {
        push(`${v.replace('{A}', pick(AMOUNTS))} ${p}`);
      }
      if (!/^[a-zA-Z]/.test(p)) {
        push(`دفع ${pick(AMOUNTS)} ${p}`);
      }
    }
    const arabicOnly = phrases.filter((p) => /[\u0621-\u064A]/.test(p));
    for (let i = 0; i < typoCopies && arabicOnly.length > 0; i += 1) {
      push(injectTypo(pick(arabicOnly)));
    }
  };

  addItems('طعام وشراب', [
    'أكل',
    'طعام',
    'مقاضي',
    'سوبر ماركت',
    'سوبرماركت',
    'بقالة',
    'غداء',
    'فطور',
    'صبوح',
    'اصطباحة',
    'اصطبحت',
    'عشاء',
    'اتقهويت',
    'تغدينا',
    'تعشينا',
    'عزمت',
    'مطعم',
    'شاورما',
    'بروست',
    'بيتزا',
    'فول وتميس',
    'قهوة',
    'شاي',
    'كافيه',
    'كوفي',
    'عصير',
    'خبز',
    'مخبز',
    'خضار وفواكه',
    'لحم ودجاج',
    'سمك',
    'حليب وألبان',
    'مياه شرب',
    'ماء معدني',
    'حلويات',
    'ضيافة زبائن',
    'بوفيه',
    'وجبة عمال',
    'تموين البيت',
    'تقديت',
    'تقضيت',
    'food groceries',
    'restaurant lunch coffee',
    'breakfast dinner snacks',
  ]);

  addItems('مواصلات ووقود', [
    'بنزين',
    'بترول',
    'ديزل',
    'سولار',
    'وقود',
    'محطة بنزين',
    'تعبئة بنزين',
    'عبيت بترول',
    'عبيت بنزين',
    'عبيت ديزل',
    'فولت بترول',
    'فولت السيارة',
    'مواصلات',
    'مشوار',
    'تكسي',
    'تاكسي',
    'أوبر',
    'كريم',
    'باص',
    'تذكرة سفر',
    'طيران',
    'مواقف سيارة',
    'غسيل سيارة',
    'تغيير زيت',
    'زيت محرك',
    'بنشر',
    'كفرات سيارة',
    'إطارات',
    'ميكانيكي سيارة',
    'مخالفات مرور',
    'fuel gas petrol',
    'uber taxi transport',
    'oil change car wash',
  ]);

  addItems('إيجار وسكن', [
    'إيجار',
    'أجار',
    'إيجار المحل',
    'إيجار البيت',
    'إيجار الشقة',
    'إيجار المستودع',
    'إيجار المكتب',
    'إيجار شهري',
    'دفعة إيجار',
    'تأمين شقة',
    'عربون إيجار',
    'سكن عمال',
    'حارس العمارة',
    'صيانة عمارة',
    'أثاث شقة',
    'مفروشات',
    'rent apartment',
    'shop warehouse rent',
  ]);

  addItems('فواتير وخدمات', [
    'كهرباء',
    'فاتورة كهرباء',
    'ماء',
    'مياه',
    'فاتورة مياه',
    'اسطوانة غاز',
    'تعبئة غاز',
    'غاز منزلي',
    'فاتورة غاز',
    'طاقة شمسية',
    'مولد كهرباء',
    'اشتراك كهرباء',
    'بلدية',
    'رسوم بلدية',
    'ترخيص محل',
    'تجديد رخصة',
    'ضريبة',
    'ضرائب',
    'زكاة',
    'نظافة',
    'حراسة',
    'تأمين',
    'خدمات عامة',
    'فواتير شهرية',
    'electricity bill water',
    'utilities gas bill',
    'license tax fee',
  ]);

  addItems('اتصالات وإنترنت', [
    'انترنت',
    'إنترنت',
    'نت',
    'واي فاي',
    'اشتراك نت',
    'ألياف بصرية',
    'فايبر',
    'راوتر',
    'مودم',
    'شريحة',
    'شريحة جوال',
    'شريحة للجوال',
    'رصيد جوال',
    'شحن رصيد',
    'شحنت رصيد',
    'عبيت رصيد',
    'شحنت نت',
    'باقة نت',
    'تجديد باقة',
    'باقة انترنت',
    'باقة إنترنت',
    'فاتورة جوال',
    'فاتورة هاتف',
    'اتصالات',
    'خط تليفون',
    'stc موبايلي زين',
    'يمن نت',
    'فودافون اورنج',
    'internet wifi mobile',
    'phone bill sim recharge',
  ]);

  addItems('بضاعة ومخزون', [
    'بضاعة',
    'بضاعه',
    'مخزون',
    'بضاعة جملة',
    'مشتريات المحل',
    'شراء بضاعة',
    'توريد بضاعة',
    'مواد خام',
    'قطع غيار',
    'قماش وخامات',
    'بضاعة جديدة',
    'كرتون بضاعة',
    'طلبيات جملة',
    'استيراد بضاعة',
    'بضائع للمحل',
    'أصناف جديدة',
    'مخزن',
    'ملابس جملة',
    'أحذية جملة',
    'إكسسوارات جملة',
    'عطور جملة',
    'wholesale stock inventory',
    'goods supplies merchandise',
  ]);

  addItems('صيانة وتجهيزات', [
    'صيانة',
    'تصليح',
    'إصلاح',
    'تصليح مكيف',
    'صيانة مكيفات',
    'فني تكييف',
    'كاميرا مراقبة',
    'كاميرات',
    'طابعة',
    'طابعة باركود',
    'كمبيوتر',
    'لابتوب',
    'شاشة',
    'صيانة جوال',
    'سباك',
    'سباكة',
    'كهربائي',
    'تمديد كهرباء',
    'دهان وطلاء',
    'نجار',
    'ديكور المحل',
    'رفوف عرض',
    'طاولة كاشير',
    'معدات',
    'أدوات عمل',
    'جهاز كاشير',
    'ثلاجة عرض',
    'تجهيزات محل',
    'لمبات',
    'مروحة',
    'تكييف',
    'repair maintenance',
    'camera printer equipment',
    'laptop tools hardware',
  ]);

  addItems('رواتب وعمالة', [
    'راتب',
    'رواتب',
    'مرتب',
    'مرتبات',
    'أجر عامل',
    'أجور عمال',
    'يومية عامل',
    'حساب العامل',
    'سلفة عامل',
    'مكافأة موظف',
    'عمولة مندوب',
    'راتب السائق',
    'راتب الكاشير',
    'راتب المحاسب',
    'بدل سكن',
    'حافز',
    'عمالة يومية',
    'عمال تحميل',
    'أجر حمال',
    'salary wages staff',
    'worker payroll bonus',
  ]);

  addItems('تسويق وتغليف', [
    'إعلان',
    'إعلانات',
    'اعلانات فيسبوك',
    'إعلان انستغرام',
    'دعاية وإعلان',
    'تسويق',
    'طباعة',
    'طباعة لوحة',
    'لوحة إعلانية',
    'بنر',
    'فلاير',
    'بروشورات',
    'كروت عمل',
    'تصميم شعار',
    'أكياس',
    'أكياس مطبوعة',
    'كراتين تغليف',
    'تغليف',
    'ستيكرات',
    'لصقات باركود',
    'علب هدايا',
    'شريط لاصق',
    'رول كاشير',
    'marketing ads banner',
    'packaging bags boxes',
    'printing stickers branding',
  ]);

  addItems('شحن وتوصيل', [
    'شحن',
    'توصيل',
    'توصيل طلبية',
    'توصيل طلبات',
    'مندوب توصيل',
    'شركة شحن',
    'بوليصة شحن',
    'نقل بضاعة',
    'شحن خارجي',
    'شحن داخلي',
    'تخليص جمركي',
    'جمارك',
    'رسوم شحن',
    'أجرة سيارة نقل',
    'دينا نقل',
    'فريون وتبريد شحن',
    'shipping delivery',
    'courier freight customs',
  ]);

  addItems('صحة وعلاج', [
    'صيدلية',
    'دواء',
    'أدوية',
    'علاج',
    'طبيب',
    'دكتور',
    'كشف طبي',
    'عيادة',
    'مستشفى',
    'تحاليل',
    'أشعة',
    'أسنان',
    'طبيب أسنان',
    'نظارة طبية',
    'فحص طبي',
    'عملية',
    'علاج للطفل',
    'روشتة',
    'pharmacy medicine',
    'doctor clinic hospital',
  ]);

  addItems('تعليم واشتراكات', [
    'مدرسة',
    'رسوم مدرسة',
    'جامعة',
    'دورة',
    'كورس',
    'تدريب',
    'كتب',
    'كتاب',
    'قرطاسية',
    'دفاتر وأقلام',
    'اشتراك برنامج',
    'اشتراك تطبيق',
    'استضافة موقع',
    'دومين',
    'برنامج محاسبة',
    'اشتراك سحابي',
    'school course books',
    'stationery software subscription',
  ]);

  addItems('مبيعات', [
    'مبيعات',
    'بيع',
    'بعت بضاعة',
    'مبيعات اليوم',
    'مبيعات المحل',
    'مبيعات كاش',
    'مبيعات أونلاين',
    'إيراد مبيعات',
    'إيرادات',
    'دخل اليوم',
    'تحصيل مبيعات',
    'طلبية مدفوعة',
    'فاتورة بيع',
    'دفعة عميل نقدية',
    'خدمة تصميم',
    'أرباح',
    'عمولة بيع',
    'sales revenue',
    'income cash sale',
  ]);

  addItems(
    'أخرى',
    [
      'متفرقات',
      'نثريات',
      'مصروف عام',
      'مصاريف عامة',
      'هدية',
      'صدقة',
      'تبرع',
      'مناسبة',
      'زواج',
      'أتعاب محامي',
      'استشارة قانونية',
      'غرامة',
      'رسوم إدارية',
      'تصوير أوراق',
      'ترجمة',
      'miscellaneous other',
      'gift charity donation',
    ],
    8,
  );

  return examples;
}

function splitTrainVal<T extends string>(
  data: readonly TrainExample<T>[],
  valFraction = 0.2,
): { train: TrainExample<T>[]; val: TrainExample<T>[] } {
  const byLabel = new Map<T, TrainExample<T>[]>();
  for (const ex of data) {
    const list = byLabel.get(ex.label) ?? [];
    list.push(ex);
    byLabel.set(ex.label, list);
  }
  const train: TrainExample<T>[] = [];
  const val: TrainExample<T>[] = [];
  for (const list of byLabel.values()) {
    // Deterministic shuffle
    const copy = [...list];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = copy[i]!;
      copy[i] = copy[j]!;
      copy[j] = tmp;
    }
    const splitAt = Math.max(1, Math.floor(copy.length * (1 - valFraction)));
    train.push(...copy.slice(0, splitAt));
    val.push(...copy.slice(splitAt));
  }
  return { train, val };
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

function evaluateHeldOut(
  name: string,
  items: readonly { text: string; intent: LabelledAskIntent }[],
  predict: ReturnType<typeof compileClassifier<AskNluLabel>>['predict'],
): void {
  let ok = 0;
  const misses: string[] = [];
  for (const item of items) {
    const pred = predict(item.text);
    const accepted = mapLabelledToAccepted(item.intent);
    if (pred !== null && accepted.includes(pred.label)) {
      ok += 1;
    } else {
      misses.push(
        `  [${item.intent}] «${item.text}» -> ${pred === null ? 'NONE' : `${pred.label} (${(pred.confidence * 100).toFixed(0)}%)`}`,
      );
    }
  }
  console.log(
    `${name}: ${ok}/${items.length} = ${((ok / items.length) * 100).toFixed(1)}% (zero-shot unseen human data)`,
  );
  for (const m of misses.slice(0, 12)) console.log(m);
  if (misses.length > 12) console.log(`  ... +${misses.length - 12} more`);
}

function main(): void {
  const outDir = resolve(process.cwd(), 'src/lib/nlu');
  mkdirSync(outDir, { recursive: true });

  // 1. Train & benchmark ASK INTENT model
  const askAll = buildAskTrainingData();
  const askSplit = splitTrainVal(askAll, 0.2);
  console.log(
    `Ask dataset: ${askAll.length} examples (train=${askSplit.train.length}, val=${askSplit.val.length})`,
  );

  const askValModel = trainQuantizedModel(askSplit.train, ASK_NLU_LABELS, {
    epochs: 30,
    learningRate: 0.9,
    l2: 0.00022,
    minFeatureFreq: 2,
    maxVocab: 3200,
    weightPruneAbs: 0.22,
    scale: 100,
    seed: 101,
  });
  const askValClf = compileClassifier(askValModel);
  let askValOk = 0;
  for (const ex of askSplit.val) {
    if (askValClf.predict(ex.text)?.label === ex.label) askValOk += 1;
  }
  console.log(
    `Ask 20% val accuracy: ${askValOk}/${askSplit.val.length} = ${((askValOk / askSplit.val.length) * 100).toFixed(1)}%`,
  );

  // Train final production ASK model on 100% of synthetic multi-dialect data (still ZERO overlap with Hameed's sets!)
  const askProdModel = trainQuantizedModel(askAll, ASK_NLU_LABELS, {
    epochs: 32,
    learningRate: 0.9,
    l2: 0.00022,
    minFeatureFreq: 2,
    maxVocab: 3200,
    weightPruneAbs: 0.22,
    scale: 100,
    seed: 101,
  });
  const askProdClf = compileClassifier(askProdModel);
  evaluateHeldOut('Unseen Hameed LABELLED_ASK', LABELLED_ASK, askProdClf.predict);
  evaluateHeldOut('Unseen Hameed LABELLED_ASK_YEMENI', LABELLED_ASK_YEMENI, askProdClf.predict);

  const askJson = JSON.stringify(askProdModel);
  const askOut = resolve(outDir, 'askIntentModel.json');
  writeFileSync(askOut, askJson, 'utf8');
  console.log(
    `Saved ${askOut} (${(Buffer.byteLength(askJson, 'utf8') / 1024).toFixed(1)} KB, vocab=${askProdModel.vocab.length})`,
  );

  // 2. Train & benchmark VOICE TRANSACTION model
  const voiceAll = buildVoiceTrainingData();
  const voiceSplit = splitTrainVal(voiceAll, 0.2);
  console.log(
    `\nVoice dataset: ${voiceAll.length} examples (train=${voiceSplit.train.length}, val=${voiceSplit.val.length})`,
  );

  const voiceValModel = trainQuantizedModel(voiceSplit.train, VOICE_NLU_LABELS, {
    epochs: 30,
    learningRate: 0.9,
    l2: 0.0002,
    minFeatureFreq: 2,
    maxVocab: 3200,
    weightPruneAbs: 0.18,
    scale: 100,
    seed: 202,
  });
  const voiceValClf = compileClassifier(voiceValModel);
  let voiceValOk = 0;
  for (const ex of voiceSplit.val) {
    if (voiceValClf.predict(ex.text)?.label === ex.label) voiceValOk += 1;
  }
  console.log(
    `Voice 20% val accuracy: ${voiceValOk}/${voiceSplit.val.length} = ${((voiceValOk / voiceSplit.val.length) * 100).toFixed(1)}%`,
  );

  const voiceProdModel = trainQuantizedModel(voiceAll, VOICE_NLU_LABELS, {
    epochs: 32,
    learningRate: 0.9,
    l2: 0.0002,
    minFeatureFreq: 2,
    maxVocab: 3200,
    weightPruneAbs: 0.18,
    scale: 100,
    seed: 202,
  });
  const voiceProdClf = compileClassifier(voiceProdModel);

  // Zero-shot benchmark on the 888-sentence multi-dialect reference corpus!
  const refCorpus = VOICE_REFERENCE_CORPUS.filter((c) => c.kind !== null && !c.needs_clarification);
  let refOk = 0;
  for (const c of refCorpus) {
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
    if (voiceProdClf.predict(c.text)?.label === expected) refOk += 1;
  }
  console.log(
    `Unseen voiceReferenceCorpus: ${refOk}/${refCorpus.length} = ${((refOk / refCorpus.length) * 100).toFixed(1)}%`,
  );

  const voiceJson = JSON.stringify(voiceProdModel);
  const voiceOut = resolve(outDir, 'voiceIntentModel.json');
  writeFileSync(voiceOut, voiceJson, 'utf8');
  console.log(
    `Saved ${voiceOut} (${(Buffer.byteLength(voiceJson, 'utf8') / 1024).toFixed(1)} KB, vocab=${voiceProdModel.vocab.length})`,
  );

  // 3. Train & benchmark CATEGORY CLASSIFIER model (14 real-world semantic categories)
  const catAll = buildCategoryTrainingData();
  const catSplit = splitTrainVal(catAll, 0.2);
  console.log(
    `\nCategory dataset: ${catAll.length} examples (train=${catSplit.train.length}, val=${catSplit.val.length})`,
  );

  const catValModel = trainQuantizedModel(catSplit.train, CATEGORY_NLU_LABELS, {
    epochs: 34,
    learningRate: 0.9,
    l2: 0.00018,
    minFeatureFreq: 2,
    maxVocab: 3200,
    weightPruneAbs: 0.18,
    scale: 100,
    seed: 303,
  });
  const catValClf = compileClassifier(catValModel);
  let catValOk = 0;
  for (const ex of catSplit.val) {
    if (catValClf.predict(ex.text)?.label === ex.label) catValOk += 1;
  }
  console.log(
    `Category 20% val accuracy: ${catValOk}/${catSplit.val.length} = ${((catValOk / catSplit.val.length) * 100).toFixed(1)}%`,
  );

  const catProdModel = trainQuantizedModel(catAll, CATEGORY_NLU_LABELS, {
    epochs: 36,
    learningRate: 0.9,
    l2: 0.00018,
    minFeatureFreq: 2,
    maxVocab: 3200,
    weightPruneAbs: 0.18,
    scale: 100,
    seed: 303,
  });
  const catProdClf = compileClassifier(catProdModel);

  const unseenCategoryChecks: readonly [string, CategoryNluLabel][] = [
    ['دفعت 3000 على كاميرات المراقبة الجديدة', 'صيانة وتجهيزات'],
    ['صرفت 1200 لتصليح المكيف بالمحل', 'صيانة وتجهيزات'],
    ['شريت كراتين للتغليف 850', 'تسويق وتغليف'],
    ['دفعت 500 دعاية في انستغرام', 'تسويق وتغليف'],
    ['توصيل البضاعة للزبون 400', 'شحن وتوصيل'],
    ['شحنت طلبية بشركة النقل 1500', 'شحن وتوصيل'],
    ['جددت باقة الفايبر للبيت 2000', 'اتصالات وإنترنت'],
    ['شريت شريحة جديدة للجوال 300', 'اتصالات وإنترنت'],
    ['دفعت للطبيب كشف وعلاج 1800', 'صحة وعلاج'],
    ['أخذت أدوية من الصيدلية 650', 'صحة وعلاج'],
    ['رسوم المدرسة للترم الجديد 25000', 'تعليم واشتراكات'],
    ['سددت فاتورة استضافة الموقع 1200', 'تعليم واشتراكات'],
    ['عبيت السيارة بترول 2500', 'مواصلات ووقود'],
    ['ركبت أوبر للمطار 900', 'مواصلات ووقود'],
    ['دفعت راتب الموظف الجديد 30000', 'رواتب وعمالة'],
    ['جبت غداء شاورما للعمال 1200', 'طعام وشراب'],
    ['سددت فاتورة الكهرباء والمياه', 'فواتير وخدمات'],
    ['إيجار المستودع الشهري 50000', 'إيجار وسكن'],
    ['اشتريت خامات وبضاعة جملة 80000', 'بضاعة ومخزون'],
    ['قبضت مبيعات اليوم كاش 45000', 'مبيعات'],
  ];
  let unseenOk = 0;
  for (const [text, expected] of unseenCategoryChecks) {
    const pred = catProdClf.predict(text);
    if (pred?.label === expected) unseenOk += 1;
    else console.log(`  [CAT MISS] «${text}» expected=${expected} got=${pred?.label ?? 'NONE'}`);
  }
  console.log(
    `Unseen category phrases: ${unseenOk}/${unseenCategoryChecks.length} = ${((unseenOk / unseenCategoryChecks.length) * 100).toFixed(1)}%`,
  );

  const catJson = JSON.stringify(catProdModel);
  const catOut = resolve(outDir, 'categoryIntentModel.json');
  writeFileSync(catOut, catJson, 'utf8');
  console.log(
    `Saved ${catOut} (${(Buffer.byteLength(catJson, 'utf8') / 1024).toFixed(1)} KB, vocab=${catProdModel.vocab.length})`,
  );
}

main();
