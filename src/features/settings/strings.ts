/**
 * Everything this area says, in one typed object. Shell copy (nav, common words) comes from src/i18n; the
 * settings area's own copy lives here so two workers never edit one file.
 *
 * Plain words, no accounting jargon, and every refusal is a sentence a merchant can act on.
 */

import type { SettingsRefusal } from './decision';

export const s = {
  pageTitle: 'الإعدادات',
  pageIntro: 'اسم المتجر وعملاته، المظهر، القفل، والنسخة الاحتياطية.',
  cancel: 'إلغاء',
  // First run (Strings.kt:51-53): the answer decides which book is created first.
  welcomeData: 'بياناتك على هذا الهاتف فقط',
  welcomeOffline: 'يعمل بدون إنترنت',
  welcomeBackup: 'نسخة احتياطية مشفرة بيدك أنت',
  welcomeStart: 'ابدأ',
  firstRunBack: 'رجوع',
  firstRunNext: 'التالي',
  firstRunNameRequired: 'اكتب الاسم قبل المتابعة.',
  bookNamePersonal: 'اسم الدفتر',
  country: 'البلد',
  firstRunCountryNote: 'البلد يحدد أول عملة في الدفتر، وتعدّلها متى شئت.',
  shopName: 'اسم المحل',
  firstRunTitle: 'كيف ستستخدم قيّد؟',
  firstRunNote: 'الاختيار يحدد الدفتر الذي يُنشأ أولًا. لك دفتران، وتنتقل بينهما متى شئت من الإعدادات.',
  firstRunBusiness: 'الوضع التجاري',
  firstRunPersonal: 'الوضع الشخصي',
  // The two books are isolated, so opening a book this device has never opened asks first instead of creating
  // an empty one behind the merchant's back (MainActivity.kt:491-504).
  noPersonalBook: 'مفيش دفتر شخصي على الجهاز. إنشاء دفتر فاضي؟',
  noBusinessBook: 'مفيش دفتر تجاري على الجهاز. إنشاء دفتر فاضي؟',
  createEmptyBook: 'إنشاء دفتر فاضي',

  profileTitle: 'المتجر',
  profileName: 'اسم المتجر',
  profileRegistry: 'السجل التجاري',
  profileRegistryHint: 'يُطبع على كشف الحساب. اتركه فارغًا إن لم يكن لك سجل.',
  profileCountry: 'البلد',
  profileDefaultCurrency: 'عملة الدفتر',
  profileDisplayCurrency: 'عملة العرض',
  profileDisplayHint: 'تُعرض المبالغ أيضًا بعملة العرض حين يكون لها سعر مقابل عملة الدفتر.',
  profileSave: 'احفظ',
  profileSaved: 'حُفظت بيانات المتجر.',

  currenciesTitle: 'العملات',
  currenciesAddLabel: 'أضف عملة',
  currenciesHint: 'شغّل العملات التي تتعامل بها. عملة الدفتر تبقى مفعّلة دائمًا.',
  currenciesBase: 'عملة الدفتر',
  currenciesOn: 'مفعّلة',
  currenciesOff: 'مطفأة',
  currenciesTurnOn: 'شغّل',
  currenciesTurnOff: 'أطفئ',
  currenciesDecimals: 'خانات العرض',
  currenciesSaved: 'حُفظت العملات.',

  ratesTitle: 'أسعار الصرف',
  ratesHint: 'سعر الوحدة الواحدة بعملة العرض. اكتبه كما تكتبه في السوق.',
  ratesValue: 'السعر',
  ratesDate: 'تاريخ السعر',
  ratesSave: 'احفظ السعر',
  ratesSaved: 'حُفظ السعر.',
  ratesOneUnit: 'الوحدة الواحدة تساوي',
  ratesMissing: 'لا سعر بعد',
  ratesStale: 'السعر قديم، حدّثه.',
  ratesNoCurrencies: 'لا توجد عملة أخرى مفعّلة. شغّل عملة من الأعلى أولًا.',

  appearanceTitle: 'المظهر والخط',
  fontLabel: 'حجم الخط',
  fontNormal: 'عادي',
  fontLarge: 'كبير',
  fontLarger: 'أكبر',
  fontApplied: 'يُطبَّق فورًا ويُحفظ.',

  securityTitle: 'قفل الشاشة',
  securityExplain: 'رمز من ٤ إلى ٨ أرقام يقفل التطبيق على هذا الجهاز، ويُطلب عند كل تشغيل.',
  securityNotEncryption: 'الرمز قفل للشاشة فقط ولا يشفّر البيانات. الحماية الحقيقية هي النسخة المشفّرة.',
  securityNew: 'رمز جديد',
  securityConfirm: 'أعد كتابة الرمز',
  securitySet: 'احفظ الرمز',
  securityChange: 'غيّر الرمز',
  securityRemove: 'أزل القفل',
  securityLockNow: 'اقفل الآن',
  securityCurrent: 'الرمز الحالي',
  securityWrong: 'الرمز غير صحيح.',
  securityLockedFor: 'القفل مؤقتًا. انتظر',
  securitySeconds: 'ثانية',
  securityOn: 'القفل مفعّل.',
  securityOff: 'لا يوجد رمز على هذا الجهاز.',
  securityChecking: 'جارٍ التحقق…',
  securitySaved: 'حُفظ الرمز.',
  securityRemoved: 'أُزيل القفل.',
  securityConfirmHint: 'الرمزان غير متطابقين.',

  reminderTitle: 'تذكير التحصيل',
  reminderEnabled: 'تذكير يومي',
  reminderTime: 'الوقت',
  reminderSave: 'احفظ',
  reminderSaved: 'حُفظ التذكير.',
  reminderNote: 'التنبيه نفسه يحتاج إشعارات الجهاز، ولم تُضف بعد. الإعداد محفوظ.',

  bookTitle: 'الدفتر',
  bookMode: 'نوع الدفتر',
  bookBusiness: 'تجاري',
  bookPersonal: 'شخصي',
  bookSwitchRefused: 'لا يمكن تبديل نوع الدفتر بعد أن صار فيه بيانات.',
  bookSwitched: 'تبدّل نوع الدفتر.',

  dataTitle: 'البيانات',
  dataBackup: 'النسخة الاحتياطية والتصدير',
  dataNote: 'النسخ والتصدير والحذف كلها في شاشة واحدة، حتى لا يكون الحذف على بعد زر في الإعدادات.',
  dataErase: 'احذف كل البيانات',
  dataEraseWarning: 'لا رجعة بعد هذا. صدّر نسخة احتياطية أولًا.',
  dataEraseWord: 'اكتب كلمة «حذف» للتأكيد',
  dataEraseRun: 'احذف نهائيًا',
  dataEraseWrong: 'اكتب الكلمة كما هي: حذف',
  dataErased: 'حُذفت كل البيانات.',
  dataSize: 'حجم البيانات',
  dataStores: 'الجداول',
  dataRows: 'الصفوف',
  dataUnreadable: 'جداول لم تُقرأ',

  aboutTitle: 'عن التطبيق',
  aboutVersion: 'الإصدار',
  aboutStorage: 'المساحة المستخدمة',

  licenseTitle: 'الترخيص',
  licensePlan: 'الخطة الحالية',
  licenseFree: 'مجانية',
  licenseNote: 'تفعيل النسخة المدفوعة على الويب لم يُقرَّر بعد، ولا يوجد تفعيل في هذا الإصدار.',

  lockedTitle: 'مقفل',
  lockedHint: 'اكتب رمز القفل للمتابعة.',
  lockedOpen: 'افتح',
  lockedNote: 'قفل للشاشة فقط، لا يشفّر البيانات.',
} as const;

export const refusal: Record<SettingsRefusal, string> = {
  'name-empty': 'اكتب اسم المتجر.',
  'name-too-long': 'اسم المتجر أطول من ٦٠ حرفًا.',
  'name-control': 'اسم المتجر فيه حروف غير مسموحة.',
  'registry-shape': 'رقم السجل: حروف وأرقام ورموز (- . /) فقط، حتى ٢٥ خانة.',
  'country-unknown': 'اختر البلد.',
  'currency-unknown': 'هذه العملة غير معروفة في التطبيق.',
  'currency-not-on': 'هذه العملة مطفأة أصلًا.',
  'currency-is-base': 'عملة الدفتر لا تُطفأ. غيّر عملة الدفتر أولًا.',
  'currency-already-on': 'هذه العملة مفعّلة.',
  'decimals-out-of-range': 'عدد الخانات أكبر من خانات العملة.',
  'rate-shape': 'اكتب السعر بأرقام فقط، مثل 48.5',
  'rate-zero': 'السعر يجب أن يكون أكبر من صفر.',
  'rate-too-large': 'السعر أكبر من الحد المسموح.',
  'rate-is-base': 'هذه عملة العرض نفسها، لا تحتاج سعرًا.',
  'rate-date-shape': 'اكتب التاريخ بصيغة سنة-شهر-يوم.',
  'rate-date-future': 'تاريخ السعر لا يكون في المستقبل.',
  'rate-missing': 'لا يوجد سعر لهذه العملة.',
  'amount-too-large': 'المبلغ أكبر من أن يُحوَّل بدقة.',
  'time-shape': 'اكتب الوقت مثل 07:30',
  'font-scale': 'حجم الخط غير معروف.',
  'mode-unknown': 'نوع الدفتر غير معروف.',
  'pin-shape': 'الرمز من ٤ إلى ٨ أرقام.',
  'pin-repeat': 'الرمزان غير متطابقين.',
  'pin-weak': 'رمز سهل التخمين. اختر أرقامًا غير متتالية وغير مكررة.',
  'pin-missing': 'لا يوجد رمز على هذا الجهاز.',
  'pin-wrong': 'الرمز غير صحيح.',
  'pin-locked': 'القفل مؤقتًا بعد محاولات خاطئة.',
};

/**
 * The settings area's own lines in the personal book (Strings.kt:1475-1476): the book has a name, not a shop.
 * Everything else is the same sentence in both books.
 */
export const PERSONAL_SETTINGS: Partial<Record<keyof typeof s, string>> = {
  pageIntro: 'اسم الدفتر وعملاته، المظهر، القفل، والنسخة الاحتياطية.',
  profileTitle: 'الدفتر',
  profileName: 'اسم الدفتر',
};

export function settingsWords(personal: boolean): typeof s {
  return personal ? ({ ...s, ...PERSONAL_SETTINGS } as typeof s) : s;
}
