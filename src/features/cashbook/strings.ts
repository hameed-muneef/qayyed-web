/**
 * The cashbook's own words. Typed and local to this folder so no other worker edits them
 * (docs/SHARED-CONTRACT.md: "Your own copy goes in src/features/<area>/strings.ts").
 *
 * Plain Arabic, no accounting jargon: the merchant reads "المتوقع" and "المعدود", not "الرصيد الافتتاحي".
 */
export const cashStrings = {
  heading: 'الصندوق',
  intro:
    'الدخل والمصروف اليومي، مع دفعات الديون التي يسجّلها دفتر الديون: تُقرأ كلها هنا، ويُحسب كل رقم من الصفوف نفسها.',
  balance: 'الصافي',
  inLabel: 'دخل',
  outLabel: 'مصروف',
  rowCount: 'الحركات',
  totalsTitle: 'الإجماليات',
  totalsFollowFilters: 'الأرقام تتبع الفلاتر.',
  totalsUnfiltered: 'كل الحركات.',
  noCurrency: 'لا حركات بعد',
  addIncome: 'دخل',
  addExpense: 'مصروف',
  formTitleIncome: 'حركة دخل',
  formTitleExpense: 'حركة مصروف',
  amount: 'المبلغ',
  currency: 'العملة',
  category: 'التصنيف',
  method: 'طريقة الدفع',
  methodCash: 'نقدًا',
  methodTransfer: 'تحويل بنكي',
  methodCard: 'بطاقة',
  methodCheque: 'شيك',
  methodWallet: 'محفظة',
  party: 'الطرف',
  note: 'ملاحظة',
  date: 'التاريخ',
  save: 'حفظ',
  cancelRow: 'إلغاء الحركة',
  cancelledRow: 'ملغاة',
  cancelledJustNow: 'تم إلغاء الحركة. تقدر ترجعها خلال ١٠ ثوانٍ.',
  undoAction: 'تراجع',
  undoDismiss: 'تم',
  unreadable:
    'تعذّرت قراءة دفتر الصندوق، فلا نعرض أرقامًا قد تكون غلط. افتح النسخة الاحتياطية أو أعد المحاولة.',
  ledgerUnreadable:
    'تعذّرت قراءة دفتر الديون، فلا نعرض دفعاته، ولا نحسب إجماليًا ولا نغلق يومًا حتى يُقرأ. حركات الصندوق نفسها محفوظة كما هي.',
  empty: 'لا حركات في الصندوق بعد.',
  amountRefused: 'اكتب مبلغًا صحيحًا أكبر من صفر.',
  amountEmpty: 'اكتب المبلغ.',
  amountInvalid: 'المبلغ غير مقروء. اكتب رقمًا، وليس أكثر من عدد الكسور التي تحملها العملة.',
  amountZero: 'المبلغ يجب أن يكون أكبر من صفر.',
  categoryRefused: 'اكتب تصنيفًا للحركة.',
  methodRefused: 'اختر طريقة الدفع: نقدًا أو غيرها.',
  reservedRefused: 'هذا الاسم محجوز لصفوف الديون. اختر اسمًا آخر للتصنيف.',
  dateRefused: 'التاريخ غير صحيح.',
  futureDateRefused: 'لا يمكن تسجيل حركة بتاريخ بعد اليوم.',
  listTitle: 'الحركات',
  columnDate: 'التاريخ',
  columnKind: 'النوع',
  columnCategory: 'التصنيف',
  columnParty: 'الطرف',
  columnAmount: 'المبلغ',
  columnNote: 'ملاحظة',
  actions: 'إجراءات',
  income: 'دخل',
  expense: 'مصروف',

  /* filters */
  filterTitle: 'الفلاتر',
  filterKind: 'النوع',
  filterCategory: 'التصنيف',
  filterCurrency: 'العملة',
  filterSource: 'المصدر',
  filterStatus: 'الحالة',
  filterPeriod: 'الفترة',
  filterFrom: 'من تاريخ',
  filterTo: 'إلى تاريخ',
  filterText: 'بحث',
  filterMinAmount: 'من مبلغ',
  filterMaxAmount: 'إلى مبلغ',
  filterReset: 'مسح الفلاتر',
  all: 'الكل',
  periodAll: 'كل الفترات',
  periodDay: 'اليوم',
  periodWeek: 'الأسبوع (يبدأ السبت)',
  periodMonth: 'الشهر',
  periodYear: 'السنة',
  sourceManual: 'يدوي',
  sourceCustomer: 'تحصيل عميل',
  sourceSupplier: 'سداد مورد',
  statusActive: 'نشطة',
  statusCancelled: 'ملغاة',
  filterRangeRefused: 'التاريخ غير صحيح: تحقق من «من تاريخ» و«إلى تاريخ».',
  filterAmountRefused: 'المبلغ لا يوافق عملة الصفوف: اكتب عددًا من الخانات التي تحملها العملة.',
  noMatches: 'لا حركات تطابق الفلاتر.',
  fromLedger: 'من الديون',

  /* export */
  exportCsv: 'تصدير CSV',
  exportDone: 'تم تجهيز ملف CSV بالحركات المعروضة.',
  exportFailed: 'لم يتم التصدير: المتصفح لم يسمح بتنزيل الملف.',

  /* day closing */
  closingTitle: 'إغلاق اليوم',
  closingIntro: 'المتوقع من الدفتر، والمعدود في الدرج، والفرق بينهما. التصحيح مراجعة جديدة ولا يمحو ما قبله.',
  closingDay: 'اليوم',
  closingCurrency: 'العملة',
  closingExpected: 'المتوقع',
  closingCounted: 'المعدود',
  closingDifference: 'الفرق',
  closingStatus: 'الحالة',
  closingNote: 'ملاحظة',
  closingSave: 'حفظ الإغلاق',
  closingRevise: 'تصحيح الإغلاق',
  closingReason: 'سبب التصحيح',
  closingRevision: 'مراجعة',
  closingNone: 'لم يُغلق هذا اليوم بعد.',
  closingStale: 'تغيّرت حركات هذا اليوم بعد الإغلاق. صحّحه ليُحسب الفرق من جديد.',
  closingBalanced: 'متوازن',
  closingShortage: 'نقص',
  closingSurplus: 'زيادة',
  closingNoCurrency: 'لا عملة في الدفتر بعد: سجّل حركة أولًا ليصير للإغلاق عملة.',
  closingBlocked:
    'لا يمكن إغلاق هذا اليوم: فيه دفعة من دفتر الديون لم تُسجَّل طريقة دفعها بعد (نقدي أو تحويل)، فلا نعرف هل دخلت الدرج. لا نحسب المتوقع ولا نحفظ إغلاقًا حتى تُسجَّل الطريقة.',
  closingBlockedEntry: 'الدفعة التي تمنع الإغلاق',
  closingBlockedUnknownParty: 'طرف غير معروف',
  closingNonCash: 'غير نقدي، لا يدخل الدرج',
  closingRefusals: {
    method: 'لا يمكن إغلاق اليوم: فيه دفعة من دفتر الديون لم تُسجَّل طريقة دفعها بعد، فلا نعرف هل دخلت الدرج.',
    currency: 'العملة غير معروفة.',
    date: 'التاريخ غير صحيح.',
    future: 'لا يمكن إغلاق يوم لم يأتِ بعد.',
    counted: 'اكتب المبلغ المعدود بالأرقام، بلا كسور أكثر مما تحمله العملة.',
    reason: 'اكتب سبب التصحيح.',
    exists: 'هذا اليوم مغلق بالفعل. استخدم تصحيح الإغلاق.',
    missing: 'لا إغلاق لهذا اليوم بعد.',
    unreadable:
      'تعذّرت قراءة دفتر الصندوق، فلا يمكن إغلاق يوم على أرقام لا نقرأها. افتح النسخة الاحتياطية أو أعد المحاولة.',
    ledger: 'تعذّرت قراءة دفتر الديون، فلا يمكن إغلاق يوم لا نرى كل حركاته. أعد المحاولة بعد أن يُقرأ.',
  },
} as const;

export type CashStringKey = keyof typeof cashStrings;

/**
 * The refusal when a recurring template is asked to post twice in one period: one sentence, formal, and it says
 * both halves - the entry is already in the book for this period, and the next one starts it again.
 */
export function recurringAlreadyPosted(label: string): string {
  return 'حركة «' + label + '» مسجّلة بالفعل في هذه الفترة، ولا يمكن تسجيلها مرة أخرى قبل بدء الفترة التالية.';
}
