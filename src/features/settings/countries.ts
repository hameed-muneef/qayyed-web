/**
 * The countries a book can be opened in, and the currency each one starts in.
 *
 * The country is not decoration: it picks the book's first currency, and it is what a merchant answers when
 * the app asks "where do you sell". The list is the Arab countries the Kotlin app shipped plus the places a
 * merchant may be paid from, and "بلد آخر" for everything else, which starts in USD and is edited by hand.
 */

export interface Country {
  readonly code: string;
  readonly nameAr: string;
  readonly currency: string;
}

export const COUNTRIES: readonly Country[] = [
  { code: 'EG', nameAr: 'مصر', currency: 'EGP' },
  { code: 'YE', nameAr: 'اليمن', currency: 'YER' },
  { code: 'SA', nameAr: 'السعودية', currency: 'SAR' },
  { code: 'AE', nameAr: 'الإمارات', currency: 'AED' },
  { code: 'QA', nameAr: 'قطر', currency: 'QAR' },
  { code: 'KW', nameAr: 'الكويت', currency: 'KWD' },
  { code: 'BH', nameAr: 'البحرين', currency: 'BHD' },
  { code: 'OM', nameAr: 'عُمان', currency: 'OMR' },
  { code: 'JO', nameAr: 'الأردن', currency: 'JOD' },
  { code: 'PS', nameAr: 'فلسطين', currency: 'JOD' },
  { code: 'IQ', nameAr: 'العراق', currency: 'IQD' },
  { code: 'LY', nameAr: 'ليبيا', currency: 'LYD' },
  { code: 'TN', nameAr: 'تونس', currency: 'TND' },
  { code: 'DZ', nameAr: 'الجزائر', currency: 'DZD' },
  { code: 'MA', nameAr: 'المغرب', currency: 'MAD' },
  { code: 'SD', nameAr: 'السودان', currency: 'SDG' },
  { code: 'SY', nameAr: 'سوريا', currency: 'SYP' },
  { code: 'LB', nameAr: 'لبنان', currency: 'LBP' },
  { code: 'MR', nameAr: 'موريتانيا', currency: 'MRU' },
  { code: 'SO', nameAr: 'الصومال', currency: 'SOS' },
  { code: 'DJ', nameAr: 'جيبوتي', currency: 'DJF' },
  { code: 'KM', nameAr: 'جزر القمر', currency: 'KMF' },
  { code: 'TR', nameAr: 'تركيا', currency: 'TRY' },
  { code: 'OTHER', nameAr: 'بلد آخر', currency: 'USD' },
];

const BY_CODE = new Map(COUNTRIES.map((country) => [country.code, country]));

export function countryOf(code: string): Country | undefined {
  return BY_CODE.get(code);
}

/** The currency a country starts in, or '' when the country is not in the list. */
export function currencyForCountry(code: string): string {
  return BY_CODE.get(code)?.currency ?? '';
}

export function countryName(code: string): string {
  return BY_CODE.get(code)?.nameAr ?? code;
}
