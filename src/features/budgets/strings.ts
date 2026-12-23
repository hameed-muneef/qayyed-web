/**
 * Arabic copy for the budgets area. Feature-local by contract; the shell copy in src/i18n is shared.
 */

export const S = {
  title: 'الميزانيات',
  subtitle: 'ما تنوي إنفاقه في صنف خلال فترة، مقابل ما أنفقته فعلًا من الصندوق.',

  add: 'ميزانية جديدة',
  edit: 'تعديل',
  save: 'حفظ',
  cancel: 'إلغاء',
  close: 'إغلاق',

  empty: 'لا توجد ميزانية بعد. أنشئ ميزانية لتعرف كم بقي لك في كل صنف.',
  emptyLines: 'أضف بندًا واحدًا على الأقل.',

  name: 'اسم الميزانية',
  currency: 'العملة',
  month: 'الشهر',
  period: 'الفترة',
  from: 'من',
  to: 'إلى',

  lines: 'البنود',
  lineCategory: 'الصنف',
  lineAmount: 'المبلغ المخطَّط',
  lineResponsible: 'المسؤول (اختياري)',
  addLine: 'إضافة بند',
  removeLine: 'حذف البند',
  noResponsible: 'بدون مسؤول',

  planned: 'المخطَّط',
  plannedLong: 'المخطط له',
  spentLong: 'المصروف الفعلي',
  reportTitle: 'تقرير الميزانية',
  reportOpen: 'تقرير',
  currencyLabel: 'العملة',
  issuedOn: 'تاريخ الإصدار',
  elapsedLabel: 'الوقت المنقضي',
  colItem: 'البند',
  colPlanned: 'المخطط له',
  colSpent: 'المصروف الفعلي',
  colRemaining: 'المتبقي',
  colPercent: 'نسبة الصرف',
  colState: 'الحالة',
  spentCaption: 'الإنفاق الإجمالي',
  infoLabel: 'معلومات مرجعية',
  paceLabel: 'الوتيرة',
  /** The reference box opens with its own name, then the pairs it holds. */
  infoPrefix: 'معلومات مرجعية:',
  topLines: 'أعلى ٣ بنود',
  previousPeriod: 'الفترة السابقة',
  share: 'مشاركة واتساب',
  incomeExpected: 'إجمالي الدخل المتوقع للفترة',
  surplusExpected: 'الفائض المتوقع',
  deficitExpected: 'العجز المتوقع',
  totalRow: 'الإجمالي الكلي',
  pageLabel: 'صفحة',
  pageOf: 'من',
  footerLine: 'تم الإصدار عبر تطبيق قيّد — Qayyed',
  reportSignature: 'توقيع أو مراجعة:',
  budgetBusiness: 'ميزانية تجارية',
  registryPrefix: 'السجل التجاري:',
  budgetPersonal: 'ميزانية شخصية',
  spent: 'المصروف',
  remaining: 'المتبقي',
  over: 'التجاوز',
  remainingShort: 'باقي',

  stateNotStarted: 'لم تبدأ',
  stateOnPace: 'على المسار',
  stateAhead: 'متقدّم في الصرف',
  stateOver: 'تجاوز الميزانية',
  stateEnded: 'انتهت الفترة',
  stateComplete: 'مكتمل',
  stateNear: 'قريب من الحد',
  stateNoPlan: 'بدون مخطّط',
  stateUnreadable: 'تعذر قراءة الصندوق',
  colOver: 'التجاوز',
  unavailableMark: '—',
  colResponsible: 'المسؤول',
  unclassifiedNote: 'صرف في الصندوق مفيش بند بيغطيه، وداخل في المصروف الفعلي.',
  stateUnknown: 'غير محسوب',

  warningTitle: 'تحذير الميزانية',
  warnNear: 'قارب 80%',
  unclassified: 'إنفاق غير مصنّف',
  availableToday: 'المتاح اليوم',
  responsible: 'المسؤول',
  paceAhead: 'أسرع من الوتيرة',
  paceBehind: 'أبطأ من الوتيرة',
  paceOnTime: 'على الوتيرة',
  overBy: 'تجاوز بـ',
  unclassifiedHint: 'مصروفات الصندوق اللي مالهاش بند في الميزانية',
  distribution: 'توزيع الميزانية',
  warnOver: 'تجاوز',

  spendingUnavailable:
    'المصروف غير متاح الآن: لا يصل إلى هذه الشاشة مصدر يبيّن ما أُنفق من الصندوق، فلا يُحسب المتبقي ولا يُعرض مكانه صفر.',
  damagedData:
    'بيانات الميزانيات على هذا الجهاز غير مقروءة. لا تعرض الشاشة أرقامًا، لأن الصفر هنا سيكون ادعاءً لا حقيقة. راجع النسخة الاحتياطية.',
  spendingHint: 'المصروف يُقرأ من مصروفات الصندوق في نفس الفترة والصنف والعملة، ولا تُجمع عملتان معًا.',

  saved: 'حُفظت الميزانية.',
  lineHint: 'كل بند صنف واحد بمبلغ واحد. الصنف لا يتكرر داخل الميزانية.',
  categoryHint: 'الاقتراحات من تصنيفات الشهر الحالي في الصندوق، مش من فترة الميزانية.',
} as const;

export type BudgetRefusal =
  | 'nameEmpty'
  | 'nameTooLong'
  | 'nameHidden'
  | 'nameDuplicate'
  | 'currencyUnknown'
  | 'periodInvalid'
  | 'periodOrder'
  | 'noLines'
  | 'categoryEmpty'
  | 'categoryTooLong'
  | 'categoryDuplicate'
  | 'amountEmpty'
  | 'amountInvalid'
  | 'amountZero'
  | 'amountTooLarge'
  | 'responsibleTooLong'
  | 'budgetMissing';

export const REFUSALS: Record<BudgetRefusal, string> = {
  nameEmpty: 'اكتب اسمًا للميزانية.',
  nameTooLong: 'الاسم أطول من ١٢٠ حرفًا.',
  nameHidden: 'الاسم فيه محارف غير مرئية. امسحها وأعد الكتابة.',
  nameDuplicate: 'توجد ميزانية بهذا الاسم.',
  currencyUnknown: 'هذه العملة غير معروفة في التطبيق.',
  periodInvalid: 'الفترة غير صحيحة. اختر الشهر أو اكتب تاريخَي البداية والنهاية.',
  periodOrder: 'نهاية الفترة لا تسبق بدايتها.',
  noLines: 'أضف بندًا واحدًا على الأقل للميزانية.',
  categoryEmpty: 'اكتب صنفًا للبند.',
  categoryTooLong: 'اسم الصنف أطول من ٦٠ حرفًا.',
  categoryDuplicate: 'هذا الصنف موجود في الميزانية مرتين.',
  amountEmpty: 'اكتب مبلغ البند.',
  amountInvalid: 'المبلغ غير مقروء. اكتب رقمًا، وليس أكثر من عدد الكسور التي تحملها العملة.',
  amountZero: 'مبلغ البند يجب أن يكون أكبر من صفر.',
  amountTooLarge: 'المبلغ أكبر من الحد المسموح.',
  responsibleTooLong: 'اسم المسؤول أطول من ١٢٠ حرفًا.',
  budgetMissing: 'هذه الميزانية غير موجودة.',
};
