/**
 * The help section's content: what each part of the app actually does, in the merchant's own words.
 *
 * Static and offline by design — no model, no network, nothing generated at runtime. Every answer was read off the
 * code (or driven on the screen) on the commit it shipped with, so the section can be trusted the way a figure from
 * the book can. When a behaviour changes, the sentence changes with it.
 */

export interface HelpTopic {
  readonly id: string;
  readonly title: string;
  /** The answer, as it is shown. Two or three sentences, no more. */
  readonly answer: string;
  /** Words a merchant would search by, beyond the title: the buttons and the terms the screen uses. */
  readonly keywords: readonly string[];
}

export const HELP_TOPICS: readonly HelpTopic[] = [
  {
    id: 'record-debt',
    title: 'تسجيل دين',
    answer:
      'من «الديون» اضغط «إضافة دين». جوه النموذج اختار «دين لك» أو «دين عليك»، واختار الشخص من القائمة — أو اضغط «شخص جديد» واكتب اسمه، ولو الدفتر لسه مفيهوش أشخاص النموذج بيفتح على اسم جديد على طول. اكتب المبلغ والعملة والتاريخ، وتاريخ الاستحقاق اختياري.',
    keywords: ['دين', 'إضافة دين', 'شخص جديد', 'عميل', 'مورّد', 'استحقاق'],
  },
  {
    id: 'collect-debt',
    title: 'تحصيل دين',
    answer:
      'السداد بيتوزّع على ديون الشخص اللي من نفس النوع ونفس العملة، الأقدم تاريخ أولًا، ولو دينين بنفس التاريخ اللي اتسجل الأول بيتسدّد الأول. التوزيع بيقف عند آخر الدين أو آخر السداد، وأي جزء من السداد مش لاقي دين يتوزّع عليه يفضل رصيد ليه في حسابه.',
    keywords: ['سداد', 'دفعة', 'تحصيل', 'قبضت منه', 'دفعت له', 'رصيد'],
  },
  {
    id: 'installments',
    title: 'الأقساط',
    answer:
      'من حساب الشخص افتح «الأقساط»: أقساط شهرية، أو أسبوعية، أو وعد سداد واحد. المبلغ بيتقسّم بالتساوي، والباقي بيروح في آخر قسط. لما تدفع قسط، بيتسجّل سداد في الدفتر بمرجعه، والقسط يتعلّم إنه مدفوع.',
    keywords: ['قسط', 'أقساط', 'وعد سداد', 'شهري', 'أسبوعي'],
  },
  {
    id: 'close-day',
    title: 'إغلاق اليوم',
    answer:
      '«إغلاق اليوم» بيقارن المتوقع من الدفتر بالمعدود اللي في الدرج، ويطلّع الفرق: عجز أو فائض. التصحيح مراجعة جديدة بسبب مكتوب، ومابيمحوش الإغلاق القديم. اليوم ما يتقفلش لو فيه دفعة من دفتر الديون من غير طريقة دفع (نقدي أو تحويل)، لأننا مش عارفين إذا دخلت الدرج ولا لأ.',
    keywords: ['إغلاق', 'تقفيل', 'جرد', 'عجز', 'فائض', 'الدرج', 'طريقة دفع'],
  },
  {
    id: 'statement-export',
    title: 'تصدير كشف الحساب',
    answer:
      'من حساب الشخص اضغط «تصدير». الشاشة بتعرض خمس صيغ: PDF، وصورة PNG، وExcel، وCSV، ونص TXT. تختار الصيغة وتضغط «تحميل»، أو «مشاركة» عبر واتساب.',
    keywords: ['تصدير', 'كشف حساب', 'PDF', 'Excel', 'CSV', 'PNG', 'واتساب', 'مشاركة'],
  },
  {
    id: 'where-files',
    title: 'مكان حفظ الملفات',
    answer:
      'على الموبايل الملفات بتتحفظ في مجلد Download/qayyed، والرسالة بعد الحفظ بتقولك اسم الملف زي ما هو مكتوب في الموبايل. على المتصفح الملف بينزل في مجلد التنزيلات بتاع المتصفح نفسه.',
    keywords: ['ملف', 'مجلد', 'تحميل', 'وين', 'مكان', 'Download'],
  },
  {
    id: 'backup',
    title: 'النسخ الاحتياطي والاستعادة',
    answer:
      'النسخة الاحتياطية ملف .qyb مشفّر، بتفتحه بكلمة سر أو بمفتاح استرجاع. على الموبايل فيه كمان نسخة تلقائية: بتتكتب عند فتح التطبيق، وبعد 25 حركة جديدة، وكل 12 ساعة، وبيتحفظ أحدث خمس نسخ. الاستعادة بتقرا الملف كله وتوريك اللي فيه قبل ما تبدّل الدفتر، ولو فيه أي مشكلة مابيتغيّرش حاجة.',
    keywords: ['نسخة', 'احتياطي', 'استعادة', 'qyb', 'مفتاح استرجاع', 'كلمة سر'],
  },
  {
    id: 'reminders',
    title: 'التذكيرات والإشعارات',
    answer:
      'من الإعدادات تشغّل التذكير اليومي وتحدد الساعة، وتضيف تذكيرات خاصة. الإشعار لازم يكون مسموح للتطبيق من إعدادات أندرويد؛ لو محظور، التطبيق بيقولك بالكلام إن الإشعارات محظورة، ومابيوعدكش إن التنبيه هيوصل.',
    keywords: ['تذكير', 'تنبيه', 'إشعار', 'صلاحية', 'إذن'],
  },
  {
    id: 'budgets',
    title: 'الميزانيات',
    answer:
      'الميزانية خطة صرف على بند في فترة: بتحدد المبلغ، والتطبيق بيقارنه باللي اتصرف فعلاً من الصندوق. التحذير بيظهر لما تعدّي البند، ومابيمنعش أي تسجيل.',
    keywords: ['ميزانية', 'بند', 'خطة', 'تحذير'],
  },
  {
    id: 'currencies',
    title: 'عملتين',
    answer:
      'الدفتر ليه عملة أساسية، وتقدر تشغّل عملات تانية وتحط سعر كل واحدة. المبالغ مابنجمعش عملتين في رقم واحد: كل عملة بتظهر في سطر لوحدها. التحويل من عملة لعملة بيتسجل «مصارفة» بتعدّل النقد في الدرج، ومابيتحسبش دخل ولا مصروف. لو سعر العملة عدّى 30 يوم، الشاشة بتقولك إنه قديم.',
    keywords: ['عملة', 'عملتين', 'سعر', 'صرف', 'مصارفة', 'تحويل'],
  },
  {
    id: 'audit',
    title: 'سجل التدقيق',
    answer:
      '«سجل التدقيق» خط زمني لكل إنشاء وتعديل وإلغاء في الصندوق والديون والميزانية والإعدادات والنسخ الاحتياطي، وفيه مين عملها وامتى وقبلها وبعدها.',
    keywords: ['سجل', 'تدقيق', 'تعديل', 'قبل', 'بعد'],
  },
  {
    id: 'trash',
    title: 'سلة المحذوفات',
    answer:
      'سلة المحذوفات هي التاب التاني في نفس الشاشة: كل صف اتراجع أو قيد اتلغى بيفضل فيها بأرقامه الأصلية ومرجعه، عشان تشوفه وتتأكد إنه مش محسوب في الحساب.',
    keywords: ['سلة', 'محذوفات', 'ملغي', 'مرتجع', 'إلغاء'],
  },
  {
    id: 'ask',
    title: 'شاشة السؤال',
    answer:
      'شاشة السؤال بتجاوب من دفترك بأرقام: الصندوق، والمصاريف، والديون، والميزانية، وآخر حركة. لما السؤال مش واضح بتقولك مش فاهم وبتقترح عليك أسئلة. مافيهاش شرح طريقة الاستخدام — الشرح هنا في المساعدة.',
    keywords: ['سؤال', 'اسأل', 'شات', 'بوت', 'أرقام'],
  },
  {
    id: 'search-help',
    title: 'البحث في المساعدة',
    answer: 'فوق قائمة المواضيع فيه خانة بحث: اكتب كلمة زي «نسخة» أو «قسط» وهيبتديلك الموضوع.',
    keywords: ['بحث', 'دور', 'لاقي'],
  },
];

/**
 * The topics that answer a search word: the title, the answer and the keywords all count, and the match ignores the
 * little differences in how Arabic is written (أ/ا, ة/ه, ى/ي) so a merchant's spelling finds the topic.
 */
export function topicsFor(raw: string): readonly HelpTopic[] {
  const needle = normalizeHelp(raw);
  if (needle === '') return HELP_TOPICS;
  return HELP_TOPICS.filter((topic) =>
    normalizeHelp(topic.title + ' ' + topic.answer + ' ' + topic.keywords.join(' ')).includes(needle),
  );
}

/** The same folding the rest of the app uses for Arabic: hamza, taa marbuta, alef maqsura and diacritics. */
export function normalizeHelp(text: string): string {
  return text
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[ؤئ]/g, 'ء')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}
