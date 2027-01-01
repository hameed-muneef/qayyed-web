/**
 * The questions asked of the two deeper books, with the figures written out as literals a person can add up.
 *
 * Each `how` line is the arithmetic, in the merchant's own units: the app prints 18,000 minor units as «180», so the
 * number in `expected` is the number on the screen and the number in `how` is the sum behind it.
 */
import { YEAR, TWO_CURRENCY } from './deepBooks';
import type { Scenario } from './scenarios';

const THIS_MONTH_LABEL = 'هذا الشهر: من 1 ديسمبر إلى 31 ديسمبر';
const LAST_MONTH_LABEL = 'الشهر الماضي: من 1 نوفمبر إلى 30 نوفمبر';
const THIS_WEEK_LABEL = 'هذا الأسبوع: من 26 ديسمبر إلى 26 ديسمبر';
const TODAY_LABEL = 'اليوم 26 ديسمبر';
const THIS_YEAR_LABEL = 'هذه السنة: من 1 يناير إلى 26 ديسمبر';
const CASHBOX_LABEL = 'من البداية حتى اليوم';
const BALANCE_LABEL = 'حتى اليوم';

/** The year book: three rows a month, then a sale on the 24th and an expense on the day he asks. */
export const YEAR_SCENARIOS: readonly Scenario[] = [
  {
    book: YEAR,
    question: 'كم صرفت هذا الشهر',
    expected: ['180 ريال يمني'],
    expectedLines: [],
    period: THIS_MONTH_LABEL,
    how: '100 بضاعة + 50 مواصلات + 30 طعام = 180',
  },
  {
    book: YEAR,
    question: 'كم صرفت الشهر الماضي',
    expected: ['150 ريال يمني'],
    expectedLines: [],
    period: LAST_MONTH_LABEL,
    how: 'نوفمبر: 100 بضاعة + 50 مواصلات = 150، ولا يدخل ديسمبر',
  },
  {
    book: YEAR,
    question: 'كم صرفت هذا الأسبوع',
    expected: ['30 ريال يمني'],
    expectedLines: [],
    period: THIS_WEEK_LABEL,
    how: 'الأسبوع يبدأ السبت 26 ديسمبر: مصروف اليوم وحده = 30',
  },
  {
    book: YEAR,
    question: 'كم صرفت اليوم',
    expected: ['30 ريال يمني'],
    expectedLines: [],
    period: TODAY_LABEL,
    how: 'مصروف 26 ديسمبر وحده = 30',
  },
  {
    book: YEAR,
    question: 'كم دخل هذا الشهر',
    expected: ['220 ريال يمني'],
    expectedLines: [],
    period: THIS_MONTH_LABEL,
    how: 'بيع 10 ديسمبر 150 + بيع 24 ديسمبر 70 = 220',
  },
  {
    book: YEAR,
    question: 'كم صافي هذا الشهر',
    expected: ['40 ريال يمني'],
    expectedLines: [],
    period: THIS_MONTH_LABEL,
    how: 'دخل 220 − مصروف 180 = 40',
  },
  {
    book: YEAR,
    question: 'اكثر بند صرفت فيه هذا الشهر',
    expected: ['بضاعة ومخزون', '100 ريال يمني'],
    expectedLines: [],
    period: THIS_MONTH_LABEL,
    how: 'بضاعة 100 مقابل مواصلات 50 وطعام 30',
  },
  {
    book: YEAR,
    question: 'كم صرفت هذه السنة',
    expected: ['1,830 ريال يمني'],
    expectedLines: [],
    period: THIS_YEAR_LABEL,
    how: 'اثنا عشر شهراً × 150 = 1,800، ثم 30 في 26 ديسمبر = 1,830',
  },
  {
    book: YEAR,
    question: 'كم في الصندوق',
    expected: ['40 ريال يمني'],
    expectedLines: [],
    period: CASHBOX_LABEL,
    how: 'دخل السنة 12 × 150 + 70 = 1,870، مصروف 12 × 150 + 30 = 1,830، الفرق 40',
  },
  {
    book: YEAR,
    question: 'كم باقي عند أحمد الحميري',
    expected: ['120 ريال يمني'],
    expectedLines: [],
    period: BALANCE_LABEL,
    how: 'دين واحد في 2 ديسمبر = 120',
  },
];

/** The two-currency book: nothing is ever added across the two, and each figure prints with its own currency. */
export const TWO_CURRENCY_SCENARIOS: readonly Scenario[] = [
  {
    book: TWO_CURRENCY,
    question: 'كم صرفت هذا الشهر',
    expected: ['200 ريال يمني'],
    expectedLines: ['25 دولار أمريكي'],
    period: THIS_MONTH_LABEL,
    how: 'ريال: 200؛ دولار: 25 — كل عملة في سطرها، ولا جمع بينهما',
  },
  {
    book: TWO_CURRENCY,
    question: 'كم دخل هذا الشهر',
    expected: ['500 ريال يمني'],
    expectedLines: ['40 دولار أمريكي'],
    period: THIS_MONTH_LABEL,
    how: 'ريال: 500؛ دولار: 40',
  },
  {
    book: TWO_CURRENCY,
    question: 'كم صافي هذا الشهر',
    expected: ['300 ريال يمني'],
    expectedLines: ['15 دولار أمريكي'],
    period: THIS_MONTH_LABEL,
    how: 'ريال: 500 − 200 = 300؛ دولار: 40 − 25 = 15',
  },
  {
    book: TWO_CURRENCY,
    question: 'كم في الصندوق',
    expected: ['300 ريال يمني'],
    expectedLines: ['15 دولار أمريكي'],
    period: CASHBOX_LABEL,
    how: 'الصندوق منذ البداية: 300 ريال و15 دولار، لا رقم واحد',
  },
  {
    book: TWO_CURRENCY,
    question: 'كم صرفت هذه السنة',
    expected: ['200 ريال يمني'],
    expectedLines: ['25 دولار أمريكي'],
    period: THIS_YEAR_LABEL,
    how: 'السنة هي ديسمبر هنا: 200 ريال و25 دولار',
  },
  {
    book: TWO_CURRENCY,
    question: 'كم باقي عند محمد',
    expected: ['300 ريال يمني'],
    expectedLines: [],
    period: BALANCE_LABEL,
    how: 'دين محمد بالريال = 300',
  },
  {
    book: TWO_CURRENCY,
    question: 'كم باقي عند سالم',
    expected: ['15 دولار أمريكي'],
    expectedLines: [],
    period: BALANCE_LABEL,
    how: 'دين سالم بالدولار = 15، ولا يُحوَّل إلى ريال',
  },
  {
    book: TWO_CURRENCY,
    question: 'كم لي عند الناس',
    expected: ['300 ريال يمني'],
    expectedLines: ['15 دولار أمريكي'],
    period: BALANCE_LABEL,
    how: 'ريال محمد 300، ودولار سالم 15 في سطر ثانٍ',
  },
];

export const DEEP_SCENARIOS: readonly Scenario[] = [...YEAR_SCENARIOS, ...TWO_CURRENCY_SCENARIOS];
