/**
 * Arabic Tafqeet (التفقيط العربي) for integer `Minor` monetary amounts.
 *
 * Converts any integer `Minor` value + ISO currency code into formal Arabic words suitable for
 * official account statements, receipts, and printed financial reports. Strictly integer division
 * and modulo — zero floating-point arithmetic on amounts.
 */

import { exponentOf } from '../../domain/currencies';
import type { Minor } from '../../domain/money';

interface CurrencyWords {
  readonly singular: string;
  readonly dual: string;
  readonly plural: string;
  readonly accusative: string;
  readonly subSingular?: string;
  readonly subDual?: string;
  readonly subPlural?: string;
  readonly subAccusative?: string;
  readonly feminine?: boolean;
  readonly subFeminine?: boolean;
}

const CURRENCY_WORDS: Readonly<Record<string, CurrencyWords>> = {
  YER: {
    singular: 'ريال يمني',
    dual: 'ريالان يمنيان',
    plural: 'ريالات يمنية',
    accusative: 'ريالاً يمنياً',
    subSingular: 'فلس',
    subDual: 'فلسان',
    subPlural: 'فلوس',
    subAccusative: 'فلساً',
  },
  SAR: {
    singular: 'ريال سعودي',
    dual: 'ريالان سعوديان',
    plural: 'ريالات سعودية',
    accusative: 'ريالاً سعودياً',
    subSingular: 'هللة',
    subDual: 'هللتان',
    subPlural: 'هللات',
    subAccusative: 'هللة',
    subFeminine: true,
  },
  USD: {
    singular: 'دولار أمريكي',
    dual: 'دولاران أمريكيان',
    plural: 'دولارات أمريكية',
    accusative: 'دولاراً أمريكياً',
    subSingular: 'سنت',
    subDual: 'سنتان',
    subPlural: 'سنتات',
    subAccusative: 'سنتاً',
  },
  EUR: {
    singular: 'يورو',
    dual: 'يورو',
    plural: 'يورو',
    accusative: 'يورو',
    subSingular: 'سنت',
    subDual: 'سنتان',
    subPlural: 'سنتات',
    subAccusative: 'سنتاً',
  },
  AED: {
    singular: 'درهم إماراتي',
    dual: 'درهمان إماراتيان',
    plural: 'دراهم إماراتية',
    accusative: 'درهماً إماراتياً',
    subSingular: 'فلس',
    subDual: 'فلسان',
    subPlural: 'فلوس',
    subAccusative: 'فلساً',
  },
  QAR: {
    singular: 'ريال قطري',
    dual: 'ريالان قطريان',
    plural: 'ريالات قطرية',
    accusative: 'ريالاً قطرياً',
    subSingular: 'درهم',
    subDual: 'درهمان',
    subPlural: 'دراهم',
    subAccusative: 'درهماً',
  },
  KWD: {
    singular: 'دينار كويتي',
    dual: 'ديناران كويتيان',
    plural: 'دنانير كويتية',
    accusative: 'ديناراً كويتياً',
    subSingular: 'فلس',
    subDual: 'فلسان',
    subPlural: 'فلوس',
    subAccusative: 'فلساً',
  },
  OMR: {
    singular: 'ريال عماني',
    dual: 'ريالان عمانيان',
    plural: 'ريالات عمانية',
    accusative: 'ريالاً عمانياً',
    subSingular: 'بيسة',
    subDual: 'بيستان',
    subPlural: 'بيسات',
    subAccusative: 'بيسة',
    subFeminine: true,
  },
  BHD: {
    singular: 'دينار بحريني',
    dual: 'ديناران بحرينيان',
    plural: 'دنانير بحرينية',
    accusative: 'ديناراً بحرينياً',
    subSingular: 'فلس',
    subDual: 'فلسان',
    subPlural: 'فلوس',
    subAccusative: 'فلساً',
  },
  JOD: {
    singular: 'دينار أردني',
    dual: 'ديناران أردنيان',
    plural: 'دنانير أردنية',
    accusative: 'ديناراً أردنياً',
    subSingular: 'قرش',
    subDual: 'قرشان',
    subPlural: 'قروش',
    subAccusative: 'قرشاً',
  },
  EGP: {
    singular: 'جنيه مصري',
    dual: 'جنيهان مصريان',
    plural: 'جنيهات مصرية',
    accusative: 'جنيهاً مصرياً',
    subSingular: 'قرش',
    subDual: 'قرشان',
    subPlural: 'قروش',
    subAccusative: 'قرشاً',
  },
  GBP: {
    singular: 'جنيه إسترليني',
    dual: 'جنيهان إسترلينيان',
    plural: 'جنيهات إسترلينية',
    accusative: 'جنيهاً إسترلينياً',
    subSingular: 'بنس',
    subDual: 'بنسان',
    subPlural: 'بنسات',
    subAccusative: 'بنساً',
  },
};

const ONES_M = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة'] as const;
const ONES_F = ['', 'واحدة', 'اثنتان', 'ثلاث', 'أربع', 'خمس', 'ست', 'سبع', 'ثماني', 'تسع'] as const;
const TEENS_M = [
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر',
] as const;
const TEENS_F = [
  'عشر',
  'إحدى عشرة',
  'اثنتا عشرة',
  'ثلاث عشرة',
  'أربع عشرة',
  'خمس عشرة',
  'ست عشرة',
  'سبع عشرة',
  'ثماني عشرة',
  'تسع عشرة',
] as const;
const TENS = ['', 'عشرة', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'] as const;
const HUNDREDS = [
  '',
  'مائة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة',
] as const;

function underThousandToArabic(n: number, feminine: boolean): string {
  const parts: string[] = [];
  const h = Math.floor(n / 100);
  const rem = n % 100;
  if (h > 0) parts.push(HUNDREDS[h] ?? '');

  if (rem > 0) {
    if (rem < 10) {
      parts.push((feminine ? ONES_F[rem] : ONES_M[rem]) ?? '');
    } else if (rem < 20) {
      parts.push((feminine ? TEENS_F[rem - 10] : TEENS_M[rem - 10]) ?? '');
    } else {
      const ones = rem % 10;
      const tens = Math.floor(rem / 10);
      if (ones > 0) {
        parts.push(`${(feminine ? ONES_F[ones] : ONES_M[ones]) ?? ''} و${TENS[tens] ?? ''}`);
      } else {
        parts.push(TENS[tens] ?? '');
      }
    }
  }
  return parts.filter((p) => p !== '').join(' و');
}

export function integerToArabicWords(value: number, feminine = false): string {
  const n = Math.floor(Math.abs(value));
  if (n === 0) return 'صفر';
  if (n >= 1_000_000_000_000) return String(n);

  const billions = Math.floor(n / 1_000_000_000);
  const millions = Math.floor((n % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1_000);
  const rest = n % 1_000;

  const parts: string[] = [];

  if (billions > 0) {
    if (billions === 1) parts.push('مليار');
    else if (billions === 2) parts.push('ملياران');
    else if (billions >= 3 && billions <= 10) parts.push(`${underThousandToArabic(billions, false)} مليارات`);
    else parts.push(`${underThousandToArabic(billions, false)} مليار`);
  }

  if (millions > 0) {
    if (millions === 1) parts.push('مليون');
    else if (millions === 2) parts.push('مليونان');
    else if (millions >= 3 && millions <= 10) parts.push(`${underThousandToArabic(millions, false)} ملايين`);
    else parts.push(`${underThousandToArabic(millions, false)} مليون`);
  }

  if (thousands > 0) {
    if (thousands === 1) parts.push('ألف');
    else if (thousands === 2) parts.push('ألفان');
    else if (thousands >= 3 && thousands <= 10) parts.push(`${underThousandToArabic(thousands, false)} آلاف`);
    else parts.push(`${underThousandToArabic(thousands, false)} ألف`);
  }

  if (rest > 0) {
    parts.push(underThousandToArabic(rest, feminine));
  }

  return parts.join(' و');
}

function attachUnit(
  count: number,
  unit: {
    readonly singular: string;
    readonly dual: string;
    readonly plural: string;
    readonly accusative: string;
    readonly feminine: boolean;
  },
): string {
  if (count === 0) return `صفر ${unit.singular}`;
  if (count === 1) return unit.singular;
  if (count === 2) return unit.dual;
  const mod100 = count % 100;
  const words = integerToArabicWords(count, unit.feminine);
  if (mod100 >= 3 && mod100 <= 10) return `${words} ${unit.plural}`;
  if (mod100 >= 11 && mod100 <= 99) return `${words} ${unit.accusative}`;
  return `${words} ${unit.singular}`;
}

/**
 * Convert an integer `Minor` amount and currency code into formal Arabic Tafqeet words.
 * Example: `amountInArabicWords(150000 as Minor, 'YER')` -> `"مائة وخمسون ألف ريال يمني فقط لا غير"`
 */
export function amountInArabicWords(amountMinor: Minor | number, currencyCode: string): string {
  const code = currencyCode.toUpperCase();
  const exp = exponentOf(code);
  let factor = 1;
  for (let i = 0; i < exp; i += 1) factor *= 10;

  const negative = amountMinor < 0;
  const absMinor = Math.round(Math.abs(Number(amountMinor)));
  const major = Math.floor(absMinor / factor);
  const sub = absMinor % factor;

  const meta: CurrencyWords = CURRENCY_WORDS[code] ?? {
    singular: code,
    dual: code,
    plural: code,
    accusative: code,
  };

  if (major === 0 && sub === 0) {
    return `صفر ${meta.singular} لا غير`;
  }

  const pieces: string[] = [];
  if (major > 0) {
    pieces.push(
      attachUnit(major, {
        singular: meta.singular,
        dual: meta.dual,
        plural: meta.plural,
        accusative: meta.accusative,
        feminine: meta.feminine === true,
      }),
    );
  }
  if (sub > 0 && meta.subSingular !== undefined) {
    pieces.push(
      attachUnit(sub, {
        singular: meta.subSingular,
        dual: meta.subDual ?? meta.subSingular,
        plural: meta.subPlural ?? meta.subSingular,
        accusative: meta.subAccusative ?? meta.subSingular,
        feminine: meta.subFeminine === true,
      }),
    );
  }

  const prefix = negative ? 'سالب ' : '';
  return `${prefix}${pieces.join(' و')} فقط لا غير`;
}
