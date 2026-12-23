/**
 * The cashbook's own words. Typed and local to this folder so no other worker edits them
 * (docs/SHARED-CONTRACT.md: "Your own copy goes in src/features/<area>/strings.ts").
 */
export const cashStrings = {
  filterToday: 'اليوم',
  filterWeek: '٧ أيام',
  filterMonth: 'الشهر',
  filterAll: 'الكل',
  filterLabel: 'المدة',
  templates: 'قوالب سريعة',
  exportOpen: 'تصدير',
  fromDebt: 'مرتبط بدين',
  exportTitle: 'تصدير الصندوق',
  exportPreview: 'معاينة',
  colIn: 'المدخلات',
  colOut: 'المصروفات',
  colNet: 'الصافي',
  exportShare: 'مشاركة على واتساب',
  exportClose: 'إغلاق',
  heading: 'الصندوق',
  intro: 'الدخل والمصروف اليومي: تُكتب هنا، ويُحسب الرصيد وإجمالي اليوم من الصفوف نفسها.',
  scopeNote:
    'هذا التسليم للصندوق فقط: الفلاتر وإغلاق اليوم والتصدير وصفوف الديون غير متاحة فيه، وليست مطلوبة الآن.',
  balance: 'الرصيد',
  todayTotal: 'إجمالي اليوم',
  todayIn: 'دخل اليوم',
  todayOut: 'مصروف اليوم',
  noCurrency: 'لا حركات بعد',
  addIncome: 'دخل',
  addExpense: 'مصروف',
  formTitleIncome: 'حركة دخل',
  formTitleExpense: 'حركة مصروف',
  amount: 'المبلغ',
  currency: 'العملة',
  category: 'التصنيف',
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
  empty: 'لا حركات في الصندوق بعد.',
  amountRefused: 'اكتب مبلغًا صحيحًا أكبر من صفر.',
  categoryRefused: 'اكتب تصنيفًا للحركة.',
  openingRefused: '«رصيد افتتاحي» تصنيف دخل، ولا يُكتب في المصروف.',
  openingTaken: 'لكل عملة رصيد افتتاحي واحد. هذا الرصيد مسجّل لهذه العملة من قبل.',
  dateRefused: 'التاريخ غير صحيح.',
  futureDateRefused: 'لا يمكن تسجيل حركة بتاريخ بعد اليوم.',
  exportCsv: 'تصدير CSV',
  exportTxt: 'تصدير نص',
  exportXlsx: 'تصدير Excel',
  exportPdf: 'تصدير PDF',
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
} as const;

export type CashStringKey = keyof typeof cashStrings;
/**
 * The cashbook's own lines in the personal book (Strings.kt:1491-1497): the automatic lines are named for the
 * debt («تحصيل دين» / «سداد دين»), not for a customer or a supplier.
 */
export const PERSONAL_CASH: Partial<Record<keyof typeof cashStrings, string>> = {
  intro: 'الدخل والمصروف اليومي: تُكتب هنا، ويُحسب الرصيد وإجمالي اليوم من الصفوف نفسها.',
};

export function cashWords(personal: boolean): typeof cashStrings {
  return personal ? ({ ...cashStrings, ...PERSONAL_CASH } as typeof cashStrings) : cashStrings;
}
