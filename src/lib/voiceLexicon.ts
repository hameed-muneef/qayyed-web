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
  'راتب',
  'دخل',
  'وصلني',
  'حول لي',
  'ارباح',
  // Egyptian and Gulf, the way the same thing is said there.
  'مرتب',
  'عطوني',
  'دفعولي',
  'جابوا لي',
);

/** Money going out. */
const EXPENSE = words(
  'صرفت',
  'صرفنا',
  'شريت',
  'شربت',
  'اشتريت',
  'اشترينا',
  'دفعت',
  'دفعنا',
  'فاتوره',
  'اجار',
  'ايجار',
  'بضاعه',
  'مقاضي',
  'بنزين',
  'بترول',
  'قهوه',
  'شاي',
  'غداء',
  'عشاء',
  'فطور',
  'يوميه',
  'مصروف',
  'مصاريف',
  'خدت',
  'خدنا',
  'كلفه',
  'رحت للسوق',
  'من السوق',
  'تاكسي',
  'اجره',
  'دواء',
  'صيدليه',
  'كهرباء',
  'مياه',
  'انترنت',
);

export const VOICE_INTENTS: readonly LexIntent[] = [
  { kind: 'PAYMENT', phrases: PAYMENT },
  { kind: 'DEBT', debtSide: 'PAYABLE', phrases: DEBT_OWED_BY_HIM },
  { kind: 'DEBT', debtSide: 'RECEIVABLE', phrases: DEBT_OWED_TO_HIM },
  { kind: 'INCOME', phrases: INCOME },
  { kind: 'EXPENSE', phrases: EXPENSE },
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
  { category: 'طعام وشراب', phrases: ['قهوه', 'شاي', 'غداء', 'عشاء', 'فطور', 'مطعم', 'اكل', 'عصير', 'ماء'] },
  { category: 'مواصلات', phrases: ['بنزين', 'بترول', 'ديزل', 'مواصلات', 'تاكسي', 'اجره', 'باص', 'سياره'] },
  { category: 'رواتب وأجور', phrases: ['راتب', 'رواتب', 'يوميه', 'عامل', 'عمال', 'اجور', 'مرتب'] },
  { category: 'إيجار ومرافق', phrases: ['ايجار', 'اجار', 'كهرباء', 'مياه', 'انترنت', 'نت', 'فاتوره'] },
  { category: 'بضاعة ومخزون', phrases: ['بضاعه', 'مخزون', 'توريد', 'مشتريات', 'جمله'] },
  { category: 'مبيعات', phrases: ['مبيعات', 'بيع', 'بعت', 'نقديه'] },
  { category: 'مقاضي ومنزل', phrases: ['مقاضي', 'بيت', 'منزل', 'سوبرماركت', 'بقاله', 'خضار'] },
  { category: 'صحة', phrases: ['دواء', 'صيدليه', 'مستشفي', 'دكتور', 'علاج', 'طبيب'] },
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
  'دين',
  'سداد',
  'مصروف',
  'دخل',
  'الصندوق',
  'البنك',
  'نقد',
  'الف',
  'الفين',
  'الاف',
  'نص',
  'اجل',
  'السوق',
  // The day or the span a sentence mentions is never the person it is about.
  'اليوم',
  'يوم',
  'امبارح',
  'امس',
  'غدا',
  'اول',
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
  'الحساب',
  'البضاعه',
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
  'خرجت',
  'طلع',
];

export interface LexScale {
  readonly value: number;
  readonly phrases: readonly string[];
}

/** A spoken tens or hundreds word standing before ألف multiplies it: خمسين ألف is fifty thousand, not one. */
export const VOICE_SCALES: readonly LexScale[] = [
  { value: 50, phrases: ['خمسين', 'خمسون'] },
  { value: 20, phrases: ['عشرين', 'عشرون'] },
  { value: 30, phrases: ['ثلاثين', 'ثلاثون'] },
  { value: 40, phrases: ['اربعين', 'اربعون'] },
  { value: 60, phrases: ['ستين', 'ستون'] },
  { value: 70, phrases: ['سبعين', 'سبعون'] },
  { value: 80, phrases: ['ثمانين', 'ثمانون'] },
  { value: 90, phrases: ['تسعين', 'تسعون'] },
  { value: 500, phrases: ['خمسمائه', 'خمسميه', 'خمسمئه'] },
  { value: 200, phrases: ['مئتين', 'مائتين', 'مئتان', 'مائتان'] },
  { value: 100, phrases: ['مئه', 'مائه', 'ميه'] },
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

/** The number words one to ten, so «خمسة آلاف» is five thousand and not a bare thousand. */
export const SMALL_NUMBERS: readonly LexScale[] = [
  { value: 10, phrases: ['عشره'] },
  { value: 9, phrases: ['تسعه'] },
  { value: 8, phrases: ['ثمانيه'] },
  { value: 7, phrases: ['سبعه'] },
  { value: 6, phrases: ['سته'] },
  { value: 5, phrases: ['خمسه'] },
  { value: 4, phrases: ['اربعه'] },
  { value: 3, phrases: ['ثلاثه'] },
  { value: 2, phrases: ['اثنين', 'اثنان'] },
];

export const THOUSAND_WORDS: readonly string[] = ['الف', 'الاف', 'الفين'];

/** Words that mean a half: «نص ألف» is five hundred. */
export const HALF_WORDS: readonly string[] = ['نص'];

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
