/**
 * Arabic copy for the home screen. Feature-local by contract (docs/SHARED-CONTRACT.md): the shell copy in
 * src/i18n is shared, this file is not.
 *
 * Plain words, no accounting jargon, and every state carries a word rather than a colour alone.
 */
export const H = {
  intro: 'ملخّص اليوم: لك عند العملاء، وعليك للموردين، وآخر الحركات.',

  damaged:
    'بيانات الديون على هذا الجهاز غير مقروءة، فلا تُعرض أرقام ولا قائمة. الصفر هنا سيكون ادعاءً لا حقيقة. راجع النسخة الاحتياطية.',

  totalsTitle: 'الأرقام',
  totalsHint: 'كل عملة وحدها، دون جمع عملتين.',
  owedToMe: 'لك عند العملاء',
  iOwe: 'عليك للموردين',
  net: 'الصافي',
  netEven: 'متساوٍ',
  netMine: 'لك',
  netOurs: 'عليك',

  collectTitle: 'التحصيل',
  collectHint: 'ما لك عند الناس، الأقدم أولًا.',
  collectEmpty: 'لا ديون مفتوحة الآن.',
  collectAll: 'كل الديون',
  overdue: 'متأخر',
  remaining: 'المتبقي',

  recentTitle: 'آخر الحركات',
  recentHint: 'آخر ست حركات في الدفتر.',
  recentEmpty: 'لا حركات بعد.',

  rowDebtOwed: 'دين لك',
  rowDebtOwe: 'دين عليك',
  rowPayment: 'سداد',
  rowReversal: 'إلغاء',
  cancelled: 'ملغى',
  allocated: 'موزّع',

  emptyTitle: 'لا حركات بعد',
  emptyBody: 'سجّل أول دين أو سداد، وستجد هنا كل عملة وحدها ومن عليه الدور في التحصيل.',

  newTransaction: 'عملية جديدة',
  formTitle: 'حركة جديدة',
  formHint: 'اختر نوع الحركة، ثم الشخص والمبلغ.',
  kindLabel: 'نوع الحركة',
  kindDebtIn: 'دين لك',
  kindDebtOut: 'دين عليك',
  kindPaidIn: 'سداد استلمته',
  kindPaidOut: 'سداد دفعته',
  party: 'الشخص',
  partyNone: 'اختر شخصًا',
  newParty: 'شخص جديد',
  newPartyName: 'الاسم',
  newPartyPhone: 'الهاتف (اختياري)',
  roleCustomer: 'عميل — دين لك',
  roleSupplier: 'مورّد — دين عليك',
  amount: 'المبلغ',
  currency: 'العملة',
  date: 'التاريخ',
  dueDate: 'تاريخ الاستحقاق (اختياري)',
  description: 'الوصف (اختياري)',
  save: 'حفظ الحركة',
  saving: 'جارٍ الحفظ…',
  cancel: 'إلغاء',

  savedTitle: 'تم الحفظ',
  undo: 'تراجع',
  undoWindow: 'يمكنك التراجع خلال عشر ثوانٍ.',
  undoGone: 'انتهت مهلة التراجع. لإلغاء الحركة بعدها، اِلغِها بقيد عكسي من شاشة الديون.',
  undoDone: 'تم التراجع عن الحركة، والدفتر كما كان.',
  undoFailed: 'لم يتم التراجع: ',
  undoReason: 'تراجع من الرئيسية',
} as const;

/** «تم حفظ الحركة D-000004»: the reference is the merchant's own handle on the row. */
export function savedLine(reference: string): string {
  return 'تم حفظ الحركة ' + reference;
}

/** Arabic counts a small number with its own word: اليوم، منذ يوم، منذ يومين، منذ ٥ أيام. */
export function ageText(days: number): string {
  const count = Math.max(0, Math.trunc(days));
  if (count === 0) return 'اليوم';
  if (count === 1) return 'منذ يوم';
  if (count === 2) return 'منذ يومين';
  if (count <= 10) return 'منذ ' + String(count) + ' أيام';
  return 'منذ ' + String(count) + ' يومًا';
}
