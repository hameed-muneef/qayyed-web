/**
 * The money shapes, in one table, for both readers.
 *
 * The same words are read twice in this app: the recorder reads them to decide what a spoken sentence means, and the
 * query layer reads them to decide which way a question runs. Kept in two places they drift, and a phrase ends up
 * meaning one thing when the merchant asks and another when he records («جاب لي» is money coming in when he asks, and
 * a sentence whose type he must choose when he records). Both sides import from here.
 */

/** What a question is asking about, before any figure is produced. */
export type QueryDirection = 'TO_ME' | 'I_OWE' | 'INFLOW' | 'OUTFLOW' | 'NET';

/**
 * His five lists, word for word.
 *
 * The first block is the specification he wrote on 31 December 2026 (v1). The second block is his own extension of it,
 * written the next day (v2), appended rather than merged: every v1 string stays exactly as he wrote it, and nothing in
 * v2 withdraws one. Where the two spell the same word differently («أطلب من» and «اطلب من») both are kept and the
 * layer's normalizer reads them as one.
 */
export const DIRECTION_PHRASES: Readonly<Record<Exclude<QueryDirection, 'NET'>, readonly string[]>> = {
  // لي عنده / مدينون
  TO_ME: [
    // v1
    'لي عند',
    'ليا عند',
    'عليه كم',
    'عليه كام',
    'عليهم كم',
    'أطلب من',
    'أطلبه',
    'فلوسي اللي بره',
    'الزلط اللي بره',
    'باقي عند',
    'متبقي عند',
    'كم لي',
    'كم ليا',
    'وش لي عند',
    // v2
    'لنا عند',
    'اطلب من',
    'اطلبهم',
    'اللي بره',
    'فلوسي بره',
    'زلط بره',
    'عاد عند',
    'ايش لي عند',
    'ديون الناس',
    'الناس عليهم',
    'الزباين عليهم',
    'مدينين',
    // v3: the Gulf way of saying whose money is with whom, and the Egyptian «ليك» for «لي».
    'فلوسي عند',
    'ليك عند',
  ],
  // عليّ له / دائنون
  I_OWE: [
    // v1
    'علي ل',
    'عليا ل',
    'له عندي',
    'ليه عندي',
    'لهم عندي',
    'يطلبني',
    'يطلبنا',
    'يبيني',
    'علي دين',
    'ديوني للناس',
    'كم علي',
    'كم عليا',
    'وش علي',
    'كم له',
    'له كم',
    // v2
    'علينا ل',
    'يبغاني',
    'عايز مني',
    'بده مني',
    'ديون علي',
    'كام علي',
    'ايش علي',
    'كام ليه',
    'مديون بكم',
    'التزامات',
    'دائنين',
    'للموردين',
    // v3: «أنا مدين لأحمد» said with the pronoun he uses in Egypt and the Gulf.
    'انا مدين ل',
    // v3: the obligation with the addressed pronoun: «كم عليك» is «كم علي» said to the merchant's face.
    'عليك',
  ],
  // داخل / تحصيل
  INFLOW: [
    // v1
    'دفع لي',
    'سدد لي',
    'حول لي',
    'جاب لي',
    'سلمني',
    'استلمت من',
    'قبضت من',
    'كم قبضت',
    'كم دخل',
    // v2
    'عطاني',
    'اعطاني',
    'اخذت منه',
    'حصلت من',
    'كام دخل',
    'تحصيل',
    'مقبوضات',
    'وارد',
    'وصلني من',
    'دخلتلي',
    'سدد حسابه',
    // v3: the attached pronoun of «دفعلي», and the Egyptian «خدت من».
    'دفعلي',
    'دفعى',
    'خدت من',
  ],
  // خارج / سداد
  OUTFLOW: [
    // v1
    'دفعت ل',
    'سددت ل',
    'حولت ل',
    'عطيت',
    'سلمت ل',
    'كم دفعت',
    'كم صرفت',
    'كم خرجت',
    'كم سددت',
    // v2
    'اعطيت',
    'كام دفعت',
    'طلع من الصندوق',
    'خرج من الخزنة',
    'مدفوعات',
    'مصروفات',
    'سداد ديون',
    'وفيت',
    // v3: «سلمت أحمد» with no preposition, which is how the Gulf says it.
    'سلمت',
  ],
};

/**
 * The shapes the recorder shares with the table above.
 *
 * «جاب لي» is money in when the merchant asks, and on the recording side it is a sentence whose type he must choose —
 * the shape is the same shape, and it is written once.
 */
export const BROUGHT_TO_ME_SHAPES: readonly string[] = ['جاب لي', 'جاب لى', 'جابلي'];

/** «له عندي» and its spellings: the party holds the money, so the merchant owes it. */
export const PARTY_HAS_IT_SHAPES: readonly string[] = ['له عندي', 'ليه عندي', 'لها عندي', 'لهم عندي'];
