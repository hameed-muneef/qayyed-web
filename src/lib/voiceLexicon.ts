/**
 * The words the voice parser listens for, as data.
 *
 * Every list here is written in the normalised form the matcher sees: no التشكيل, أ/إ/آ written as ا, ة written as ه.
 * ي and ى are kept apart on purpose - «على» (on) and «علي» (on me) would otherwise collapse into one word and a
 * debt on a man called علي would be read as a debt on the merchant. Where a word is spelled both ways in the wild,
 * both spellings are listed.
 *
 * The order of the intents is the order of precedence when two phrases are the same length; a longer phrase always
 * beats a shorter one, so «له عند» wins over «عند» and «دفعت دفعة» wins over «دفعت».
 */

/** Strips التشكيل and the tatweel, unifies the alef and the ta marbuta, and collapses the spaces. */
export function normalizeSpeech(text: string): string {
  const base = text
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0621-\u064A0-9\u0660-\u0669\u06F0-\u06F9.,\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return base
    .split(' ')
    .map((word) => SPELLING_SLIPS.find((slip) => slip.from === word)?.to ?? word)
    .join(' ');
}

/**
 * Spelling slips that are the same word to a speaker: «أدّى» written ادا, «أدّالي» written ادالي. The shadda and the
 * alef forms are already gone by the time these run, so this table is only what is left over.
 */
const SPELLING_SLIPS: readonly { readonly from: string; readonly to: string }[] = [
  { from: 'ادا', to: 'ادى' },
  { from: 'ادالي', to: 'ادالى' },
  { from: 'ادالنا', to: 'ادالنا' },
  { from: 'عطانا', to: 'عطانا' },
];

export type VoiceKind = 'PAYMENT' | 'DEBT' | 'INCOME' | 'EXPENSE';
export type VoiceSide = 'RECEIVABLE' | 'PAYABLE';
export type VoiceMethod = 'cash' | 'transfer' | 'card' | 'cheque' | 'wallet';

export interface LexPhrase {
  readonly text: string;
  /** «دفعة» on its own is only a payment when the sentence says who it was for. */
  readonly requiresParty?: boolean;
}

export interface LexIntent {
  readonly kind: VoiceKind;
  readonly debtSide?: VoiceSide;
  readonly phrases: readonly LexPhrase[];
}

const words = (...list: readonly string[]): readonly LexPhrase[] => list.map((text) => ({ text }));

/** A payment on a debt: the money that settles what was owed, not a new expense. */
const PAYMENT = words(
  'سداد',
  'سدد',
  'سددت',
  'سددنا',
  'تسديد',
  'دفعت دين',
  'سددت دين',
  'عليه لي',
  'دفعت للمورد',
  'دفعنا للمورد',
  'دفعت للعميل',
  'دفعنا للعميل',
  'رجع لي',
  'رد لي',
  'رجعت له',
  'رديت له',
  'صفى حسابه',
  'صفيت حساب',
  'صفيت حسابه',
  'اوفى',
  'وفيت',
  'سداد قسط',
  'سددت قسط',
  // The words he uses for a balance being cleared, none of which the sheet recognised: «وفى ١٥٠٠», «خلّص حسابه ٢٥٠٠»,
  // «استوفيت ٣٠٠٠ من سالم», «تحصلت من أحمد ١٢٠٠». «خلص حسابه» needs «حسابه» beside it - «خلص» alone is «finished».
  'وفى',
  'خلص حسابه',
  'خلصت حسابه',
  'خلص الحساب',
  'استوفيت',
  'استوفينا',
  'تحصلت من',
  'تحصلنا من',
);

/** A debt he owes: the money sits on him. */
const DEBT_OWED_BY_HIM = words(
  'دين علي',
  'دين عليه',
  'عليه',
  'عليها',
  'عليهم',
  'باقي علي',
  'باقي عليه',
  'عليا',
  'علي دين',
  'للمورد',
  'اقترضت',
  'اقترضت من',
  'استلفت من',
  'تسلفت من',
  'اتسلفت من',
  'سحبت سلف من',
  'علينا',
  'سجل علي',
  'قيد علي',
  // «أنا مدين لأبو بكر ٥٠٠٠» is money on him. The direction is the preposition's, not the word's: «مدين لي» is the
  // opposite side, so only the «ل» form is listed here and decideIntent refuses a bare «مدين» with no preposition.
  'انا مدين',
  'احنا مدينين',
);

/** A debt owed to him: the money sits with the customer. */
const DEBT_OWED_TO_HIM = words(
  'دين',
  'ديون',
  'سلف',
  'سلفه',
  'سلفت',
  'سلفنا',
  'سلفته',
  'سلفتها',
  'استلفت',
  'استلف',
  'اتسلف',
  'اقرضت',
  'اقرضته',
  'اجل',
  'اجله',
  'ذمه',
  'له عند',
  'لي عنده',
  'لي عند',
  'باقي له',
  'باقي عنده',
  'له عندي',
  'ليه عندي',
  'فاضل له',
  'فاضل عندي',
  'قيد على',
  'سجل على',
  'سجل دين على',
  'قيد دين على',
  'عند',
  'مطلوب',
);

/** Money coming in. */
const INCOME = words(
  'قبضت',
  'قبضنا',
  'استلمت',
  'استلمنا',
  'حصلت',
  'حصلنا',
  'تحصيل',
  'بعت',
  'بعنا',
  'ورد',
  'وارد',
  'مبيعات',
  'ايراد',
  'ايرادات',
  'راتب',
  'معاش',
  'مكافاه',
  'بونص',
  'حافز',
  'عموله',
  'عمل حر',
  'فريلانس',
  'عائد',
  'دخل',
  'دخل لي',
  'دخللي',
  'جالي',
  'جاني',
  'وصلني',
  'وصلتني حواله',
  'استلمت حواله',
  'دخل الصندوق',
  'حول لي',
  'حولوا لي',
  'ارباح',
  'كسبت',
  'ربحت',
  'نزل الراتب',
  'نزل المرتب',
  'نزل المعاش',
  // Egyptian and Gulf, the way the same thing is said there.
  'مرتب',
  'عطوني',
  'دفعولي',
  'جابوا لي',
  // Cash named by the direction it moved, which is how a shopkeeper talks about the drawer.
  'كاش داخل',
  'داخل الصندوق',
  'وصل حواله',
  'وصلت حواله',
);

/** Money going out. */
const EXPENSE = words(
  'صرفت',
  'صرفنا',
  'شريت',
  'شربت',
  'اشتريت',
  'اشترينا',
  'جبت',
  'جبنا',
  'حاسبت',
  'كلفني',
  'اتكلف',
  'شحنت',
  'دفعت',
  'دفعنا',
  'فاتوره',
  'فواتير',
  'اجار',
  'ايجار',
  'بضاعه',
  'مقاضي',
  'سوبرماركت',
  'سوبر ماركت',
  'بقاله',
  'بنزين',
  'بترول',
  'وقود',
  'سولار',
  'ديزل',
  'قهوه',
  'كافيه',
  'كوفي',
  'شاي',
  'غداء',
  'غدا',
  'عشاء',
  'عشا',
  'فطور',
  'فطار',
  'افطار',
  'مطعم',
  'شاورما',
  'بيتزا',
  'برجر',
  'يوميه',
  'مصروف',
  'مصاريف',
  'خدت',
  'خدنا',
  // «خرج ١٢٠٠ مواصلات»: the money left. With an amount in the sentence this is an expense, not a name.
  'خرج',
  'خرجت',
  // His own words for money going out, from the first two real transcripts off his phone: «انفكت 20 الف جنيه» is what it
  // cost him, «انفقت» and «كلفت» the same, and «طلعت» / «راحت» when he means it went on something. With an amount in the
  // sentence these are spending verbs; without one there is no movement to read.
  'انفكت',
  'وانفكت',
  'انفقت',
  'وانفقت',
  'انفقنا',
  'كلفت',
  'طلعت',
  'راحت',
  'خسرت',
  'كلفه',
  'رحت للسوق',
  'من السوق',
  'تاكسي',
  'اوبر',
  'مترو',
  'ميكروباص',
  'اتوبيس',
  'اجره',
  'دواء',
  'دوا',
  'علاج',
  'صيدليه',
  'عياده',
  'كشف',
  'تحاليل',
  'كهرباء',
  'كهربا',
  'مياه',
  'مويه',
  'غاز',
  'انترنت',
  'واي فاي',
  'باقه',
  'اشتراك',
  'صيانه',
  'تصليح',
  'ادخار',
  'توفير',
  'جمعيه',
  'ملابس',
  'هدوم',
  'لبس',
  'تسوق',
  'شوبنج',
  'شوبينج',
  'هدايا',
  'عطر',
  'تعليم',
  'كورس',
  'مدرسه',
  'جامعه',
  'اكل',
  'شرب',
  'حلاق',
  'حلاقه',
  'حولت مصروف',
  'سددت فاتوره',
  'دفعت فاتوره',
  'فاتوره ميه',
  'فاتوره النور',
  'فاتوره كهربا',
  'فواتير كهربا',
  'فواتير كهرباء',
);

export const VOICE_INTENTS: readonly LexIntent[] = [
  { kind: 'PAYMENT', phrases: PAYMENT },
  { kind: 'DEBT', debtSide: 'PAYABLE', phrases: DEBT_OWED_BY_HIM },
  { kind: 'DEBT', debtSide: 'RECEIVABLE', phrases: DEBT_OWED_TO_HIM },
  { kind: 'INCOME', phrases: INCOME },
  { kind: 'EXPENSE', phrases: EXPENSE },
];

/**
 * Utility / bill words: when the speaker says «سددت فاتورة الكهرباء 5000» or «سددت الإيجار 50000» with no person
 * and no «دين», it is paying a regular bill (EXPENSE), not settling a customer/supplier debt.
 */
export const BILL_EXPENSE_WORDS: readonly string[] = [
  'فاتوره',
  'فواتير',
  'كهرباء',
  'كهربا',
  'مياه',
  'مويه',
  'غاز',
  'انترنت',
  'واي فاي',
  'نت',
  'باقه',
  'اشتراك',
  'ايجار',
  'اجار',
  'اتصالات',
  'تلفون',
  'تليفون',
  'موبايل',
  'جوال',
  'رصيد',
  'شحن',
];

/** «دفعة» and «دفعنا» are payments only when the sentence names someone, so «دفعنا إيجار» stays an expense. */
export const PAYMENT_WITH_PARTY: readonly LexPhrase[] = [
  { text: 'دفعه', requiresParty: true },
  { text: 'دفعنا', requiresParty: true },
  { text: 'دفعت دفعه', requiresParty: true },
];

export interface LexCurrency {
  readonly code: string;
  readonly phrases: readonly string[];
}

/** Longest phrase wins, so «ريال يمني» is YER even though «ريال» alone is YER too, and «ريال سعودي» is not. */
export const VOICE_CURRENCIES: readonly LexCurrency[] = [
  { code: 'YER', phrases: ['ريال يمني', 'ريال', 'ر.ي', 'يمني', 'yer'] },
  { code: 'SAR', phrases: ['ريال سعودي', 'سعودي', 'ر.س', 'sar'] },
  { code: 'USD', phrases: ['دولار', 'دولارات', 'امريكي', 'usd'] },
  { code: 'AED', phrases: ['درهم اماراتي', 'درهم', 'اماراتي', 'د.ا', 'aed'] },
  { code: 'EUR', phrases: ['يورو', 'eur'] },
  { code: 'EGP', phrases: ['جنيه مصري', 'جنيه', 'مصري', 'ج.م', 'egp'] },
  { code: 'KWD', phrases: ['دينار كويتي', 'كويتي', 'د.ك', 'kwd'] },
  { code: 'BHD', phrases: ['دينار بحريني', 'بحريني', 'د.ب', 'bhd'] },
  { code: 'OMR', phrases: ['ريال عماني', 'عماني', 'omr'] },
  { code: 'QAR', phrases: ['ريال قطري', 'قطري', 'qar'] },
];

export interface LexCategory {
  readonly category: string;
  readonly phrases: readonly string[];
}

export const VOICE_CATEGORIES: readonly LexCategory[] = [
  {
    category: 'طعام وشراب',
    phrases: [
      'قهوه',
      'كافيه',
      'كوفي',
      'نسكافيه',
      'شاي',
      'غداء',
      'غدا',
      'عشاء',
      'عشا',
      'فطور',
      'فطار',
      'افطار',
      'مطعم',
      'مطاعم',
      'وجبه',
      'شاورما',
      'بيتزا',
      'برجر',
      'ساندوتش',
      'فول',
      'طعميه',
      'كشري',
      'حلويات',
      'اكل',
      'شرب',
      'مشروبات',
      'عصير',
      'ماء',
    ],
  },
  {
    category: 'مواصلات',
    phrases: [
      'بنزين',
      'بترول',
      'ديزل',
      'سولار',
      'وقود',
      'مواصلات',
      'تاكسي',
      'اجره',
      'باص',
      'اتوبيس',
      'ميكروباص',
      'مترو',
      'سياره',
      'عربيه',
      'اوبر',
      'اندرايف',
      'مشوار كريم',
      'توصيل',
      'دليفري',
      'شحن بضاعه',
      'موقف',
      'باركنج',
      'غسيل سياره',
      'زيت سياره',
    ],
  },
  {
    category: 'رواتب وأجور',
    phrases: ['راتب', 'رواتب', 'معاش', 'يوميه', 'عامل', 'عمال', 'موظفين', 'اجور', 'مرتب'],
  },
  {
    category: 'إيجار ومرافق',
    phrases: [
      'فواتير كهرباء',
      'فواتير كهربا',
      'فاتوره كهرباء',
      'فاتوره كهربا',
      'فاتوره النور',
      'فاتوره نور',
      'فاتوره ميه',
      'فواتير ميه',
      'كهربا وميه',
      'ميه ونور',
      'ايجار',
      'اجار',
      'كهرباء',
      'كهربا',
      'مياه',
      'مويه',
      'ماي',
      'غاز',
      'انترنت',
      'واي فاي',
      'نت',
      'باقه',
      'اشتراك',
      'فاتوره',
      'فواتير',
      'اتصالات',
      'تليفون',
      'تلفون',
      'موبايل',
      'جوال',
      'رصيد',
      'شحن',
    ],
  },
  { category: 'بضاعة ومخزون', phrases: ['بضاعه', 'مخزون', 'توريد', 'مشتريات', 'جمله', 'خامات', 'تغليف'] },
  {
    category: 'سفر',
    phrases: [
      'سفر',
      'سافرت',
      'سفره',
      'رحله',
      'رحلات',
      'تذاكر',
      'تذكره',
      'طيران',
      'طيارة',
      'مطار',
      'فندق',
      'فنادق',
      'فيزا',
      'حج',
      'عمله',
    ],
  },

  { category: 'مبيعات', phrases: ['مبيعات', 'بيع', 'بعت', 'نقديه', 'ايراد', 'ايرادات'] },
  {
    category: 'مقاضي ومنزل',
    phrases: [
      'مقاضي',
      'بيت',
      'منزل',
      'سوبرماركت',
      'سوبر ماركت',
      'هايبر',
      'بقاله',
      'تموين',
      'خضار',
      'خضره',
      'فواكه',
      'فاكهه',
      'لحم',
      'لحمه',
      'دجاج',
      'فراخ',
      'سمك',
      'خبز',
      'عيش',
      'لبن',
      'حليب',
      'منظفات',
      'اغراض البيت',
      'طلبات البيت',
    ],
  },
  {
    category: 'صحة',
    phrases: [
      'دواء',
      'دوا',
      'صيدليه',
      'مستشفي',
      'مستشفى',
      'عياده',
      'دكتور',
      'علاج',
      'طبيب',
      'كشف',
      'تحليل',
      'تحاليل',
      'اشعه',
      'اسنان',
      'عمليه',
      'نظاره',
    ],
  },
  { category: 'ادخار', phrases: ['ادخار', 'توفير', 'جمعيه', 'حصاله', 'استثمار'] },
  {
    category: 'صيانة وخدمات',
    phrases: ['صيانه', 'تصليح', 'اصلاح', 'ورشه', 'كهربائي', 'سباك', 'نجار', 'حلاق', 'حلاقه'],
  },
  {
    category: 'ملابس وتسوق',
    phrases: [
      'ملابس',
      'هدوم',
      'لبس',
      'حذاء',
      'جزمه',
      'شنطه',
      'جاكيت',
      'قميص',
      'بنطلون',
      'ثوب',
      'ثياب',
      'عبايه',
      'تسوق',
      'شوبنج',
      'شوبينج',
      'مول',
      'عطر',
      'هديه',
      'هدايا',
      'اكسسوار',
      'اثاث',
      'اجهزه',
    ],
  },
  {
    category: 'تعليم',
    phrases: ['تعليم', 'مدرسه', 'جامعه', 'دروس', 'كورس', 'دورات', 'كتب', 'قرطاسيه'],
  },
];

export interface LexMethod {
  readonly method: VoiceMethod;
  readonly phrases: readonly string[];
}

/** Payment channels spoken in Yemeni, Gulf, and Egyptian everyday business speech. */
export const VOICE_METHODS: readonly LexMethod[] = [
  {
    method: 'wallet',
    phrases: [
      'محفظه',
      'جوالي',
      'فلوسك',
      'ون كاش',
      'موبايل موني',
      'فودافون كاش',
      'اتصالات كاش',
      'اورانج كاش',
      'اس تي سي باي',
      'كاش يو',
    ],
  },
  {
    method: 'cheque',
    phrases: ['شيك', 'بشيك', 'شيكات'],
  },
  {
    method: 'card',
    phrases: ['بطاقه', 'بالبطاقه', 'شبكه', 'بالشبكه', 'فيزا', 'ماستر', 'كريدت', 'صراف', 'صرافه'],
  },
  {
    method: 'transfer',
    phrases: [
      'حساب بنكي',
      'انستا باي',
      'حواله',
      'بحواله',
      'تحويل',
      'حولت',
      'حولنا',
      'حول لي',
      'حولوا لي',
      'كريمي',
      'الكريمي',
      'النجم',
      'الامتياز',
      'بنك',
      'البنك',
      'انستاباي',
      'مدى',
    ],
  },
  {
    method: 'cash',
    phrases: ['من الصندوق', 'في الصندوق', 'باليد', 'نقدا', 'نقد', 'نقدي', 'كاش'],
  },
];

export interface LexDateOffset {
  readonly offsetDays: number;
  readonly phrases: readonly string[];
}

/** Relative day cues spoken in Arabic; longest phrase wins so «قبل أمس» (-2) beats «أمس» (-1). */
export const VOICE_DATE_OFFSETS: readonly LexDateOffset[] = [
  { offsetDays: -30, phrases: ['الشهر الماضي', 'الشهر اللي فات', 'الشهر الي طاف', 'قبل شهر', 'من شهر'] },
  { offsetDays: -14, phrases: ['قبل اسبوعين', 'من اسبوعين'] },
  {
    offsetDays: -7,
    phrases: ['الاسبوع الماضي', 'الاسبوع اللي فات', 'الاسبوع الي طاف', 'قبل اسبوع', 'من اسبوع'],
  },
  { offsetDays: -2, phrases: ['قبل امس', 'اول امس', 'قبل امبارح', 'اول امبارح', 'قبل يومين', 'من يومين'] },
  { offsetDays: -1, phrases: ['امس', 'امبارح', 'البارحه', 'البارح'] },
  { offsetDays: 0, phrases: ['اليوم', 'النهارده'] },
];

/** The words that introduce a person's name in a spoken sentence. */
export const PARTY_MARKERS: readonly string[] = ['للعميل', 'للمورد', 'العميل', 'المورد', 'على', 'عند', 'من'];

/** Words that are never a person's name, even when they follow a marker. */
export const PARTY_STOP_WORDS: readonly string[] = [
  'ريال',
  'دولار',
  'درهم',
  'يمني',
  'سعودي',
  'جنيه',
  'دينار',
  'دين',
  'سداد',
  'حساب',
  // Time words: «من زمان» was read as a person named «زمان».
  'زمان',
  'قبل',
  'بعد',
  'سنين',
  'شهور',
  'ايام',
  'اسبوع',
  'يوم',
  'حسابي',
  'حسابه',
  'حسابها',
  'مصروف',
  'دخل',
  'الصندوق',
  'البنك',
  'بنك',
  'نقد',
  'نقدا',
  'كاش',
  'حواله',
  'تحويل',
  'كريمي',
  'الكريمي',
  'شيك',
  'بطاقه',
  'محفظه',
  'الف',
  'الفين',
  'الاف',
  'مليون',
  'مليونين',
  'ملايين',
  'نص',
  'نصف',
  'ربع',
  'ثلث',
  'اجل',
  'السوق',
  'سوق',
  'البائع',
  'بائع',
  'المحل',
  'محل',
  'الدكان',
  'دكان',
  // Words that sit beside a name and were being taken for one: «دفع لي أحمد ٥٠٠ من دينه» was recorded against a person
  // called «دينه», and «عطيته بضاعة ... وما دفع» against a person called «وما».
  'دينه',
  'دينها',
  'دينهم',
  'ديني',
  'خرج',
  'خرجت',
  'انفكت',
  'وانفكت',
  'انفقت',
  'وانفقت',
  'انفقنا',
  'كلفت',
  'طلعت',
  'راحت',
  'خسرت',
  'اديت',
  'أديت',
  'عطيت',
  'سلمت',
  'وفى',
  'وفيت',
  'استوفيت',
  'استوفينا',
  'تحصلت',
  'تحصلنا',
  'داخل',
  'مدين',
  'مدينين',
  'خلص',
  'خلصت',
  'اللي',
  'وما',
  'و',
  'ما',
  'شي',
  'باقي',
  'المبلغ',
  'البيعه',
  'بيعه',
  'البيعة',
  'بيعة',
  'البيت',
  'بيت',
  'الشركه',
  'المطعم',
  'الصيدليه',
  'المستشفى',
  // The day or the span a sentence mentions is never the person it is about.
  'اليوم',
  'النهارده',
  'يوم',
  'امبارح',
  'امس',
  'البارحه',
  'البارح',
  'غدا',
  'اول',
  'قبل',
  'الشهر',
  'الاسبوع',
  'السنه',
  'الخميس',
  'الجمعه',
  'السبت',
  'الاحد',
  'الاثنين',
  'الثلاثاء',
  'الاربعاء',
  // What was paid, not who was paid.
  'الدين',
  'المبلغ',
  'الفاتوره',
  'فاتوره',
  'فواتير',
  'الحساب',
  'حساب',
  'البضاعه',
  'بضاعه',
  'الايجار',
  'ايجار',
  'اجار',
  'الكهرباء',
  'كهرباء',
  'كهربا',
  'المياه',
  'مياه',
  'مويه',
  'الماء',
  'ماء',
  'غاز',
  'الانترنت',
  'انترنت',
  'باقه',
  'اشتراك',
  'رصيد',
  'شحن',
  'البنزين',
  'بنزين',
  'بترول',
  'وقود',
  'سولار',
  'ديزل',
  'الراتب',
  'راتب',
  'مرتب',
  'معاش',
  'مكافاه',
  'بونص',
  'عموله',
  'قهوه',
  'كافيه',
  'كوفي',
  'شاي',
  'غداء',
  'غدا',
  'عشاء',
  'عشا',
  'فطور',
  'فطار',
  'افطار',
  'مطعم',
  'مطاعم',
  'شاورما',
  'بيتزا',
  'برجر',
  'ساندوتش',
  'وجبه',
  'مقاضي',
  'سوبرماركت',
  'بقاله',
  'خضار',
  'فواكه',
  'لحم',
  'لحمه',
  'دجاج',
  'فراخ',
  'سمك',
  'خبز',
  'عيش',
  'لبن',
  'حليب',
  'منظفات',
  'دواء',
  'دوا',
  'علاج',
  'عياده',
  'كشف',
  'تحاليل',
  'تاكسي',
  'اوبر',
  'مترو',
  'اتوبيس',
  'ميكروباص',
  'اجره',
  'صيانه',
  'تصليح',
  'ادخار',
  'توفير',
  'جمعيه',
  'اكل',
  'شرب',
  'مشروبات',
  'ملابس',
  'هدوم',
  'لبس',
  'حذاء',
  'جزمه',
  'شنطه',
  'قميص',
  'بنطلون',
  'ثوب',
  'ثياب',
  'عبايه',
  'تسوق',
  'شوبنج',
  'شوبينج',
  'مول',
  'عطر',
  'هديه',
  'هدايا',
  'اثاث',
  'اجهزه',
  'حلاق',
  'تعليم',
  'مدرسه',
  'جامعه',
  'كورس',
  'دورات',
  'كتب',
  'مبيعات',
  'مصروفات',
  'مصاريف',
  'لقد',
  // Possessives, pronouns, fillers, and verbs that can sit next to a party marker or verb.
  'باقي',
  'فاضل',
  'فلوس',
  'مال',
  'قرض',
  'سلف',
  'سلفه',
  'دفعه',
  'قسط',
  'خصم',
  'شراء',
  'بيع',
  'اللي',
  'الي',
  'هذا',
  'هذه',
  'هو',
  'هي',
  'انا',
  'انت',
  'نحن',
  'احنا',
  'له',
  'لها',
  'لهم',
  'لي',
  'لنا',
  'ليا',
  'لينا',
  'منه',
  'منها',
  'مني',
  'عندي',
  'عندى',
  'عنده',
  'عندها',
  'عندهم',
  'عليه',
  'عليها',
  'عليهم',
  'على',
  'عليا',
  'علينا',
  'معاه',
  'معاها',
  'معه',
  'معها',
  'مع',
  'في',
  'فيه',
  'من',
  'الى',
  'عن',
  'كم',
  'كام',
  'مين',
  'هل',
  'ليش',
  'ليه',
  'ايش',
  'شو',
  'وين',
  'متى',
  'كيف',
  'يعني',
  'والله',
  'خلاص',
  'طيب',
  'عاد',
  'بس',
  'فقط',
  'كل',
  'بعض',
  'جزء',
  'شخص',
  'ناس',
  'احد',
  'حد',
  'سجل',
  'قيد',
  'اكتب',
  'اضف',
  'اديت',
  'سلمت',
  'سلمته',
  'عطيت',
  'عطيته',
  'اعطيت',
  'اعطيته',
  'جاب',
  'جبت',
  'جبنا',
  'جالي',
  'جاني',
  'نزل',
  'شحنت',
  'حاسبت',
  'كلفني',
  'اتكلف',
  'دفعت',
  'دفعته',
  'دفعنا',
  'سددت',
  'سددنا',
  'حولت',
  'حولنا',
  'صرفت',
  'صرفنا',
  'اشتريت',
  'شريت',
  'قبضت',
  'استلمت',
  'بعت',
  'سلفت',
  'سلفنا',
  'اقرضت',
  'استلفت',
  'تسلفت',
  'اتسلفت',
  'اقترضت',
  'اخذت',
  'خدت',
];

/** The words a sentence uses to say «this is only part of it»: a half or a share is not a figure to record. */
export const PARTIAL_WORDS: readonly string[] = ['نص', 'نصف', 'جزء', 'بعض', 'شويه', 'شوي', 'باقي المبلغ'];

/** The verbs that make a spending sentence a spending sentence, so a bare noun is not enough on its own. */
export const EXPENSE_VERBS: readonly string[] = [
  'صرفت',
  'صرفنا',
  'اصرفت',
  'دفعت',
  'دفعنا',
  'شريت',
  'شرينا',
  'اشتريت',
  'اشترينا',
  'جبت',
  'جبنا',
  'حاسبت',
  'كلفني',
  'اتكلف',
  'شحنت',
  'خرجت',
  'طلع',
  'حولت',
];

export interface LexScale {
  readonly value: number;
  readonly phrases: readonly string[];
}

/** A spoken tens or hundreds word standing before ألف multiplies it: خمسين ألف is fifty thousand, not one. */
export const VOICE_SCALES: readonly LexScale[] = [
  { value: 900, phrases: ['تسعمائه', 'تسعميه', 'تسعمئه'] },
  {
    value: 800,
    phrases: ['ثمانمائه', 'ثمانميه', 'ثمانمئه', 'ثمنمائه', 'ثمنميه'],
  },
  { value: 700, phrases: ['سبعمائه', 'سبعميه', 'سبعمئه'] },
  { value: 600, phrases: ['ستمائه', 'ستميه', 'ستمئه'] },
  { value: 500, phrases: ['خمسمائه', 'خمسميه', 'خمسمئه'] },
  { value: 400, phrases: ['اربعمائه', 'اربعميه', 'اربعمئه'] },
  {
    value: 300,
    phrases: ['ثلاثمائه', 'ثلاثميه', 'ثلاثمئه', 'تلتميه', 'تلتمائه'],
  },
  { value: 200, phrases: ['مئتين', 'مائتين', 'مئتان', 'مائتان', 'ميتين'] },
  { value: 100, phrases: ['مئه', 'مائه', 'ميه'] },
  { value: 90, phrases: ['تسعين', 'تسعون'] },
  { value: 80, phrases: ['ثمانين', 'ثمانون'] },
  { value: 70, phrases: ['سبعين', 'سبعون'] },
  { value: 60, phrases: ['ستين', 'ستون'] },
  { value: 50, phrases: ['خمسين', 'خمسون'] },
  { value: 40, phrases: ['اربعين', 'اربعون'] },
  { value: 30, phrases: ['ثلاثين', 'ثلاثون', 'تلاتين'] },
  { value: 20, phrases: ['عشرين', 'عشرون'] },
];

/**
 * The أعطى family, which is not one kind. «أدّى لي» is money reaching him and «أديت له» is money leaving his hand;
 * either can be a debt, a payment or an ordinary expense, so the sentence around it decides and a bare one decides
 * nothing. Kept apart from the intents so the parser can apply that rule.
 */
export const HANDOVER_TO_ME: readonly string[] = [
  'ادى لي',
  'ادا لي',
  'ادالى',
  'اداني',
  'عطاني',
  'عطى لي',
  'اعطاني',
  'سلمني',
  'ناولني',
  'دفع لي',
  'جاب لي',
];

export const HANDOVER_OUT: readonly string[] = [
  'اديت له',
  'اديت',
  'عطيت',
  'عطيته',
  'اعطيته',
  'سلمته',
  'سلمت له',
  'دفعته',
];

/** Words that make a hand-over a debt rather than an expense: money he expects back. */
export const DEBT_CONTEXT: readonly string[] = [
  'دين',
  'ديون',
  'سلف',
  'سلفه',
  'قرض',
  'استلف',
  'له عند',
  'لي عنده',
];

/** Words that settle a debt rather than create one. */
export const SETTLEMENT_CONTEXT: readonly string[] = ['سداد', 'سدد', 'سددت', 'تسديد'];

/** Words that make a hand-over an ordinary expense: something was bought or paid for. */
export const THING_WORDS: readonly string[] = ['فاتوره', 'شراء', 'اشتريت', 'شريت', 'دفعت'];

/** The number words one to nineteen, so «خمسة آلاف» is five thousand and «خمسة وعشرين» is twenty-five. */
export const SMALL_NUMBERS: readonly LexScale[] = [
  { value: 19, phrases: ['تسعه عشر', 'تسعتعش', 'تسعتاشر'] },
  { value: 18, phrases: ['ثمانيه عشر', 'ثمنتعش', 'تمنتاشر'] },
  { value: 17, phrases: ['سبعه عشر', 'سبعتعش', 'سبعتاشر'] },
  { value: 16, phrases: ['سته عشر', 'ستعش', 'ستاشر'] },
  { value: 15, phrases: ['خمسه عشر', 'خمسطعش', 'خمستاشر'] },
  { value: 14, phrases: ['اربعه عشر', 'اربعطعش', 'اربعتاشر'] },
  { value: 13, phrases: ['ثلاثه عشر', 'ثلاثطعش', 'تلتاشر'] },
  { value: 12, phrases: ['اثنا عشر', 'اثني عشر', 'اثنعش', 'اتناشر'] },
  { value: 11, phrases: ['احد عشر', 'احدعش', 'حداشر'] },
  { value: 10, phrases: ['عشره', 'عشر'] },
  { value: 9, phrases: ['تسعه', 'تسع'] },
  { value: 8, phrases: ['ثمانيه', 'ثمان', 'تمانيه'] },
  { value: 7, phrases: ['سبعه', 'سبع'] },
  { value: 6, phrases: ['سته', 'ست'] },
  { value: 5, phrases: ['خمسه', 'خمس'] },
  { value: 4, phrases: ['اربعه', 'اربع'] },
  { value: 3, phrases: ['ثلاثه', 'ثلاث', 'تلاته'] },
  { value: 2, phrases: ['اثنين', 'اثنان', 'اتنين'] },
  { value: 1, phrases: ['واحد'] },
];

export const THOUSAND_WORDS: readonly string[] = ['الف', 'الاف', 'الفين'];
export const MILLION_WORDS: readonly string[] = ['مليون', 'مليونين', 'ملايين'];

/** Words that mean a half or a quarter: «نص ألف» is 500, «ربع ألف» is 250, «ألف ونص» is 1500. */
export const HALF_WORDS: readonly string[] = ['نص', 'نصف'];
export const QUARTER_WORDS: readonly string[] = ['ربع'];

/** A word without its definite article, so «الراتب» and «راتب» are one word to the matcher. */
function bare(word: string): string {
  return word.length > 3 && word.startsWith('ال') ? word.slice(2) : word;
}

/** The phrases the parser matches, ready to compare against a normalised sentence. */
export function isPhraseIn(haystack: string, phrase: string): boolean {
  const words = haystack
    .split(' ')
    .filter((word) => word !== '')
    .map(bare);
  const wanted = phrase
    .split(' ')
    .filter((word) => word !== '')
    .map(bare);
  for (let at = 0; at + wanted.length <= words.length; at += 1) {
    let matched = true;
    for (let index = 0; index < wanted.length; index += 1) {
      if (words[at + index] !== wanted[index]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

/** How many words a phrase has, so a longer phrase can beat a shorter one. */
export function phraseWeight(phrase: string): number {
  return phrase.split(' ').length;
}

/** Selling or buying on credit: no cash moves, a receivable or a payable is created instead. */
export const CREDIT_MARKERS: readonly string[] = [
  'بالتقسيط',
  'تقسيط',
  'بالاجل',
  'بالتاجيل',
  'على الحساب',
  'علي الحساب',
  'على حسابه',
  'على حسابها',
  'وما دفع',
  'ما دفع',
  'وما سدد',
  'ما سدد',
  'وما دفعوا',
];

/** The verbs that say the merchant bought, so a credit sentence is a payable rather than a receivable. */
export const PURCHASE_VERBS: readonly string[] = ['شريت', 'اشتريت', 'اشترينا', 'شرينا'];

/** The verbs that say the merchant sold or handed goods over, so a credit sentence is a receivable. */
export const SALE_VERBS: readonly string[] = [
  'بعت',
  'بعنا',
  'سلمته',
  'سلمت له',
  'عطيته',
  'عطيت',
  'اعطيته',
  'أعطيته',
  'أخذ مني',
  'اخد مني',
  'خذ مني',
];

/** The supplier is the other side of a purchase on account, whether or not a buying verb was said. */
export const SUPPLIER_PHRASES: readonly string[] = ['للمورد', 'من المورد', 'على المورد', 'المورد'];

/** Money arriving from a person against a balance: a collection, never income. */
export const COLLECTION_PHRASES: readonly string[] = [
  'دفع لي',
  'دفعلى',
  'دفعلي',
  'جاب لي',
  'جابلي',
  'جاني منه',
  'جانى منه',
  'جاني منها',
  'استلمت منه',
  'استلمت منها',
  'قبضت منه',
  'قبضت منها',
  'حصلت منه',
  'حصلت منها',
  'عطاني على حسابه',
  'أعطاني على حسابه',
  'اعطاني على حسابه',
];

/** The words that point at a balance being settled, which turn a hand-over into a payment rather than income. */
export const DEBT_REFERENCE_PHRASES: readonly string[] = [
  'على الحساب',
  'علي الحساب',
  'على حسابه',
  'على حسابها',
  'من دينه',
  'من دينها',
  'من دينهم',
  'من اللي عليه',
  'من اللي عليها',
  'باقي الدين',
  'باقي عليه',
  'باقي عليها',
  'وخلص الحساب',
  'خلص الحساب',
  'سداد',
  'تسديد',
];

/** The verbs of money arriving in his hand, which with a balance reference is a collection. */
export const RECEIVE_VERBS: readonly string[] = [
  'سلمني',
  'سلمنى',
  'استلمت',
  'استلمنا',
  'قبضت',
  'قبضنا',
  'حصلت',
  'حصلنا',
  'جاني',
  'جانا',
  'دفع',
  'سدد',
];
