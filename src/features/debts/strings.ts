/**
 * Arabic copy for the debts area. Feature-local by contract (docs/SHARED-CONTRACT.md): the shell copy in
 * src/i18n is shared, this file is not.
 *
 * Every refusal the write path can return has a line here, so a merchant never sees a code or a blank.
 */

export const S = {
  title: 'الديون والأشخاص',
  subtitle: 'سجّل الدين والسداد، واعرف رصيد كل شخص بعملته.',

  tabs: { parties: 'الأشخاص', open: 'الديون المفتوحة', log: 'السجل' },
  filters: { all: 'الكل', customers: 'العملاء', suppliers: 'الموردون', archived: 'المؤرشفون' },

  search: 'ابحث بالاسم أو الهاتف',
  searchLabel: 'بحث',

  addParty: 'شخص جديد',
  addPartyHint: 'العميل يكون له دين لك، والمورّد يكون لك عليه دين.',
  name: 'الاسم',
  phone: 'الهاتف (اختياري)',
  roleCustomer: 'عميل — دين لك',
  roleSupplier: 'مورّد — دين عليك',
  save: 'حفظ',
  cancel: 'إلغاء',
  edit: 'تعديل',
  close: 'إغلاق',
  back: 'رجوع',

  emptyParties: 'لا توجد ديون بعد. اضغط «إضافة دين» لتسجيل أول دين وإضافة الشخص.',
  emptyFiltered: 'لا يوجد أحد مطابق لهذا الاختيار.',
  emptyOpenDebts: 'لا توجد ديون مفتوحة الآن.',
  emptyStatement: 'لا توجد حركات على هذا الحساب بعد.',
  emptyLog: 'لا توجد تعديلات مسجّلة بعد.',
  damagedData:
    'بيانات الديون على هذا الجهاز غير مقروءة. لا تعرض الشاشة أرصدة، لأن الصفر هنا سيكون ادعاءً لا حقيقة. راجع النسخة الاحتياطية.',
  bookUnreadable:
    'تعذّرت قراءة دفتر الديون، فلن نكتب فوقه. أعد المحاولة أو استعد نسخة احتياطية أولًا؛ الحفظ الآن قد يضيّع سجلاتك.',

  customerTag: 'عميل',
  supplierTag: 'مورّد',
  archivedTag: 'مؤرشف',
  archivedNotice: 'هذا الشخص مؤرشف: تاريخه محفوظ، ولا يظهر في قوائم الاختيار.',

  owedToYou: 'لك عنده',
  owedByYou: 'عليك له',
  noBalance: 'لا رصيد',

  addDebtFor: 'دين جديد',
  addPaymentFor: 'سداد جديد',
  formDebtYou: 'دين لك',
  formDebtOn: 'دين عليك',
  formPayment: 'سداد',
  amount: 'المبلغ',
  currency: 'العملة',
  date: 'التاريخ',
  dueDate: 'تاريخ الاستحقاق (اختياري)',
  description: 'الوصف (اختياري)',
  saveEntry: 'حفظ القيد',
  saving: 'جارٍ الحفظ…',

  statement: 'كشف الحساب',
  runningBalance: 'الرصيد',
  entryAmount: 'المبلغ',
  entryType: 'النوع',
  entryDate: 'التاريخ',
  entryReference: 'المرجع',
  typeDebt: 'دين',
  typePayment: 'سداد',
  typeReversal: 'إلغاء',

  // The statement document, word for word from StatementPdf.kt / Unsigned.kt. Kept here rather than in the
  // component so the layout never carries a word of its own.
  statementTitle: 'كشف حساب',
  period: 'الفترة',
  phoneLabel: 'رقم الهاتف',
  exportOpen: 'تصدير',
  exportTitle: 'تصدير كشف الحساب',
  exportClose: 'إغلاق',
  exportPdf: 'PDF',
  exportCsv: 'CSV',
  exportTxt: 'نص',
  share: 'مشاركة واتساب',
  summaryDebt: 'إجمالي الديون',
  summaryPaid: 'المدفوعات',
  summaryBalance: 'صافي الدين',
  stateSettled: 'خالص',
  stateDueToYou: 'مستحق لك',
  stateDueOnYou: 'مستحق الدفع',
  rowActive: 'نشط',
  rowCancelled: 'ملغى',
  cancelledDebt: 'دين ملغي',
  cancelledPayment: 'دفعة ملغاة',
  signature: 'توقيع أو ختم المحل:',
  registryPrefix: 'السجل التجاري:',
  colNet: 'الصافي',

  stmt: {
    periodMonth: 'هذا الشهر',
    periodAll: 'كل الفترة',
    periodFrom: 'من',
    periodTo: 'إلى',
    customerHeading: 'بيانات العميل',
    shopLabel: 'المحل',
    registryLabel: 'السجل التجاري',
    summaryHeading: 'ملخص الحساب',
    movementsHeading: 'حركات الحساب',
    sheetSubtitle: 'ملخص الحساب · حركات الحساب',
    currencyColumn: 'العملة',
    customerLabel: 'العميل',
    referenceLabel: 'رقم الكشف',
    issuedOn: 'تاريخ الإصدار',
    colDate: 'التاريخ',
    colDescription: 'الوصف',
    colNewDebt: 'دين جديد',
    colPaidShort: 'مدفوع',
    colNet: 'صافي الدين',
    colBalanceWord: 'الحالة',
    // His words for the two entries a statement carries, and a state that says what the row actually is.
    rowDebt: 'فاتورة',
    rowPayment: 'دفعة',
    stateOpen: 'مستحق',
    statePaid: 'مسدد',
    stateReversal: 'عكس قيد',
    stateCancelled: 'ملغي',
    carriedBalance: 'رصيد سابق',
    opening: 'رصيد أول المدة',
    closing: 'الرصيد النهائي',
    sideReceivable: 'لك عنده',
    sidePayable: 'عليك',
    netForMe: 'الصافي لك',
    netOnMe: 'الصافي عليك',
    reconciliation: 'من أين جاء الرصيد',
    previousPeriod: 'الفترة السابقة',
    auditTitle: 'سجل الإلغاء',
    reversalOf: 'إلغاء قيد',
    rowReversal: 'عكس قيد',
    page: 'صفحة',
    pageOf: 'من',
  },

  allocateTitle: 'توزيع السداد',
  allocateHint: 'حدّد كم من هذه الدفعة يغطي كل دين. ما لا توزّعه يبقى رصيدًا للشخص.',
  allocateAuto: 'وزّع تلقائيًا على الأقدم',
  allocateSave: 'حفظ التوزيع',
  allocateLater: 'لاحقًا',
  unallocated: 'غير موزّع',
  debtRemaining: 'المتبقي من الدين',
  debtAmount: 'قيمة الدين',
  allocatedTo: 'موزّع',
  allocations: 'التوزيعات',

  reverse: 'إلغاء القيد',
  reverseReason: 'سبب الإلغاء (اختياري)',
  reverseConfirm: 'إلغاء القيد بقيد عكسي؟ لا يمكن التراجع عن الإلغاء.',
  reversedNotice: 'هذا القيد ملغى بقيد عكسي، ولم يعد يؤثر في الرصيد.',
  reverseDone: 'أُلغي القيد بقيد عكسي.',
  reason: 'السبب',

  archive: 'أرشفة',
  restore: 'استعادة',
  archiveConfirm: 'أرشفة هذا الشخص؟ يبقى تاريخه كما هو، ويختفي من قوائم الاختيار.',
  archiveDone: 'تمت الأرشفة.',
  restoreDone: 'تمت الاستعادة.',

  savedParty: 'حُفظ الشخص.',
  savedEntry: 'حُفظ القيد.',
  savedAllocation: 'حُفظ التوزيع.',

  logHint: 'كل تعديل يُسجَّل بسلسلة تجزئة: تغيير سطر قديم يقطع السلسلة ويظهر هنا.',
  logChainOk: 'السلسلة سليمة.',
  logChainBroken: 'السلسلة مقطوعة عند السطر',
  logSeq: 'الرقم',
  logAction: 'الإجراء',
  logEntity: 'العنصر',
  logAt: 'الوقت',

  actions: {
    partyAdded: 'إضافة شخص',
    partyUpdated: 'تعديل شخص',
    partyArchived: 'أرشفة شخص',
    partyRestored: 'استعادة شخص',
    entryAdded: 'قيد جديد',
    entryReversed: 'إلغاء قيد',
    allocationSaved: 'توزيع سداد',
    allocationVoided: 'إلغاء توزيع',
  },

  openDebtsHint: 'الأقدم أولًا. لا تُجمع عملتان معًا.',
  ageDays: 'يوم',
  dueOn: 'الاستحقاق',
  overdue: 'متأخر',
} as const;

export type RefusalCode =
  | 'amountEmpty'
  | 'amountInvalid'
  | 'amountZero'
  | 'amountTooLarge'
  | 'currencyUnknown'
  | 'dateInvalid'
  | 'dateFuture'
  | 'dueBeforeEntry'
  | 'nameEmpty'
  | 'nameTooLong'
  | 'nameHidden'
  | 'nameDuplicate'
  | 'roleRequired'
  | 'partyMissing'
  | 'partyArchived'
  | 'bookUnreadable'
  | 'entryMissing'
  | 'notReversible'
  | 'alreadyReversed'
  | 'reversalOfReversal'
  | 'allocationExceedsPayment'
  | 'allocationExceedsDebt'
  | 'allocationNegative'
  | 'allocationNothing'
  | 'allocationWrongAccount'
  | 'allocationMissing'
  | 'phoneTooLong';

/** One Arabic line per refusal. Plain words, and each says what to change. */
export const REFUSALS: Record<RefusalCode, string> = {
  amountEmpty: 'اكتب المبلغ.',
  amountInvalid: 'المبلغ غير مقروء. اكتب رقمًا، وليس أكثر من عدد الكسور التي تحملها العملة.',
  amountZero: 'المبلغ يجب أن يكون أكبر من صفر.',
  amountTooLarge: 'المبلغ أكبر من الحد المسموح.',
  currencyUnknown: 'هذه العملة غير معروفة في التطبيق.',
  dateInvalid: 'التاريخ غير صحيح. اختر تاريخًا من التقويم.',
  dateFuture: 'لا يُقبل تاريخ في المستقبل.',
  dueBeforeEntry: 'تاريخ الاستحقاق لا يسبق تاريخ القيد.',
  nameEmpty: 'اكتب الاسم.',
  nameTooLong: 'الاسم أطول من ١٢٠ حرفًا.',
  nameHidden: 'الاسم فيه محارف غير مرئية. امسحها وأعد الكتابة.',
  nameDuplicate: 'يوجد شخص بهذا الاسم. أضف ما يميّزه (اسم الأب أو المحل).',
  roleRequired: 'اختر عميلًا أو موردًا على الأقل.',
  partyMissing: 'هذا الشخص غير موجود.',
  partyArchived: 'هذا الشخص مؤرشف. استعده قبل تسجيل حركة جديدة.',
  entryMissing: 'هذا القيد غير موجود.',
  notReversible: 'لا يمكن إلغاء هذا القيد.',
  alreadyReversed: 'هذا القيد ملغى بالفعل.',
  reversalOfReversal: 'لا يمكن إلغاء قيد عكسي.',
  allocationExceedsPayment: 'التوزيع أكبر من المبلغ المتبقي من الدفعة.',
  allocationExceedsDebt: 'التوزيع أكبر من المتبقي من الدين.',
  allocationNegative: 'لا يمكن توزيع مبلغ سالب.',
  allocationNothing: 'لم تحدّد أي مبلغ لتوزيعه.',
  allocationWrongAccount: 'الدين والدفعة ليسا للشخص نفسه وبالعملة والجهة نفسها.',
  allocationMissing: 'هذا التوزيع غير موجود.',
  bookUnreadable:
    'تعذّرت قراءة دفتر الديون، فلن نكتب فوقه. أعد المحاولة أو استعد نسخة احتياطية أولًا؛ الحفظ الآن قد يضيّع سجلاتك.',
  phoneTooLong: 'رقم الهاتف أطول من ٣٢ محرفًا.',
};
