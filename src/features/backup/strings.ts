/** Everything the backup and export screens say, in one typed object. */

import type { BackupRefusalCode } from './container';

export const s = {
  pageIntro: 'نسخة مشفّرة من الدفتر، واستعادة مُتحقَّق منها قبل الاستبدال، وتصدير للجداول.',

  stateTitle: 'آخر نسخة',
  stateNever: 'لم تُنشئ نسخة بعد.',
  stateToday: 'اليوم',
  stateDays: 'قبل',
  stateDay: 'يوم',
  stateDue: 'حان وقت نسخة جديدة.',
  stateOverdue: 'مرّ أسبوع بلا نسخة. اعمل واحدة الآن.',
  stateFileName: 'الملف',
  stateCount: 'عدد النسخ',

  exportTitle: 'نسخة مشفّرة',
  exportExplain: 'كلمة سر تفتح الملف، ومفتاح استرجاع يُعرض مرة واحدة. بدونهما لا يمكن فتح الملف.',
  password: 'كلمة السر',
  passwordRepeat: 'أعد كتابة كلمة السر',
  passwordShort: 'كلمة السر ٨ أحرف على الأقل.',
  passwordMismatch: 'كلمتا السر غير متطابقتين.',
  makeBackup: 'أنشئ النسخة',
  making: 'جارٍ التشفير…',
  made: 'نُزّلت النسخة. احفظها في مكان آمن.',

  recoveryTitle: 'مفتاح الاسترجاع',
  recoveryOnce: 'يُعرض مرة واحدة فقط. اكتبه في مكان آمن أو اطبعه: لا يمكن استخراجه من الملف بعد ذلك.',
  recoveryCopy: 'انسخ المفتاح',
  recoveryCopied: 'نُسخ.',
  recoveryAck: 'كتبت المفتاح في مكان آمن',

  restoreTitle: 'استعادة',
  restoreExplain: 'اختر ملف نسخة، افحصه، ثم استبدل الدفتر.',
  chooseFile: 'ملف النسخة (.qyb)',
  fileStores: 'جداول',
  fileRows: 'صفوف',
  fileDate: 'تاريخ النسخة',
  openWith: 'افتح بـ',
  withPassword: 'كلمة السر',
  withRecovery: 'مفتاح الاسترجاع',
  secretPassword: 'كلمة سر الملف',
  secretRecovery: 'مفتاح الاسترجاع',
  verify: 'افحص الملف',
  verifying: 'جارٍ الفحص…',
  verified: 'الملف سليم. راجع ما فيه قبل الاستبدال.',
  swapTitle: 'استبدال الدفتر',
  swapWarning: 'سيُستبدل الدفتر الحالي بما في الملف. يمكن التراجع ما دمت في هذه الشاشة.',
  swapConfirm: 'أفهم أن الدفتر الحالي سيُستبدل',
  swap: 'استبدل الدفتر',
  swapping: 'جارٍ الاستبدال…',
  swapped: 'استُبدل الدفتر.',
  undo: 'تراجع عن الاستعادة',
  undone: 'رجع الدفتر كما كان.',
  kotlinNote: 'ملف من تطبيق أندرويد لا يُقرأ هنا بعد: القراءة تحتاج عيّنة موثّقة أولًا.',

  exportTablesTitle: 'تصدير ومشاركة',
  exportTablesExplain: 'جدول CSV لكل جزء من الدفتر، والدفتر كله في ملف JSON.',
  download: 'نزّل',
  share: 'شارك',
  exportJson: 'صدّر الدفتر كله (JSON)',
  exportJsonWarning: 'ملف JSON غير مشفّر: من يفتحه يقرأ كل شيء. للنسخ الآمنة استخدم النسخة المشفّرة.',
  tables: 'الجداول',
  rows: 'صفوف',
  rowsOne: 'صف واحد',
  skipped: 'صفوف لم تُقرأ',
  exported: 'جاهز.',
  unreadableWarning: 'جداول تالفة لن تدخل النسخة:',
  noTables: 'لا توجد جداول بعد. سجّل حركة أولًا.',

  eraseTitle: 'حذف كل البيانات',
  eraseExplain: 'يمسح كل ما في هذا الجهاز: الدفتر والإعدادات والقفل. لا رجعة بعد هذا.',
  eraseWord: 'اكتب كلمة «حذف» للتأكيد',
  erase: 'احذف نهائيًا',
  eraseWrong: 'اكتب الكلمة كما هي: حذف',
  erased: 'حُذفت كل البيانات.',
} as const;

export const refusal: Record<BackupRefusalCode, string> = {
  'weak-password': 'كلمة السر ٨ أحرف على الأقل.',
  'too-large': 'الملف أكبر من الحد المسموح.',
  'bad-magic': 'هذا الملف ليس نسخة من هذا التطبيق.',
  'bad-version': 'صيغة الملف أحدث من هذا الإصدار من التطبيق.',
  'bad-header': 'رأس الملف تالف.',
  truncated: 'الملف ناقص أو لم يكتمل تنزيله.',
  'no-wrap': 'لا يوجد مفتاح لهذا الملف.',
  'wrong-password': 'كلمة السر غير صحيحة.',
  'wrong-recovery-key': 'مفتاح الاسترجاع غير صحيح.',
  'bad-digest': 'الملف تغيّر أو تلف. لم يُستعد شيء.',
  'bad-payload': 'ما في الملف ليس دفترًا سليمًا.',
  'too-many-stores': 'الملف يحمل جداول أكثر من الحد.',
  'crypto-unavailable': 'التشفير غير متاح في هذا المتصفح.',
  'empty-payload': 'لا يوجد ما يُنسخ: الدفتر فارغ.',
};

/** "1 صف واحد" reads as Arabic; "1 صفوف" does not. */
export function rowsText(count: number): string {
  return count === 1 ? s.rowsOne : String(count) + ' ' + s.rows;
}
