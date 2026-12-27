/**
 * Hameed's own labelled questions, verbatim, as a test set rather than training data.
 *
 * He wrote these by hand on 27 December 2026: 154 sentences across ten labels. The spelling is his, including
 * the ones a dictionary would correct («انصرفت», «ايش», «دا»), because the question is whether the app understands
 * the way he writes, not the way a grammar book would. `accepted` says which of the engine's intents count as an
 * honest answer for the label; an empty list means the engine has no intent for it yet, so the only good outcome
 * there is a clean refusal.
 */
import type { AskIntent } from './ask';

export type LabelledAskIntent =
  | 'GET_CASHBOX_BALANCE'
  | 'GET_PERIOD_SUMMARY'
  | 'GET_TOP_EXPENSES'
  | 'COMPARE_PREVIOUS_PERIOD'
  | 'GET_CUSTOMER_BALANCE'
  | 'GET_OVERDUE_DEBTS'
  | 'GET_DEBTS_AGING'
  | 'GET_BUDGET_STATUS'
  | 'GET_LAST_TRANSACTIONS'
  | 'GET_CLOSURE_DIFF';

export interface LabelledAskSentence {
  readonly text: string;
  readonly intent: LabelledAskIntent;
}

/** Which engine intents answer each label honestly. Empty: no intent yet, so a refusal is the only right answer. */
export const ACCEPTED_ENGINE_INTENTS: Record<LabelledAskIntent, readonly AskIntent[]> = {
  GET_CASHBOX_BALANCE: ['CASHBOX'],
  GET_PERIOD_SUMMARY: ['PERIOD_SUMMARY', 'NET', 'MONTH_SPENT', 'MONTH_INCOME'],
  GET_TOP_EXPENSES: ['TOP_CATEGORY', 'TOP_DAY'],
  COMPARE_PREVIOUS_PERIOD: ['COMPARE'],
  GET_CUSTOMER_BALANCE: ['PARTY_BALANCE', 'PARTY_AMBIGUOUS', 'CREDIT_LIMIT', 'PARTY_NEEDED'],
  GET_OVERDUE_DEBTS: ['DEBTS_OVERDUE'],
  GET_DEBTS_AGING: ['DEBTS_AGING'],
  GET_BUDGET_STATUS: ['BUDGET_STATUS'],
  GET_LAST_TRANSACTIONS: ['LAST_MOVEMENT'],
  GET_CLOSURE_DIFF: ['CLOSURE_DIFF'],
};

/** The customers his own sentences name, so a question about one is read against a book that has them. */
export const LABELLED_ASK_PARTIES: readonly string[] = [
  'أحمد',
  'محمد',
  'علي',
  'خالد',
  'سالم',
  'حسن',
  'عمر',
  'فهد',
  'سعيد',
  'يوسف',
  'ابو محمد',
  // The names his second set uses: the book has to hold them for the question to be answerable at all.
  'عبدالله',
  'راشد',
  'فيصل',
  'ماجد',
  'طارق',
  'سعود',
  'ابو يوسف',
  'ابو علي',
  'ابو بندر',
];

export const LABELLED_ASK: readonly LabelledAskSentence[] = [
  // GET_CASHBOX_BALANCE
  { text: 'كم رصيدي الحالي', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'كم باقي في الصندوق', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'معي كم فلوس الآن', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'ايش رصيد المحفظة', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'الفلوس اللي في الخزنة كام', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'كم الرصيد المتاح', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'كم في الكاش', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'كم في حساب البنك', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'وريني رصيد الصناديق', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'كم السيولة عندي الحين', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'كم معي بالريال', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'كم باقي معي فلوس', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'اجمالي الرصيد الحالي', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'كم فلوسي في المحفظة', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'الرصيد الكلي كم', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'كم عندي نقد', intent: 'GET_CASHBOX_BALANCE' },
  { text: 'اعطني رصيد الصندوق', intent: 'GET_CASHBOX_BALANCE' },
  // GET_PERIOD_SUMMARY
  { text: 'كم صرفت هذا الشهر', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'ملخص مصاريفي اليوم', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'كم دخل علي هذا الأسبوع', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'مصاريف الشهر دا كام', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'ايش وضع الدخل والمصروف', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'كم صرفت امس', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'اجمالي المصروفات اليوم', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'اجمالي الدخل هذا الشهر', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'كم بعت اليوم', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'كم مبيعات الاسبوع', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'صافي التدفق النقدي هذا الشهر', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'ملخص مالي للشهر الحالي', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'كم دخل وكم خرج اليوم', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'تقرير مصروفاتي للاسبوع', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'كم صرفت من بداية الشهر', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'كم قبضت اليوم', intent: 'GET_PERIOD_SUMMARY' },
  { text: 'صافي الربح هذا الشهر', intent: 'GET_PERIOD_SUMMARY' },
  // GET_TOP_EXPENSES
  { text: 'أعلى بند إنفاق', intent: 'GET_TOP_EXPENSES' },
  { text: 'وين تروح فلوسي', intent: 'GET_TOP_EXPENSES' },
  { text: 'أكثر شي صرفت عليه', intent: 'GET_TOP_EXPENSES' },
  { text: 'اكثر مصروفات الشهر', intent: 'GET_TOP_EXPENSES' },
  { text: 'فين بتروح الفلوس', intent: 'GET_TOP_EXPENSES' },
  { text: 'اعلى الفئات صرفا', intent: 'GET_TOP_EXPENSES' },
  { text: 'ايش اكبر مصروف عندي', intent: 'GET_TOP_EXPENSES' },
  { text: 'توزيع المصروفات', intent: 'GET_TOP_EXPENSES' },
  { text: 'وش اكثر بند يستهلك فلوس', intent: 'GET_TOP_EXPENSES' },
  { text: 'أهم بنود الصرف', intent: 'GET_TOP_EXPENSES' },
  { text: 'على ايش صرفت اكثر شي', intent: 'GET_TOP_EXPENSES' },
  { text: 'ترتيب المصروفات حسب الاعلى', intent: 'GET_TOP_EXPENSES' },
  { text: 'اكبر 5 مصروفات', intent: 'GET_TOP_EXPENSES' },
  { text: 'وين انصرفت الفلوس هذا الشهر', intent: 'GET_TOP_EXPENSES' },
  { text: 'ايش اكثر فئة صرفت فيها', intent: 'GET_TOP_EXPENSES' },
  // COMPARE_PREVIOUS_PERIOD
  { text: 'قارن مصروفاتي بالشهر الماضي', intent: 'COMPARE_PREVIOUS_PERIOD' },
  { text: 'هل صرفت أكثر من الشهر اللي فات', intent: 'COMPARE_PREVIOUS_PERIOD' },
  { text: 'الفرق بين هذا الشهر والماضي', intent: 'COMPARE_PREVIOUS_PERIOD' },
  { text: 'مقارنة مع الشهر السابق', intent: 'COMPARE_PREVIOUS_PERIOD' },
  { text: 'هل وضعي المالي تحسن عن الشهر اللي فات', intent: 'COMPARE_PREVIOUS_PERIOD' },
  { text: 'مصاريفي زادت ولا قلت', intent: 'COMPARE_PREVIOUS_PERIOD' },
  { text: 'قارن الدخل بالشهر الماضي', intent: 'COMPARE_PREVIOUS_PERIOD' },
  { text: 'كم نسبة التغير عن الشهر اللي فات', intent: 'COMPARE_PREVIOUS_PERIOD' },
  { text: 'الشهر دا احسن من اللي فات', intent: 'COMPARE_PREVIOUS_PERIOD' },
  { text: 'مقارنة الشهر الحالي بالسابق', intent: 'COMPARE_PREVIOUS_PERIOD' },
  { text: 'هل مبيعاتي زادت عن اول', intent: 'COMPARE_PREVIOUS_PERIOD' },
  { text: 'الفرق في الصرف بين الشهرين', intent: 'COMPARE_PREVIOUS_PERIOD' },
  { text: 'ترند المصروفات مقارنة بالماضي', intent: 'COMPARE_PREVIOUS_PERIOD' },
  { text: 'كم فرق الدخل عن الشهر الفائت', intent: 'COMPARE_PREVIOUS_PERIOD' },
  { text: 'صرت اصرف اكثر ولا اقل', intent: 'COMPARE_PREVIOUS_PERIOD' },
  // GET_CUSTOMER_BALANCE
  { text: 'كم دين أحمد', intent: 'GET_CUSTOMER_BALANCE' },
  { text: 'أحمد عليه كم فلوس', intent: 'GET_CUSTOMER_BALANCE' },
  { text: 'كم باقي عند العميل محمد', intent: 'GET_CUSTOMER_BALANCE' },
  { text: 'كشف حساب علي', intent: 'GET_CUSTOMER_BALANCE' },
  { text: 'كم له وكم عليه خالد', intent: 'GET_CUSTOMER_BALANCE' },
  { text: 'رصيد المورد سالم', intent: 'GET_CUSTOMER_BALANCE' },
  { text: 'كم اطلب من حسن', intent: 'GET_CUSTOMER_BALANCE' },
  { text: 'كم يطلب مني عمر', intent: 'GET_CUSTOMER_BALANCE' },
  { text: 'ايش وضع حساب فلان', intent: 'GET_CUSTOMER_BALANCE' },
  { text: 'كم باقي علي لصاحب المحل', intent: 'GET_CUSTOMER_BALANCE' },
  { text: 'ديون الزبون فهد', intent: 'GET_CUSTOMER_BALANCE' },
  { text: 'سعيد كم دينه', intent: 'GET_CUSTOMER_BALANCE' },
  { text: 'تفاصيل حساب يوسف', intent: 'GET_CUSTOMER_BALANCE' },
  { text: 'كم وصل دين ابو محمد', intent: 'GET_CUSTOMER_BALANCE' },
  { text: 'هل تجاوز احمد سقف الائتمان', intent: 'GET_CUSTOMER_BALANCE' },
  // GET_OVERDUE_DEBTS
  { text: 'من المتأخر عن السداد', intent: 'GET_OVERDUE_DEBTS' },
  { text: 'مين عليه ديون قديمة', intent: 'GET_OVERDUE_DEBTS' },
  { text: 'العملاء المتأخرين', intent: 'GET_OVERDUE_DEBTS' },
  { text: 'من ما سدد منذ فترة', intent: 'GET_OVERDUE_DEBTS' },
  { text: 'قائمة الديون المتأخرة', intent: 'GET_OVERDUE_DEBTS' },
  { text: 'مين اللي اتأخر في الدفع', intent: 'GET_OVERDUE_DEBTS' },
  { text: 'الناس اللي عليهم فلوس متأخرة', intent: 'GET_OVERDUE_DEBTS' },
  { text: 'من لازم اطالبه بالسداد', intent: 'GET_OVERDUE_DEBTS' },
  { text: 'الديون المتعثرة', intent: 'GET_OVERDUE_DEBTS' },
  { text: 'عملاء تعدوا موعد السداد', intent: 'GET_OVERDUE_DEBTS' },
  { text: 'مين له اكثر من شهر ما دفع', intent: 'GET_OVERDUE_DEBTS' },
  { text: 'وريني المتأخرين في السداد', intent: 'GET_OVERDUE_DEBTS' },
  { text: 'الزباين المتأخرين', intent: 'GET_OVERDUE_DEBTS' },
  { text: 'من تأخر في تسديد دينه', intent: 'GET_OVERDUE_DEBTS' },
  { text: 'تقرير المتأخرات', intent: 'GET_OVERDUE_DEBTS' },
  // GET_DEBTS_AGING
  { text: 'أعمار الديون', intent: 'GET_DEBTS_AGING' },
  { text: 'توزيع الديون حسب المدة', intent: 'GET_DEBTS_AGING' },
  { text: 'الديون اللي عدت 90 يوم', intent: 'GET_DEBTS_AGING' },
  { text: 'تقرير اعمار الديون', intent: 'GET_DEBTS_AGING' },
  { text: 'كم ديون لها اكثر من 60 يوم', intent: 'GET_DEBTS_AGING' },
  { text: 'كم ديون لها اكثر من شهر', intent: 'GET_DEBTS_AGING' },
  { text: 'تحليل فترات الديون', intent: 'GET_DEBTS_AGING' },
  { text: 'ملخص اعمار الديون الحالية', intent: 'GET_DEBTS_AGING' },
  { text: 'توزيع الديون 30 60 90', intent: 'GET_DEBTS_AGING' },
  { text: 'الديون القديمة والجديدة', intent: 'GET_DEBTS_AGING' },
  { text: 'كم نسبة الديون المتأخرة جدا', intent: 'GET_DEBTS_AGING' },
  { text: 'اعرض اعمار المديونيات', intent: 'GET_DEBTS_AGING' },
  { text: 'اجمالي الديون فوق 30 يوم', intent: 'GET_DEBTS_AGING' },
  { text: 'كم لي عند الناس حسب العمر', intent: 'GET_DEBTS_AGING' },
  { text: 'تقسيم الديون زمنيا', intent: 'GET_DEBTS_AGING' },
  // GET_BUDGET_STATUS
  { text: 'حالة الميزانية', intent: 'GET_BUDGET_STATUS' },
  { text: 'كم باقي في ميزانية الأكل', intent: 'GET_BUDGET_STATUS' },
  { text: 'هل تجاوزت الميزانية', intent: 'GET_BUDGET_STATUS' },
  { text: 'كم متبقي لي في الميزانية', intent: 'GET_BUDGET_STATUS' },
  { text: 'ايش وضع ميزانية الشهر', intent: 'GET_BUDGET_STATUS' },
  { text: 'هل الميزانية تكفي لآخر الشهر', intent: 'GET_BUDGET_STATUS' },
  { text: 'متبقي ميزانية المواصلات', intent: 'GET_BUDGET_STATUS' },
  { text: 'البنود اللي تعدت الميزانية', intent: 'GET_BUDGET_STATUS' },
  { text: 'كم نسبة استهلاك الميزانية', intent: 'GET_BUDGET_STATUS' },
  { text: 'ملخص الميزانية الحالية', intent: 'GET_BUDGET_STATUS' },
  { text: 'هل انا ماشي صح في الميزانية', intent: 'GET_BUDGET_STATUS' },
  { text: 'كم مسموح لي اصرف في اليوم', intent: 'GET_BUDGET_STATUS' },
  { text: 'متى تخلص الميزانية', intent: 'GET_BUDGET_STATUS' },
  { text: 'فحص حدود الميزانية', intent: 'GET_BUDGET_STATUS' },
  { text: 'وضع ميزانية الفواتير', intent: 'GET_BUDGET_STATUS' },
  // GET_LAST_TRANSACTIONS
  { text: 'آخر الحركات', intent: 'GET_LAST_TRANSACTIONS' },
  { text: 'آخر 5 عمليات', intent: 'GET_LAST_TRANSACTIONS' },
  { text: 'ايش آخر شي سجلته', intent: 'GET_LAST_TRANSACTIONS' },
  { text: 'وريني اخر القيود', intent: 'GET_LAST_TRANSACTIONS' },
  { text: 'آخر مصروف سجلته', intent: 'GET_LAST_TRANSACTIONS' },
  { text: 'آخر عملية دخل', intent: 'GET_LAST_TRANSACTIONS' },
  { text: 'السجل الأخير', intent: 'GET_LAST_TRANSACTIONS' },
  { text: 'اخر تحويلات تمت', intent: 'GET_LAST_TRANSACTIONS' },
  { text: 'ايه اخر حاجة ضفتها', intent: 'GET_LAST_TRANSACTIONS' },
  { text: 'عرض آخر المعاملات', intent: 'GET_LAST_TRANSACTIONS' },
  { text: 'آخر سداد دين', intent: 'GET_LAST_TRANSACTIONS' },
  { text: 'اخر حركات الصندوق', intent: 'GET_LAST_TRANSACTIONS' },
  { text: 'ايش اللي تسجل اليوم', intent: 'GET_LAST_TRANSACTIONS' },
  { text: 'هات لي اخر 10 حركات', intent: 'GET_LAST_TRANSACTIONS' },
  { text: 'آخر عمليات تمت', intent: 'GET_LAST_TRANSACTIONS' },
  // GET_CLOSURE_DIFF
  { text: 'هل في عجز في الصندوق', intent: 'GET_CLOSURE_DIFF' },
  { text: 'ملخص آخر إغلاق يومي', intent: 'GET_CLOSURE_DIFF' },
  { text: 'فروقات الجرد', intent: 'GET_CLOSURE_DIFF' },
  { text: 'كم الفرق بين الدفتري والفعلي', intent: 'GET_CLOSURE_DIFF' },
  { text: 'هل يوجد زيادة او عجز', intent: 'GET_CLOSURE_DIFF' },
  { text: 'نتيجة آخر إغلاق للصندوق', intent: 'GET_CLOSURE_DIFF' },
  { text: 'تقرير فروقات الصندوق', intent: 'GET_CLOSURE_DIFF' },
  { text: 'متى كان آخر إغلاق متطابق', intent: 'GET_CLOSURE_DIFF' },
  { text: 'هل الجرد مطابق', intent: 'GET_CLOSURE_DIFF' },
  { text: 'كم عجز اليوم', intent: 'GET_CLOSURE_DIFF' },
  { text: 'فيه نقص في الصندوق', intent: 'GET_CLOSURE_DIFF' },
  { text: 'راجع آخر إغلاق', intent: 'GET_CLOSURE_DIFF' },
  { text: 'حالة تقفيل اليومية', intent: 'GET_CLOSURE_DIFF' },
  { text: 'كم طلع الفرق في الجرد', intent: 'GET_CLOSURE_DIFF' },
  { text: 'سجل الفروقات والعجز', intent: 'GET_CLOSURE_DIFF' },
];
