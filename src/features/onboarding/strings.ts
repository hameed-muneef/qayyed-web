/**
 * Everything the first-run screens say. Feature-local copy, as the contract asks: the shell's words come from
 * src/i18n, and these are ours.
 *
 * The refusal lines are keyed by the settings decision's own reasons, so a refusal is shown as a sentence and
 * never as a code.
 */

import type { SettingsRefusal } from '../settings/public';

export const s = {
  title: 'البداية',
  stepOf: (step: number): string => 'الخطوة ' + String(step) + ' من ٣',

  welcomeTitle: 'أهلًا بك في قيّد',
  welcomeBody: 'دفتر حسابات للتاجر الصغير: ديون العملاء والموردين، والصندوق، والميزانيات. كل شيء على جهازك.',
  welcomeStart: 'ابدأ',
  welcomeBackup: 'عندي نسخة احتياطية',
  welcomeBackupNote:
    'هذا الزر يفتح شاشة النسخة الاحتياطية. استعادة نسخة قديمة ليست جزءًا من هذه الشاشة بعد، فلا تعتمد عليها الآن.',

  modeTitle: 'أي دفتر تريد أن تفتح؟',
  modeBody: 'تختار مرة واحدة الآن، ويمكنك تغييرها من الإعدادات قبل أن تسمّي الدفتر.',
  modeBusiness: 'دفتر تجاري',
  modeBusinessBody: 'لمحل أو نشاط: عملاء وموردون، صندوق، وميزانية المحل.',
  modePersonal: 'دفتر شخصي',
  modePersonalBody: 'لبيتك ومصروفك: ديونك مع الناس، وميزانية البيت.',

  identityTitle: 'بيانات الدفتر',
  identityBody: 'ثلاثة حقول: الاسم، والبلد، وعملة الدفتر. لا شيء يُحفظ حتى تكتمل الثلاثة.',
  nameBusiness: 'اسم المتجر',
  namePersonal: 'اسم الدفتر',
  nameMissing: 'اكتب الاسم.',
  nameHint: 'حتى ٦٠ حرفًا.',
  country: 'البلد',
  countryChoose: '— اختر البلد —',
  countryMissing: 'اختر البلد.',
  currency: 'عملة الدفتر',
  currencyChoose: '— اختر العملة —',
  currencyMissing: 'اختر عملة الدفتر.',
  submit: 'افتح الدفتر',
  back: 'رجوع',

  doneTitle: 'الدفتر جاهز',
  doneBody: 'حُفظت بيانات الدفتر. من هنا تبدأ: الرئيسية للحركات، والإعدادات لما تريد تغييره.',
  doneName: 'الاسم',
  doneMode: 'نوع الدفتر',
  doneCountry: 'البلد',
  doneCurrency: 'العملة',
  doneHome: 'إلى الرئيسية',
  doneSettings: 'الإعدادات',
  doneBackupNote: 'النسخة الاحتياطية والاستعادة في الإعدادات ← النسخ الاحتياطي.',

  alreadyTitle: 'الدفتر مفتوح بالفعل',
  alreadyBody:
    'هذا الجهاز عليه دفتر مسمّى، فلا تعرض هذه الشاشة البداية مرة أخرى. لتغيير البيانات افتح الإعدادات.',
  alreadyHome: 'إلى الرئيسية',
  alreadySettings: 'افتح الإعدادات',

  saved: 'حُفظت بيانات الدفتر.',
  modeBusinessShort: 'تجاري',
  modePersonalShort: 'شخصي',
} as const;

/** One Arabic sentence per refusal the first run can hit. */
export const refusal: Record<SettingsRefusal, string> = {
  'name-empty': 'اكتب اسم الدفتر.',
  'name-too-long': 'الاسم أطول من ٦٠ حرفًا.',
  'name-control': 'الاسم فيه محارف غير مرئية. امسحها وأعد الكتابة.',
  'registry-shape': 'رقم السجل التجاري غير مقبول.',
  'country-unknown': 'اختر البلد من القائمة.',
  'currency-unknown': 'اختر عملة من القائمة.',
  'currency-not-on': 'هذه العملة غير مفعّلة في الدفتر.',
  'currency-is-base': 'عملة الدفتر لا تُطفأ.',
  'currency-already-on': 'هذه العملة مفعّلة أصلًا.',
  'decimals-out-of-range': 'عدد الخانات غير مسموح لهذه العملة.',
  'rate-shape': 'سعر الصرف غير صالح.',
  'rate-zero': 'سعر الصرف يجب أن يكون أكبر من صفر.',
  'rate-too-large': 'سعر الصرف أكبر من الحد المسموح.',
  'rate-is-base': 'عملة العرض لا تحتاج سعرًا.',
  'rate-date-shape': 'تاريخ السعر غير صحيح.',
  'rate-date-future': 'لا يُقبل تاريخ سعر في المستقبل.',
  'rate-missing': 'لا يوجد سعر لهذه العملة.',
  'amount-too-large': 'المبلغ أكبر من الحد المسموح.',
  'time-shape': 'الوقت غير صحيح. اكتبه مثل ٠٧:٣٠.',
  'font-scale': 'حجم الخط غير معروف.',
  'mode-unknown': 'نوع الدفتر غير معروف.',
  'pin-shape': 'الرمز يجب أن يكون أرقامًا فقط.',
  'pin-repeat': 'الرمزان غير متطابقين.',
  'pin-weak': 'الرمز قصير أو سهل. اختر رمزًا أصعب.',
  'pin-missing': 'لا يوجد رمز محفوظ.',
  'pin-wrong': 'الرمز غير صحيح.',
  'pin-locked': 'القفل مؤقت بعد محاولات خاطئة. انتظر قليلًا.',
};

/** The field a refusal belongs to, so the reason appears where the merchant can fix it. */
export type Field = 'name' | 'country' | 'currency' | 'mode' | 'none';

export function fieldOf(reason: SettingsRefusal): Field {
  if (reason === 'name-empty' || reason === 'name-too-long' || reason === 'name-control') return 'name';
  if (reason === 'country-unknown') return 'country';
  if (reason === 'currency-unknown' || reason === 'currency-not-on') return 'currency';
  if (reason === 'mode-unknown') return 'mode';
  return 'none';
}
