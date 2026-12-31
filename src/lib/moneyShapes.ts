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

/** His five lists, word for word, from the specification he wrote on 31 December 2026. */
export const DIRECTION_PHRASES: Readonly<Record<Exclude<QueryDirection, 'NET'>, readonly string[]>> = {
  // لي عنده / مدينون
  TO_ME: [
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
  ],
  // عليّ له / دائنون
  I_OWE: [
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
  ],
  // داخل / تحصيل
  INFLOW: ['دفع لي', 'سدد لي', 'حول لي', 'جاب لي', 'سلمني', 'استلمت من', 'قبضت من', 'كم قبضت', 'كم دخل'],
  // خارج / سداد
  OUTFLOW: ['دفعت ل', 'سددت ل', 'حولت ل', 'عطيت', 'سلمت ل', 'كم دفعت', 'كم صرفت', 'كم خرجت', 'كم سددت'],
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
