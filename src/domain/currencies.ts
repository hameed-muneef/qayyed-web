/**
 * The currencies the app knows, and the number of decimal places each one's smallest unit sits at.
 *
 * Ported from core/domain/.../Currencies.kt of the Kotlin app. This is the one place the minor unit is
 * defined: every amount is an integer count of a currency's own smallest unit, so 12345 is 123.45 in a
 * two-decimal currency, 12.345 in a three-decimal one and 12345 in a zero-decimal one.
 *
 * A code this table does not know is treated as two decimals, which is what every amount in every book
 * written before this table meant. Use isKnown() to refuse a code you cannot scale.
 */

export const DEFAULT_EXPONENT = 2;

/** Widest exponent the app carries. More places than this cannot be added without changing Minor. */
export const MAX_EXPONENT = 4;

export interface Currency {
  readonly code: string;
  readonly nameAr: string;
  readonly short: string;
  readonly exponent: number;
}

const c = (code: string, nameAr: string, short: string, exponent: number): Currency => ({
  code,
  nameAr,
  short,
  exponent,
});

/** Arab and Gulf currencies first, then the world currencies a shop is paid in or quotes. */
export const CURRENCIES: readonly Currency[] = [
  c('YER', 'ريال يمني', 'ر.ي', 2),
  c('EGP', 'جنيه مصري', 'ج.م', 2),
  c('SAR', 'ريال سعودي', 'ر.س', 2),
  c('AED', 'درهم إماراتي', 'د.إ', 2),
  c('QAR', 'ريال قطري', 'ر.ق', 2),
  c('KWD', 'دينار كويتي', 'د.ك', 3),
  c('BHD', 'دينار بحريني', 'د.ب', 3),
  c('OMR', 'ريال عماني', 'ر.ع', 3),
  c('JOD', 'دينار أردني', 'د.أ', 3),
  c('IQD', 'دينار عراقي', 'د.ع', 3),
  c('LYD', 'دينار ليبي', 'د.ل', 3),
  c('TND', 'دينار تونسي', 'د.ت', 3),
  c('DZD', 'دينار جزائري', 'د.ج', 2),
  c('MAD', 'درهم مغربي', 'د.م', 2),
  c('SDG', 'جنيه سوداني', 'ج.س', 2),
  c('SYP', 'ليرة سورية', 'ل.س', 2),
  c('LBP', 'ليرة لبنانية', 'ل.ل', 2),
  c('MRU', 'أوقية موريتانية', 'أ.م', 2),
  c('SOS', 'شلن صومالي', 'ش.ص', 2),
  c('DJF', 'فرنك جيبوتي', 'ف.ج', 0),
  c('KMF', 'فرنك قمري', 'ف.ق', 0),
  c('TRY', 'ليرة تركية', 'ل.ت', 2),
  c('IRR', 'ريال إيراني', 'ر.إ', 2),
  c('PKR', 'روبية باكستانية', 'ر.ب', 2),
  c('INR', 'روبية هندية', '₹', 2),
  c('BDT', 'تاكا بنغلاديشي', '৳', 2),
  c('LKR', 'روبية سريلانكية', 'LKR', 2),
  c('NPR', 'روبية نيبالية', 'NPR', 2),
  c('AFN', 'أفغاني', '؋', 2),
  c('USD', 'دولار أمريكي', '$', 2),
  c('EUR', 'يورو', '€', 2),
  c('GBP', 'جنيه إسترليني', '£', 2),
  c('JPY', 'ين ياباني', '¥', 0),
  c('CNY', 'يوان صيني', 'يوان', 2),
  c('KRW', 'وون كوري جنوبي', '₩', 0),
  c('CAD', 'دولار كندي', 'C$', 2),
  c('AUD', 'دولار أسترالي', 'A$', 2),
  c('NZD', 'دولار نيوزيلندي', 'NZ$', 2),
  c('CHF', 'فرنك سويسري', 'CHF', 2),
];

const BY_CODE = new Map(CURRENCIES.map((cur) => [cur.code, cur]));

export function isKnown(code: string): boolean {
  return BY_CODE.has(code);
}

export function currencyOf(code: string): Currency | undefined {
  return BY_CODE.get(code);
}

/** The exponent of a currency, or DEFAULT_EXPONENT for a code the table does not know. */
export function exponentOf(code: string): number {
  return BY_CODE.get(code)?.exponent ?? DEFAULT_EXPONENT;
}
