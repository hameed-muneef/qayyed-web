import { resolveQueryDirectionSync } from './directionModel';
/**
 * The ask screen's brain: six fixed questions, answered from the app's own books and nothing else.
 *
 * The dictionary matches first and always, and a matched question never touches the network. A number here is only
 * ever summed from stored rows - a model may, at most, pick which of the six questions a free phrasing meant, and a
 * choice it makes is still computed here. Nothing in this file can invent an amount, a party or a period.
 */

import { formatDisplayIn, type Minor } from '../domain/money';
import { balanceOf, accountKeyOf } from '../domain/ledger';
import { ZERO, addAmounts, minor, subtractAmounts } from '../domain/money';
import type { LedgerEntry, Party, Side } from '../domain/types';
import { isDebtCashName } from '../features/cashbook/reserved';
import { addDays, monthPeriod, todayIso } from './dates';
import { classifyAskIntent } from './nlu';
import {
  detectQueryDirection,
  isDebtDirection,
  normalizeForDirection,
  type QueryDirectionResult,
} from './queryDirection';
import {
  cashboxSums,
  cashRowsOf,
  currencyNameOf,
  groupedSums,
  lastCashRow,
  moneyText,
  netOf,
  orderedTotals,
  partyAccountSums,
  sumsOf,
} from './compute';
import { normalizeCategoryName } from './categoryName';
import { isPhraseIn, normalizeSpeech } from './voiceLexicon';

/** The six shapes the screen answers. Everything else is refused with three examples. */
export type AskIntent =
  | 'PARTY_BALANCE'
  | 'MONTH_SPENT'
  | 'MONTH_INCOME'
  | 'CASHBOX'
  | 'WHO_OWES'
  | 'LAST_MOVEMENT'
  | 'TOP_CATEGORY'
  | 'SMALLEST_CATEGORY'
  | 'TOP_DAY'
  | 'COUNT'
  | 'NET'
  | 'COMPARE'
  | 'TOP_PARTY'
  /** The age of what people owe him, in the four bands the debts screen uses. */
  | 'DEBTS_AGING'
  /** What is past its due date, and by how long. */
  | 'DEBTS_OVERDUE'
  /** How the budget for this month stands: planned, spent, and what is left. */
  | 'BUDGET_STATUS'
  /** The difference between what the drawer should hold and what was counted, on the last closing. */
  | 'CLOSURE_DIFF'
  /** Income, spending and the net together, for the span the question names. */
  | 'PERIOD_SUMMARY'
  /** The name fits more than one customer: the answer is the question «which one», never a guess. */
  | 'PARTY_AMBIGUOUS'
  /** A customer-account question with no name in it: the answer is «which customer», never the drawer's figure. */
  | 'PARTY_NEEDED'
  /** A credit-limit question: the limit is the debts screen's figure, not the balance. */
  | 'CREDIT_LIMIT'
  /** What he spent on a budget's own lines, in the budget's words and over the budget's span. */
  | 'BUDGET_CATEGORY_SPEND'
  /** What he spent on named categories that the budget does not carry: the cashbook's rows. */
  | 'CATEGORY_SPEND'
  /** What he paid his suppliers, with nobody named. */
  | 'PAID_TO_SUPPLIERS'
  /** What he settled of his own debts, with nobody named. */
  | 'DEBT_REPAYMENTS'
  /** What people owe him, read from the direction of the question (his query-direction layer). */
  | 'DEBTS_TO_ME'
  /** What he owes, read from the direction of the question. */
  | 'DEBTS_I_OWE'
  /** A question that names both sides: the answer prints both and the net, and picks neither. */
  | 'DEBTS_BOTH'
  | 'PARTY_BOTH'
  | 'PARTY_COLLECTED'
  | 'PARTY_PAID';

export type AskDirection = 'OWED_TO_ME' | 'OWED_BY_ME';

/** The spans a question can name. A spending or income question with no span means this month, as it always did. */
export type AskPeriod =
  'TODAY' | 'YESTERDAY' | 'THIS_WEEK' | 'LAST_WEEK' | 'THIS_MONTH' | 'LAST_MONTH' | 'THIS_YEAR';

export interface AskQuery {
  readonly intent: AskIntent;
  readonly partyName?: string;
  readonly direction?: AskDirection;
  /** True when the sentence itself said which way the money goes («له عندي», «باقي عليه»); false when it was defaulted. */
  readonly directionStated?: boolean;
  readonly category?: string;
  /** The categories a spending question named, resolved to the book's own names. */
  readonly categories?: readonly string[];
  /** His words for a category that this book does not carry, kept so the answer can name them back to him. */
  readonly unknownCategories?: readonly string[];
  readonly period?: AskPeriod;
}

/** A row as the cashbook holds it, without the feature module that owns it. */
export interface AskCashRow {
  readonly kind: 'INCOME' | 'EXPENSE';
  readonly category: string;
  readonly currency: string;
  readonly amountMinor: Minor;
  readonly dateIso: string;
  readonly note: string | null;
  readonly party: string | null;
  readonly cancelled: boolean;
}

export interface AskData {
  readonly today: string;
  readonly cashRows: readonly AskCashRow[];
  readonly entries: readonly LedgerEntry[];
  readonly parties: readonly Party[];
  /** The currency the screen shows first; the rest follow if the book holds more than one. */
  readonly displayCurrency: string;
  /**
   * The open debts as the debts screen computes them, so the ask's aging and overdue figures are that screen's figures.
   * Optional: a caller that does not pass them gets a plain refusal rather than a figure invented from entries.
   */
  readonly openDebts?: readonly AskOpenDebt[];
  /**
   * The budget the home screen shows for this currency, computed by the budgets feature, so the ask cannot print a
   * different planned or spent figure than the screen. Absent means the caller did not read it, and the ask refuses.
   */
  readonly budget?: AskBudgetStatus | null;
  /**
   * The last daily closing for this currency, as the closing screen records it. Absent means the caller did not read it
   * or the book has never been closed, and the ask refuses rather than reporting a difference of nothing.
   */
  readonly closing?: AskClosingStatus | null;
  /**
   * The credit limits he has set, with what each customer already owes against them, from the debts feature. Absent
   * means no limit was read, and a limit question is refused rather than answered with a balance.
   */
  readonly creditLimits?: readonly AskCreditLimit[];
}

/** One customer's credit limit and how much of it is used. */
export interface AskCreditLimit {
  readonly partyName: string;
  readonly currency: string;
  readonly limitMinor: Minor;
  readonly usedMinor: Minor;
}

/** The last closing: what was expected in the drawer, what was counted, and the difference between them. */
export interface AskClosingStatus {
  readonly dateIso: string;
  readonly currency: string;
  readonly expectedMinor: Minor;
  readonly countedMinor: Minor;
  readonly differenceMinor: Minor;
  readonly revision: number;
}

/** The budget as the home screen already computes it, plus the line names a question can mention. */
export interface AskBudgetStatus {
  readonly name: string;
  readonly currency: string;
  readonly periodLabel: string;
  /**
   * The period's first day. With periodEndIso it lets the answer name the span in the same words every other answer
   * uses («هذا الشهر: من 1 ديسمبر إلى 31 ديسمبر»), so a budget figure carries a span the merchant - and the corpus -
   * can read. Absent means the caller did not send it and the answer falls back to the caller's own label.
   */
  readonly periodStartIso?: string;
  readonly plannedMinor: Minor;
  readonly spentMinor: Minor;
  readonly remainingMinor: Minor;
  readonly percent: number;
  readonly status: 'none' | 'ok' | 'near' | 'over';
  /** The period's last day, so a daily allowance can print how many days are left. */
  readonly periodEndIso: string;
  /** Per line, from the budget feature's own progress: the same figures the budget screen draws. */
  readonly lines: readonly AskBudgetLine[];
  /** What is left to spend a day for the rest of the period, or null when the period is over. */
  readonly availableTodayMinor: Minor | null;
  readonly ended: boolean;
}

/** One budget line as the budget screen computes it. */
export interface AskBudgetLine {
  readonly category: string;
  readonly budgetedMinor: Minor;
  readonly spentMinor: Minor | null;
  readonly remainingMinor: Minor | null;
  readonly percent: number;
  readonly overLimit: boolean;
}

/** One debt still open: who owes it, how much is left, when it started and when it was due. */
export interface AskOpenDebt {
  readonly partyName: string;
  readonly side: 'RECEIVABLE' | 'PAYABLE';
  readonly currency: string;
  readonly remainingMinor: Minor;
  readonly entryDate: string;
  readonly dueDate: string | null;
}

export interface AskAnswer {
  /** «answer» has a figure from the book; «unknown» says plainly that the question was not understood. */
  readonly kind: 'answer' | 'unknown';
  readonly headline: string;
  /** The period, always present on an answer, so no number is ever shown without the span it covers. */
  readonly period: string;
  /** Further lines: one per extra currency, or the parties who owe. */
  readonly lines: readonly string[];
  /** The question that was understood, for the small print above the answer. */
  readonly understoodAs: string | null;
}

const QUESTION_OPENERS: readonly string[] = ['كم', 'كام', 'قديش', 'بكم', 'شو', 'ايش', 'مين', 'منو', 'وش'];

function words(text: string): readonly string[] {
  return normalizeSpeech(text)
    .split(' ')
    .filter((word) => word !== '');
}

/** True when any of these phrases is in the question. */
function says(normalized: string, phrases: readonly string[]): boolean {
  return phrases.some((phrase) => isPhraseIn(normalized, phrase));
}

const LAST_MOVEMENT_PHRASES = [
  // «آخر تحويل بين الكاش والبنك» was answered with the drawer's balance because «الكاش» was in it. What he asked for is
  // the last movement, and the word «آخر» is what makes it one.
  'اخر تحويل',
  'اخر تحويلات',
  'اخر حواله',
  'اخر حوالة',
  'اخر حركه',
  'اخر حركة',
  'اخر قيد',
  'اخر عمليه',
  'اخر عملية',
  'اخر شي',
  'اخر شي صار',
  'اخر مدخول',
  'اخر ما سجلت',
  // «حركات الصندوق» asks for the list, not the balance: the balance word must not win because it came with it.
  'حركات الصندوق',
  'اخر الحركات',
  'اخر حركات',
  'اخر القيود',
  'اخر قيود',
  'اخر العمليات',
  'اخر عمليات',
  'اخر المعاملات',
  'اخر معاملات',
  'اخر تحويلات',
  'اخر سداد',
  'اخر مصروف',
  'اخر دخل',
  'السجل الاخير',
  'عرض اخر',
  'هات لي اخر',
  'اخر حاجه',
  'اخر 5 عمليات',
  'اخر 10 حركات',
  'اللي تسجل',
];

/** A daily spending allowance is a plan, not a stored figure: the ask says where the budget lives instead. */
const DAILY_ALLOWANCE = /(مسموح لي اصرف|كم اصرف في اليوم|كم اصرف باليوم|حد الصرف اليومي)/;

const PERIOD_SUMMARY_PHRASES = [
  'وضع الدخل والمصروف',
  'الدخل والمصروف',
  'كم دخل وكم خرج',
  'دخل وخرج',
  'ملخص مالي',
  'ملخص الفتره',
  'ملخص الشهر',
  // A share of income is arithmetic on two figures the book holds.
  'نسبه المصروف',
  'نسبه الربح',
  'نسبه الصافي',
];

const CLOSURE_PHRASES = [
  'عجز',
  'نقص',
  // «هل الصندوق مطابق» asks whether the counted drawer matches the book: the cashbox balance is a different figure,
  // and answering it was answering a question the merchant did not ask.
  'مطابق',
  'متطابق',
  'مطابق الصندوق',
  'الصندوق مطابق',
  'فروقات',
  'فرق الجرد',
  'الجرد',
  'الدفتري والفعلي',
  'اغلاق',
  'تقفيل',
  'الفرق في الجرد',
  'زياده او عجز',
  'سجل الفروقات',
];

const BUDGET_STATUS_PHRASES = [
  'الميزانيه',
  'ميزانيه',
  'ميزانيتي',
  'حدود الميزانيه',
  'بند الميزانيه',
  'البنود اللي تعدت',
  // A line of the budget, said the way he says it: «من بند»، «في بند»، «البنود اللي تجاوزت».
  'من بند',
  'في بند',
  'البنود اللي تجاوزت',
  'تجاوزت الحد',
  'تعدى حده',
  'تعدى الحد',
  'مسموح اصرف',
  'في مجال اصرف',
];

/** The words that make a sentence about debts, whichever form he uses. */
const DEBT_SUBJECT = /(?:دين|ديون|مديون|مديوني|ذمم|سلف|مستحق|الناس|الزباين|العملاء)/;

/**
 * A duration said about a debt: «فوق شهر»، «أكثر من ثلاث شهور»، «قد لها سنة»، «من زمان»، «بقالها شهرين».
 *
 * This is what separates "how much do people owe me" from "how old is what they owe me". The duration has to be a real
 * one - «قديم» on its own is not a duration, and «الديون القديمة اللي ما قد انسددت» is a question about what is unpaid.
 */
const DEBT_AGE_DURATION =
  /(?:(?:فوق|اكثر من|أكثر من|عدى|عدت|فات|فاتت|بقالها|بقالي|صار لها|صار له|لها|له|قبل)\s+(?:ال)?(?:شهر|شهرين|ثلاث شهور|تلات شهور|سنه|سنة|سنتين|اسبوع|اسبوعين|يوم|يومين|\d+\s*(?:يوم|شهر|سنه|سنة)))|(?:من متى|قد لها|قد له|لها مده|عمرها|بالشهور|عدت شهرين)/;

/** The words that ask for the age of the debts outright: «أعمار الديون»، «حسب العمر»، «القديم والجديد». */
const DEBT_AGE_WORDS = /(?:اعمار|أعمار|حسب العمر|على حسب العمر|قديم الديون|القديم والجديد|عمرها|بالشهور)/;

/** Whether the sentence asks how old the debts are, rather than how much they are. */
export function asksDebtAge(raw: string): boolean {
  const normalized = normalizeSpeech(raw);
  if (!DEBT_SUBJECT.test(normalized)) return false;
  return DEBT_AGE_DURATION.test(normalized) || DEBT_AGE_WORDS.test(normalized);
}

const DEBTS_AGING_PHRASES = [
  'اعمار',
  'حسب العمر',
  'فترات الديون',
  'تقسيم الديون',
  'توزيع الديون',
  'الديون القديمه والجديده',
  'عدت 30',
  'عدت 60',
  'عدت 90',
  'فوق 30',
  'فوق 60',
  'فوق 90',
  'اكثر من 30 يوم',
  'اكثر من 60 يوم',
  'اكثر من 90 يوم',
  '30 60 90',
  'نسبه الديون',
  'نسبه المديونيات',
  // «اكثر من شهر» on its own is a comparison, not aging: it only means aging when it is said about a debt.
  'ديون لها اكثر من شهر',
  'ديون لها اكثر من',
  // How he says it: «قد لها»، «فات عليها»، «طافت»، «بقالها»، «قسم لي»، «وزعلي».
  'لها اكثر من ثلاث شهور',
  'اكثر من ثلاث شهور',
  'قسم لي الديون',
  'وزعلي الديون',
  'قديم الديون',
  'القديم والجديد',
  'حسب مدتها',
  'على حسب العمر',
  'فات عليها',
  'طافت',
  'بقالها',
  'بالشهور',
  'عمرها',
  'عدت شهرين',
];

/** Said about a debt, these mean it was never paid: that is what is late, not how old it is. */
const DEBTS_UNPAID_PHRASES = [
  'ما قد انسددت',
  'ما انسددت',
  'ما اتسددت',
  'ما تسددت',
  'لسه ما انسدد',
  'ما قد سدد',
];

const DEBTS_OVERDUE_PHRASES = [
  // The words are matched as whole words, so every form a speaker uses is written out.
  'متاخر',
  'متاخره',
  'متاخرين',
  'المتاخر',
  'المتاخره',
  'المتاخرين',
  'المتاخرات',
  'تاخر',
  'اتاخر',
  'المتعثره',
  'موعد السداد',
  'ديون قديمه',
  'منذ فتره',
  'لازم اطالبه',
  'اكثر من شهر ما دفع',
  'تقرير المتاخرات',
  'قائمة الديون المتاخره',
  // «فلوس قديمة ومش بيدفع» is the same question in his words, and it was answered as «who owes» before this.
  'فلوس قديمه',
  'مش بيدفع',
  'ما بيدفع',
  'ما سدد',
  'ديون من زمان',
  'اتاخروا',
  'اتاخرت',
  'يوفي دينه',
  'معاد دفعهم',
  'معاد الدفع',
  'ما حول',
  'طوفوا',
];

const CASHBOX_PHRASES = [
  'في الصندوق',
  'بالصندوق',
  'الصندوق',
  'في الدرج',
  'رصيد الصندوق',
  'كام في الصندوق',
  'كم عندي في الصندوق',
  'كم معي',
  'السيوله',
  // The drawer, the wallet and the bank, in the words he uses. Kept to words that cannot mean anything else, so no
  // other question is read as a balance.
  'رصيدي',
  'الرصيد الحالي',
  'الرصيد المتاح',
  'الرصيد الكلي',
  'اجمالي الرصيد',
  'الخزنه',
  'الكاش',
  'المحفظه',
  'سيوله',
  'نقد',
  'النقد',
  'الصناديق',
  'حساب البنك',
  'في البنك',
  'معي فلوس',
  'باقي معي فلوس',
  'معي كم فلوس',
];

const TOP_EXPENSE_WORDS = [
  'اعلى بند',
  'أعلى بند',
  'اعلى الفئات',
  'اكثر مصروفات',
  'اكبر مصروفات',
  'اكبر 5 مصروفات',
  'توزيع المصروفات',
  'ترتيب المصروفات',
  'اهم بنود',
  'أهم بنود',
  'بنود الصرف',
  'وين تروح',
  'فين بتروح',
  'وين انصرفت',
  'ايش اكثر فئه',
  'اكثر فئه صرفت',
];

const TOP_CATEGORY_PHRASES = [
  // «أكبر» and «أكتر» are the same question, and both are said with and without «بند».
  'اكبر بند',
  'أكبر بند',
  'اكتر بند',
  'أكتر بند',
  'اكثر بند صرفت',
  'اكتر شي صرفت',
  'اكثر شي صرفت عليه',
  'اكثر شيء صرفت عليه',
  'اكثر ما صرفت عليه',
  'اكثر مصروف',
  'اكثر بند',
  'على ايش صرفت اكثر',
  'على شنو صرفت اكثر',
  'وين راح اكثر',
  'اكثر صرف',
  'اكبر مصروف',
];

const WHO_OWES_PHRASES = [
  'مين عليه دين',
  'مين عليهم دين',
  'مين مديون',
  'مين عليه فلوس',
  'مين لي عليه',
  'منو عليه دين',
  'من عليه دين',
  'مين ما سدد',
  'الدين عند مين',
];

const SPENT_PHRASES = [
  // The figure word comes after the verb in Egyptian and in much of the Gulf: «صرفت كام الشهر ده».
  'صرفت كام',
  'صرفت كم',
  'صرفت قديش',
  'صرفت ايش',
  'صرفت إيه',
  // The day or the thing can sit between the verb and the figure word: «صرفت امبارح كام»، «صرفت على البضاعة كام».
  'صرفت امبارح كام',
  'صرفت امس كام',
  'صرفت اليوم كام',
  'صرفت على',
  'كم صرفت',
  'كم اصرفت',
  'كم مصروف',
  'كم المصروف',
  'كم مصروفي',
  'كم صرفي',
  'كم صرفنا',
  'شو صرفت',
  'ايش صرفت',
  'قديش صرفت',
  'كام صرفت',
  'كم خرجت',
  // The summary words he uses for spending, kept to phrases that name spending so no summary of the whole book is
  // read as an expense figure.
  'اجمالي المصروفات',
  'اجمالي المصاريف',
  'مصاريف الشهر',
  'ملخص مصاريفي',
  'تقرير مصروفاتي',
  'مصروفاتي اليوم',
];

const INCOME_PHRASES = [
  // The same word order for income: «الدخل كام الشهر ده».
  'دخل كام',
  'الدخل كام',
  'دخل كم',
  'الدخل كم',
  'قبضت كام',
  'كم دخل',
  'كم الدخل',
  'كم دخلني',
  'كم قبضت',
  'كم استلمت',
  'كم المبيعات',
  'كم بعت',
  'شو دخل',
  'ايش دخل',
  'قديش دخل',
  'كام دخل',
  'اجمالي الدخل',
  'اجمالي الايرادات',
];

const BALANCE_OWED_TO_ME = [
  'باقي عند',
  'باقي علي',
  'باقي عليه',
  'باقي عليهم',
  'عليه',
  'عليها',
  'عليهم',
  'لي عنده',
  'لي عند',
  'مطلوب من',
  'كم عليه',
  'كم عند',
  'رصيد المورد',
  'رصيد العميل',
  'رصيد الزبون',
  'كشف حساب',
  'وضع حساب',
  'تفاصيل حساب',
  'ديون الزبون',
  'ديون العميل',
  'سقف الائتمان',
  'يبيني',
  'رصيد دين',
  'المبلغ المتبقي عند',
  'اللي على',
  'فواتير مفتوحه',
  'عليه كام',
  'عليه كم',
];

/** The words that ask about a named customer's account, which cannot be answered without the name. */
const CREDIT_LIMIT_PHRASES = ['سقف الدين', 'حد الائتمان', 'تجاوز السقف', 'سقف الائتمان'];

const CUSTOMER_ACCOUNT_PHRASES = [
  'رصيد المورد',
  'رصيد العميل',
  'رصيد الزبون',
  'كشف حساب',
  'وضع حساب',
  'تفاصيل حساب',
  'ديون الزبون',
  'ديون العميل',
  'سقف الائتمان',
  'الزبون ده',
  'فلان',
];

const BALANCE_OWED_BY_ME = ['له عندي', 'لها عندي', 'له علي', 'عليه لي', 'انا عليه', 'باقي له عندي', 'كم له'];

/** The questions the layer answers from a different shape than a single total. */
const COUNT_PHRASES = ['عدد الحركات', 'عدد القيود', 'كم حركه', 'كم حركة', 'كم قيد', 'كم قيود'];
const NET_PHRASES = [
  'صافي',
  'الصافي',
  'صافي الشهر',
  'الصافي الشهر',
  'كم صافي',
  'كم الصافي',
  // «الربح» is what is left after spending: the same figure the book already computes as the net.
  'ربح',
  'الربح',
  'كم ربح',
  'كم الربح',
  'شكثر الربح',
];
const COMPARE_PHRASES = [
  'قارن',
  'مقارنه',
  'مقارنة',
  'الفرق بين',
  'كم الفرق',
  'هل صرفت اكثر',
  'تحسن عن',
  'زادت ولا قلت',
  'احسن من اللي فات',
  'مبيعاتي زادت',
  'الفرق في الصرف',
  'بين الشهرين',
  'صرت اصرف',
  'اكثر ولا اقل',
  'نسبه التغير',
  'نسبه التغيير',
];
const TOP_DAY_PHRASES = ['اي يوم', 'أي يوم', 'اكثر يوم', 'أكثر يوم', 'يوم صرفت فيه'];
const SMALLEST_CATEGORY_PHRASES = [
  'اقل بند',
  'أقل بند',
  'اقل شي صرفت',
  'أقل شيء صرفت',
  'اقل مصروف',
  // The words are split by «صرفت عليه» in the way people say it: «أي بند صرفت عليه أقل شيء».
  'اقل شي',
  'أقل شيء',
  'اقل بند صرفت',
];
const TOP_PARTY_PHRASES = [
  'اكثر عميل',
  'أكثر عميل',
  'اكثر زبون',
  'أكثر زبون',
  'مين اشترى اكثر',
  'مين اشترى أكثر',
];

/** The categories the cashbook writes, so a question about one maps to a real bucket. */
const CATEGORY_WORDS: readonly { readonly category: string; readonly phrases: readonly string[] }[] = [
  { category: 'بضاعة ومخزون', phrases: ['البضاعه', 'بضاعه', 'المخزون', 'مخزون', 'المشتريات', 'مشتريات'] },
  { category: 'إيجار ومرافق', phrases: ['الايجار', 'ايجار', 'الكهرباء', 'كهرباء', 'المياه', 'مياه'] },
  { category: 'رواتب وأجور', phrases: ['الرواتب', 'رواتب', 'الاجور', 'اجور', 'العمال', 'عمال'] },
  { category: 'مواصلات', phrases: ['المواصلات', 'مواصلات', 'البنزين', 'بنزين', 'الديزل', 'ديزل'] },
  { category: 'طعام وشراب', phrases: ['الاكل', 'اكل', 'الطعام', 'طعام', 'القهوه', 'قهوه'] },
];

function categoryIn(normalized: string, known: readonly string[] = []): string | null {
  // The book's own categories come first, longest name first, so «مواد بناء» is not read as «بناء» by a shorter word.
  const direct = known
    .map((name) => ({ name, form: normalizeCategoryName(name) }))
    .filter((row) => row.form !== '' && isPhraseIn(normalized, row.form))
    .sort((a, b) => b.form.length - a.form.length)[0];
  if (direct !== undefined) return direct.name;
  for (const entry of CATEGORY_WORDS) {
    if (entry.phrases.some((phrase) => isPhraseIn(normalized, phrase))) return entry.category;
  }
  return null;
}

/**
 * Every category a spending sentence names, split into the ones this book carries and the ones it does not.
 *
 * A word that maps to a category the book has is resolved; a word that maps to nothing the book carries is kept as his
 * word, so the answer can tell him which categories exist instead of answering under a heading he does not use.
 */
function categoriesIn(
  normalized: string,
  known: readonly string[],
): { readonly resolved: readonly string[]; readonly unknown: readonly string[] } {
  const resolved: string[] = [];
  const unknown: string[] = [];
  for (const entry of CATEGORY_WORDS) {
    // The conjunction rides on the second word: «الاكل والمواصلات» writes «والمواصلات», not «و المواصلات».
    const said = entry.phrases.find(
      (phrase) => isPhraseIn(normalized, phrase) || isPhraseIn(normalized, 'و' + phrase),
    );
    if (said === undefined) continue;
    if (known.includes(entry.category)) {
      if (!resolved.includes(entry.category)) resolved.push(entry.category);
    } else if (!unknown.includes(said)) {
      unknown.push(said);
    }
  }
  return { resolved, unknown };
}

/** The words that name a span, longest first so «الشهر اللي فات» is not read as «الشهر». */
const PERIOD_PHRASES: readonly { readonly period: AskPeriod; readonly phrases: readonly string[] }[] = [
  {
    period: 'LAST_MONTH',
    phrases: [
      'الشهر اللي فات',
      'الشهر الماضي',
      'الشهر اللي مضى',
      'شهر فات',
      'الشهر السابق',
      'الشهر اللي طاف',
      'هالشهر اللي طاف',
      'الشهر الي طاف',
    ],
  },
  // «الأسبوع هذا» is the same week said the other way round, exactly as «الشهر هذا» is already read below: he writes the
  // span noun first and «هذا» after it, and the week phrase was the one form missing.
  {
    period: 'THIS_WEEK',
    phrases: ['هذا الاسبوع', 'الاسبوع ده', 'الاسبوع الحالي', 'الاسبوع هذا'],
  },
  { period: 'LAST_WEEK', phrases: ['اخر اسبوع', 'اخر 7 ايام', 'اخر سبع ايام', 'الاسبوع اللي فات'] },
  { period: 'THIS_YEAR', phrases: ['هذه السنه', 'هذا العام', 'السنه دي', 'هذه السنة', 'السنه الحاليه'] },
  // «من الصباح» is today: a day that started this morning is not this month.
  { period: 'TODAY', phrases: ['اليوم', 'النهارده', 'النهاردة', 'اليوم ده', 'من الصباح', 'من اول اليوم'] },
  { period: 'YESTERDAY', phrases: ['امس', 'امبارح', 'البارح', 'البارحه'] },
  { period: 'THIS_MONTH', phrases: ['هذا الشهر', 'الشهر ده', 'الشهر الحالي', 'هالشهر', 'الشهر هذا'] },
];

/** Which span the question names, or null when it names none. */
export function periodIn(raw: string): AskPeriod | null {
  const normalized = normalizeSpeech(raw);
  for (const entry of PERIOD_PHRASES) {
    if (entry.phrases.some((phrase) => isPhraseIn(normalized, phrase))) return entry.period;
  }
  return null;
}

export interface ResolvedPeriod {
  readonly start: string;
  readonly end: string;
  readonly label: string;
}

const MONTH_NAMES: readonly string[] = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

function dayLabel(iso: string): string {
  return String(Number(iso.slice(8, 10))) + ' ' + (MONTH_NAMES[Number(iso.slice(5, 7)) - 1] ?? '');
}

/** Saturday starts the week where this book is kept, so the span he means by «هذا الأسبوع» starts then. */
function weekStart(iso: string): string {
  const weekday = new Date(iso + 'T00:00:00Z').getUTCDay();
  const back = (weekday + 1) % 7;
  return addDays(iso, -back);
}

function yearStart(iso: string): string {
  return iso.slice(0, 4) + '-01-01';
}

function yearEnd(iso: string): string {
  return iso.slice(0, 4) + '-12-31';
}

/** The span and the words the answer prints for it. Every answer carries one. */
export function resolvePeriod(period: AskPeriod | undefined, today: string): ResolvedPeriod {
  switch (period) {
    case 'TODAY':
      return { start: today, end: today, label: 'اليوم ' + dayLabel(today) };
    case 'YESTERDAY': {
      const day = addDays(today, -1);
      return { start: day, end: day, label: 'أمس ' + dayLabel(day) };
    }
    case 'THIS_WEEK': {
      const start = weekStart(today);
      return { start, end: today, label: 'هذا الأسبوع: من ' + dayLabel(start) + ' إلى ' + dayLabel(today) };
    }
    case 'LAST_WEEK': {
      const start = addDays(today, -6);
      return { start, end: today, label: 'آخر 7 أيام: من ' + dayLabel(start) + ' إلى ' + dayLabel(today) };
    }
    case 'LAST_MONTH': {
      const previous = monthPeriod(addDays(monthPeriod(today).start, -1));
      return {
        start: previous.start,
        end: previous.end,
        label: 'الشهر الماضي: من ' + dayLabel(previous.start) + ' إلى ' + dayLabel(previous.end),
      };
    }
    case 'THIS_YEAR':
      return {
        start: yearStart(today),
        end: yearEnd(today),
        label: 'هذه السنة: من 1 يناير إلى ' + dayLabel(today),
      };
    case 'THIS_MONTH':
    case undefined:
    default: {
      const month = monthPeriod(today);
      return {
        start: month.start,
        end: month.end,
        label: 'هذا الشهر: من ' + dayLabel(month.start) + ' إلى ' + dayLabel(month.end),
      };
    }
  }
}

/** The party he named, as the book spells it. The longest name that appears wins, so «أبو أحمد» beats «أحمد». */
/** Words too common to be someone's name on their own: «باقي عند أبو كام» is not a question about أبو أحمد. */
const NAME_WORD_STOP: readonly string[] = [
  'عند',
  'باقي',
  'كام',
  'كم',
  'قديش',
  'عليه',
  'له',
  'من',
  'على',
  'في',
  'دين',
];

/**
 * Every party one of whose name words was said. Only used for a balance question: there, a name is the whole question,
 * and an aggregate question that happens to contain a name word must not be turned into a party question.
 */
function partyCandidatesByWord(normalized: string, parties: readonly Party[]): readonly Party[] {
  const said = normalized
    .split(' ')
    .map((word) => word.trim())
    .filter((word) => word.length >= 3 && !NAME_WORD_STOP.includes(word))
    // A name carries the little word in front of it: «لسالم» and «بسالم» are «سالم» with a preposition, and refusing
    // them refuses a question the book can answer. The rest of the word still has to be a name of its own.
    .flatMap((word) => {
      const first = word[0] ?? '';
      if (!'لبوف'.includes(first)) return [word];
      const rest = word.slice(1);
      return rest.length >= 3 ? [word, rest] : [word];
    });
  if (said.length === 0) return [];
  return parties.filter((party) => {
    // The given name is the first word: «أحمد» belongs to «أحمد الحميري», not to «أبو أحمد», whose first word is the
    // kunya. Matching any word would make every «أحمد» question ambiguous in a book that has both.
    const given = normalizeSpeech(party.name).split(' ')[0]?.trim() ?? '';
    return given !== '' && said.includes(given);
  });
}

export function partyInQuestion(raw: string, parties: readonly Party[]): Party | null {
  const normalized = normalizeSpeech(raw);
  let best: Party | null = null;
  let bestLength = 0;
  for (const party of parties) {
    const name = normalizeSpeech(party.name).trim();
    if (name === '') continue;
    if (!isPhraseIn(normalized, name)) continue;
    if (name.length > bestLength) {
      best = party;
      bestLength = name.length;
    }
  }
  return best;
}

/** The phrases that are about money from a person, as against the whole-book «كم دخل» and «كم صرفت». */
const PERSON_INFLOW_PHRASES: readonly string[] = [
  'دفع لي',
  'سدد لي',
  'حول لي',
  'جاب لي',
  'سلمني',
  'استلمت من',
  'قبضت من',
  'عطاني',
  'اعطاني',
  'اخذت منه',
  'حصلت من',
  'وصلني من',
  'دخلتلي',
  'سدد حسابه',
];

/** The phrases that are about money to a person. */
const PERSON_OUTFLOW_PHRASES: readonly string[] = ['دفعت ل', 'سددت ل', 'حولت ل', 'سلمت ل', 'عطيت', 'اعطيت'];

/**
 * Which way the money moved, when the phrase that decided it is about a person.
 *
 * Null when the phrase is a whole-book one («كم صرفت»، «كم دخل»): those are the totals the screen already answers, and a
 * named party does not turn them into a movement.
 */
function personMovementDirection(reading: QueryDirectionResult): 'INFLOW' | 'OUTFLOW' | null {
  const said = reading.matches
    .filter((match) => match.direction === reading.direction)
    .map((match) => normalizeForDirection(match.phrase));
  const names = (list: readonly string[]): boolean =>
    said.some((phrase) => list.some((candidate) => normalizeForDirection(candidate) === phrase));
  if (reading.direction === 'INFLOW' && names(PERSON_INFLOW_PHRASES)) return 'INFLOW';
  if (reading.direction === 'OUTFLOW' && names(PERSON_OUTFLOW_PHRASES)) return 'OUTFLOW';
  return null;
}

/**
 * The dictionary's reading of a question, or null when it does not recognise one. Order matters: a question about
 * last movement is not a question about spending, and «كم صرفت على البضاعة» is spending with a category.
 */
export function matchAskQuery(
  raw: string,
  parties: readonly Party[] = [],
  knownCategories: readonly string[] = [],
  /** The categories his budget carries. A category here is answered from the budget; one only the cashbook has, from it. */
  budgetCategories: readonly string[] = [],
): AskQuery | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const normalized = normalizeSpeech(trimmed);
  // His §3: «علي» after «كم» is the pronoun of obligation, never the customer who happens to be called علي. The layer
  // reads the sentence first, and the book's match only stands when the layer agrees a person is named.
  let reading = detectQueryDirection(trimmed, { knownParties: parties.map((candidate) => candidate.name) });
  if (reading.direction === 'NET') {
    const mlDir = resolveQueryDirectionSync(trimmed);
    if (mlDir !== 'NET') reading = { ...reading, direction: mlDir };
  }
  const matched = partyInQuestion(trimmed, parties);
  // «كم عاد علي لحسن»: the book has a customer called علي, and the sentence uses the word as «on me» and names حسن after
  // the «ل». The reader's party is the one the grammar found, so it wins over a lookalike name the book also holds.
  const readingParty =
    reading.party === null
      ? null
      : (parties.find((candidate) => normalizeSpeech(candidate.name) === normalizeSpeech(reading.party!)) ??
        null);
  const party =
    matched !== null &&
    readingParty !== null &&
    isDirectionLookalikeName(matched.name) &&
    readingParty.id !== matched.id
      ? readingParty
      : matched !== null && reading.party === null && isDirectionLookalikeName(matched.name)
        ? null
        : matched;
  const category = categoryIn(normalized, knownCategories);
  const span = periodIn(normalized);

  if (says(normalized, LAST_MOVEMENT_PHRASES)) return { intent: 'LAST_MOVEMENT' };

  // «علي عطاني كم» — he handed me money: in, from him. «عطاني» carries the pronoun, so the direction is in the verb.
  if (/(?:^|\s)(?:عطاني|عطانيها|عطوني|سلمني|ناولني|دقعلي)(?=\s|$)/.test(normalized) && party !== null) {
    return span === null
      ? { intent: 'PARTY_COLLECTED', partyName: party.name }
      : { intent: 'PARTY_COLLECTED', partyName: party.name, period: span };
  }

  // «من اللي يطلبوني بيس» asks who is asking him for money: the payables side of the book.
  if (/(?:^|\s)(?:يطلبوني|يطلبني|يطلبون|يطلب)(?=\s|$)/.test(normalized) && party === null) {
    return { intent: 'DEBTS_I_OWE' };
  }

  // «ايش اللي دخل الدرج اليوم» asks what came in, and «ايش اللي خرج» what went out: one side, not both.
  const asksWhatCameIn =
    /(?:^|\s)(?:ايش|وش|ماذا)\s+(?:اللي|الذي|الي)(?=\s|$)/.test(normalized) &&
    /(?:^|\s)(?:دخل|وصل|ورد)(?=\s|$)/.test(normalized) &&
    !/(?:^|\s)(?:خرج|صرف|طلع)(?=\s|$)/.test(normalized);
  const asksWhatWentOut =
    /(?:^|\s)(?:ايش|وش|ماذا)\s+(?:اللي|الذي|الي)(?=\s|$)/.test(normalized) &&
    /(?:^|\s)(?:خرج|صرف|طلع)(?=\s|$)/.test(normalized) &&
    !/(?:^|\s)(?:دخل|وصل|ورد)(?=\s|$)/.test(normalized);
  if (asksWhatCameIn) {
    return span === null ? { intent: 'MONTH_INCOME' } : { intent: 'MONTH_INCOME', period: span };
  }
  if (asksWhatWentOut) {
    return span === null ? { intent: 'MONTH_SPENT' } : { intent: 'MONTH_SPENT', period: span };
  }

  // «كم صرفت وكم دخل لي اليوم» asks two figures. Answering only the spend is a real answer to half a question, which
  // reads as if the other half were not asked. The shape is: a spending word AND an income word in one sentence.
  const saysSpend = /(?:^|\s)(?:صرفت|صرفنا|صرف|مصروف|مصاريف|خرج|خرجت|خرجنا)(?=\s|$)/.test(normalized);
  const saysIncome = /(?:^|\s)(?:دخل|وارد|ايراد|قبضت|قبضنا|كسبت|ربحت)(?=\s|$)/.test(normalized);
  if (saysSpend && saysIncome) {
    return span === null ? { intent: 'PERIOD_SUMMARY' } : { intent: 'PERIOD_SUMMARY', period: span };
  }

  // «ايش البند اللي قد اكل علينا الميزانية» asks which line ate the money, not what is left in the budget.
  if (
    /(?:^|\s)(?:ال)?(?:بند|بنود|فئه|فئة|صنف)(?=\s|$)/.test(normalized) &&
    /(?:^|\s)(?:اكل|أكل|اكلت|سحب|سحبت|اكثر|أكثر|اكبر|أكبر|اعلى|أعلى|يستهلك|استهلك)(?=\s|$)/.test(normalized)
  ) {
    return span === null ? { intent: 'TOP_CATEGORY' } : { intent: 'TOP_CATEGORY', period: span };
  }

  if (says(normalized, BUDGET_STATUS_PHRASES) || DAILY_ALLOWANCE.test(normalized)) {
    return { intent: 'BUDGET_STATUS' };
  }

  // A question that asks for income and spending together is not one of them: it gets all three figures at once.
  if (says(normalized, PERIOD_SUMMARY_PHRASES)) {
    return span === null ? { intent: 'PERIOD_SUMMARY' } : { intent: 'PERIOD_SUMMARY', period: span };
  }

  // «الدخل قد زاد ولا نقص عن الشهر الفائت» is a trend, and it was answered with the last closing shortfall because
  // «نقص» is also a closing word. A comparison word next to a period beats the closing reading.
  const saysComparison =
    // The trend verbs only: «اكثر» and «اقل» are magnitude words, and «اكثر حاجة تاكل من الفلوس» and «ديون لها اكثر من
    // ثلاث شهور» are a top-expense and an aging question, not comparisons.
    /(?:^|\s)(?:زاد|زادت|نقص|نقصت|قل|قلت|ارتفع|ارتفعت|انخفض|انخفضت|تحسن|تحسنت|ساء|ساءت)(?=\s|$)/.test(
      normalized,
    ) &&
    /(?:^|\s)(?:عن|من|مقارنه|مقارنة|بالشهر|بالاسبوع|بالفتره|بالفترة|الماضي|الفائت|السابق|قبله)(?=\s|$)/.test(
      normalized,
    );
  // «كم الفرق بين اللي لك واللي عليك» compares the two sides of the debts, not two periods: both sides are named, so
  // it is the debts' own three figures and no comparison rule may take it for a spend comparison.
  const namesMySide =
    /(?:^|\s)(?:اللي|الذي|الي)\s+(?:لك|ليك|لنا)(?=\s|$)/.test(normalized) ||
    /(?:^|\s)لك(?=\s|$)/.test(normalized);
  const namesTheirSide =
    /(?:^|\s)(?:اللي|الذي|الي)\s+(?:عليك|علي|عليا|علينا)(?=\s|$)/.test(normalized) ||
    /(?:^|\s)عليك(?=\s|$)/.test(normalized);
  // «كم دين علي»: his own label for the sentence is the net of the debts, and the word after «دين» is a person when
  // the book holds him. Read here, before the party rules, so the label wins and the person is carried with it.
  if (
    reading.party !== null &&
    isDirectionLookalikeName(reading.party) &&
    /(?:^|\s)دين(?=\s|$)/u.test(normalized)
  ) {
    return { intent: 'DEBTS_BOTH', partyName: reading.party };
  }
  if (namesMySide && namesTheirSide) return { intent: 'DEBTS_BOTH' };
  if (saysComparison) {
    return span === null ? { intent: 'COMPARE' } : { intent: 'COMPARE', period: span };
  }

  // A closing difference is its own figure: the cashbox balance is not it, and a comparison between months is not it.
  // The day the question names is carried with the intent: a closing is about a day, and asking about today when the
  // last closing is yesterday's must not be answered as if the two were the same day.
  if (says(normalized, CLOSURE_PHRASES)) {
    return span === null ? { intent: 'CLOSURE_DIFF' } : { intent: 'CLOSURE_DIFF', period: span };
  }

  // Aging is a shape of the debts, not one person's balance: it is read before any party is looked for.
  // «الديون القديمة اللي ما قد انسددت» is about what was never paid, and his own label says so; the age words in it
  // do not turn it into the aging view.
  if (says(normalized, DEBTS_UNPAID_PHRASES)) return { intent: 'DEBTS_OVERDUE' };
  // A duration said about debts asks how old they are, whatever else the sentence carries: «كم دين قديم فوق شهر».
  if (asksDebtAge(normalized)) return { intent: 'DEBTS_AGING' };
  if (says(normalized, DEBTS_AGING_PHRASES)) return { intent: 'DEBTS_AGING' };
  if (says(normalized, DEBTS_OVERDUE_PHRASES)) return { intent: 'DEBTS_OVERDUE' };

  // «مين عليه دين» is asked about the book, not about one person, so it is read before the balance phrases.
  if (says(normalized, WHO_OWES_PHRASES)) return { intent: 'WHO_OWES' };

  // «كم له عندي» asks what he is owed by me; «كم باقي عند أحمد» asks what Ahmed still owes me. Without a name
  // neither can be answered, and the screen says so instead of guessing who he meant.
  // A merchant says the first name and the book holds the full one: «باقي عند أحمد كام» against «أحمد الحميري».
  // One match answers; two ask which customer, because answering about the wrong one is worse than asking.
  const partial = (party === null ? partyCandidatesByWord(normalized, parties) : []).filter(
    // The same rule the veto above applies, for the name matched word by word: a customer called علي is not the answer
    // to «كم علي ديون», because there the word is the pronoun.
    (candidate) => !(reading.party === null && isDirectionLookalikeName(candidate.name)),
  );
  const resolved = party ?? (partial.length === 1 ? partial[0]! : null);
  const ambiguous = party === null && partial.length > 1;

  if (ambiguous && (says(normalized, BALANCE_OWED_BY_ME) || says(normalized, BALANCE_OWED_TO_ME))) {
    return { intent: 'PARTY_AMBIGUOUS', partyName: partial.map((candidate) => candidate.name).join('، ') };
  }
  if (says(normalized, CREDIT_LIMIT_PHRASES)) {
    return resolved === null
      ? { intent: 'PARTY_NEEDED' }
      : { intent: 'CREDIT_LIMIT', partyName: resolved.name };
  }
  if (resolved === null && !ambiguous && says(normalized, CUSTOMER_ACCOUNT_PHRASES)) {
    // «ايش وضع حساب فلان» names no one the book knows: asking which customer beats answering about the drawer.
    return { intent: 'PARTY_NEEDED' };
  }
  // «له كم وعليه كم», «وريني حساب X كم», «ايش وضع حسابي مع X»: both sides of that person, which is NET in his labels.
  // The conjunction rides on the second word: «له كم وعليه كم» writes «وعليه», not «و عليه».
  const namesHisSide = /(?:^|\s)و?(?:له|لها|لهم)\s+(?:كم|كام)(?=\s|$)/.test(normalized);
  const namesMySideOfHim = /(?:^|\s)و?(?:عليه|عليها|عليهم)\s+(?:كم|كام)(?=\s|$)/.test(normalized);
  const asksBothSidesOfParty =
    // Both sides in one sentence: «سعيد له كم وعليه كم». One side alone is that side, not both.
    (namesHisSide && namesMySideOfHim) ||
    (/(?:^|\s)(?:وريني|ورني|اعرض|عرض)\s+(?:لي\s+)?(?:حساب|رصيد)(?=\s|$)/.test(normalized) &&
      !/(?:^|\s)كشف\s+(?:حساب|رصيد)(?=\s|$)/.test(normalized)) ||
    /(?:^|\s)(?:وضع|حال)\s+(?:حسابي|حسابه|حسابها|حساب)(?=\s|$)/.test(normalized);
  if (resolved !== null && asksBothSidesOfParty) {
    return { intent: 'PARTY_BOTH', partyName: resolved.name };
  }

  // The direction the grammar read, when it read the same person the answer is about: «كم علي لمحمد» is what is owed on
  // him to محمد, and no default may turn it round.
  if (
    resolved !== null &&
    readingParty !== null &&
    readingParty.id === resolved.id &&
    reading.direction !== 'NET' &&
    reading.direction !== 'INFLOW' &&
    reading.direction !== 'OUTFLOW'
  ) {
    return {
      intent: 'PARTY_BALANCE',
      direction: reading.direction === 'I_OWE' ? 'OWED_BY_ME' : 'OWED_TO_ME',
      directionStated: true,
      partyName: resolved.name,
    };
  }

  // «كم دين علي» — his own label is NET: the three figures of the debts, not the customer called علي and not one side.
  if (
    resolved === null &&
    reading.direction === 'NET' &&
    /(?:^|\s)(?:كم|كام|قديش|بكم)(?=\s|$)/.test(normalized) &&
    /(?:^|\s)(?:دين|ديون|مديونيه|مديونية)(?=\s|$)/.test(normalized) &&
    // «مين أكثر واحد عليه دين» asks who, not how much: the net is a different question and a wrong answer to it.
    !/(?:^|\s)(?:مين|منو|اكثر|أكثر|اكبر|أكبر)(?=\s|$)/.test(normalized)
  ) {
    return { intent: 'DEBTS_BOTH' };
  }

  // «الآجل اللي عند الزباين كم واصل»: the credit his customers hold, which is the receivables side of the book.
  if (
    /(?:^|\s)(?:الاجل|الآجل|الاجله|الآجلة)(?=\s|$)/.test(normalized) &&
    /(?:^|\s)(?:الزباين|العملاء|الزبون|الناس|الكل)(?=\s|$)/.test(normalized)
  ) {
    return { intent: 'DEBTS_TO_ME' };
  }

  if (resolved !== null && says(normalized, BALANCE_OWED_BY_ME)) {
    return {
      intent: 'PARTY_BALANCE',
      direction: 'OWED_BY_ME',
      directionStated: true,
      partyName: resolved.name,
    };
  }
  if (resolved !== null && says(normalized, BALANCE_OWED_TO_ME)) {
    return {
      intent: 'PARTY_BALANCE',
      direction: 'OWED_TO_ME',
      directionStated: true,
      partyName: resolved.name,
    };
  }

  // A movement question that names a person answers the movement, never that person's balance: «علي دفع لي كم» is
  // what came in from علي, and «دفعت لعلي كم» is what went out to him. Only a phrase that is about a person counts —
  // «كم صرفت» stays the whole-book spending it always was.
  // The verbs his sentences use for money moving, which the direction lexicon does not carry: «وصلني» and «وافى» are
  // money in from that person, «حولت … لـ» is money out to him.
  if (resolved !== null) {
    const cameIn =
      /(?:^|\s)(?:وصلني|وصلنى|وافى|وافاني|حولي|حول لي|بعث لي|ارسل لي)(?=\s|$)/.test(normalized) ||
      /(?:^|\s)(?:حول|حولي)\s+من(?=\s|$)/.test(normalized);
    const wentOut =
      /(?:^|\s)(?:حولت|حولنا|ارسلت|بعت)(?=\s|$)/.test(normalized) &&
      /(?:^|\s)ل(?=\s|$|[\u0621-\u064A])/.test(normalized);
    if (cameIn) {
      return span === null
        ? { intent: 'PARTY_COLLECTED', partyName: resolved.name }
        : { intent: 'PARTY_COLLECTED', partyName: resolved.name, period: span };
    }
    if (wentOut) {
      return span === null
        ? { intent: 'PARTY_PAID', partyName: resolved.name }
        : { intent: 'PARTY_PAID', partyName: resolved.name, period: span };
    }
  }

  if (resolved !== null) {
    const personDirection = personMovementDirection(reading);
    if (personDirection === 'INFLOW') {
      return span === null
        ? { intent: 'PARTY_COLLECTED', partyName: resolved.name }
        : { intent: 'PARTY_COLLECTED', partyName: resolved.name, period: span };
    }
    if (personDirection === 'OUTFLOW') {
      return span === null
        ? { intent: 'PARTY_PAID', partyName: resolved.name }
        : { intent: 'PARTY_PAID', partyName: resolved.name, period: span };
    }
  }

  // This month is what a question with no span means, so naming it adds nothing.
  const named = periodIn(trimmed);
  const period = named === null || named === 'THIS_MONTH' ? undefined : named;

  if (says(normalized, COMPARE_PHRASES)) {
    return period === undefined ? { intent: 'COMPARE' } : { intent: 'COMPARE', period };
  }
  if (says(normalized, COUNT_PHRASES)) {
    return period === undefined ? { intent: 'COUNT' } : { intent: 'COUNT', period };
  }
  if (says(normalized, NET_PHRASES)) {
    return period === undefined ? { intent: 'NET' } : { intent: 'NET', period };
  }
  if (says(normalized, TOP_DAY_PHRASES)) {
    return period === undefined ? { intent: 'TOP_DAY' } : { intent: 'TOP_DAY', period };
  }
  if (says(normalized, SMALLEST_CATEGORY_PHRASES)) {
    return period === undefined ? { intent: 'SMALLEST_CATEGORY' } : { intent: 'SMALLEST_CATEGORY', period };
  }
  if (says(normalized, TOP_PARTY_PHRASES)) {
    return period === undefined ? { intent: 'TOP_PARTY' } : { intent: 'TOP_PARTY', period };
  }
  if (says(normalized, TOP_EXPENSE_WORDS)) {
    return period === undefined ? { intent: 'TOP_CATEGORY' } : { intent: 'TOP_CATEGORY', period };
  }
  if (says(normalized, TOP_CATEGORY_PHRASES)) {
    return period === undefined ? { intent: 'TOP_CATEGORY' } : { intent: 'TOP_CATEGORY', period };
  }

  // The two totals with nobody named: what he paid his suppliers, and what he settled of his own debt.
  if (
    /(?:^|\s)(?:دفعت|دفعنا|دفع)(?:\s+)(?:للمورد|للموردين|للتاجر|للتجار|للموردين)(?=\s|$)/.test(normalized)
  ) {
    return span === null ? { intent: 'PAID_TO_SUPPLIERS' } : { intent: 'PAID_TO_SUPPLIERS', period: span };
  }
  if (/(?:^|\s)(?:سددت|سددنا|سدد)(?:\s+)(?:من\s+)?(?:ديوني|ديوننا|ديني|الديون)(?=\s|$)/.test(normalized)) {
    return span === null ? { intent: 'DEBT_REPAYMENTS' } : { intent: 'DEBT_REPAYMENTS', period: span };
  }

  // A spending sentence that names its categories: «كم طلع ايجار وكهرباء», «كم صرفت حق الاكل والمواصلات». The budget's
  // own lines answer in the budget's words; a category the budget does not carry is answered from the cashbook, and a
  // category this book does not have at all is named back rather than swapped for a near one.
  const namesSpending = /(?:^|\s)(?:صرفت|صرفنا|صرف|طلع|طلعت|دفعت|خرج|خرجت|مصاريف|مصروف)(?=\s|$)/.test(
    normalized,
  );
  if (namesSpending && knownCategories.length > 0) {
    const found = categoriesIn(normalized, knownCategories);
    if (found.resolved.length > 0 || found.unknown.length > 0) {
      const shaped = {
        categories: found.resolved,
        unknownCategories: found.unknown,
        ...(span === null ? {} : { period: span }),
      };
      // A category his budget carries is answered from the budget, in the budget's own words and over its span; one it
      // does not carry is the cashbook's row. Two surfaces, and the answer says which one spoke.
      const allInBudget =
        found.resolved.length > 0 && found.resolved.every((category) => budgetCategories.includes(category));
      return allInBudget
        ? { intent: 'BUDGET_CATEGORY_SPEND', ...shaped }
        : { intent: 'CATEGORY_SPEND', ...shaped };
    }
  }

  if (says(normalized, SPENT_PHRASES)) {
    if (category !== null) return { intent: 'MONTH_SPENT', category, period };
    return period === undefined ? { intent: 'MONTH_SPENT' } : { intent: 'MONTH_SPENT', period };
  }
  if (says(normalized, INCOME_PHRASES)) {
    return period === undefined ? { intent: 'MONTH_INCOME' } : { intent: 'MONTH_INCOME', period };
  }

  // «قفلنا الصندوق امس على كم» asks the closing figure, not the drawer's balance: the count is what he is asking about.
  if (
    /(?:^|\s)(?:قفلنا|قفلت|قفل|تقفيله|تقفيلة|التقفيله|التقفيلة)(?=\s|$)/.test(normalized) &&
    /(?:^|\s)(?:علي كم|على كم|بكم|كم)(?=\s|$)/.test(normalized)
  ) {
    return { intent: 'CLOSURE_DIFF' };
  }

  if (says(normalized, CASHBOX_PHRASES)) return { intent: 'CASHBOX' };

  // A bare «كم باقي عند أحمد» with no verb still asks about the party.
  if (resolved !== null && QUESTION_OPENERS.some((word) => words(trimmed).includes(word))) {
    // «كم باقي عند أحمد» names the person but not the way: the figure decides, not this default, so the query carries no
    // stated direction and partyBalance reads the sign.
    return { intent: 'PARTY_BALANCE', direction: 'OWED_TO_ME', partyName: resolved.name };
  }

  // A sentence that points at a person it does not name — «المورد الفلاني»، «الزبون هذا» — asks which person; answering
  // with the whole book's side is a different question, and a wrong figure to a merchant who wanted one customer.
  if (
    /(?:^|\s)(?:الفلاني|الفلانيه|الفلانية|فلان|فلانه|فلانة)(?=\s|$)/.test(normalized) ||
    /(?:^|\s)(?:الزبون|المورد|العميل|العميله|العميلة)\s+(?:هذا|هذه|هاذا|هاذي|ده|دي)(?=\s|$)/.test(normalized)
  ) {
    return { intent: 'PARTY_NEEDED' };
  }

  // A side of the book with nobody named: «كم باقي علي من حساب الجملة» is what he owes everyone, and «الزلط اللي لي بره
  // عند الناس» is what everyone owes him. It runs after the drawer, the closing and the spending, so a sentence that
  // names one of those is answered there and only a real refusal reaches this.
  // Two things here are not «nobody»: a pronoun, which points at a person the sentence did not name («كم له عندي» asks
  // which person, and a whole-book figure would be an answer to a different question), and a name this book does not
  // hold («كم دين علي» on a book with no علي is the obligation, so it is answered as the side).
  const thirdPersonPronoun = /(?:^|\s)(?:عليه|عليها|عليهم|له|لها|لهم|ليه|ليها)(?=\s|$)/u.test(normalized);
  const pronounSide =
    (thirdPersonPronoun && !WHOLE_BOOK_WORDS.some((word) => normalized.split(/\s+/u).includes(word))) ||
    reading.matches.some(
      (match) =>
        isDebtDirection(match.direction) &&
        PARTY_PRONOUN_PHRASES.some((pronoun) => normalizeSpeech(pronoun) === normalizeSpeech(match.phrase)),
    );
  const mentioned = reading.party === null ? null : partyByMention(parties, reading.party);
  // Only «علي» is nobody when the book does not hold it, because there the word is also the pronoun of obligation. Any
  // other name the book cannot place («كم باقي عند محمد») asks which person and is never answered with a whole side.
  const unplacedName =
    mentioned === null && reading.party !== null && !isDirectionLookalikeName(reading.party);
  if (resolved === null && mentioned === null && !pronounSide && !unplacedName) {
    if (reading.direction === 'I_OWE') return { intent: 'DEBTS_I_OWE' };
    if (reading.direction === 'TO_ME') return { intent: 'DEBTS_TO_ME' };
  }

  // Nothing in the lists matched. Before refusing, read the shape of the question: the asking word, what it is about, and
  // the span it names. The lists carry the phrasings he happens to use; the shape carries the ones he has not used yet,
  // which is what a refusal on a clear sentence means.
  const shaped = shapeQuery(normalized, resolved, span);
  if (shaped !== null) return shaped;

  // His query-direction layer, 31 December 2026: a question that names a side of the book is answered on that side, and a
  // question that names both sides is answered with all three figures rather than a chosen one. It runs here, after every
  // rule above, so it can only fill a refusal and never takes a question another rule already answers.
  // Only a question about the whole book is answered on a side. «كم باقي عند خالد» and «كم له عندي» name a person, and
  // a person the book cannot place stays refused: this layer reads a side, it never supplies a missing party.
  const sides = wholeBookDebtSides(reading);
  if (sides.length > 1) {
    return reading.party !== null
      ? { intent: 'DEBTS_BOTH', partyName: reading.party }
      : { intent: 'DEBTS_BOTH' };
  }
  if (sides[0] === 'TO_ME') return { intent: 'DEBTS_TO_ME' };
  if (sides[0] === 'I_OWE') return { intent: 'DEBTS_I_OWE' };
  // His §5: a question that names a person and no side («حساب أحمد»، «رصيد خالد»، «دين علي») shows that person's three
  // figures rather than refusing, and rather than picking one side for him.
  const namedParty = resolved ?? (reading.party !== null ? partyByMention(parties, reading.party) : null);
  if (namedParty !== null) return { intent: 'PARTY_BOTH', partyName: namedParty.name };
  return null;
}

/*
 * A note on how this file decides: the phrase lists below carry the phrasings the merchant has actually used, and the
 * shape reader at the end carries the ones he has not used yet. The shape reader runs only where the lists found
 * nothing, so it can turn a refusal into an answer but can never override a match. The next pass makes it primary for
 * the intents it describes; until then, this is the order, and the corpus in audit/corpus is what holds it honest.
 */
/**
 * The shape of a question: an asking word, an object (the drawer, the spending, a person, the debts) and a span. This is
 * the reader that turns «وين راحت فلوس الشهر هذا» into the top-expense question it is without a phrase list entry, and
 * it runs only where the lists found nothing, so it can add an answer but never override one.
 */
function shapeQuery(
  normalized: string,
  resolved: Party | null,
  span: AskPeriod | null | undefined,
): AskQuery | null {
  const has = (pattern: RegExp): boolean => pattern.test(normalized);
  const period: { readonly period?: AskPeriod } = span === undefined || span === null ? {} : { period: span };

  // A list of what happened: «آخر خمس عمليات», «اعطني آخر 10 عمليات», «ايش آخر فاتورة انضافت».
  if (
    has(/(?:^|\s)(?:اخر|آخر|اخيرة|اخيره)(?=\s|$)/) &&
    has(/(?:عمليات|عملية|عمليه|حركات|حركه|حركة|تسجيل|سجلنا|فاتورة|فاتوره|انضافت)(?=\s|$)/)
  ) {
    return { intent: 'LAST_MOVEMENT' };
  }
  // A trend against another period: «احسن من الشهر الماضي», «المبيعات زادت عن الشهر اللي مضى», «نسبة الزيادة».
  if (
    has(/(?:احسن|أحسن|افضل|أفضل|اكثر|أكثر|اقل|أقل|زادت|زاد|طلعت|نزلت|موفر|نسبة|نسبه|تحسن|تحسنت)(?:\s|$)/) &&
    has(
      /(?:عن|من)(?:\s+)(?:الشهر|شهر|الاسبوع|الفتره|الفترة)(?:\s|$)|الشهر الماضي|الشهر اللي فات|الشهر الاول|الشهر الأول|الماضي|اللي مضى|اللي فات/,
    )
  ) {
    return { intent: 'COMPARE', ...period };
  }
  // Where the money went: «وين راحت فلوس الشهر هذا», «على ايش قد طارت الزلط», «رتب لي المصاريف», «اكبر خمسة مصاريف».
  if (
    has(
      /(?:وين|فين|على ايش|ايش اكثر|اكثر|أكثر|اكبر|أكبر|اعلى|أعلى|رتب|اعطني|بتسير|بتنصرف|راحت|طارت|تاكل|يستهلك)(?:\s|$)/,
    ) &&
    has(/(?:صرف|صرفنا|صرفت|مصاريف|مصروف|مصروفات|فلوس|زلط|بند|حاجة|حاجه)(?:\s|$)/) &&
    !has(/(?:صندوق|خزنه|خزنة|كاش)(?:\s|$)/)
  ) {
    return { intent: 'TOP_CATEGORY', ...period };
  }
  // A summary: «ملخص الشغل حق اليوم», «ايش خلاصة الدخل والصرف», and a plain income question with a span, which his own
  // labels call a period summary because it carries the same span.
  if (
    has(/(?:ملخص|خلاصه|خلاصة|صافي|صافى)(?:\s|$)/) ||
    (has(/(?:دخل|دخلنا|وارد|ايراد|إيراد|مبيعات|بعنا|قبضنا|كسبنا)(?:\s|$)/) &&
      has(/(?:صرف|صرفنا|مصاريف|مصروف|خرج|خرجنا)(?:\s|$)/)) ||
    (has(/(?:دخل|دخلنا|وارد|ايراد|إيراد|مبيعات|بعنا|قبضنا|كسبنا)(?:\s|$)/) && span !== undefined) ||
    (has(/(?:صرفنا|صرفت|مصاريف|مصروف|مصروفات|خرجنا|خرجت)(?:\s|$)/) && span !== undefined)
  ) {
    return { intent: 'PERIOD_SUMMARY', ...period };
  }
  // The drawer, in his words: «كم الفلوس اللي بيدي الآن», «كم في الحساب حق البنك», «كم عندي فلوس بالسعودي».
  if (
    resolved === null &&
    // A cash noun is required: «كم له عندي» and «كم دين عندي» are a person's balance and the debts, not the drawer.
    has(/(?:فلوس|كاش|صندوق|خزنه|خزنة|محفظه|محفظة|بنك|البنك)(?:\s|$)/) &&
    has(/(?:كم|قد|ايش|إيش)(?:\s|$)/)
  ) {
    return { intent: 'CASHBOX' };
  }
  // A budget line, and a budget asked about the days it still covers: «بند القات قد خلصت ميزانيته», «قد بقي كم يوم
  // والميزانية تغطي».
  if (
    has(/(?:ميزانيه|ميزانية)(?:\s|$)/) &&
    (has(/(?:بند|بنود|فئه|فئة|غطي|تغطي|بقي|باقي|خلصت|خلاص|تكفي)(?:\s|$)/) || has(/(?:كم|قد)(?:\s|$)/))
  ) {
    return { intent: 'BUDGET_STATUS' };
  }
  // A closing, said as the closing: «نتيجة تقفيلة اليومية كم».
  if (has(/(?:تقفيله|تقفيلة|تقفيل|اغلاق|إغلاق|الاغلاقات|الإغلاقات|الزياده والنقص|الزيادة والنقص)(?:\s|$)/)) {
    return span === null ? { intent: 'CLOSURE_DIFF' } : { intent: 'CLOSURE_DIFF', period: span };
  }
  // The debts by their age: «فوق الشهر», «من 30 الى 90 يوم», «عمر المديونيات», «من متى وهي معلقة».
  if (
    has(/(?:عمر|اعمار|أعمار)(?:\s|$)/) ||
    has(/من\s+\d+\s*(?:الى|إلى)\s*\d+/) ||
    has(/(?:فوق الشهر|اكثر من شهر|أكثر من شهر|شهرين|ثلاث شهور|معلقه|معلقة)(?:\s|$)/) ||
    has(/(?:ال)?(?:اجل|آجل)\s+(?:الجديد|القديم)(?:\s|$)/)
  ) {
    return { intent: 'DEBTS_AGING' };
  }
  // Who is late: «من اللي قد طول وما سدد», «من ماطل», «اللي تجاوزوا وقت السداد».
  if (
    has(
      /(?:ماطل|تعثرت|تجاوزوا|تجاوز|طول وما سدد|شهر ما وفي|لازم نطالبه|المفروض اتصل|متاخرين|متأخرين)(?:\s|$)/,
    )
  ) {
    return { intent: 'DEBTS_OVERDUE' };
  }
  // A person's account, when the sentence names one: «كم لي عند ابو حسين», «حساب صاحب البقالة كم وصل».
  if (resolved !== null && has(/(?:كم|هل|قد|ايش|إيش)(?:\s|$)/)) {
    return { intent: 'PARTY_BALANCE', direction: 'OWED_TO_ME', partyName: resolved.name };
  }
  return null;
}

function money(amount: Minor, currency: string): string {
  return moneyText(amount, currency);
}

/**
 * The same figure for a total that can honestly be below zero: the drawer, and a party's balance read both ways. The
 * app shows no sign on any amount (domain/money.ts, formatDisplayIn), so a deficit is carried by the word «عجز» - the
 * mechanism formatMarkedIn already gives a printed summary. A cashbox shown as a plain figure while it is short is the
 * one number a merchant would act on wrongly.
 */
function markedMoney(amount: Minor, currency: string): string {
  return moneyText(amount, currency, true);
}

/** Sums by currency, display currency first, and drops the ones with nothing in them. */
function byCurrency(
  totals: ReadonlyMap<string, Minor>,
  displayCurrency: string,
  print: (amount: Minor, currency: string) => string = money,
): readonly string[] {
  return orderedTotals(totals, displayCurrency).map((total) => print(total.amountMinor, total.currency));
}

/** The span and the words the answer prints for it. Every answer carries one. */
function lastMovement(data: AskData): AskAnswer {
  const latest = lastCashRow(data);
  if (latest === null) {
    return {
      kind: 'answer',
      headline: 'ما في حركة مسجّلة بعد.',
      period: 'من البداية حتى اليوم',
      lines: [],
      understoodAs: 'آخر حركة',
    };
  }
  const kindWord = latest.kind === 'INCOME' ? 'دخل' : 'مصروف';
  const what = latest.note !== null && latest.note.trim() !== '' ? latest.note.trim() : latest.category;
  const who = latest.party !== null && latest.party.trim() !== '' ? ' — ' + latest.party.trim() : '';
  return {
    kind: 'answer',
    headline: 'آخر حركة: ' + kindWord + ' ' + money(latest.amountMinor, latest.currency) + ' — ' + what + who,
    period: 'بتاريخ ' + latest.dateIso,
    lines: [],
    understoodAs: 'آخر حركة',
  };
}

/** The categories the book actually carries: the cashbook's rows and the budget's own lines. */
function bookCategories(data: AskData): readonly string[] {
  const names = new Set<string>();
  for (const row of data.cashRows) if (!row.cancelled) names.add(row.category);
  for (const line of data.budget?.lines ?? []) names.add(line.category);
  return [...names];
}

/** The book's categories, said back to him, for the answer that cannot map one of his words. */
function categoriesList(data: AskData): string {
  return bookCategories(data).join('، ');
}

/**
 * What he spent on a budget line he named.
 *
 * The figure is the budget's own line, not a fresh sum of the cashbook: the merchant asking «كم طلع ايجار وكهرباء» in
 * the budget's words is asking about the line he budgeted, and two answers to the same question must not disagree.
 */
function budgetCategorySpend(query: AskQuery, data: AskData): AskAnswer {
  const wanted = query.categories ?? [];
  const lines = (data.budget?.lines ?? []).filter((line) => wanted.includes(line.category));
  const name = wanted.map((category) => '«' + category + '»').join(' و');
  const unknown = query.unknownCategories ?? [];
  const missing =
    unknown.length === 0
      ? []
      : [
          'ما في بند ' +
            unknown.map((word) => '«' + word + '»').join(' و') +
            ' في دفترك. البنود اللي عندك: ' +
            categoriesList(data) +
            '.',
        ];
  if (lines.length === 0) {
    return {
      kind: 'unknown',
      headline: 'ما لقيت بنداً بهذا الاسم في ميزانيتك. البنود اللي عندك: ' + categoriesList(data) + '.',
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  const spent = lines.reduce<Minor>((total, line) => addAmounts(total, line.spentMinor ?? ZERO), ZERO);
  const currency = data.budget?.currency ?? data.displayCurrency;
  return {
    kind: 'answer',
    headline:
      'صرفت على ' + name + ' ' + (data.budget?.periodLabel ?? 'هذا الشهر') + ': ' + money(spent, currency),
    period: data.budget?.periodLabel ?? 'هذا الشهر',
    lines: missing,
    understoodAs: 'صرف على بند من الميزانية',
  };
}

/**
 * What he spent on named categories the budget does not carry: the cashbook's own rows, over the span he asked about.
 *
 * A category this book does not have is never swapped for a nearby one: the answer says which categories the book holds,
 * because a figure under the wrong heading is a wrong figure however close the heading looks.
 */
function categorySpend(query: AskQuery, data: AskData): AskAnswer {
  const wanted = query.categories ?? [];
  const unknown = query.unknownCategories ?? [];
  const span = resolvePeriod(query.period, data.today);
  const word = spanWord(query.period);
  const totals = new Map<string, Minor>();
  for (const row of data.cashRows) {
    if (row.cancelled || row.kind !== 'EXPENSE') continue;
    if (!wanted.includes(row.category)) continue;
    if (row.dateIso < span.start || row.dateIso > span.end) continue;
    totals.set(row.currency, addAmounts(totals.get(row.currency) ?? ZERO, row.amountMinor));
  }
  const unknownLine =
    unknown.length === 0
      ? []
      : [
          'ما في بند ' +
            unknown.map((word2) => '«' + word2 + '»').join(' و') +
            ' في دفترك. البنود اللي عندك: ' +
            categoriesList(data) +
            '.',
        ];
  if (wanted.length === 0) {
    return {
      kind: 'unknown',
      headline: 'ما في بند بهذا الاسم في دفترك. البنود اللي عندك: ' + categoriesList(data) + '.',
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  const name = wanted.map((category) => '«' + category + '»').join(' و');
  const amounts = byCurrency(totals, data.displayCurrency);
  if (amounts.length === 0) {
    return {
      kind: 'answer',
      headline: 'ما في حركة مسجّلة على ' + name + ' ' + word + '.',
      period: word,
      lines: unknownLine,
      understoodAs: 'صرف على بنود',
    };
  }
  return {
    kind: 'answer',
    headline: 'صرفت على ' + name + ' ' + word + ': ' + amounts[0]!,
    // The span with its dates, as every other figure carries it: «هذا الشهر: من 1 ديسمبر إلى 31 ديسمبر», never «هذا الشهر».
    period: span.label,
    lines: [...amounts.slice(1).map((line) => 'باقي العملات: ' + line), ...unknownLine],
    understoodAs: 'صرف على بنود',
  };
}

/** What he paid his suppliers over the span he asked about, with nobody named. */
function paidToSuppliers(query: AskQuery, data: AskData): AskAnswer {
  return payablesPaid(query, data, {
    said: 'دفعت للموردين',
    none: 'ما في سداد للموردين مسجّل',
  });
}

/** What he settled of his own debts over the span he asked about, with nobody named. */
function debtRepayments(query: AskQuery, data: AskData): AskAnswer {
  return payablesPaid(query, data, {
    said: 'سددت من ديونك',
    none: 'ما في سداد من ديونك مسجّل',
  });
}

/**
 * The two questions with no person in them, answered from the same rows and worded apart.
 *
 * What he paid a supplier and what he settled of his own debt are the same money in this book - both are payments on a
 * payable account - so the figure is computed once. The words are not shared: «دفعت للمورد» and «سددت من ديوني» are two
 * different questions to a merchant, and each answer says back the one he asked.
 */
function payablesPaid(
  query: AskQuery,
  data: AskData,
  wording: { readonly said: string; readonly none: string },
): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const word = spanWord(query.period);
  const totals = new Map<string, Minor>();
  for (const entry of data.entries) {
    if (entry.side !== 'PAYABLE' || entry.type !== 'PAYMENT') continue;
    if (entry.entryDate < span.start || entry.entryDate > span.end) continue;
    totals.set(entry.currency, addAmounts(totals.get(entry.currency) ?? ZERO, entry.amountMinor));
  }
  const amounts = byCurrency(totals, data.displayCurrency);
  if (amounts.length === 0) {
    return {
      kind: 'answer',
      headline: wording.none + ' ' + word + '.',
      period: word,
      lines: [],
      understoodAs: wording.said,
    };
  }
  return {
    kind: 'answer',
    headline: wording.said + ' ' + word + ': ' + amounts[0]!,
    period: word,
    lines: amounts.slice(1).map((line) => 'باقي العملات: ' + line),
    understoodAs: wording.said,
  };
}

/** The span line an answer prints, by the period the sentence asked for. */
const SPAN_LABEL_BY_PERIOD: Partial<Record<AskPeriod, string>> = {
  TODAY: 'اليوم',
  YESTERDAY: 'أمس',
  THIS_WEEK: 'هذا الأسبوع',
  LAST_WEEK: 'في آخر 7 أيام',
  THIS_MONTH: 'هذا الشهر',
  LAST_MONTH: 'الشهر الماضي',
  THIS_YEAR: 'هذه السنة',
};

/** Said whenever one party's answer carries more than one currency: the figures are separate, never a sum. */
const SEPARATE_CURRENCY_NOTE = 'كل عملة رصيد لوحده، وما في جمع بينهم.';

function partyBalance(query: AskQuery, data: AskData): AskAnswer {
  const name = query.partyName ?? '';
  const party = data.parties.find((p) => normalizeSpeech(p.name) === normalizeSpeech(name));
  if (party === undefined) {
    return {
      kind: 'unknown',
      headline: 'ما لقيت حساباً باسم ' + (name === '' ? 'هذا الشخص' : name) + '.',
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  // A sentence that said the way («كم له عندي») is answered on that side, exactly as it asked. A sentence that named
  // only the person («كم باقي علينا للتاجر سالم», «كم يطلبني المورد خالد») gets the way the figure points: the account
  // already knows which way it goes, so no phrasing can turn a balance around.
  const receivable = partyAccountSums(data, party.id, 'RECEIVABLE');
  const payable = partyAccountSums(data, party.id, 'PAYABLE');
  const currencies = new Set<string>([...receivable.keys(), ...payable.keys()]);
  const net = new Map<string, Minor>();
  for (const currency of currencies) {
    net.set(currency, minor((receivable.get(currency) ?? 0) - (payable.get(currency) ?? 0)));
  }
  const carrying = [...net.entries()].filter(([, amount]) => amount !== 0);
  // The way a balance points is the property of that account, in that currency. Adding a receivable in one currency to a
  // payable in another and reading the sign of the sum would name a direction out of two different monies; and when the
  // sum is zero it used to fall back to a default, which is a direction nobody's account said. So: each currency reads
  // its own account, and when they disagree the answer is the question, never a picked side.
  const pointing = carrying.map(([currency, amount]) => ({
    currency,
    direction: (amount > 0 ? 'OWED_TO_ME' : 'OWED_BY_ME') as AskDirection,
  }));
  const sides = new Set(pointing.map((entry) => entry.direction));
  if (query.directionStated !== true && sides.size > 1) {
    const owedToMe = pointing
      .filter((entry) => entry.direction === 'OWED_TO_ME')
      .map((entry) => currencyNameOf(entry.currency))
      .join('، ');
    const owedByMe = pointing
      .filter((entry) => entry.direction === 'OWED_BY_ME')
      .map((entry) => currencyNameOf(entry.currency))
      .join('، ');
    return {
      kind: 'unknown',
      headline:
        'حساب ' +
        party.name +
        ' فيه اتجاهين: لك عليه بـ' +
        owedToMe +
        '، وله عندك بـ' +
        owedByMe +
        '. أي حساب تقصد؟',
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  const direction: AskDirection =
    query.directionStated === true
      ? (query.direction ?? pointing[0]?.direction ?? 'OWED_TO_ME')
      : (pointing[0]?.direction ?? 'OWED_TO_ME');
  const side: Side = direction === 'OWED_BY_ME' ? 'PAYABLE' : 'RECEIVABLE';
  // The figure is the one that answers the question: the side the sentence named, or the side the balance points to.
  const totals =
    query.directionStated === true
      ? partyAccountSums(data, party.id, side)
      : new Map<string, Minor>(carrying.length > 0 ? carrying : net);
  const lines = byCurrency(totals, data.displayCurrency, (amount, currency) =>
    money(minor(Math.abs(amount)), currency),
  );
  const owed = direction === 'OWED_BY_ME' ? 'له عندك' : 'باقي عليه';
  if (lines.length === 0 || carrying.length === 0) {
    return {
      kind: 'answer',
      headline: direction === 'OWED_BY_ME' ? 'ما له عندك شيء.' : 'ما بقي على ' + party.name + ' شيء.',
      period: 'حتى اليوم',
      lines: [],
      understoodAs: (direction === 'OWED_BY_ME' ? 'كم له عندي — ' : 'كم باقي عند ') + party.name,
    };
  }
  // A party can hold a balance in more than one currency, and the figures are never added together. Each currency keeps
  // its own line, and the answer says plainly that they are separate - otherwise «باقي عليه 20,000 جنيه مصري» beside a
  // second line reads as a breakdown of one number.
  const separateCurrencies = lines.length > 1;
  return {
    kind: 'answer',
    headline: party.name + ' ' + owed + ' ' + lines[0]!,
    period: 'حتى اليوم',
    lines: separateCurrencies ? [...lines.slice(1), SEPARATE_CURRENCY_NOTE] : [],
    understoodAs: (direction === 'OWED_BY_ME' ? 'كم له عندي — ' : 'كم باقي عند ') + party.name,
  };
}

/** The words the answer opens with, for the span it covers: «صرفت أمس»، «دخلت هذه السنة». */
export function spanWord(period: AskPeriod | undefined): string {
  switch (period) {
    case 'TODAY':
      return 'اليوم';
    case 'YESTERDAY':
      return 'أمس';
    case 'THIS_WEEK':
      return 'هذا الأسبوع';
    case 'LAST_WEEK':
      return 'في آخر 7 أيام';
    case 'LAST_MONTH':
      return 'الشهر الماضي';
    case 'THIS_YEAR':
      return 'هذه السنة';
    case 'THIS_MONTH':
    case undefined:
    default:
      return 'هذا الشهر';
  }
}

/**
 * Income, spending and the net together.
 *
 * «ايش وضع الدخل والمصروف» asks for two figures, and answering it with the net alone is answering a different
 * question. The three are the same rows the rest of the layer sums, and the span is always printed with them.
 */
function periodSummary(query: AskQuery, data: AskData, raw = ''): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const word = spanWord(query.period);
  const income = sumsOf(cashRowsOf(data, { kind: 'INCOME', span })).get(data.displayCurrency) ?? minor(0);
  const expense = sumsOf(cashRowsOf(data, { kind: 'EXPENSE', span })).get(data.displayCurrency) ?? minor(0);
  const net = netOf(cashRowsOf(data, { span })).get(data.displayCurrency) ?? minor(0);
  // The cash that arrived against debts: not income, so it is named beside the income figure rather than inside it.
  const collected =
    sumsOf(
      cashRowsOf(data, { span }).filter((row) => row.kind === 'INCOME' && isDebtCashName(row.category)),
    ).get(data.displayCurrency) ?? minor(0);
  const debtLines =
    collected > 0 ? ['تحصيل ديون: ' + money(collected, data.displayCurrency) + ' (ما تُحتسب دخل)'] : [];

  if (/(?:^|\s)(?:نسبه|نسبة|النسبه|النسبة)(?=\s|$)/.test(normalizeSpeech(raw))) {
    // Both figures are the book's own, so the share between them is arithmetic; a zero income has no share.
    const asksProfit = /(ربح|صافي)/.test(normalizeSpeech(raw));
    const part = asksProfit ? net : expense;
    if (income === 0) {
      return {
        kind: 'answer',
        headline:
          'ما في دخل مسجّل ' +
          word +
          '، فالنسبة ما لها معنى. صرفت ' +
          money(expense, data.displayCurrency) +
          '.',
        period: span.label,
        lines: [],
        understoodAs: 'نسبة ' + word,
      };
    }
    const share = Math.round((part / income) * 100);
    return {
      kind: 'answer',
      headline:
        (asksProfit ? 'الربح ' : 'صرفت ') +
        money(part, data.displayCurrency) +
        ' من دخل ' +
        money(income, data.displayCurrency) +
        ' — أي ' +
        String(share) +
        '%.',
      period: span.label,
      lines: [
        'الدخل: ' + money(income, data.displayCurrency),
        'المصروف: ' + money(expense, data.displayCurrency),
        ...debtLines,
      ],
      understoodAs: 'نسبة ' + word,
    };
  }
  return {
    kind: 'answer',
    headline:
      'دخل ' +
      word +
      ' ' +
      money(income, data.displayCurrency) +
      '، وصرف ' +
      money(expense, data.displayCurrency) +
      '.',
    period: span.label,
    lines: ['الصافي: ' + markedMoney(net, data.displayCurrency), ...debtLines],
    understoodAs: 'الدخل والمصروف ' + word,
  };
}

function monthTotal(query: AskQuery, data: AskData, kind: 'INCOME' | 'EXPENSE'): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const totals = sumsOf(cashRowsOf(data, { kind, span, category: query.category }));
  const lines = byCurrency(totals, data.displayCurrency);
  const word = spanWord(query.period);
  const label =
    kind === 'INCOME'
      ? query.category === undefined
        ? 'دخل ' + word
        : 'دخل «' + query.category + '» ' + word
      : query.category === undefined
        ? 'صرفت ' + word
        : 'صرفت على «' + query.category + '» ' + word;
  if (lines.length === 0) {
    // No trade income in the span - but if a debt was collected in it, "nothing happened" would be a wrong answer: the
    // money did arrive, it just is not income. The figure is a real zero and the collection is named beside it.
    const collected =
      kind === 'INCOME'
        ? (sumsOf(
            cashRowsOf(data, { span }).filter((row) => row.kind === 'INCOME' && isDebtCashName(row.category)),
          ).get(data.displayCurrency) ?? minor(0))
        : minor(0);
    if (collected > 0) {
      return {
        kind: 'answer',
        headline: label + ' ' + money(minor(0), data.displayCurrency) + '.',
        period: span.label,
        lines: ['تحصيل ديون: ' + money(collected, data.displayCurrency) + ' (ما تُحتسب دخل)'],
        understoodAs: label,
      };
    }
    return {
      kind: 'answer',
      headline: label + ': ما في حركة مسجّلة.',
      period: span.label,
      lines: [],
      understoodAs: label,
    };
  }
  return {
    kind: 'answer',
    headline: label + ' ' + lines[0]!,
    period: span.label,
    lines: lines.slice(1),
    understoodAs: label,
  };
}

/** The category he spent the most on in the span, with its figure. Never a category with nothing in it. */
function topCategory(query: AskQuery, data: AskData): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const totals = groupedSums(data, span, 'EXPENSE', data.displayCurrency, (row) => row.category);
  let best: { category: string; amount: Minor } | null = null;
  for (const [category, amount] of totals) {
    if (amount <= 0) continue;
    if (best === null || amount > best.amount) best = { category, amount };
  }
  const word = spanWord(query.period);
  if (best === null) {
    return {
      kind: 'answer',
      headline: 'ما في مصروف مسجّل ' + word + '.',
      period: span.label,
      lines: [],
      understoodAs: 'أكثر شيء صرفت عليه ' + word,
    };
  }
  return {
    kind: 'answer',
    headline:
      'أكثر شيء صرفت عليه ' + word + ': ' + best.category + ' — ' + money(best.amount, data.displayCurrency),
    period: span.label,
    lines: [],
    understoodAs: 'أكثر شيء صرفت عليه ' + word,
  };
}

/** The category he spent the least on in the span, ignoring the ones with nothing in them. */
function smallestCategory(query: AskQuery, data: AskData): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const totals = groupedSums(data, span, 'EXPENSE', data.displayCurrency, (row) => row.category);
  let least: { category: string; amount: Minor } | null = null;
  for (const [category, amount] of totals) {
    if (amount <= 0) continue;
    if (least === null || amount < least.amount) least = { category, amount };
  }
  const word = spanWord(query.period);
  if (least === null) {
    return {
      kind: 'answer',
      headline: 'ما في مصروف مسجّل ' + word + '.',
      period: span.label,
      lines: [],
      understoodAs: 'أقل شيء صرفت عليه ' + word,
    };
  }
  return {
    kind: 'answer',
    headline:
      'أقل شيء صرفت عليه ' + word + ': ' + least.category + ' — ' + money(least.amount, data.displayCurrency),
    period: span.label,
    lines: [],
    understoodAs: 'أقل شيء صرفت عليه ' + word,
  };
}

/** The day he spent the most on in the span, with its figure. */
function topDay(query: AskQuery, data: AskData): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const totals = groupedSums(data, span, 'EXPENSE', data.displayCurrency, (row) => row.dateIso);
  let best: { day: string; amount: Minor } | null = null;
  for (const [day, amount] of totals) {
    if (amount <= 0) continue;
    if (best === null || amount > best.amount) best = { day, amount };
  }
  const word = spanWord(query.period);
  if (best === null) {
    return {
      kind: 'answer',
      headline: 'ما في مصروف مسجّل ' + word + '.',
      period: span.label,
      lines: [],
      understoodAs: 'أكثر يوم صرفت فيه ' + word,
    };
  }
  return {
    kind: 'answer',
    headline:
      'أكثر يوم صرفت فيه ' +
      word +
      ': ' +
      dayLabel(best.day) +
      ' — ' +
      money(best.amount, data.displayCurrency),
    period: span.label,
    lines: [],
    understoodAs: 'أكثر يوم صرفت فيه ' + word,
  };
}

/** How many movements the span holds. A count is not money, so it does not split by currency. */
function movementCount(query: AskQuery, data: AskData): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const rows = cashRowsOf(data, { span });
  const word = spanWord(query.period);
  if (rows.length === 0) {
    return {
      kind: 'answer',
      headline: 'عدد الحركات ' + word + ': ما في حركة مسجّلة.',
      period: span.label,
      lines: [],
      understoodAs: 'عدد الحركات ' + word,
    };
  }
  return {
    kind: 'answer',
    headline: 'عدد الحركات ' + word + ': ' + String(rows.length),
    period: span.label,
    lines: [],
    understoodAs: 'عدد الحركات ' + word,
  };
}

/** Income minus spending over the span, in the display currency. A short month is said with «عجز», never a minus. */
function netTotal(query: AskQuery, data: AskData): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const totals = netOf(cashRowsOf(data, { span }));
  const word = spanWord(query.period);
  const amount = totals.get(data.displayCurrency) ?? minor(0);
  const others = orderedTotals(totals, data.displayCurrency)
    .filter((total) => total.currency !== data.displayCurrency)
    .map((total) => moneyText(total.amountMinor, total.currency, true));
  return {
    kind: 'answer',
    headline: 'صافي ' + word + ': ' + markedMoney(amount, data.displayCurrency),
    period: span.label,
    lines: others,
    understoodAs: 'صافي ' + word,
  };
}

/** The span the question compares against, or null when there is no earlier span of the same length. */
function previousPeriodOf(period: AskPeriod | undefined): AskPeriod | null {
  switch (period) {
    case 'TODAY':
      return 'YESTERDAY';
    case 'THIS_WEEK':
      return 'LAST_WEEK';
    case 'THIS_MONTH':
    case undefined:
      return 'LAST_MONTH';
    default:
      return null;
  }
}

/** Two spans side by side, and the difference between them said in words when it is a deficit. */
function comparePeriods(query: AskQuery, data: AskData, raw = ''): AskAnswer {
  const now = resolvePeriod(query.period, data.today);
  const previous = previousPeriodOf(query.period);
  if (previous === null) {
    return {
      kind: 'unknown',
      headline: 'ما عندي فترة سابقة أقارن بها هذه الفترة. اسأل عن اليوم أو الأسبوع أو الشهر.',
      period: now.label,
      lines: [],
      understoodAs: null,
    };
  }
  const before = resolvePeriod(previous, data.today);
  const nowTotals = sumsOf(cashRowsOf(data, { kind: 'EXPENSE', span: now, currency: data.displayCurrency }));
  const beforeTotals = sumsOf(
    cashRowsOf(data, { kind: 'EXPENSE', span: before, currency: data.displayCurrency }),
  );
  const nowAmount = nowTotals.get(data.displayCurrency) ?? minor(0);
  const beforeAmount = beforeTotals.get(data.displayCurrency) ?? minor(0);
  const word = spanWord(query.period);
  const previousWord = spanWord(previous);
  if (/(?:^|\s)(?:نسبه|نسبة|النسبه|النسبة)(?=\s|$)/.test(normalizeSpeech(raw))) {
    const change = beforeAmount === 0 ? null : Math.round(((nowAmount - beforeAmount) / beforeAmount) * 100);
    return {
      kind: 'answer',
      headline:
        change === null
          ? 'ما في رقم في ' +
            previousWord +
            '، فالنسبة ما لها معنى. صرفت ' +
            word +
            ' ' +
            money(nowAmount, data.displayCurrency) +
            '، و' +
            previousWord +
            ' ' +
            money(beforeAmount, data.displayCurrency) +
            '.'
          : 'التغير ' +
            String(change) +
            '%: صرفت ' +
            word +
            ' ' +
            money(nowAmount, data.displayCurrency) +
            '، و' +
            previousWord +
            ' ' +
            money(beforeAmount, data.displayCurrency) +
            '.',
      period: now.label + ' مقابل ' + before.label,
      lines: [],
      understoodAs: 'نسبة التغير ' + word,
    };
  }
  return {
    kind: 'answer',
    headline:
      'صرفت ' +
      word +
      ' ' +
      money(nowAmount, data.displayCurrency) +
      '، و' +
      previousWord +
      ' ' +
      money(beforeAmount, data.displayCurrency),
    period: now.label + ' مقابل ' + before.label,
    lines: ['الفرق: ' + markedMoney(minor(nowAmount - beforeAmount), data.displayCurrency)],
    understoodAs: 'صرفت ' + word + ' مقابل ' + previousWord,
  };
}

/** The customer who brought in the most, with the figure. */
function topParty(query: AskQuery, data: AskData): AskAnswer {
  const span = resolvePeriod(query.period, data.today);
  const totals = groupedSums(data, span, 'INCOME', data.displayCurrency, (row) => row.party ?? '');
  let best: { party: string; amount: Minor } | null = null;
  for (const [party, amount] of totals) {
    if (amount <= 0) continue;
    if (best === null || amount > best.amount) best = { party, amount };
  }
  const word = spanWord(query.period);
  if (best === null) {
    return {
      kind: 'answer',
      headline: 'ما في مبيعات مسجّلة باسم عميل ' + word + '.',
      period: span.label,
      lines: [],
      understoodAs: 'أكثر عميل اشترى ' + word,
    };
  }
  return {
    kind: 'answer',
    headline:
      'أكثر عميل اشترى ' + word + ': ' + best.party + ' — ' + money(best.amount, data.displayCurrency),
    period: span.label,
    lines: [],
    understoodAs: 'أكثر عميل اشترى ' + word,
  };
}

/** The name fits more than one customer: say so and name them, rather than answering about one of them. */
function partyAmbiguous(query: AskQuery): AskAnswer {
  const names = (query.partyName ?? '').split('، ').filter((name) => name !== '');
  return {
    kind: 'unknown',
    headline: 'الاسم ينطبق على أكثر من عميل: ' + names.join(' أو ') + '. أي واحد تقصد؟',
    period: '',
    lines: [],
    understoodAs: null,
  };
}

function cashbox(data: AskData): AskAnswer {
  const totals = cashboxSums(data);
  // A drawer that is short is said in words, not printed as if it were full: see markedMoney.
  const lines = byCurrency(totals, data.displayCurrency, markedMoney);
  if (lines.length === 0) {
    return {
      kind: 'answer',
      headline: 'الصندوق صفر — ما في حركة مسجّلة.',
      period: 'من البداية حتى اليوم',
      lines: [],
      understoodAs: 'كم في الصندوق',
    };
  }
  return {
    kind: 'answer',
    headline: 'في الصندوق ' + lines[0]!,
    period: 'من البداية حتى اليوم',
    lines: lines.slice(1),
    understoodAs: 'كم في الصندوق',
  };
}

/**
 * How the budget stands, in the figures the home screen prints.
 *
 * A question about one line («ميزانية الأكل») is not answered here: the per-line spent figure is the budget screen's,
 * and re-deriving it here would let the two disagree. It says where the figure lives instead.
 */
/**
 * The last closing's difference, in the words he uses: a shortage is «عجز» and a surplus is «فائض».
 *
 * A book that has never been closed has no difference to report, and it says so instead of printing zero, which would
 * read as «كل شيء مطابق».
 */
function closureDiff(query: AskQuery, data: AskData): AskAnswer {
  const closing = data.closing ?? null;
  if (closing === null) {
    return {
      kind: 'unknown',
      headline: 'ما في إغلاق يومي مسجّل بعد، فما في فرق أقرأه. أقدر أقولك: «كم في الصندوق» أو «آخر الحركات».',
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  const difference = closing.differenceMinor;
  const word = difference === 0 ? 'مطابق' : difference < 0 ? 'عجز' : 'فائض';
  const amount =
    difference === 0
      ? ''
      : ' ' + money((difference < 0 ? -difference : difference) as Minor, closing.currency);
  // The day the closing is about, in the same words the other answers use for a day. A closing is always about a day,
  // and the answer that did not say which one left the merchant - and the corpus - guessing whether it was today's.
  const day = dayLabel(closing.dateIso);
  const dayWord =
    closing.dateIso === data.today ? 'اليوم' : closing.dateIso === addDays(data.today, -1) ? 'أمس' : null;
  const stated = dayWord === null ? day : dayWord + ' ' + day;
  // The question may name a day of its own. When the closing is not for that day, say so before the figure: yesterday's
  // difference presented as the answer to today's question is a wrong figure, however clearly it is dated.
  const askedDay =
    query.period === 'TODAY' ? data.today : query.period === 'YESTERDAY' ? addDays(data.today, -1) : null;
  const askedWord = query.period === 'TODAY' ? 'لليوم' : 'لأمس';
  const aboutAnotherDay = askedDay !== null && askedDay !== closing.dateIso;
  return {
    kind: 'answer',
    headline:
      (aboutAnotherDay
        ? 'ما في تقفيل ' + askedWord + '؛ آخر تقفيل ' + stated + ': '
        : 'آخر إغلاق ' + stated + ': ') +
      word +
      amount +
      '.',
    period: stated,
    lines: [
      'المتوقع في الصندوق: ' + money(closing.expectedMinor, closing.currency),
      'المعدود: ' + money(closing.countedMinor, closing.currency),
    ],
    understoodAs: 'فرق آخر إغلاق',
  };
}

/**
 * One customer's credit limit against what he already owes.
 *
 * The limit and the used amount come from the debts feature, so the answer matches the debts screen. A customer with no
 * limit set gets words, not a zero that would read as «السقف صفر».
 */
function creditLimit(query: AskQuery, data: AskData): AskAnswer {
  const name = query.partyName ?? '';
  const limit = (data.creditLimits ?? []).find(
    (row) => row.partyName === name && row.currency === data.displayCurrency,
  );
  if (limit === undefined) {
    return {
      kind: 'unknown',
      headline:
        'ما في سقف ائتمان محدد لـ«' +
        name +
        '». أقدر أقولك: «كم باقي عند ' +
        name +
        '» أو «كم دين ' +
        name +
        '».',
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  const remaining = (limit.limitMinor - limit.usedMinor) as Minor;
  return {
    kind: 'answer',
    headline:
      remaining >= 0
        ? 'باقي في سقف «' +
          name +
          '» ' +
          money(remaining, limit.currency) +
          ' من ' +
          money(limit.limitMinor, limit.currency) +
          '.'
        : '«' +
          name +
          '» تعدى سقفه بـ ' +
          money((limit.usedMinor - limit.limitMinor) as Minor, limit.currency) +
          '.',
    period: 'حتى اليوم',
    lines: [
      'عليه: ' + money(limit.usedMinor, limit.currency),
      'السقف: ' + money(limit.limitMinor, limit.currency),
    ],
    understoodAs: 'سقف ائتمان «' + name + '»',
  };
}

/**
 * The span a budget covers, in the same words every other answer uses.
 *
 * A budget for the calendar month he is in says «هذا الشهر: من 1 ديسمبر إلى 31 ديسمبر»; last month's says «الشهر الماضي:
 * …»; any other range says its own two days. Without this the answer carried «ديسمبر 2026», which names a span no reader
 * - his eye or the corpus - can compare with the span the question asked for.
 */
function budgetSpanLabel(budget: AskBudgetStatus, today: string): string {
  const start = budget.periodStartIso ?? null;
  if (start === null) return budget.periodLabel;
  const month = monthPeriod(today);
  if (start === month.start && budget.periodEndIso === month.end) {
    return resolvePeriod('THIS_MONTH', today).label;
  }
  const previous = monthPeriod(addDays(month.start, -1));
  if (start === previous.start && budget.periodEndIso === previous.end) {
    return resolvePeriod('LAST_MONTH', today).label;
  }
  return 'من ' + dayLabel(start) + ' إلى ' + dayLabel(budget.periodEndIso);
}

function budgetStatus(normalized: string, data: AskData): AskAnswer {
  const budget = data.budget ?? null;
  if (budget === null || budget.plannedMinor <= 0) {
    return {
      kind: 'unknown',
      headline: 'ما في ميزانية معرّفة لهذا الشهر، فما في حدود أقرأها. أقدر أقولك: «كم صرفت هذا الشهر».',
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  const spanLabel = budgetSpanLabel(budget, data.today);
  const namedLine = budget.lines.find((line) => {
    const form = normalizeCategoryName(line.category);
    if (form === '') return false;
    if (isPhraseIn(normalized, form)) return true;
    // «الكهرباء» names the line «كهرباء ومياه»: any word of the line that is long enough to mean something counts.
    return form
      .split(' ')
      .filter((word) => word.length >= 4)
      .some((word) => isPhraseIn(normalized, word));
  });
  const asksAllowance =
    /(مسموح لي اصرف|مسموح اصرف|اصرف في اليوم|اصرف باليوم|حد الصرف اليومي|في مجال اصرف)/.test(normalized);
  if (asksAllowance) {
    if (budget.ended) {
      return {
        kind: 'answer',
        headline: 'ميزانية «' + budget.name + '» خلصت، فما في يوم باقي أقسم عليه.',
        period: spanLabel,
        lines: [],
        understoodAs: 'المسموح في اليوم',
      };
    }
    if (budget.availableTodayMinor === null) {
      return {
        kind: 'unknown',
        headline:
          'ما أقدر أحسب المسموح في اليوم: المتبقي أو الأيام الباقية مو واضحة. أقدر أقولك: «حالة الميزانية».',
        period: '',
        lines: [],
        understoodAs: null,
      };
    }
    const daysLeft = Math.max(0, daysBetween(data.today, budget.periodEndIso));
    return {
      kind: 'answer',
      headline:
        'باقي ' +
        money(budget.remainingMinor, budget.currency) +
        ' على ' +
        String(daysLeft) +
        ' يوم = ' +
        money(budget.availableTodayMinor, budget.currency) +
        ' في اليوم.',
      period: spanLabel,
      lines: [
        'المتبقي: ' + money(budget.remainingMinor, budget.currency),
        'الأيام الباقية: ' + String(daysLeft),
      ],
      understoodAs: 'المسموح في اليوم',
    };
  }

  if (namedLine !== undefined) {
    if (namedLine.remainingMinor === null) {
      return {
        kind: 'unknown',
        headline:
          'صرف بند «' + namedLine.category + '» مو مقروء من الدفتر الآن. أقدر أقولك حالة الميزانية كلها.',
        period: '',
        lines: [],
        understoodAs: null,
      };
    }
    return {
      kind: 'answer',
      headline: namedLine.overLimit
        ? 'بند «' +
          namedLine.category +
          '» تعدى المخطط: صرفت ' +
          money(namedLine.spentMinor ?? (0 as Minor), budget.currency) +
          ' من ' +
          money(namedLine.budgetedMinor, budget.currency) +
          '.'
        : 'باقي في بند «' +
          namedLine.category +
          '» ' +
          money(namedLine.remainingMinor, budget.currency) +
          ' من ' +
          money(namedLine.budgetedMinor, budget.currency) +
          '.',
      period: spanLabel,
      lines: [
        'المصروف: ' +
          money(namedLine.spentMinor ?? (0 as Minor), budget.currency) +
          ' (' +
          String(namedLine.percent) +
          '%)',
      ],
      understoodAs: 'بند «' + namedLine.category + '»',
    };
  }
  if (/(?:^|\s)(?:نسبه|نسبة|النسبه|النسبة)(?=\s|$)/.test(normalized)) {
    const share =
      budget.plannedMinor === 0 ? null : Math.round((budget.spentMinor / budget.plannedMinor) * 100);
    return {
      kind: 'answer',
      headline:
        share === null
          ? 'المخطط صفر، فالنسبة ما لها معنى.'
          : 'صرفت ' +
            money(budget.spentMinor, budget.currency) +
            ' من ' +
            money(budget.plannedMinor, budget.currency) +
            ' — أي ' +
            String(share) +
            '%.',
      period: spanLabel,
      lines: [],
      understoodAs: 'نسبة استهلاك الميزانية',
    };
  }
  const over = budget.status === 'over';
  return {
    kind: 'answer',
    headline: over
      ? 'تجاوزت ميزانية «' +
        budget.name +
        '» بمقدار ' +
        money((budget.spentMinor - budget.plannedMinor) as Minor, budget.currency) +
        '.'
      : 'باقي في ميزانية «' + budget.name + '» ' + money(budget.remainingMinor, budget.currency) + '.',
    period: spanLabel,
    lines: [
      'المخطط: ' + money(budget.plannedMinor, budget.currency),
      'المصروف: ' + money(budget.spentMinor, budget.currency) + ' (' + String(budget.percent) + '%)',
    ],
    understoodAs: 'حالة الميزانية',
  };
}

/** Whole days between two ISO dates, never negative. */
function daysBetween(from: string, to: string): number {
  const start = Date.parse(from + 'T00:00:00Z');
  const end = Date.parse(to + 'T00:00:00Z');
  if (Number.isNaN(start) || Number.isNaN(end)) return 0;
  const days = Math.round((end - start) / 86_400_000);
  return days > 0 ? days : 0;
}

const AGING_BAND_LABELS = ['0–30 يوم', '31–60 يوم', '61–90 يوم', '+90 يوم'] as const;

function bandOf(days: number): number {
  if (days <= 30) return 0;
  if (days <= 60) return 1;
  if (days <= 90) return 2;
  return 3;
}

/**
 * The age of what people owe him, in the same four bands the debts screen draws.
 *
 * The figures come from the open debts the screen computes, so a band total here and the same band on the debts screen
 * cannot disagree. With no open debt there is nothing to divide, and it says so instead of printing four zeros as if
 * the book had been read.
 */
function debtsAging(data: AskData, raw = ''): AskAnswer {
  const open = (data.openDebts ?? []).filter(
    (debt) => debt.side === 'RECEIVABLE' && debt.currency === data.displayCurrency,
  );
  if (open.length === 0) {
    return {
      kind: 'unknown',
      headline:
        'ما في ديون مفتوحة على الناس، فما في أعمار أقسّمها. أقدر أقولك: «مين عليه دين» أو «كم باقي عند أحمد».',
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  const totals = [0, 0, 0, 0];
  const counts = [0, 0, 0, 0];
  let total = 0;
  const parties = new Set<string>();
  for (const debt of open) {
    const band = bandOf(daysBetween(debt.entryDate, data.today));
    // Minor units add as integers; the money is formatted once, at the end, so no figure is rounded twice.
    totals[band] = (totals[band] ?? 0) + debt.remainingMinor;
    counts[band] = (counts[band] ?? 0) + 1;
    total += debt.remainingMinor;
    parties.add(debt.partyName);
  }
  if (/(?:^|\s)(?:نسبه|نسبة|النسبه|النسبة)(?=\s|$)/.test(normalizeSpeech(raw))) {
    const late = open
      .filter((debt) => debt.dueDate !== null && debt.dueDate < data.today)
      .reduce((sum, debt) => sum + debt.remainingMinor, 0);
    const share = total === 0 ? null : Math.round((late / total) * 100);
    return {
      kind: 'answer',
      headline:
        share === null
          ? 'ما في ديون مفتوحة، فالنسبة ما لها معنى.'
          : 'المتأخر ' +
            money(late as Minor, data.displayCurrency) +
            ' من ' +
            money(total as Minor, data.displayCurrency) +
            ' — أي ' +
            String(share) +
            '%.',
      period: 'حتى اليوم',
      lines: [],
      understoodAs: 'نسبة المتأخر من الديون',
    };
  }
  const lines: string[] = [];
  for (let index = 0; index < AGING_BAND_LABELS.length; index += 1) {
    const count = counts[index] ?? 0;
    if (count === 0) continue;
    lines.push(
      AGING_BAND_LABELS[index]! +
        ': ' +
        money((totals[index] ?? 0) as Minor, data.displayCurrency) +
        ' (' +
        String(count) +
        ')',
    );
  }
  return {
    kind: 'answer',
    headline:
      'أعمار ديونك: ' +
      money(total as Minor, data.displayCurrency) +
      ' على ' +
      String(parties.size) +
      ' عميل.',
    period: 'حتى اليوم',
    lines,
    understoodAs: 'أعمار الديون',
  };
}

/**
 * What is past its due date. A debt with no due date is not overdue, it is undated, and it is left out on purpose.
 */
function debtsOverdue(data: AskData): AskAnswer {
  const open = (data.openDebts ?? []).filter(
    (debt) => debt.side === 'RECEIVABLE' && debt.currency === data.displayCurrency,
  );
  if (open.length === 0) {
    return {
      kind: 'unknown',
      headline:
        'ما في ديون مفتوحة على الناس، فما في متأخرات. أقدر أقولك: «مين عليه دين» أو «كم باقي عند أحمد».',
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  const late = open.filter((debt) => debt.dueDate !== null && debt.dueDate < data.today);
  if (late.length === 0) {
    return {
      kind: 'answer',
      headline: 'ما في دين متأخر عن موعده.',
      period: 'حتى اليوم',
      lines: [],
      understoodAs: 'المتأخر عن السداد',
    };
  }
  let total = 0;
  const parties = new Set<string>();
  const lines: string[] = [];
  for (const debt of late) {
    total += debt.remainingMinor;
    parties.add(debt.partyName);
    if (lines.length < 5) {
      lines.push(
        debt.partyName +
          ': ' +
          money(debt.remainingMinor, debt.currency) +
          ' متأخر ' +
          String(daysBetween(debt.dueDate ?? data.today, data.today)) +
          ' يوم',
      );
    }
  }
  return {
    kind: 'answer',
    headline:
      'المتأخر عن السداد ' +
      money(total as Minor, data.displayCurrency) +
      ' على ' +
      String(parties.size) +
      ' عميل.',
    period: 'حتى اليوم',
    lines,
    understoodAs: 'المتأخر عن السداد',
  };
}

/** Words that make a debt question about everyone rather than about one person. */
const WHOLE_BOOK_WORDS: readonly string[] = [
  'الناس',
  'النا',
  'للناس',
  'الكل',
  'العالم',
  'الجميع',
  'العملاء',
  'الموردين',
  'الموردين',
  'السوق',
];

/** Money words that follow the phrase and still name nobody: «كم علي ديون» is about the book, not about a person. */
const MONEY_AFTER_PHRASE: readonly string[] = [
  'دين',
  'ديون',
  'فلوس',
  'زلط',
  'بيس',
  'قروش',
  'مصاري',
  'ريال',
  'جنيه',
  'دولار',
  'حساب',
  'قسط',
  'مبلغ',
];

/** Asking words that open a second question clause: «وكم» names no person, so the question is still about the book. */
const ASK_WORD_CONTINUATIONS: readonly string[] = [
  'كم',
  'كام',
  'وش',
  'ايش',
  'إيش',
  'قديش',
  'بكم',
  // «الناس اللي عندهم ليك كام»: what follows the side phrase is the other side's pronoun, not a new subject, so the
  // side the phrase named is still the side of the whole book.
  'ليك',
  'لك',
  'لي',
  'لنا',
  'عليك',
  'علي',
  'عليا',
  'علينا',
];

/**
 * Phrases whose person is a pronoun and nothing else: «كم له عندي» asks which person, not how much, so the book
 * refuses it exactly as it did before this layer existed.
 */
const PARTY_PRONOUN_PHRASES: readonly string[] = [
  'له عندي',
  'ليه عندي',
  'لهم عندي',
  'كم له',
  'له كم',
  'أطلبه',
  'يطلبني',
  'يطلبنا',
  'يبيني',
  'عليه كم',
  'عليه كام',
  'عليهم كم',
];

/**
 * The debt sides this question names, keeping only the ones it asks about the whole book.
 *
 * One phrase per side decides: the longest match, so «لي عند الناس» speaks for the side and not the «كم لي» inside it.
 * A side whose decisive phrase is followed by a person, or whose phrase is a pronoun with no name in the sentence, is
 * dropped: this layer reads a side, it never supplies a missing party.
 */
function wholeBookDebtSides(reading: QueryDirectionResult): (typeof reading.matches)[number]['direction'][] {
  type Match = (typeof reading.matches)[number];
  const decisive = new Map<Match['direction'], Match>();
  for (const match of reading.matches) {
    const held = decisive.get(match.direction);
    if (held === undefined || normalizeSpeech(match.phrase).length > normalizeSpeech(held.phrase).length) {
      decisive.set(match.direction, match);
    }
  }
  const sides: Match['direction'][] = [];
  for (const [direction, match] of decisive) {
    if (!isDebtDirection(direction)) continue;
    const phrase = normalizeSpeech(match.phrase);
    if (PARTY_PRONOUN_PHRASES.some((pronoun) => normalizeSpeech(pronoun) === phrase)) continue;
    const after = reading.residue.slice(match.end).trim();
    if (after !== '') {
      const next = (after.split(/\s+/)[0] ?? '').replace(/^(و|ف)/u, '');
      if (
        !WHOLE_BOOK_WORDS.includes(next) &&
        !ASK_WORD_CONTINUATIONS.includes(next) &&
        !MONEY_AFTER_PHRASE.includes(next)
      ) {
        continue;
      }
    }
    sides.push(direction);
  }
  return sides;
}

/** Names that are also direction words: «علي» is the one this book has to be careful with. */
function isDirectionLookalikeName(name: string): boolean {
  return normalizeForDirection(name) === 'علي';
}

/**
 * The book's party a mention points at, or null.
 *
 * A mention is compared the way the layer wrote it, against the party's full name and against his first word, and a
 * mention two parties could mean is nobody: the answer names one person, so it is given only when one person fits.
 */
function partyByMention(parties: readonly Party[], mention: string): Party | null {
  const wanted = normalizeForDirection(mention);
  if (wanted === '') return null;
  const fits = parties.filter((party) => {
    const name = normalizeForDirection(party.name);
    return name === wanted || name.startsWith(`${wanted} `) || name.split(' ')[0] === wanted;
  });
  return fits.length === 1 ? fits[0]! : null;
}

/** One side of the book, per currency, from the same per-party sums the rest of the layer reads. */
function sideTotals(data: AskData, side: Side): Map<string, Minor> {
  const totals = new Map<string, Minor>();
  for (const party of data.parties) {
    for (const [currency, amount] of partyAccountSums(data, party.id, side)) {
      if (amount <= 0) continue;
      totals.set(currency, addAmounts(totals.get(currency) ?? minor(0), amount));
    }
  }
  return totals;
}

/**
 * «لك عند الناس» and «عليك للناس», said the way the merchant says them.
 *
 * The direction is stated in words in the answer, not left to be read off a figure: the two sides of this book are
 * mirror images, and an answer that only prints a number makes the merchant do the reading.
 */
function debtsSideAnswer(data: AskData, side: Side): AskAnswer {
  const totals = sideTotals(data, side);
  const amounts = byCurrency(totals, data.displayCurrency);
  const toMe = side === 'RECEIVABLE';
  const understood = toMe ? 'كم لي عند الناس' : 'كم عليّ للناس';
  // The same words the ask screen's bot uses for the same fact: one codebase, one sentence for «you owe nobody».
  const nothing = toMe ? 'ما لك أي ديون قائمة عند العملاء حالياً.' : 'ما عليك أي ديون مسجّلة للغير حالياً.';
  if (amounts.length === 0) {
    return { kind: 'answer', headline: nothing, period: 'حتى اليوم', lines: [], understoodAs: understood };
  }
  const headline = toMe ? `لك عند الناس: ${amounts[0]!}` : `عليك للناس: ${amounts[0]!}`;
  return {
    kind: 'answer',
    headline,
    period: 'حتى اليوم',
    lines: amounts.slice(1).map((line) => `باقي العملات: ${line}`),
    understoodAs: understood,
  };
}

/**
 * The reply when a question names both sides: all three figures, in words, with a zero said out loud.
 *
 * His specification, 31 December 2026: «عند رجوع NET (غموض)، لا تخمّن اتجاهاً واحداً؛ اعرض الثلاثة معاً بوضوح:
 * (لك عليه / له عندك / الصافي مع كلمة الاتجاه)».
 */
/**
 * The net of each currency on its own, the display currency first.
 *
 * His rule: currencies are never summed together, and a figure carries the span and the currency it was computed in. A
 * net of 0 in a currency the book has no rows in says nothing about a book that holds 20,000 in another one — so the
 * net is computed per currency, and «الحسابات متوازنة» is only said about a currency that really is.
 */
function netByCurrency(
  mine: ReadonlyMap<string, Minor>,
  theirs: ReadonlyMap<string, Minor>,
  displayCurrency: string,
): { readonly currency: string; readonly net: Minor }[] {
  const currencies = [...new Set([...mine.keys(), ...theirs.keys()])];
  const ordered = [
    ...currencies.filter((currency) => currency === displayCurrency),
    ...currencies.filter((currency) => currency !== displayCurrency),
  ];
  return ordered.map((currency) => ({
    currency,
    net: subtractAmounts(mine.get(currency) ?? minor(0), theirs.get(currency) ?? minor(0)),
  }));
}

function debtsBothAnswer(data: AskData): AskAnswer {
  const mineTotals = sideTotals(data, 'RECEIVABLE');
  const theirsTotals = sideTotals(data, 'PAYABLE');
  const mine = byCurrency(mineTotals, data.displayCurrency);
  const theirs = byCurrency(theirsTotals, data.displayCurrency);
  const nets = netByCurrency(mineTotals, theirsTotals, data.displayCurrency);
  const netWord = (net: Minor): string => (net > 0 ? 'فائض لك' : net < 0 ? 'عجز عليك' : 'الحسابات متوازنة');
  const primary = nets[0];
  const lines = [
    `لك عليه: ${mine.length > 0 ? mine.join(' · ') : money(minor(0), data.displayCurrency)}`,
    `له عندك: ${theirs.length > 0 ? theirs.join(' · ') : money(minor(0), data.displayCurrency)}`,
  ];
  // A second currency gets its own net line: one total over two currencies would be a figure the book cannot stand behind.
  for (const other of nets.slice(1)) {
    const figure = money(other.net < 0 ? minor(-other.net) : other.net, other.currency);
    lines.push(`الصافي بعملة أخرى (${currencyNameOf(other.currency)}): ${figure} ${netWord(other.net)}`);
  }
  const headline =
    primary === undefined
      ? `الصافي: ${money(minor(0), data.displayCurrency)} الحسابات متوازنة`
      : `الصافي: ${money(primary.net < 0 ? minor(-primary.net) : primary.net, primary.currency)} ${netWord(primary.net)}`;
  return {
    kind: 'answer',
    headline,
    period: 'حتى اليوم',
    lines,
    understoodAs: 'لك عليه وله عندك والصافي',
  };
}

/**
 * One person, all three figures.
 *
 * His §5: when the question names a person and no side, the reply does not pick a side. It prints what that person owes
 * him, what he owes that person, and the net with the direction said in words — and a side that is zero is printed as
 * zero rather than dropped.
 */
function partyBothAnswer(query: AskQuery, data: AskData): AskAnswer {
  const partyName = query.partyName ?? '';
  const party = data.parties.find((candidate) => candidate.name === partyName) ?? null;
  if (party === null) return partyAmbiguous({ intent: 'PARTY_BOTH', partyName });
  const mineTotals = partyAccountSums(data, party.id, 'RECEIVABLE');
  const theirsTotals = partyAccountSums(data, party.id, 'PAYABLE');
  const mine = byCurrency(mineTotals, data.displayCurrency);
  const theirs = byCurrency(theirsTotals, data.displayCurrency);
  const nets = netByCurrency(mineTotals, theirsTotals, data.displayCurrency);
  const netWord = (net: Minor): string => (net > 0 ? 'لك' : net < 0 ? 'عليك' : 'الحسابات متوازنة');
  const primary = nets[0];
  const lines = [
    `لك عليه: ${mine.length > 0 ? mine.join(' · ') : money(minor(0), data.displayCurrency)}`,
    `له عندك: ${theirs.length > 0 ? theirs.join(' · ') : money(minor(0), data.displayCurrency)}`,
  ];
  for (const other of nets.slice(1)) {
    const figure = money(other.net < 0 ? minor(-other.net) : other.net, other.currency);
    lines.push(`الصافي بعملة أخرى (${currencyNameOf(other.currency)}): ${figure} ${netWord(other.net)}`);
  }
  const netFigure =
    primary === undefined
      ? money(minor(0), data.displayCurrency)
      : money(primary.net < 0 ? minor(-primary.net) : primary.net, primary.currency);
  const netWordText = primary === undefined ? 'الحسابات متوازنة' : netWord(primary.net);
  return {
    kind: 'answer',
    headline: `${party.name} — الصافي: ${netFigure} ${netWordText}`,
    period: 'حتى اليوم',
    lines,
    understoodAs: `${party.name}: لك عليه وله عندك والصافي`,
  };
}

/** What a person paid him, or what he paid a person: the payments on that side, never the balance between them. */
function partyPayments(data: AskData, partyId: string, side: Side): Map<string, Minor> {
  const totals = new Map<string, Minor>();
  const reversed = new Set(
    data.entries.map((entry) => entry.reversesEntryId).filter((id): id is string => id !== null),
  );
  for (const entry of data.entries) {
    if (entry.partyId !== partyId || entry.type !== 'PAYMENT') continue;
    if (accountKeyOf(entry).side !== side) continue;
    if (reversed.has(entry.id)) continue;
    totals.set(entry.currency, addAmounts(totals.get(entry.currency) ?? minor(0), entry.amountMinor));
  }
  return totals;
}

/**
 * The movement, said in words, with his two safety lines printed in the answer itself.
 *
 * His §5: a collection from a customer is not revenue, and a payment to a supplier is not an expense. The line is part
 * of the reply, not a note in a test, because that is the moment a merchant could read the number as profit.
 */
function partyMovementAnswer(query: AskQuery, data: AskData, side: 'INFLOW' | 'OUTFLOW'): AskAnswer {
  const partyName = query.partyName ?? '';
  const party = data.parties.find((candidate) => candidate.name === partyName) ?? null;
  if (party === null) return partyAmbiguous({ intent: 'PARTY_COLLECTED', partyName });
  const received = side === 'INFLOW';
  // The debts side first: a payment placed on that person's account is the figure. When the book holds no such payment,
  // the merchant may still have recorded the money in the drawer with that person's name on it — «كم جاب لي احمد اليوم»
  // — and answering «ما في تحصيل مسجّل» while that row sits in the cashbook is a wrong answer, not a missing one. The
  // two are never added: a payment and the row it created would count the same money twice, so the drawer is read only
  // when the debts side holds nothing for this person.
  const ledger = partyPayments(data, party.id, received ? 'RECEIVABLE' : 'PAYABLE');
  const span = query.period === undefined ? null : resolvePeriod(query.period, data.today);
  const drawer = new Map<string, Minor>();
  if (ledger.size === 0) {
    for (const row of data.cashRows) {
      if (row.cancelled || row.party !== party.name) continue;
      if (row.kind !== (received ? 'INCOME' : 'EXPENSE')) continue;
      if (span !== null && (row.dateIso < span.start || row.dateIso > span.end)) continue;
      drawer.set(row.currency, addAmounts(drawer.get(row.currency) ?? ZERO, row.amountMinor));
    }
  }
  const fromDrawer = ledger.size === 0 && drawer.size > 0;
  const amounts = byCurrency(fromDrawer ? drawer : ledger, data.displayCurrency);
  // The words avoid the help section's own titles on purpose: a source test holds the ask screen and the help text
  // apart, and it is right to — this line is the book's, not the help's.
  const safety = received ? 'هذا تحصيل من العميل، مو إيراد.' : 'هذا سداد لمورد، مو مصروف.';
  const understood = received ? `كم قبضت من ${party.name}` : `كم دفعت ل${party.name}`;
  if (amounts.length === 0) {
    return {
      kind: 'answer',
      headline: received ? `ما في تحصيل مسجّل من ${party.name}.` : `ما في سداد مسجّل ل${party.name}.`,
      period: 'حتى اليوم',
      lines: [safety],
      understoodAs: understood,
    };
  }
  const spanWordText =
    query.period === undefined ? 'حتى اليوم' : (SPAN_LABEL_BY_PERIOD[query.period] ?? 'حتى اليوم');
  return {
    kind: 'answer',
    headline: received ? `استلمت من ${party.name}: ${amounts[0]!}` : `دفعت ل${party.name}: ${amounts[0]!}`,
    period: spanWordText,
    lines: [
      ...amounts.slice(1).map((line) => `باقي العملات: ${line}`),
      ...(fromDrawer ? ['محسوبة من حركات الصندوق المسجّلة باسمه.'] : []),
      safety,
    ],
    understoodAs: understood,
  };
}

function whoOwes(data: AskData): AskAnswer {
  // The parties in the order their first receivable row appears, each with its balance read once (compute.ts).
  const owed = new Map<string, Map<string, Minor>>();
  const seenParties = new Set<string>();
  for (const entry of data.entries) {
    if (entry.side !== 'RECEIVABLE') continue;
    if (seenParties.has(entry.partyId)) continue;
    seenParties.add(entry.partyId);
    owed.set(entry.partyId, partyAccountSums(data, entry.partyId, 'RECEIVABLE'));
  }
  const names: string[] = [];
  for (const [partyId, perCurrency] of owed) {
    const party = data.parties.find((p) => p.id === partyId);
    if (party === undefined) continue;
    const amounts = byCurrency(perCurrency, data.displayCurrency);
    if (amounts.length === 0) continue;
    names.push(party.name + ' ' + amounts[0]!);
  }
  if (names.length === 0) {
    return {
      kind: 'answer',
      headline: 'ما في أحد عليه دين.',
      period: 'حتى اليوم',
      lines: [],
      understoodAs: 'مين عليه دين',
    };
  }
  return {
    kind: 'answer',
    headline: 'عليهم دين: ' + names.join(' · '),
    period: 'حتى اليوم',
    lines: [],
    understoodAs: 'مين عليه دين',
  };
}

/** Answers a matched question from the books, or refuses plainly when the party is not in them. */
export function answerAsk(query: AskQuery, data: AskData, raw = ''): AskAnswer {
  switch (query.intent) {
    case 'PARTY_BALANCE':
      return partyBalance(query, data);
    case 'MONTH_SPENT':
      return monthTotal(query, data, 'EXPENSE');
    case 'MONTH_INCOME':
      return monthTotal(query, data, 'INCOME');
    case 'CASHBOX':
      return cashbox(data);
    case 'WHO_OWES':
      return whoOwes(data);
    case 'DEBTS_TO_ME':
      return debtsSideAnswer(data, 'RECEIVABLE');
    case 'DEBTS_I_OWE':
      return debtsSideAnswer(data, 'PAYABLE');
    case 'DEBTS_BOTH': {
      // «كم دين علي» is the net of the debts - his own label for it - said about علي when the book holds him, and as
      // the debt on the merchant when the book holds nobody by that name. The word is both a name and the pronoun of
      // obligation, so which one it is depends on the book, never on the phrasing.
      const named = query.partyName ?? null;
      if (named !== null && isDirectionLookalikeName(named)) {
        const held = data.parties.find((party) => normalizeSpeech(party.name) === normalizeSpeech(named));
        if (held !== undefined) return partyBothAnswer({ ...query, partyName: held.name }, data);
        return debtsSideAnswer(data, 'PAYABLE');
      }
      return debtsBothAnswer(data);
    }
    case 'PARTY_BOTH':
      return partyBothAnswer(query, data);
    case 'PARTY_COLLECTED':
      return partyMovementAnswer(query, data, 'INFLOW');
    case 'PARTY_PAID':
      return partyMovementAnswer(query, data, 'OUTFLOW');
    case 'DEBTS_AGING':
      return debtsAging(data, raw);
    case 'DEBTS_OVERDUE':
      return debtsOverdue(data);
    case 'BUDGET_STATUS':
      return budgetStatus(normalizeSpeech(raw), data);
    case 'CLOSURE_DIFF':
      return closureDiff(query, data);
    case 'PERIOD_SUMMARY':
      return periodSummary(query, data, raw);
    case 'CREDIT_LIMIT':
      return creditLimit(query, data);
    case 'BUDGET_CATEGORY_SPEND':
      return budgetCategorySpend(query, data);
    case 'CATEGORY_SPEND':
      return categorySpend(query, data);
    case 'PAID_TO_SUPPLIERS':
      return paidToSuppliers(query, data);
    case 'DEBT_REPAYMENTS':
      return debtRepayments(query, data);
    case 'PARTY_NEEDED':
      return {
        kind: 'unknown',
        headline: 'أي عميل تقصد؟ اذكر الاسم: «كم باقي عند أحمد» أو «كشف حساب أحمد».',
        period: '',
        lines: [],
        understoodAs: null,
      };
    case 'LAST_MOVEMENT':
      return lastMovement(data);
    case 'TOP_CATEGORY':
      return topCategory(query, data);
    case 'SMALLEST_CATEGORY':
      return smallestCategory(query, data);
    case 'TOP_DAY':
      return topDay(query, data);
    case 'COUNT':
      return movementCount(query, data);
    case 'NET':
      return netTotal(query, data);
    case 'COMPARE':
      return comparePeriods(query, data, raw);
    case 'TOP_PARTY':
      return topParty(query, data);
    case 'PARTY_AMBIGUOUS':
      return partyAmbiguous(query);
  }
}

/** One figure as the screen would print it, as a number the model can echo and the check can compare. */
function plainNumber(amount: Minor, currency: string): number {
  return Number(formatDisplayIn(currency, amount).replace(/,/g, ''));
}

function periodTotals(data: AskData): Record<string, { income: number; expense: number }> {
  const spans: readonly AskPeriod[] = ['TODAY', 'YESTERDAY', 'THIS_WEEK', 'THIS_MONTH', 'THIS_YEAR'];
  const out: Record<string, { income: number; expense: number }> = {};
  for (const period of spans) {
    const span = resolvePeriod(period, data.today);
    let income = 0;
    let expense = 0;
    for (const row of data.cashRows) {
      if (row.cancelled || row.currency !== data.displayCurrency) continue;
      if (row.dateIso < span.start || row.dateIso > span.end) continue;
      const value = plainNumber(row.amountMinor, row.currency);
      if (row.kind === 'INCOME') income += value;
      else expense += value;
    }
    out[period.toLowerCase()] = { income, expense };
  }
  return out;
}

function categoryTotals(data: AskData, period: AskPeriod): readonly { name: string; amount: number }[] {
  const span = resolvePeriod(period, data.today);
  const totals = new Map<string, number>();
  for (const row of data.cashRows) {
    if (row.cancelled || row.kind !== 'EXPENSE' || row.currency !== data.displayCurrency) continue;
    if (row.dateIso < span.start || row.dateIso > span.end) continue;
    totals.set(row.category, (totals.get(row.category) ?? 0) + plainNumber(row.amountMinor, row.currency));
  }
  return [...totals.entries()]
    .map(([name, amount]) => ({ name, amount }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 5);
}

/**
 * What a free-form question is allowed to see: aggregates and names, never a raw row, and small enough that one
 * question costs one short request. The figures are the ones the screen would print, so an answer can be checked
 * against them exactly.
 */
export interface AskSnapshot {
  readonly currency: string;
  readonly today: string;
  readonly cashbox: number;
  readonly totals: Record<string, { income: number; expense: number }>;
  readonly categories: {
    thisMonth: readonly { name: string; amount: number }[];
    thisYear: readonly { name: string; amount: number }[];
  };
  readonly parties: readonly { name: string; owedToMe: number; owedByMe: number }[];
  readonly lastMovements: readonly { date: string; kind: string; amount: number; party: string | null }[];
}

export function buildAskSnapshot(data: AskData): AskSnapshot {
  const parties: { name: string; owedToMe: number; owedByMe: number }[] = [];
  const seen = new Set<string>();
  for (const entry of data.entries) {
    if (entry.currency !== data.displayCurrency) continue;
    const key = entry.partyId;
    if (seen.has(key)) continue;
    seen.add(key);
    const party = data.parties.find((p) => p.id === entry.partyId);
    if (party === undefined) continue;
    let owedToMe = 0;
    let owedByMe = 0;
    const accounts = new Set<string>();
    for (const other of data.entries) {
      if (other.partyId !== entry.partyId || other.currency !== data.displayCurrency) continue;
      const account = accountKeyOf(other);
      const accountKey = account.side + '|' + account.currency;
      if (accounts.has(accountKey)) continue;
      accounts.add(accountKey);
      const balance = balanceOf(data.entries, account);
      if (balance === 0) continue;
      if (account.side === 'RECEIVABLE') owedToMe += plainNumber(balance, account.currency);
      else owedByMe += plainNumber(balance, account.currency);
    }
    if (owedToMe === 0 && owedByMe === 0) continue;
    parties.push({ name: party.name, owedToMe, owedByMe });
  }
  parties.sort((a, b) => b.owedToMe + b.owedByMe - (a.owedToMe + a.owedByMe));

  const movements = data.cashRows
    .filter((row) => !row.cancelled && row.currency === data.displayCurrency)
    .slice()
    .sort((a, b) => (a.dateIso < b.dateIso ? 1 : a.dateIso > b.dateIso ? -1 : 0))
    .slice(0, 10)
    .map((row) => ({
      date: row.dateIso,
      kind: row.kind === 'INCOME' ? 'دخل' : 'مصروف',
      amount: plainNumber(row.amountMinor, row.currency),
      party: row.party,
    }));

  const cashboxTotal = data.cashRows
    .filter((row) => !row.cancelled && row.currency === data.displayCurrency)
    .reduce(
      (sum, row) => sum + (row.kind === 'INCOME' ? 1 : -1) * plainNumber(row.amountMinor, row.currency),
      0,
    );

  return {
    currency: data.displayCurrency,
    today: data.today,
    cashbox: cashboxTotal,
    totals: periodTotals(data),
    categories: {
      thisMonth: categoryTotals(data, 'THIS_MONTH'),
      thisYear: categoryTotals(data, 'THIS_YEAR'),
    },
    parties: parties.slice(0, 15),
    lastMovements: movements,
  };
}

/** Every figure in the snapshot, so an answer can be refused when it says one that is not there. */
export function snapshotNumbers(snapshot: AskSnapshot): ReadonlySet<string> {
  const numbers = new Set<string>();
  const add = (value: number): void => {
    numbers.add(String(Math.abs(Math.round(value))));
  };
  add(snapshot.cashbox);
  for (const totals of Object.values(snapshot.totals)) {
    add(totals.income);
    add(totals.expense);
  }
  for (const list of [snapshot.categories.thisMonth, snapshot.categories.thisYear]) {
    for (const item of list) add(item.amount);
  }
  for (const party of snapshot.parties) {
    add(party.owedToMe);
    add(party.owedByMe);
  }
  for (const movement of snapshot.lastMovements) add(movement.amount);
  // Day numbers and week lengths are part of naming a period, not figures of the book.
  for (let day = 1; day <= 31; day += 1) numbers.add(String(day));
  return numbers;
}

/** The three questions offered when a question is not understood, in the words the screen shows them. */
export const ASK_EXAMPLES: readonly string[] = ['كم باقي عند أحمد؟', 'كم صرفت الشهر ده؟', 'كم في الصندوق؟'];

/**
 * Whether a sentence asks how the app works rather than what the book holds: «كيف أسجل دين», «ازاي أطلع نسخة».
 *
 * The marker has to open the sentence AND be followed by a first-person procedure verb, so «كيف أدائي المالي هذا الشهر»
 * stays the comparison it is. Exported because the ask screen checks it before its own layers: a how-to is not a
 * movement and not a figure question, and the answer lives in the help section.
 */
export function isHowToQuestion(raw: string): boolean {
  return HOW_TO_QUESTION.test(normalizeSpeech(raw));
}

const HOW_TO_QUESTION =
  /^(?:كيف|ازاي|ازاى|ايزاي|طريقة|طريقه|علمني|اشرح)\s+(?:اسجل|اضيف|اطلع|احفظ|اعمل|استخدم|اشغل|ارجع|اعدل|امسح|احذف|ابحث|اقبض|ادفع|اطبع|اصدر|اقسط|ازود|اغير|اختار|افتح|اوصل|انقل|استعيد|اصدر)(?:\s|$)/;

export const ASK_UNKNOWN_HEADLINE = 'ما فهمت السؤال. جرّب واحداً من هذه:';

/** The whole path for a typed question: match locally, answer locally, and never guess. */
/**
 * A question that asks the book to predict.
 *
 * The book records what happened; it has nothing to say about next month. Answering a forecast with this month's
 * figure is the worst kind of wrong answer, because it looks like an answer: a merchant reading «صرفت هذا الشهر» to
 * «توقع لي صرف الشهر الجاي» would plan on last month's number believing it was a projection.
 */
const ASK_FORECAST = /(توقع|توقعات|بتوقع|توقّع|متوقع|تنبؤ|predict|forecast)/;

const ASK_FORECAST_HEADLINE =
  'ما أقدر أتوقع. دفترك فيه اللي صار، وأنا أحسب منه: اسألني «كم صرفت هذا الشهر» أو «قارن صرف هذا الشهر بالشهر الماضي».';

/**
 * A ratio or a share of two figures is not something the book computes, and answering it as one of its two halves
 * would be a wrong answer rather than a refusal: «نسبة المصروف من الدخل كام؟» is not «كم الدخل».
 */
const ASK_RATIO = /(?:^|\s)(?:نسبه|نسبة|النسبه|النسبة|نسب)(?=\s|$)/;

/**
 * The percentages the layer now computes: a change between two periods it holds, the share of a budget's plan already
 * spent, and the share of the debts that is late. Every other ratio question is still refused with words.
 */
const PERCENT_ANSWERABLE =
  /(نسبه التغير|نسبه الديون|نسبه المديونيات|نسبه استهلاك الميزانيه|نسبه الصرف من الميزانيه|نسبه المصروف|نسبه الربح|نسبه الصافي)/;

const ASK_RATIO_HEADLINE =
  'النسبة بين رقمين ما يحسبها الدفتر. اسأل عن مبلغ واحد: «كم صرفت هذا الشهر» أو «كم دخل هذا الشهر».';

/** An average or a rate needs a divisor the book does not agree on, so it is refused with the total he can ask for. */
const ASK_AVERAGE = /(?:^|\s)(?:متوسط|متوسطه|معدل|معدله)(?=\s|$)/;
const ASK_AVERAGE_HEADLINE =
  'المتوسط ما أحسبه، لأني ما أعرف على أي عدد أيام نقسم. أقدر أعطيك المجموع: «كم صرفت هذا الشهر» أو «كم صرفت اليوم».';

/** A projection into the future is not in the book at all. */
/**
 * Aging and closing are answered on their own screens today, and the ask must not answer something else instead.
 *
 * «كم لي عند الناس حسب العمر» was read as one person's balance, and «هل في عجز في الصندوق» as the cashbox figure: both
 * are real numbers to a question he did not ask. Until each has its own answer, it says where the figure lives.
 */
const ASK_PROJECTION =
  /(?:لو صرفت|لو استمريت|اخر السنه|آخر السنة|هتوصل|هنوصل|الشهر الجاي كم|الشهر القادم كم)/;
const ASK_PROJECTION_HEADLINE =
  'ما أتوقع المستقبل. أقدر أقولك اللي صار: «كم صرفت هذا الشهر» أو «قارن صرف هذا الشهر بالشهر الماضي».';

/** The category word a spending question names («كم صرفت على البقالة»), and whether the book knows it. */
function categoryAskedAbout(
  normalized: string,
  knownCategories: readonly string[],
): { readonly word: string; readonly resolved: string | null } | null {
  const match = normalized.match(
    /(?:صرفت|صرف|صرفنا|دخل|قبضت|الوارد|وارد|كلفني|كلفت|فاتورة|فواتير)\s+(?:على|علي|في|حق)\s+([\u0621-\u064A]{3,})/,
  );
  const word = match?.[1];
  if (word === undefined) return null;
  // A span, not a category: «كم مسموح لي اصرف في اليوم» asks about today, not about a category called «اليوم».
  const periodWords = new Set([
    'اليوم',
    'امس',
    'بكره',
    'غدا',
    'الشهر',
    'الاسبوع',
    'السنه',
    'الحين',
    'هذا',
    'هذه',
  ]);
  if (periodWords.has(word)) return null;
  const resolved = categoryIn(' ' + word + ' ', knownCategories);
  return { word, resolved };
}

/**
 * The on-device classifier, allowed to speak only where the rule engine has nothing to say.
 *
 * The rule engine is precise and narrow: it answers 135 of his 145 clean sentences and asks about the rest. The classifier
 * reads the ones it cannot. It is not trusted on its own: measured over the same set it gets 8 wrong, at confidences from
 * 0.20 to 1.00, so no threshold makes it safe by itself. What the data does say is that on the sentences the rule engine
 * asks about, every confident classifier reading was right — so the gate is placed exactly there, and it stays silent
 * whenever the question names a period, because the classifier carries no period and the engine's default is this month.
 *
 * The threshold is 0.70: it keeps 17 of the 19 sentences the gate can recover, drops the two it reads below 0.60, and
 * sits above every wrong reading the classifier makes under 0.77. It cannot be justified as a guarantee — only as the
 * point where the data stops supporting a reading.
 */
export const ASK_GATE_CONFIDENCE = 0.7;

const GATE_INTENT_OF_LABEL: Readonly<Record<string, AskIntent | null>> = {
  CASHBOX: 'CASHBOX',
  SPENT: 'MONTH_SPENT',
  INCOME: 'MONTH_INCOME',
  NET: 'NET',
  TOP_CATEGORY: 'TOP_CATEGORY',
  COMPARE: 'COMPARE',
  PARTY_BALANCE: 'PARTY_BALANCE',
  DEBTS_OVERDUE: 'DEBTS_OVERDUE',
  DEBTS_AGING: 'DEBTS_AGING',
  BUDGET_STATUS: 'BUDGET_STATUS',
  LAST_MOVEMENT: 'LAST_MOVEMENT',
  CLOSURE_DIFF: 'CLOSURE_DIFF',
  // Nothing in the engine answers these, and an average is a figure the app refuses on purpose.
  ALL_DEBTS: null,
  PAYABLES: null,
  DAILY_AVERAGE: null,
  OUT_OF_DOMAIN: null,
};

/** The intent the classifier would answer with, or null when it has no business answering. */
export function gatedIntent(raw: string): AskIntent | null {
  if (periodIn(raw) !== null) return null;
  const prediction = classifyAskIntent(raw);
  if (prediction === null) return null;
  if (prediction.confidence < ASK_GATE_CONFIDENCE) return null;
  return GATE_INTENT_OF_LABEL[prediction.label] ?? null;
}

/**
 * «كم دين علي» when the book holds no customer called علي.
 *
 * He settled this one at 04:52: the sentence is the obligation he carries, not a person, and the ask screen answers it
 * that way. The rule engine and the classifier both read it as a person called علي instead; when the book holds nobody
 * by that name there is nothing for that reading to answer, so the obligation is the reading that survives and the
 * library stops refusing a question the phone answers. A book that does hold علي answers about him, on both surfaces.
 */
function obligationAli(raw: string, data: AskData): AskAnswer | null {
  const normalized = normalizeSpeech(raw);
  if (!/(^|\s)(دين|ديون|الدين|الديون)(?=\s|$)/.test(normalized)) return null;
  if (!/(^|\s)علي(?=\s|$)/.test(normalized)) return null;
  if (data.parties.some((party) => normalizeSpeech(party.name) === 'علي')) return null;
  return answerAsk({ intent: 'DEBTS_I_OWE' }, data, raw);
}

export function askLocally(raw: string, data: AskData, options: { readonly gate?: boolean } = {}): AskAnswer {
  if (ASK_RATIO.test(normalizeSpeech(raw)) && !PERCENT_ANSWERABLE.test(normalizeSpeech(raw))) {
    return { kind: 'unknown', headline: ASK_RATIO_HEADLINE, period: '', lines: [], understoodAs: null };
  }
  if (ASK_AVERAGE.test(normalizeSpeech(raw))) {
    return { kind: 'unknown', headline: ASK_AVERAGE_HEADLINE, period: '', lines: [], understoodAs: null };
  }
  if (ASK_PROJECTION.test(normalizeSpeech(raw))) {
    return { kind: 'unknown', headline: ASK_PROJECTION_HEADLINE, period: '', lines: [], understoodAs: null };
  }
  if (ASK_FORECAST.test(normalizeSpeech(raw))) {
    return {
      kind: 'unknown',
      headline: ASK_FORECAST_HEADLINE,
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  // The budget's lines are categories too: «كم طلع ايجار وكهرباء» is a line he budgeted, and a category list without
  // them would answer a budget question from the cashbook or refuse it.
  const budgetLines = (data.budget?.lines ?? []).map((line) => line.category);
  const knownCategories = [...new Set([...data.cashRows.map((row) => row.category), ...budgetLines])];
  // «كم صرفت على البقالة» names a category the book does not keep: the month's whole spending is not the answer to it,
  // and printing that figure is a wrong answer that looks right. The app says it cannot break spending down by that
  // category and names the ones the book does have.
  const namedCategory = /(?:ميزانيه|ميزانية|بند|اخر|آخر|صندوق|خزنه|خزنة|كاش)(?:\s|$)/.test(
    normalizeSpeech(raw),
  )
    ? null
    : categoryAskedAbout(normalizeSpeech(raw), knownCategories);
  const namedCategories = categoriesIn(normalizeSpeech(raw), knownCategories);
  if (namedCategory !== null && namedCategory.resolved === null && namedCategories.resolved.length === 0) {
    return {
      kind: 'unknown',
      headline:
        'ما أقدر أفصل الصرف حسب «' +
        namedCategory.word +
        '» — دفترك ما فيه صنف بهذا الاسم. الأصناف اللي عندك: ' +
        (knownCategories.length === 0 ? 'ما في أصناف مسجّلة بعد.' : knownCategories.join('، ') + '.'),
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  // A how-to sentence names no figure, and the book cannot answer it: the help section can.
  if (isHowToQuestion(raw)) {
    return { kind: 'unknown', headline: ASK_UNKNOWN_HEADLINE, period: '', lines: [], understoodAs: null };
  }
  const query = matchAskQuery(raw, data.parties, knownCategories, budgetLines);
  if (query === null) {
    // The rule engine has nothing; the classifier may, if it is confident and the sentence names no period.
    const gated = options.gate === false ? null : gatedIntent(raw);
    if (gated !== null) {
      const obligation = gated === 'PARTY_BALANCE' ? obligationAli(raw, data) : null;
      if (obligation !== null) return obligation;
      return answerAsk({ intent: gated }, data, raw);
    }
    return {
      kind: 'unknown',
      headline: ASK_UNKNOWN_HEADLINE,
      period: '',
      lines: [],
      understoodAs: null,
    };
  }
  if (query.intent === 'PARTY_BALANCE') {
    const obligation = obligationAli(raw, data);
    if (obligation !== null) return obligation;
  }
  return answerAsk(query, data, raw);
}

/** Today's date as the screen passes it, so a test can freeze the day. */
export function askToday(now: Date = new Date()): string {
  return todayIso(now);
}

/** Yesterday, for a caller that wants a second period without importing the date helpers. */
export function askYesterday(today: string): string {
  return addDays(today, -1);
}
