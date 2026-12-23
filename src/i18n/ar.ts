/**
 * Arabic copy, the app's only language in v1 (the Kotlin app forced Arabic and RTL whatever the phone's
 * language was, OD-20). Keys are typed: a missing or misspelled key is a compile error.
 *
 * Copy rules kept from the design system: plain words, no accounting jargon ("دين عنده" not "قيد مدين"),
 * and every state carries a word, not only a colour.
 */
export const ar = {
  'app.name': 'قيّد',
  'app.tagline': 'دفتر الحسابات للتاجر الصغير',

  'nav.label': 'التنقل',
  'nav.home': 'الرئيسية',
  'nav.cashbook': 'الصندوق',
  'nav.budgets': 'الميزانيات',
  'nav.debts': 'الديون',
  'nav.settings': 'الإعدادات',
  'nav.backup': 'النسخ الاحتياطي',

  'common.skipToContent': 'تخطَّ إلى المحتوى',
  'common.back': 'رجوع',
  'common.loading': 'جارٍ التحميل…',
  'common.notBuiltTitle': 'هذه الوحدة لم تُبنَ بعد',
  'common.notBuiltBody': 'هذه الشاشة هيكل فقط: لا تعرض أرقامًا ولا تحفظ شيئًا.',
  'common.owner': 'الوحدة المسؤولة',
  'common.willContain': 'ستحتوي على',
  'common.roadmap': 'خطة إعادة الكتابة',

  'home.title': 'الرئيسية',
  'home.purpose': 'ملخّص اليوم: لك عند العملاء، وعليك للموردين، وحركة الصندوق.',
  'home.items.0': 'بطاقات الملخّص لكل عملة على حدة، دون جمع عملتين',
  'home.items.1': 'قائمة التحصيل مرتّبة بعمر الدين',
  'home.items.2': 'آخر الحركات، وفتح حركة جديدة',
  'home.items.3': 'تنبيه النسخة الاحتياطية حين يتأخر',

  'home.owedToMe': 'لك عند العملاء',
  'home.iOwe': 'عليك للموردين',
  'home.newDebt': 'دين جديد',
  'home.recordPayment': 'تسجيل دفعة',
  'home.recent': 'آخر العمليات',
  'home.recentAll': 'كل الديون',
  'home.collectToday': 'تحصيل اليوم',
  'home.overdueOne': 'دين متأخر عن موعده',
  'home.overdueMany': 'ديون متأخرة عن موعدها',
  'home.emptyTitle': 'ابدأ بأول شخص',
  'home.emptyBody':
    'سجّل عميلًا له دين لك، أو موردًا لك عليه دين. كل رقم في هذه الشاشة يُحسب من دفترك، ولا يظهر رقم لم يُحسب.',
  'home.addPerson': 'إضافة شخص',
  'home.noRows': 'لا توجد حركات بعد.',
  'home.openMany': 'ديون مفتوحة',
  'home.openOne': 'دين مفتوح',
  'home.openTwo': 'دينان مفتوحان',
  'home.openOnePayable': 'دين مفتوح',
  'home.openTwoPayable': 'دينان مفتوحان',
  'home.openManyPayable': 'ديون مفتوحة',
  'home.damaged': 'بيانات الديون على هذا الجهاز غير مقروءة، فلا تُعرض أرصدة.',

  'cashbook.title': 'الصندوق',
  'cashbook.purpose': 'الداخل والخارج النقدي اليومي، وأصناف الدخل والمصروف، وإغلاق اليوم.',
  'cashbook.items.0': 'إدخال دخل أو مصروف مع الصنف والعملة والملاحظة',
  'cashbook.items.1': 'تصفية بالسنة والشهر والأسبوع (الأسبوع يبدأ السبت) والصنف',
  'cashbook.items.2': 'إغلاق اليوم: المتوقع مقابل المعدود، بعجز أو زيادة',
  'cashbook.items.3': 'تصدير CSV و Excel و PDF',

  'budgets.title': 'الميزانيات',
  'budgets.purpose': 'ما ينوي إنفاقه في صنف خلال فترة، مقابل ما أنفقه فعلًا.',
  'budgets.items.0': 'ميزانية بعملة واحدة وفترة (شهر أو موسم) وبنود لكل صنف',
  'budgets.items.1': 'نافذة التخطيط: إضافة بند وتعديله ونسخ ميزانية',
  'budgets.items.2': 'حالة كل بند: على المسار، متقدّم، متجاوز، منتهٍ',
  'budgets.items.3': 'تنبيهات التجاوز دون منع الكتابة',

  'debts.title': 'الديون والأشخاص',
  'debts.purpose': 'دين للعميل، دين للمورد، سداد، تخصيص السداد على الديون، وإلغاء بقيد عكسي.',
  'debts.items.0': 'إضافة شخص أو مورد، وأرشفته دون حذف تاريخه',
  'debts.items.1': 'قيد دين أو سداد بعملة وتاريخ ومبلغ صحيح',
  'debts.items.2': 'تخصيص الدفعة على الديون، وتراجع في عشر ثوانٍ',
  'debts.items.3': 'سجل التعديلات المتسلسل بالتجزئة',

  'settings.title': 'الإعدادات',
  'settings.purpose': 'المظهر، اسم المتجر والعملة، القفل، والنسخ الاحتياطي.',
  'settings.theme': 'المظهر',
  'settings.theme.system': 'حسب النظام',
  'settings.theme.light': 'فاتح',
  'settings.theme.dark': 'داكن',
  'settings.themeApplied': 'المظهر المطبّق الآن',
  'settings.items.0': 'اسم المتجر والبلد والعملة الافتراضية وعملة العرض',
  'settings.items.1': 'رمز القفل وبصمة الإصبع ومدة القفل بعد المحاولات',
  'settings.items.2': 'التذكير اليومي بالتحصيل ووقته',
  'settings.items.3': 'حذف كل البيانات، وتبديل الدفتر (تجاري/شخصي)',

  'backup.title': 'النسخ الاحتياطي',
  'backup.purpose': 'ملف .qyb مشفّر بكلمة سر ومفتاح استرجاع، واستعادة مُتحقَّق منها قبل التبديل.',
  'backup.notImplemented': 'لا يوجد تصدير أو استيراد في هذا الهيكل بعد. لا تعتمد عليه لحماية دفترك.',
  'backup.items.0': 'تصدير مشفّر بمقاطع AES-256-GCM ومفتاح استرجاع من 55 حرفًا',
  'backup.items.1': 'استعادة إلى قاعدة مؤقتة ثم فحص ثم تبديل',
  'backup.items.2': 'نسخة تلقائية إلى مجلد يختاره، ونسخة دورية صامتة',
  'backup.items.3': 'استيراد ملف من التطبيق الأصلي (Kotlin) عبر .qyb',

  'onboarding.title': 'البداية',
  'onboarding.purpose': 'أول تشغيل: اسم المتجر، البلد والعملة، ثم اختيار دفتر تجاري أو شخصي.',
  'onboarding.items.0': 'شاشة ترحيب ثم اختيار الوضع',
  'onboarding.items.1': 'اسم المتجر والبلد والعملة الافتراضية',
  'onboarding.items.2': 'استعادة من نسخة بدل البدء فارغًا',
  'onboarding.items.3': 'توليد مفتاح الاسترجاع وعرضه مرة واحدة',
} as const;

export type StringKey = keyof typeof ar;
