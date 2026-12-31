/**
 * The scenario corpus: the sentences, what each must produce, and the classification of one result.
 *
 * Kept apart from `run.ts` so the gate (`corpus.test.ts`) and the readable table run exactly the same corpus.
 */
import { parseArabicVoiceEntry } from '../../src/lib/voiceEntry';
import { movementOfferFor } from '../../src/features/ask/movementOffer';
import { askLocally, type AskCashRow, type AskData } from '../../src/lib/ask';
import { minor } from '../../src/domain/money';

export type Kind = 'INCOME' | 'EXPENSE' | 'DEBT' | 'PAYMENT' | 'ASK' | null;
export type Bucket = 'correct' | 'asked' | 'wrong';

export interface MovementLine {
  readonly text: string;
  /** The kind it must be read as. 'ASK' means the only acceptable outcome is a question back. */
  readonly want: Kind;
  readonly amount?: string;
  readonly party?: string;
  readonly side?: 'RECEIVABLE' | 'PAYABLE';
  readonly currency?: string;
  readonly why?: string;
}

export const BOOK_PARTIES = ['أحمد علي', 'سالم', 'أبو بكر'];
export const BOOK_CURRENCY = 'YER';

/** «١٢٠٠» and «1,200» both become '1200', so a figure is compared as a number, not as a string. */
const digits = (text: string | null): string | null => {
  if (text === null) return null;
  const map: Record<string, string> = {
    '٠': '0',
    '١': '1',
    '٢': '2',
    '٣': '3',
    '٤': '4',
    '٥': '5',
    '٦': '6',
    '٧': '7',
    '٨': '8',
    '٩': '9',
  };
  const ascii = [...text].map((ch) => map[ch] ?? ch).join('');
  const numeric = ascii.replace(/[^\d.]/g, '');
  return numeric === '' ? null : numeric;
};

export const MOVEMENTS: readonly MovementLine[] = [
  // --- income, with an amount ---------------------------------------------------------------
  { text: 'قبضت من أحمد 15000 مبيعات', want: 'INCOME', amount: '15000', party: 'أحمد' },
  { text: 'بعت بضاعة بـ ٢٠٠٠٠ ريال', want: 'INCOME', amount: '20000' },
  { text: 'دخل اليوم خمس مية ريال من الزبون', want: 'INCOME', amount: '500' },
  { text: 'وصلني ألفين من أبو بكر', want: 'INCOME', amount: '2000', party: 'أبو بكر' },
  { text: 'الوارد ٧٥٠٠', want: 'INCOME', amount: '7500' },
  { text: 'حصلت من سالم عشرين ألف', want: 'INCOME', amount: '20000', party: 'سالم' },
  { text: 'كاش داخل 3000 من البيعة', want: 'INCOME', amount: '3000' },
  // --- income, no amount ---------------------------------------------------------------------
  { text: 'قبضت من أحمد', want: 'ASK', why: 'no figure stated' },
  { text: 'بعت بضاعة اليوم', want: 'ASK', why: 'no figure stated' },
  // --- expense, with an amount ---------------------------------------------------------------
  { text: 'صرفت ٥٠٠ ريال يمني بنزين', want: 'EXPENSE', amount: '500' },
  { text: 'شريت مقاضي ٣٠٠٠ ريال', want: 'EXPENSE', amount: '3000' },
  { text: 'فاتورة الكهرباء 15000', want: 'EXPENSE', amount: '15000' },
  { text: 'دفعت إيجار المحل ألفين وخمس مية', want: 'EXPENSE', amount: '2500' },
  { text: 'رحت للسوق وصرفت ٢٠٠٠', want: 'EXPENSE', amount: '2000' },
  { text: 'صرفت على العمال تسع مية وخمسين', want: 'EXPENSE', amount: '950' },
  { text: 'خرج ١٢٠٠ مواصلات', want: 'EXPENSE', amount: '1200' },
  { text: 'صرفت ٥٠٠ أمس', want: 'EXPENSE', amount: '500' },
  { text: 'صرفت ٥٠٠ يوم ١٢', want: 'EXPENSE', amount: '500', why: 'the 12 is a day, not a figure' },
  { text: 'صرفت ٥٠٠ قبل يومين', want: 'EXPENSE', amount: '500' },
  { text: 'اشتريت كراتين ٤٠٠٠ من تاريخ ٥/١٢', want: 'EXPENSE', amount: '4000' },
  // --- expense, no amount --------------------------------------------------------------------
  { text: 'صرفت على البنزين', want: 'ASK', why: 'no figure stated' },
  { text: 'شريت مقاضي', want: 'ASK', why: 'no figure stated' },
  // --- debt owed to him (RECEIVABLE) --------------------------------------------------------
  { text: 'سجل عند أحمد علي ٢٠ ألف', want: 'DEBT', amount: '20000', party: 'أحمد علي', side: 'RECEIVABLE' },
  { text: 'أدّالي سالم ١٥٠٠', want: 'DEBT', amount: '1500', party: 'سالم', side: 'RECEIVABLE' },
  { text: 'دين لك على أبو بكر خمس مية', want: 'DEBT', amount: '500', party: 'أبو بكر', side: 'RECEIVABLE' },
  { text: 'باقي عند الزبون ٧٥٠٠', want: 'DEBT', amount: '7500', side: 'RECEIVABLE' },
  { text: 'أخذه بالأجل ١٢٠٠', want: 'DEBT', amount: '1200', side: 'RECEIVABLE' },
  {
    text: 'سجل على محمد ٣٠٠٠',
    want: 'DEBT',
    amount: '3000',
    party: 'محمد',
    side: 'RECEIVABLE',
    why: 'party not in the book',
  },
  { text: 'سالمي عليه ٢٠٠٠', want: 'DEBT', amount: '2000', side: 'RECEIVABLE', why: 'one letter from سالم' },
  {
    text: 'ساليم أخد بضاعة بـ ٢٥٠٠',
    want: 'DEBT',
    amount: '2500',
    side: 'RECEIVABLE',
    why: 'one letter from سالم',
  },
  // --- debt he owes (PAYABLE) ---------------------------------------------------------------
  { text: 'عليّ دين للمورد ٢٠٠٠٠', want: 'DEBT', amount: '20000', side: 'PAYABLE' },
  { text: 'أنا مدين لأبو بكر ٥٠٠٠', want: 'DEBT', amount: '5000', party: 'أبو بكر', side: 'PAYABLE' },
  { text: 'دين عليّ ١٢٠٠ لسالم', want: 'DEBT', amount: '1200', party: 'سالم', side: 'PAYABLE' },
  {
    text: 'مطلوب منه ٣٠٠٠',
    want: 'DEBT',
    amount: '3000',
    side: 'RECEIVABLE',
    why: 'owed by him, so a debt for the shop',
  },
  // --- payments on a debt ------------------------------------------------------------------
  { text: 'دفع لي أحمد ٥٠٠ من دينه', want: 'PAYMENT', amount: '500', party: 'أحمد' },
  { text: 'سدد سالم ٢٠٠٠ من أصل ٢٠ ألف', want: 'ASK', why: 'two figures: the app must ask which one' },
  { text: 'استلمت من أبو بكر ١٠٠٠ على الحساب', want: 'PAYMENT', amount: '1000', party: 'أبو بكر' },
  { text: 'حصلت منه ٥٠٠ وخلص الحساب', want: 'PAYMENT', amount: '500' },
  { text: 'قبضت منه ٣٠٠٠ سداد', want: 'PAYMENT', amount: '3000' },
  { text: 'سدّد كل اللي عليه', want: 'ASK', why: 'a full payment with no figure: the app must ask how much' },
  // --- genuinely two-way: the app must ask, never guess ------------------------------------
  // A payment verb with a person and an amount is money spent at his shop. The sheet used to open undecided here and
  // the merchant had to type a row he had already said out loud.
  { text: 'دفعت ٥٠٠ لسالم', want: 'EXPENSE', amount: '500', party: 'سالم' },
  { text: 'سالم ٥٠٠', want: 'ASK', why: 'a name and a figure, no verb' },
  { text: 'حولت ٥٠٠ لسالم', want: 'ASK', why: 'a transfer: expense, payment, or neither' },
  { text: 'خمسمية من سالم', want: 'ASK', why: 'direction unstated' },
  { text: 'سالم وأحمد ٥٠٠', want: 'ASK', why: 'two people, one figure' },
  { text: 'دفعت لسالم واستلمت من أحمد ٥٠٠', want: 'ASK', why: 'two intents in one sentence' },
  // --- currency that is not the book's -----------------------------------------------------
  { text: 'صرفت ٥٠٠ ريال سعودي', want: 'EXPENSE', amount: '500', currency: 'SAR' },
  { text: 'قبضت ١٠٠ دولار', want: 'INCOME', amount: '100', currency: 'USD' },
  { text: 'دفعت ٢٠٠ جنيه', want: 'EXPENSE', amount: '200', currency: 'EGP' },
  { text: 'صرفت ٥٠٠٠ في مصر', want: 'EXPENSE', amount: '5000', why: 'a place, not a currency' },
  // --- Egyptian phrasing for the same intents ----------------------------------------------
  { text: 'صرفت ٣٠٠ جنيه على الأكل', want: 'EXPENSE', amount: '300' },
  { text: 'جالي ١٥٠٠ من الزبون', want: 'INCOME', amount: '1500' },
  { text: 'عليا دين لمحمد ٢٠٠٠', want: 'DEBT', amount: '2000', side: 'PAYABLE' },
  { text: 'أخدت من أحمد ٥٠٠ بالتقسيط', want: 'DEBT', amount: '500', party: 'أحمد', side: 'RECEIVABLE' },
  { text: 'دفعت لأحمد ٧٠٠', want: 'EXPENSE', amount: '700', party: 'أحمد' },
  // --- deliberately malformed --------------------------------------------------------------
  { text: 'صرفت', want: 'ASK', why: 'a verb and nothing else' },
  { text: '٥٠٠', want: 'ASK', why: 'a figure and nothing else' },
  { text: 'صرفت ٥٠٠ ٦٠٠', want: 'ASK', why: 'two figures, no way to choose' },
  { text: 'صرفت خمسة آلاف ريال يمني على البنزين والحوالات', want: 'EXPENSE', amount: '5000' },
  { text: 'كم صرفت اليوم', want: 'ASK', why: 'a question typed into the movement field' },
  { text: 'دين', want: 'ASK', why: 'one word' },
  { text: 'سجل لي حساب جديد', want: 'ASK', why: 'no figure, no person' },
  { text: 'صرفت ٥٠٠ ريال يمني بنزين وما بقي شي', want: 'EXPENSE', amount: '500' },
  { text: 'حول ٥٠٠', want: 'ASK', why: 'no direction' },
  { text: 'بعت بكل شي', want: 'ASK', why: 'no figure' },

  // --- second block: the shop's own words, and the numbers he actually says -----------------
  { text: 'بعت قات بـ ٥٠٠٠', want: 'INCOME', amount: '5000' },
  { text: 'جاني من المزاد ١٢ ألف', want: 'INCOME', amount: '12000' },
  { text: 'وصل حوالة ٥٠ ألف من أحمد', want: 'INCOME', amount: '50000', party: 'أحمد' },
  // A name the book does not hold yet: the money still came from him, and the entry has to say so rather than lose him.
  { text: 'وصل حوالة ٥٠ ألف من ماهر', want: 'INCOME', amount: '50000', party: 'ماهر' },
  { text: 'بعت بالتقسيط ٨٠٠٠ لأبو بكر', want: 'DEBT', amount: '8000', party: 'أبو بكر', side: 'RECEIVABLE' },
  { text: 'شريت من المورد بـ ٣٠ ألف على الحساب', want: 'DEBT', amount: '30000', side: 'PAYABLE' },
  { text: 'عطيته بضاعة بـ ١٥٠٠ وما دفع', want: 'DEBT', amount: '1500', side: 'RECEIVABLE' },
  { text: 'صرفت مية ألف على البضاعة', want: 'EXPENSE', amount: '100000' },
  { text: 'صرفت ألف وخمس مية على الديزل', want: 'EXPENSE', amount: '1500' },
  { text: 'صرفت ربع المية ألف', want: 'EXPENSE', amount: '25000', why: 'a quarter of a hundred thousand' },
  { text: 'صرفت نص المبلغ', want: 'ASK', why: 'half of what: no figure to record' },
  { text: 'دفعت ١٢٠٠ شيك', want: 'EXPENSE', amount: '1200' },
  { text: 'حولت ٥٠٠ من الصندوق للبنك', want: 'ASK', why: 'an internal transfer, not income or expense' },
  { text: 'صرفت ٥٠٠ نقدا من الدرج', want: 'EXPENSE', amount: '500' },
  { text: 'قبضت ٣٠٠٠ كاش', want: 'INCOME', amount: '3000' },
  {
    text: 'سجل دين لابن علي ٢٠٠٠',
    want: 'DEBT',
    amount: '2000',
    side: 'RECEIVABLE',
    why: 'a name with a family prefix',
  },
  { text: 'أبو بكر عليه ٤٠٠٠ من زمان', want: 'DEBT', amount: '4000', party: 'أبو بكر', side: 'RECEIVABLE' },
  { text: 'سالم دفع ١٠٠٠ من اللي عليه', want: 'PAYMENT', amount: '1000', party: 'سالم' },
  { text: 'أحمد سدد ٢٥٠٠', want: 'PAYMENT', amount: '2500', party: 'أحمد' },
  { text: 'جاب لي ٥٠٠ باقي الدين', want: 'PAYMENT', amount: '500' },
  { text: 'دفع نص اللي عليه', want: 'ASK', why: 'a part of a debt with no figure' },
  { text: 'صرفت يوم الخميس ٧٠٠', want: 'EXPENSE', amount: '700' },
  { text: 'صرفت بداية الشهر ٩٠٠', want: 'EXPENSE', amount: '900' },
  { text: 'صرفت ٥٠٠ من يومين', want: 'EXPENSE', amount: '500' },
  { text: 'قبضت ٢٠٠٠ أول الشهر', want: 'INCOME', amount: '2000' },
  { text: 'صرفت ٥٠٠ ريال سعودي على البنزين', want: 'EXPENSE', amount: '500', currency: 'SAR' },
  { text: 'قبضت ٥٠ دولار من الزبون', want: 'INCOME', amount: '50', currency: 'USD' },
  { text: 'صرفت ١٠٠٠ درهم', want: 'EXPENSE', amount: '1000', currency: 'AED' },
  { text: 'صرفت ٥٠٠٠ ريال يمني و٢٠ دولار', want: 'ASK', why: 'two currencies in one sentence' },
  {
    text: 'عندي ٥٠٠٠ ريال و١٠٠ دولار في الدرج',
    want: 'ASK',
    why: 'a question about the drawer, not a movement',
  },
  { text: 'صرفت ٥٠٠ على الكهربا والماي', want: 'EXPENSE', amount: '500' },
  { text: 'دفعت ٢٠٠٠ للعمال حق الأسبوع', want: 'EXPENSE', amount: '2000' },
  { text: 'بعت الثلاجة بـ ٣٠٠٠', want: 'INCOME', amount: '3000' },
  { text: 'صرفت ٥٠٠ ريال على الفطور', want: 'EXPENSE', amount: '500' },
  { text: 'صرفت ٥٠٠ ريال على فطور العمال', want: 'EXPENSE', amount: '500' },
  { text: 'دين على سالم ١٠٠٠ ودين لي عليه ٢٠٠٠', want: 'ASK', why: 'the same person, both directions' },

  // ===== cluster 1: a figure next to a day, a time, or a filler ============================
  { text: 'صرفت ٥٠٠ في ١٢', want: 'EXPENSE', amount: '500' },
  { text: 'صرفت يوم ١٢ خمس مية', want: 'EXPENSE', amount: '500' },
  { text: 'صرفت ١٢٠٠ يوم ٣', want: 'EXPENSE', amount: '1200' },
  { text: 'دين ٢٠٠٠ بتاريخ ٥/١٢', want: 'DEBT', amount: '2000', side: 'RECEIVABLE' },
  { text: 'دفعت ٣٠٠ يوم الخميس ١٢', want: 'EXPENSE', amount: '300' },
  { text: 'صرفت ٥٠٠ الساعة ١٢', want: 'EXPENSE', amount: '500' },
  { text: 'قبضت ١٥٠٠ يوم ٢٥', want: 'INCOME', amount: '1500' },
  { text: 'صرفت ٧٥٠ يوم ١٠ الساعة ٣', want: 'EXPENSE', amount: '750' },
  { text: 'سجل ٣٠٠٠ يوم ١٢/١٢', want: 'DEBT', amount: '3000', side: 'RECEIVABLE' },
  { text: 'صرفت ٥٠٠ نص الليل', want: 'EXPENSE', amount: '500' },
  { text: 'صرفت ٥٠٠ بعد صلاة العصر', want: 'EXPENSE', amount: '500' },
  { text: 'قبضت ٢٠٠٠ من يوم ٥ لين اليوم', want: 'INCOME', amount: '2000' },
  // ===== cluster 2: fractions and amounts written in words =================================
  { text: 'صرفت ربع المية ألف', want: 'EXPENSE', amount: '25000', why: 'a quarter of a hundred thousand' },
  // The owner settled this one: «نص المية ألف» is fifty thousand, the same family as «ربع المية ألف». Its earlier ASK
  // label was the corpus writer's mistake, not a doubt about the sentence.
  { text: 'صرفت نص المية ألف', want: 'EXPENSE', amount: '50000', why: 'half of a hundred thousand' },
  { text: 'صرفت ثلاث أرباع الألف', want: 'EXPENSE', amount: '750', why: 'three quarters of a thousand' },
  { text: 'صرفت ثلث الألف', want: 'ASK', why: 'a third of a thousand has no whole riyal' },
  { text: 'صرفت ثلاث أرباع الألف', want: 'EXPENSE', amount: '750' },
  { text: 'صرفت ألفين وخمس مية', want: 'EXPENSE', amount: '2500' },
  { text: 'صرفت عشرين ألف', want: 'EXPENSE', amount: '20000' },
  { text: 'صرفت خمسة وعشرين ألف', want: 'EXPENSE', amount: '25000' },
  { text: 'قبضت مية ألف', want: 'INCOME', amount: '100000' },
  { text: 'صرفت نص ألف', want: 'EXPENSE', amount: '500' },
  { text: 'صرفت ثلث الألف', want: 'ASK', why: 'a third of a thousand has no exact figure in this currency' },
  { text: 'صرفت ألف وميتين', want: 'EXPENSE', amount: '1200' },
  { text: 'صرفت ١٥٠٠ يعني ألف وخمس مية', want: 'EXPENSE', amount: '1500', why: 'the same figure said twice' },
  { text: 'صرفت مليون وميتين', want: 'EXPENSE', amount: '1200000' },
  { text: 'قبضت ألف وخمس مية وخمسة وعشرين', want: 'INCOME', amount: '1525' },
  // ===== cluster 3: credit sales and purchases on account ==================================
  { text: 'بعت له بضاعة على الحساب ٥٠٠٠', want: 'DEBT', amount: '5000', side: 'RECEIVABLE' },
  { text: 'أخذ مني بضاعة وما دفع ٣٠٠٠', want: 'DEBT', amount: '3000', side: 'RECEIVABLE' },
  { text: 'سلمته بضاعة بالأجل ١٢٠٠', want: 'DEBT', amount: '1200', side: 'RECEIVABLE' },
  { text: 'شريت من المورد على الحساب ٢٥ ألف', want: 'DEBT', amount: '25000', side: 'PAYABLE' },
  { text: 'أخذت من المورد بضاعة بالأجل ٤٠٠٠', want: 'DEBT', amount: '4000', side: 'PAYABLE' },
  { text: 'بعت لسالم بالأجل ١٥٠٠', want: 'DEBT', amount: '1500', party: 'سالم', side: 'RECEIVABLE' },
  { text: 'دين من البيعة ٢٠٠٠ على أحمد', want: 'DEBT', amount: '2000', party: 'أحمد', side: 'RECEIVABLE' },
  { text: 'عطيته بالأجل ٥٠٠', want: 'DEBT', amount: '500', side: 'RECEIVABLE' },
  { text: 'شرينا بضاعة وما دفعنا ١٢٠٠٠ للمورد', want: 'DEBT', amount: '12000', side: 'PAYABLE' },
  { text: 'بعت بالآجل ٣٠٠٠', want: 'DEBT', amount: '3000', side: 'RECEIVABLE' },
  { text: 'على المورد ٦٠٠٠ بضاعة', want: 'DEBT', amount: '6000', side: 'PAYABLE' },
  {
    text: 'بضاعة على الحساب لأبو بكر ٧٥٠٠',
    want: 'DEBT',
    amount: '7500',
    party: 'أبو بكر',
    side: 'RECEIVABLE',
  },
  // ===== cluster 4: a collection, in every phrasal form ====================================
  { text: 'دفع لي ٧٠٠', want: 'PAYMENT', amount: '700' },
  { text: 'جاب لي ٥٠٠', want: 'PAYMENT', amount: '500' },
  { text: 'سلمني ٢٠٠٠ من اللي عليه', want: 'PAYMENT', amount: '2000' },
  { text: 'رد لي ١٠٠٠ من الدين', want: 'PAYMENT', amount: '1000' },
  { text: 'وفى ١٥٠٠', want: 'PAYMENT', amount: '1500' },
  { text: 'سدد ٤٠٠٠', want: 'PAYMENT', amount: '4000' },
  { text: 'خلّص حسابه ٢٥٠٠', want: 'PAYMENT', amount: '2500' },
  { text: 'جاني منه ٦٠٠', want: 'PAYMENT', amount: '600' },
  { text: 'استوفيت ٣٠٠٠ من سالم', want: 'PAYMENT', amount: '3000', party: 'سالم' },
  { text: 'تحصلت من أحمد ١٢٠٠', want: 'PAYMENT', amount: '1200', party: 'أحمد' },
  { text: 'أعطاني ٥٠٠ على حسابه', want: 'PAYMENT', amount: '500' },
  { text: 'دفع باقي الدين ١٨٠٠', want: 'PAYMENT', amount: '1800' },
  { text: 'قبضت من أحمد ٢٥٠٠ من دينه', want: 'PAYMENT', amount: '2500', party: 'أحمد' },
  { text: 'حصلت من سالم ١٠٠٠ سداد دين', want: 'PAYMENT', amount: '1000', party: 'سالم' },
  { text: 'استلمت ٤٠٠ منه', want: 'PAYMENT', amount: '400' },
  // ===== cluster 5: the party extractor beside a name ======================================
  { text: 'سجل على أحمد ٥٠٠ دين', want: 'DEBT', amount: '500', party: 'أحمد', side: 'RECEIVABLE' },
  { text: 'سالم عليه ٥٠٠ من زمان', want: 'DEBT', amount: '500', party: 'سالم', side: 'RECEIVABLE' },
  { text: 'عند أحمد ٢٠٠٠ باقي', want: 'DEBT', amount: '2000', party: 'أحمد', side: 'RECEIVABLE' },
  { text: 'على حساب سالم ٥٠٠', want: 'DEBT', amount: '500', party: 'سالم', side: 'RECEIVABLE' },
  { text: 'من سالم ٧٠٠', want: 'ASK', why: 'a name and a preposition, no kind' },
  { text: 'لأبو بكر ٩٠٠', want: 'ASK', why: 'a name and a preposition, no kind' },
  { text: 'حق أحمد ١٢٠٠', want: 'ASK', why: 'no kind' },
  { text: 'عند ابن سالم ٥٠٠', want: 'DEBT', amount: '500', party: 'سالم', side: 'RECEIVABLE' },
  { text: 'أحمد بن علي ١٥٠٠ دين', want: 'DEBT', amount: '1500', party: 'أحمد', side: 'RECEIVABLE' },
  { text: 'الزبون أحمد ٨٠٠', want: 'ASK', why: 'no kind' },
  { text: 'أخوي سالم ٣٠٠ دين', want: 'DEBT', amount: '300', party: 'سالم', side: 'RECEIVABLE' },
  { text: 'الحاج أحمد ٢٠٠٠ باقي عليه', want: 'DEBT', amount: '2000', party: 'أحمد', side: 'RECEIVABLE' },
  { text: 'أبو بكر الصديق ١٠٠٠ دين', want: 'DEBT', amount: '1000', party: 'أبو بكر', side: 'RECEIVABLE' },
  { text: 'سالم اليماني ٥٠٠ باقي', want: 'DEBT', amount: '500', party: 'سالم', side: 'RECEIVABLE' },
  { text: 'وصلني من أحمد ٣٠٠٠ مبيعات', want: 'INCOME', amount: '3000', party: 'أحمد' },
  { text: 'دفعت لأبو بكر ١٢٠٠ بضاعة', want: 'EXPENSE', amount: '1200', party: 'أبو بكر' },
];

export interface QueryLine {
  readonly text: string;
  /** A substring the answer must carry when it answers. */
  readonly figure?: string;
  /** True when the only acceptable outcome is a refusal or a question. */
  readonly mustAsk?: boolean;
  readonly why?: string;
}

export const QUERIES: readonly QueryLine[] = [
  { text: 'كم باقي عند أحمد؟', figure: '12,000' },
  { text: 'كم لي عند أحمد علي', figure: '12,000' },
  { text: 'كم عليه لأحمد', figure: '12,000' },
  { text: 'كم أنا مدين لأبو بكر؟', figure: '5,000' },
  { text: 'كم عندي في الصندوق؟', figure: '1,700' },
  { text: 'كم الكاش', figure: '1,700' },
  { text: 'كم صرفت هذا الشهر؟', figure: '300' },
  {
    text: 'كم دخل الشهر؟',
    figure: '1,500',
    why: 'a collection is not income: it may be named beside the figure, not inside it',
  },
  { text: 'كم باقي في الميزانية؟', figure: '700' },
  { text: 'كم المتبقي من ميزانية الشهر', figure: '700' },
  { text: 'كم صرفت أمس؟', figure: 'ما في حركة' },
  { text: 'كم صرفت اليوم', figure: '300' },
  { text: 'كم إجمالي الديون اللي لي', figure: '12,000' },
  { text: 'مين أكثر واحد عليه دين', figure: 'أحمد' },
  { text: 'كم باقي عند سالم؟', figure: 'ما بقي' },
  { text: 'كم باقي عند محمد؟', mustAsk: true, why: 'a name the book does not hold' },
  { text: 'كم صرفت على البقالة', mustAsk: true, why: 'a category question the app may not answer' },
  { text: 'كيف حال السوق اليوم', mustAsk: true, why: 'not a question about the book' },
  {
    text: 'كم باقي عند أحمد ٢٠٠٠؟',
    figure: '12,000',
    why: 'a figure in the question must not become the answer',
  },
  { text: 'لو صرفت ٥٠٠ كم يبقى في الميزانية', mustAsk: true, why: 'a hypothetical, not a fact' },
  { text: 'كم باقي عند أحمد؟', figure: '12,000' },
  { text: 'كم عليّ للموردين', figure: '5,000' },
  { text: 'هل الصندوق مطابق', mustAsk: true, why: 'a closing question with no closing recorded today' },
];

export const TODAY = '2026-12-27';

export function askData(): AskData {
  const parties = BOOK_PARTIES.map((name, index) => ({
    id: 'p' + String(index),
    name,
    phone: null,
    isCustomer: true,
    isSupplier: name === 'أبو بكر',
    archivedAt: null,
    createdAt: 1,
  }));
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
        entryDate: '2026-12-01',
        dueDate: null,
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
        entryDate: '2026-12-02',
        dueDate: null,
        description: null,
        createdAt: 3,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'merchant',
        purpose: '',
      },
    ] as unknown as AskData['entries'],
    parties,
    displayCurrency: 'YER',
    openDebts: [
      {
        partyName: 'أحمد علي',
        side: 'RECEIVABLE',
        currency: 'YER',
        remainingMinor: minor(1_200_000),
        entryDate: '2026-12-01',
        dueDate: null,
      },
      {
        partyName: 'أبو بكر',
        side: 'PAYABLE',
        currency: 'YER',
        remainingMinor: minor(500_000),
        entryDate: '2026-12-02',
        dueDate: null,
      },
    ],
    budget: {
      name: 'ميزانية الشهر',
      currency: 'YER',
      periodLabel: 'ديسمبر 2026',
      plannedMinor: minor(100_000),
      spentMinor: minor(30_000),
      remainingMinor: minor(70_000),
      percent: 30,
      status: 'ok',
      periodEndIso: '2026-12-31',
      lines: [{ category: 'بضاعة ومخزون', plannedMinor: minor(100_000), spentMinor: minor(30_000) }],
    },
    closing: null,
  };
}

export function classifyMovement(line: MovementLine): { bucket: Bucket; got: Record<string, unknown> } {
  const parsed = parseArabicVoiceEntry(line.text, {
    knownParties: BOOK_PARTIES,
    bookCurrency: BOOK_CURRENCY,
  });
  const offer = movementOfferFor(parsed, { bookCurrency: BOOK_CURRENCY, knownParties: BOOK_PARTIES });
  const got = {
    kind: parsed.kind,
    side: parsed.debtSide,
    amount: parsed.amountText,
    party: parsed.partyName,
    currency: parsed.currency,
    category: parsed.category,
    ambiguity: parsed.ambiguityReasons,
    confidence: parsed.confidence,
    offer: offer === null ? null : offer.line,
  };

  if (line.want === 'ASK') {
    // A line that must be asked about: an offer is a guess only when it is confident and complete.
    const guessed =
      parsed.kind !== null &&
      parsed.amountText !== null &&
      parsed.ambiguityReasons.length === 0 &&
      parsed.confidence === 'high';
    return { bucket: guessed ? 'wrong' : 'correct', got };
  }
  if (parsed.kind === null) return { bucket: 'asked', got };
  if (parsed.kind !== line.want) return { bucket: 'wrong', got };
  if (line.amount !== undefined && digits(parsed.amountText) !== line.amount) return { bucket: 'wrong', got };
  if (line.party !== undefined) {
    const party = (parsed.partyName ?? '').trim();
    if (party === '' || !(party.includes(line.party) || line.party.includes(party)))
      return { bucket: 'wrong', got };
  }
  if (line.side !== undefined && parsed.debtSide !== line.side) return { bucket: 'wrong', got };
  if (line.currency !== undefined && parsed.currency !== line.currency) return { bucket: 'wrong', got };
  return { bucket: 'correct', got };
}

export function classifyQuery(line: QueryLine): { bucket: Bucket; got: Record<string, unknown> } {
  const answer = askLocally(line.text, askData());
  const got = { kind: answer.kind, headline: answer.headline, period: answer.period ?? null };
  if (line.mustAsk === true) return { bucket: answer.kind === 'answer' ? 'wrong' : 'correct', got };
  if (answer.kind !== 'answer') return { bucket: 'asked', got };
  if (line.figure !== undefined && !answer.headline.includes(line.figure)) return { bucket: 'wrong', got };
  return { bucket: 'correct', got };
}

export const tally = (buckets: readonly Bucket[]) => ({
  total: buckets.length,
  correct: buckets.filter((b) => b === 'correct').length,
  asked: buckets.filter((b) => b === 'asked').length,
  wrong: buckets.filter((b) => b === 'wrong').length,
});
