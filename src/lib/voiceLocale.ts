/**
 * The language the recognizer listens in, decided in one place.
 *
 * The parser reads Arabic text; the text comes from the phone's recognizer, and a recognizer set to a Saudi locale
 * hears a Yemeni or Egyptian sentence through the wrong ear. So the language follows the book's country, which the
 * first run already collects, and it is narrowed to what the device actually offers before it is used.
 *
 * One function decides it, and both the engine choice and the recognizer configuration read that value, so the two can
 * never disagree.
 */

/** The dialect locale each book country asks for. A country outside this list falls back to the device locale. */
const COUNTRY_LOCALE: Readonly<Record<string, string>> = {
  YE: 'ar-YE',
  EG: 'ar-EG',
  SA: 'ar-SA',
  AE: 'ar-AE',
  OM: 'ar-OM',
  QA: 'ar-QA',
  KW: 'ar-KW',
  BH: 'ar-BH',
  JO: 'ar-JO',
  IQ: 'ar-IQ',
  SD: 'ar-SD',
  LY: 'ar-LY',
  DZ: 'ar-DZ',
  MA: 'ar-MA',
  TN: 'ar-TN',
  PS: 'ar-PS',
  LB: 'ar-LB',
  SY: 'ar-SY',
};

/** Said when the book names no country we know: the widest Arabic the recognizer is likely to carry. */
export const DEFAULT_ARABIC_LOCALE = 'ar-SA';

export type LocaleSource =
  /** The device offers exactly the dialect the book asks for. */
  | 'book-dialect'
  /** The device offers no such dialect, so the closest Arabic it does offer was used. */
  | 'supported-dialect'
  /** No country in the book: the device's own locale, when it is Arabic. */
  | 'device'
  /** Nothing usable was known: the default Arabic locale. */
  | 'default';

export interface RecognitionLocale {
  readonly language: string;
  /** The dialect the book asked for, before the device had its say. */
  readonly wanted: string | null;
  readonly source: LocaleSource;
  /** Set when the device could not offer `wanted`, so a fallback is visible instead of silent. */
  readonly fallbackFrom: string | null;
  /** How many languages the device reported, or null when it could not be asked. */
  readonly supportedCount: number | null;
}

/** The dialect locale a country asks for, or null when the country is unknown or empty. */
export function recognitionLocaleForCountry(country: string | null | undefined): string | null {
  const code = (country ?? '').trim().toUpperCase();
  if (code === '') return null;
  return COUNTRY_LOCALE[code] ?? null;
}

function isArabic(language: string): boolean {
  return language.toLowerCase() === 'ar' || language.toLowerCase().startsWith('ar-');
}

function normalizeList(supported: readonly string[] | null | undefined): readonly string[] | null {
  if (supported === null || supported === undefined) return null;
  const cleaned = supported
    .map((entry) => (typeof entry === 'string' ? entry.trim() : ''))
    .filter((entry) => entry !== '');
  return cleaned.length === 0 ? null : cleaned;
}

/**
 * The language to listen in: the book's dialect when the device has it, the closest Arabic the device does have when it
 * does not, and the device's own locale when the book never named a country. The fallback is reported, never silent.
 */
export function chooseRecognitionLocale(input: {
  readonly country?: string | null;
  /** What the device said it supports, or null when it could not be asked. */
  readonly supported?: readonly string[] | null;
  readonly deviceLocale?: string | null;
}): RecognitionLocale {
  const wanted = recognitionLocaleForCountry(input.country);
  const supported = normalizeList(input.supported);
  const deviceLocale = (input.deviceLocale ?? '').trim();

  if (supported === null) {
    // The device could not be asked (the browser's recognizer has no such call): use the dialect the book asks for.
    if (wanted !== null) {
      return { language: wanted, wanted, source: 'book-dialect', fallbackFrom: null, supportedCount: null };
    }
    if (isArabic(deviceLocale)) {
      return { language: deviceLocale, wanted, source: 'device', fallbackFrom: null, supportedCount: null };
    }
    return {
      language: DEFAULT_ARABIC_LOCALE,
      wanted,
      source: 'default',
      fallbackFrom: null,
      supportedCount: null,
    };
  }

  const find = (target: string): string | null =>
    supported.find((entry) => entry.toLowerCase() === target.toLowerCase()) ?? null;

  if (wanted !== null) {
    const exact = find(wanted);
    if (exact !== null) {
      return {
        language: exact,
        wanted,
        source: 'book-dialect',
        fallbackFrom: null,
        supportedCount: supported.length,
      };
    }
    // The device does not carry this dialect. Prefer another Arabic it does carry, then the generic «ar».
    const arabic = supported.find((entry) => isArabic(entry)) ?? null;
    if (arabic !== null) {
      return {
        language: arabic,
        wanted,
        source: 'supported-dialect',
        fallbackFrom: wanted,
        supportedCount: supported.length,
      };
    }
    const device = find(deviceLocale);
    if (device !== null) {
      return {
        language: device,
        wanted,
        source: 'device',
        fallbackFrom: wanted,
        supportedCount: supported.length,
      };
    }
    // Nothing Arabic and nothing matching the device: keep the dialect and let the recognizer answer for itself.
    return {
      language: wanted,
      wanted,
      source: 'book-dialect',
      fallbackFrom: wanted,
      supportedCount: supported.length,
    };
  }

  if (isArabic(deviceLocale)) {
    const device = find(deviceLocale);
    if (device !== null) {
      return {
        language: device,
        wanted,
        source: 'device',
        fallbackFrom: null,
        supportedCount: supported.length,
      };
    }
  }
  const arabic = supported.find((entry) => isArabic(entry)) ?? null;
  if (arabic !== null) {
    return {
      language: arabic,
      wanted,
      source: 'supported-dialect',
      fallbackFrom: null,
      supportedCount: supported.length,
    };
  }
  return {
    language: supported[0] ?? DEFAULT_ARABIC_LOCALE,
    wanted,
    source: 'default',
    fallbackFrom: null,
    supportedCount: supported.length,
  };
}

/** One short line for the log and for a test, so a fallback is visible rather than guessed at. */
export function describeRecognitionLocale(choice: RecognitionLocale): string {
  if (choice.fallbackFrom === null) return `recognizer: ${choice.language} (${choice.source})`;
  return `recognizer: ${choice.language} (${choice.source}, fell back from ${choice.fallbackFrom})`;
}
