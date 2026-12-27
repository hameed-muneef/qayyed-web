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

/**
 * Which Arabic to listen in when the device does not carry the book's own dialect. The first Arabic in the device's
 * list is not the closest one: an emulator offered ar-IL first for a Yemeni book, and that is not what a Sanaa merchant
 * said. So each country names its neighbours in order, and the first of those the device carries wins.
 */
const FALLBACK_CHAIN: Readonly<Record<string, readonly string[]>> = {
  YE: ['ar-YE', 'ar-SA', 'ar-EG', 'ar'],
  SA: ['ar-SA', 'ar-AE', 'ar-EG', 'ar'],
  AE: ['ar-AE', 'ar-SA', 'ar-EG', 'ar'],
  OM: ['ar-OM', 'ar-SA', 'ar-AE', 'ar'],
  QA: ['ar-QA', 'ar-SA', 'ar-AE', 'ar'],
  KW: ['ar-KW', 'ar-SA', 'ar-AE', 'ar'],
  BH: ['ar-BH', 'ar-SA', 'ar-AE', 'ar'],
  EG: ['ar-EG', 'ar-SA', 'ar'],
  SD: ['ar-SD', 'ar-EG', 'ar-SA', 'ar'],
  JO: ['ar-JO', 'ar-SA', 'ar-EG', 'ar'],
  PS: ['ar-PS', 'ar-JO', 'ar-SA', 'ar-EG', 'ar'],
  LB: ['ar-LB', 'ar-SY', 'ar-JO', 'ar-SA', 'ar'],
  SY: ['ar-SY', 'ar-LB', 'ar-JO', 'ar-SA', 'ar'],
  IQ: ['ar-IQ', 'ar-SA', 'ar-JO', 'ar'],
  LY: ['ar-LY', 'ar-TN', 'ar-EG', 'ar-SA', 'ar'],
  TN: ['ar-TN', 'ar-LY', 'ar-MA', 'ar-EG', 'ar-SA', 'ar'],
  DZ: ['ar-DZ', 'ar-MA', 'ar-TN', 'ar-EG', 'ar-SA', 'ar'],
  MA: ['ar-MA', 'ar-DZ', 'ar-TN', 'ar-EG', 'ar-SA', 'ar'],
};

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
/** The closest Arabic the device carries for this country, in the order the country named its neighbours. */
function closestArabicFor(country: string | null, supported: readonly string[]): string | null {
  const find = (target: string): string | null =>
    supported.find((entry) => entry.toLowerCase() === target.toLowerCase()) ?? null;
  const code = (country ?? '').trim().toUpperCase();
  const chain = code === '' ? [] : (FALLBACK_CHAIN[code] ?? []);
  for (const candidate of chain) {
    const found = find(candidate);
    if (found !== null) return found;
  }
  // The chain ran out. Take the widest Arabic we trust rather than whatever the device happens to list first: an
  // emulator listed ar-IL first, and that is not a stand-in for any dialect we serve.
  const wide = find(DEFAULT_ARABIC_LOCALE) ?? find('ar');
  if (wide !== null) return wide;
  // Only when the book named no country we know is any Arabic better than a non-Arabic recognizer: there is no chain
  // to respect, and an Arabic merchant's speech deserves an Arabic ear.
  if (chain.length === 0) return supported.find((entry) => isArabic(entry)) ?? null;
  return null;
}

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
    // The device does not carry this dialect: take the closest neighbour it does carry, not whichever Arabic is listed
    // first.
    const arabic = closestArabicFor(input.country ?? null, supported);
    if (arabic !== null) {
      return {
        language: arabic,
        wanted,
        source: 'supported-dialect',
        fallbackFrom: wanted,
        supportedCount: supported.length,
      };
    }
    // Nothing Arabic the device carries: keep the dialect and let the recognizer answer for itself rather than
    // transcribing Arabic speech through an English recognizer.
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
  const arabic = closestArabicFor(input.country ?? null, supported);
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
/** True when the device actually answered the question of what it can listen in. */
export function hasRecognitionSupportList(supported: readonly string[] | null | undefined): boolean {
  return normalizeList(supported) !== null;
}

/**
 * The language the phone's own recognizer listens in.
 *
 * Same decision as `chooseRecognitionLocale`, with one rule added. Android 13 and newer do not answer the question of
 * what they can listen in, so on those phones the book's dialect cannot be checked before it is used. An unverified
 * ar-YE can make the phone's recognizer return nothing at all, and a merchant reads that as "voice does not work", so
 * when the device could not be asked, the widest Arabic it certainly carries is used and the fallback is reported. The
 * book's dialect is still used the moment the device confirms it carries it.
 */
export function chooseNativeRecognitionLocale(input: {
  readonly country?: string | null;
  readonly supported?: readonly string[] | null;
  readonly deviceLocale?: string | null;
}): RecognitionLocale {
  const choice = chooseRecognitionLocale(input);
  if (hasRecognitionSupportList(input.supported)) return choice;
  const deviceLocale = (input.deviceLocale ?? '').trim();
  const language = isArabic(deviceLocale) ? deviceLocale : DEFAULT_ARABIC_LOCALE;
  if (choice.language === language) return choice;
  return {
    language,
    wanted: choice.wanted,
    source: choice.wanted === null ? 'device' : 'supported-dialect',
    fallbackFrom: choice.wanted ?? null,
    supportedCount: null,
  };
}

/**
 * The languages to try, in order, when an attempt comes back with nothing: the language the device confirmed it
 * carries, then the widest Arabic, then the phone's own Arabic locale, then plain Arabic. Never empty, so a failed
 * attempt always has somewhere to go instead of ending in silence.
 */
export function recognitionLanguageChain(input: {
  readonly country?: string | null;
  readonly supported?: readonly string[] | null;
  readonly deviceLocale?: string | null;
}): readonly string[] {
  const first = chooseNativeRecognitionLocale(input);
  const deviceLocale = (input.deviceLocale ?? '').trim();
  const chain: string[] = [first.language];
  const push = (candidate: string | null | undefined): void => {
    const value = (candidate ?? '').trim();
    if (value === '' || !isArabic(value)) return;
    if (chain.some((entry) => entry.toLowerCase() === value.toLowerCase())) return;
    chain.push(value);
  };
  push(DEFAULT_ARABIC_LOCALE);
  push(deviceLocale);
  push('ar');
  return chain;
}
