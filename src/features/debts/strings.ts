/**
 * Arabic copy for the debts area. Feature-local by contract (docs/SHARED-CONTRACT.md): the shell copy in
 * src/i18n is shared, this file is not.
 *
 * Every refusal the write path can return has a line here, so a merchant never sees a code or a blank.
 */

import type { LedgerEntry } from '../../domain/types';

export const S = {
  title: 'الديون والأشخاص',
  subtitle: 'سجّل الدين والسداد، واعرف رصيد كل شخص بعملته.',

  tabs: { parties: 'الأشخاص', open: 'المفتوحة', owedToYou: 'لك', owedByYou: 'عليك', log: 'السجل' },
  call: 'اتصال',
  exportOpen: 'تصدير',
  period: 'الفترة',
  cancelledWord: 'ملغى',
  exportTitle: 'تصدير كشف الحساب',
  statementTitle: 'كشف حساب',
  phoneLabel: 'رقم الهاتف',
  summaryDebt: 'إجمالي الديون',
  summaryPaid: 'المدفوعات',
  summaryBalance: 'صافي الدين',
  stateSettled: 'خالص',
  stateDueToYou: 'مستحق لك',
  stateDueOnYou: 'مستحق الدفع',
  rowActive: 'نشط',
  rowCancelled: 'ملغى',
  cancelledTotal: 'ملغى',
  cancelledDebt: 'ملغى دين',
  cancelledPayment: 'ملغى دفعة',
  footerLine: 'تم الإصدار عبر تطبيق قيّد — Qayyed',
  signature: 'توقيع أو ختم المحل:',
  share: 'مشاركة واتساب',
  exportClose: 'إغلاق',
  exportTxt: 'تصدير نص',
  exportShare: 'مشاركة على واتساب',
  colNet: 'الرصيد',
  groupOverdue: 'متأخر',
  groupSoon: 'مستحق قريب',
  groupLater: 'لاحق',
  whatsapp: 'واتساب',
  band0: '0–30',
  band1: '31–60',
  band2: '61–90',
  band3: '90+',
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

  emptyParties: 'لا يوجد أشخاص بعد. أضف عميلًا أو موردًا لتسجيل أول دين.',
  emptyFiltered: 'لا يوجد أحد مطابق لهذا الاختيار.',
  emptyOpenDebts: 'لا توجد ديون مفتوحة الآن.',
  emptyStatement: 'لا توجد حركات على هذا الحساب بعد.',
  logTitle: 'سجل التعديلات',
  emptyLog: 'لا توجد تعديلات بعد.',
  damagedData:
    'بيانات الديون على هذا الجهاز غير مقروءة. لا تعرض الشاشة أرصدة، لأن الصفر هنا سيكون ادعاءً لا حقيقة. راجع النسخة الاحتياطية.',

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

  allocateTitle: 'توزيع السداد',
  allocateHint: 'حدّد كم من هذه الدفعة يغطي كل دين. ما لا توزّعه يبقى رصيدًا للشخص.',
  allocateAuto: 'وزّع تلقائيًا على الأقدم',
  allocateSave: 'حفظ التوزيع',
  allocateLater: 'لاحقًا',
  unallocated: 'غير موزّع',
  debtRemaining: 'المتبقي من الدين',
  debtAmount: 'قيمة الدين',
  allocatedTo: 'المسدَّد منه',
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

  // The log names the party the way the book does: a customer in the shop's book (Strings.kt:1014-1015,198),
  // a person in the personal one (Strings.kt:1547-1549).
  // PersonalWords.kt:26-27: the list and the profile say «الرصيد المقدم» in both books; only the statement's
  // own line is named «رصيد المحفظة».
  heldBalance: 'الرصيد المقدم',
  actions: {
    partyAdded: 'إضافة عميل جديد',
    partyUpdated: 'تعديل بيانات العميل',
    partyArchived: 'حذف العميل',
    partyRestored: 'استعادة العميل',
    entryAdded: 'قيد جديد',
    entryReversed: 'إلغاء قيد',
    allocationSaved: 'توزيع سداد',
    allocationVoided: 'إلغاء توزيع',
  },

  openDebtsHint: 'الأقدم أولًا. لا تُجمع عملتان معًا.',
  ageDays: 'يوم',
  dueOn: 'الاستحقاق',
  overdue: 'متأخر',

  // The statement document, word for word from StatementPdf.kt / Unsigned.kt. Kept here rather than in the
  // component so the personal book can say its own words (PersonalWords) without touching the layout.
  stmt: {
    periodMonth: 'هذا الشهر',
    periodAll: 'كل الفترة',
    periodLabel: 'الفترة',
    currencyLabel: 'العملة',
    colDate: 'التاريخ',
    colReference: 'الرقم',
    colStatement: 'البيان',
    colPaid: 'ما تم دفعه',
    colDebt: 'دين',
    colRunning: 'الرصيد بعد الحركة',
    colBalanceWord: 'الحالة',
    colCancel: 'ملغى',
    colDescription: 'الوصف',
    colNewDebt: 'دين جديد',
    colPaidShort: 'مدفوع',
    colNet: 'صافي الدين',
    reversalOf: 'إلغاء قيد',
    rowReversal: 'عكس قيد',
    totalRow: 'الإجمالي',
    page: 'صفحة',
    pageOf: 'من',
    balanceNow: 'الرصيد الحالي',
    /** The closing row's whole sentence: one label, and no second label in the middle of it. */
    balanceNowFull: 'صافي الدين الحالي',
    issuedOn: 'تاريخ الإصدار',
  previousPeriod: 'الفترة السابقة',
  auditTitle: 'سجل الإلغاء',
    reversedNote: 'القيود الملغاة وقيد العكس لا تؤثر في الرصيد.',
    currencyColumn: 'العملة',
    closing: 'الرصيد النهائي',
    opening: 'رصيد أول المدة',
    referenceLabel: 'رقم الكشف',
    periodFrom: 'من',
    periodTo: 'إلى',
    qrCaption: '',
    customerLabel: 'العميل',
    totalWord: 'الإجمالي الكلي',
    carriedBalance: 'رصيد سابق',
    reconciliation: 'من أين جاء الرصيد',
    wordOwedToThem: 'دين عنده',
    wordCredit: 'رصيد',
    wordOwedToSupplier: 'دين للمورد',
    wordOwedBySupplier: 'دين على المورد',
  },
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

/**
 * The personal book's words for the parts of a screen that name a customer or a supplier. Word for word from
 * the Compose app (Strings.kt, object P, lines 1434–1477): the party lists are named for the debt, «عليهم دين»
 * and «لهم دين», one person is «عليه دين» or «له دين», and a balance of exactly zero is «الحساب مصفى».
 */
export const PERSONAL = {
  debtors: 'عليهم دين',
  creditors: 'لهم دين',
  partyDebtor: 'عليه دين',
  partyCreditor: 'له دين',
  settledAccount: 'الحساب مصفى',
  walletBalance: 'رصيد المحفظة',
  walletDeposit: 'إيداع في المحفظة',
  walletDepositAmount: 'مبلغ الإيداع',
  paymentWord: 'دفعة',
} as const;

/**
 * The debts area's own lines in the personal book, word for word from the Compose app's object P
 * (Strings.kt:1470-1490). Only the names change; every feature stays, and a person is not a customer.
 */
export const PERSONAL_TEXT: Partial<Record<keyof typeof S, unknown>> = {
  actions: {
    partyAdded: 'شخص جديد',
    partyUpdated: 'تعديل بيانات الشخص',
    partyArchived: 'حذف الشخص',
    partyRestored: 'استعادة الشخص',
    entryAdded: 'قيد جديد',
    entryReversed: 'إلغاء قيد',
    allocationSaved: 'توزيع سداد',
    allocationVoided: 'إلغاء توزيع',
  },
  // P.debtsTab (Strings.kt:1435): the personal book's screen is «الديون», not «الديون والأشخاص».
  title: 'الديون',
  // P.partyDebtor / P.partyCreditor (1442-1443): the party on a statement, in the debt's own words.
  owedToYou: 'عليه دين',
  owedByYou: 'له دين',
  addPartyHint: 'سجّل ما لك وما عليك عند الشخص نفسه، وكل اتجاه في سطره.',
  emptyParties: 'لا يوجد أشخاص بعد. أضف أول شخص وابدأ.',
  roleCustomer: 'دين لك',
  roleSupplier: 'دين عليك',
};

/** What this area says in the book that is open. */
export function debtsWords(personal: boolean): typeof S {
  return personal ? ({ ...S, ...PERSONAL_TEXT } as unknown as typeof S) : S;
}

/**
 * What the log calls an action (EditLogScreen.kt:110-143). Only three party words change in the personal book;
 * every other action keeps one shared label, and an action this build does not know is printed as it is stored
 * rather than guessed at.
 */
export function actionLabel(action: string, personal: boolean): string {
  const party: Record<string, string> = personal
    ? { partyAdded: 'شخص جديد', partyUpdated: 'تعديل بيانات الشخص', partyArchived: 'حذف الشخص' }
    : { partyAdded: '+ عميل جديد', partyUpdated: 'تعديل بيانات العميل', partyArchived: 'حذف العميل' };
  const shared: Record<string, string> = {
    partyRestored: 'استعادة',
    entryAdded: 'حركة جديدة',
    entryReversed: 'إلغاء حركة',
    allocationSaved: 'توزيع دفعة على الديون',
    allocationVoided: 'إلغاء توزيع',
    cashAdded: 'إضافة حركة الصندوق',
    cashCancelled: 'إلغاء حركة الصندوق',
    cashDeleted: 'حذف حركة الصندوق',
    restored: 'استعادة نسخة',
  };
  return party[action] ?? shared[action] ?? action;
}

/** The words a party list shows, in this book. Only the names change; every feature stays. */
export function partyWords(personal: boolean): {
  readonly debtors: string;
  readonly creditors: string;
  readonly partyDebtor: string;
  readonly partyCreditor: string;
  readonly roleDebtor: string;
  readonly roleCreditor: string;
  readonly noBalance: string;
} {
  if (!personal) {
    return {
      debtors: S.filters.customers,
      creditors: S.filters.suppliers,
      partyDebtor: S.customerTag,
      partyCreditor: S.supplierTag,
      roleDebtor: S.roleCustomer,
      roleCreditor: S.roleSupplier,
      noBalance: S.noBalance,
    };
  }
  return {
    debtors: PERSONAL.debtors,
    creditors: PERSONAL.creditors,
    partyDebtor: PERSONAL.partyDebtor,
    partyCreditor: PERSONAL.partyCreditor,
    // The role a new person is given, in the personal book's words (Strings.kt:38-39).
    roleDebtor: 'دين لك',
    roleCreditor: 'دين عليك',
    noBalance: PERSONAL.settledAccount,
  };
}

/**
 * The words of one statement. Same shape as StatementExport.words(personal) in the Compose app
 * (app/src/main/kotlin/app/qayyid/data/StatementExport.kt:144): the business book names the reader's side of
 * each row, the personal book says only what the row is, because its party is neither a customer nor a
 * supplier. A row at zero stands neither way and carries no word, in either book.
 */
export interface StatementWordSet {
  readonly debtLabel: string;
  readonly paymentLabel: string;
  readonly walletLabel: string;
  rowWord(side: LedgerEntry['side'], minor: number): string;
  /** The closing line's own label («الرصيد النهائي»). */
  closingLabel(side: LedgerEntry['side'], minor: number): string;
  /** The word in the chip beside the closing figure: the balance's state, never the card's title. */
  chipWord(side: LedgerEntry['side'], minor: number): string;
}

export function statementWords(personal: boolean): StatementWordSet {
  if (!personal) {
    return {
      debtLabel: S.typeDebt,
      paymentLabel: S.typePayment,
      walletLabel: S.stmt.closing,
      rowWord: (side, minor) => businessWord(side, minor),
      closingLabel: () => S.stmt.closing,
      // The business book names the side of a balance and says nothing at zero (Unsigned.kt).
      chipWord: (side, minor) => businessWord(side, minor),
    };
  }
  return {
    debtLabel: S.stmt.colDebt,
    paymentLabel: PERSONAL.paymentWord,
    walletLabel: PERSONAL.walletBalance,
    rowWord: (side, minor) => personalWord(side, minor),
    closingLabel: (side, minor) => personalWord(side, minor) || PERSONAL.settledAccount,
    // A settled personal account says so instead of falling back to a neutral label (PersonalWords.kt).
    chipWord: (side, minor) => personalWord(side, minor) || PERSONAL.settledAccount,
  };
}

/** The business book names the reader's side of the figure, exactly as Unsigned.kt does. */
function businessWord(side: LedgerEntry['side'], minor: number): string {
  if (minor === 0) return '';
  if (side === 'RECEIVABLE') return minor > 0 ? S.stmt.wordOwedToThem : S.stmt.wordCredit;
  return minor > 0 ? S.stmt.wordOwedToSupplier : S.stmt.wordOwedBySupplier;
}

/** The personal book names the debt's direction, read off the figure the way PersonalWords.kt does it. */
function personalWord(side: LedgerEntry['side'], minor: number): string {
  if (minor === 0) return '';
  return (side === 'RECEIVABLE') === minor > 0 ? PERSONAL.partyDebtor : PERSONAL.partyCreditor;
}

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
  phoneTooLong: 'رقم الهاتف أطول من ٣٢ محرفًا.',
};
