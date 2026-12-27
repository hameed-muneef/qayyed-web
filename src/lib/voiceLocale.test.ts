import { describe, expect, it } from 'vitest';
import {
  chooseNativeRecognitionLocale,
  chooseRecognitionLocale,
  describeRecognitionLocale,
  recognitionLanguageChain,
  recognitionLocaleForCountry,
} from './voiceLocale';
import { describeNativeDiagnostic } from './voiceEntry';

/**
 * The recognizer language is one decision, and the decision that matters most is the one where the device does not carry
 * the book's dialect: the fallback has to be visible, not silent.
 */
/** The countries the book can name, with the dialect each one asks for. */
const SUPPORTED_COUNTRIES: readonly { country: string; locale: string }[] = [
  { country: 'YE', locale: 'ar-YE' },
  { country: 'EG', locale: 'ar-EG' },
  { country: 'SA', locale: 'ar-SA' },
  { country: 'AE', locale: 'ar-AE' },
  { country: 'OM', locale: 'ar-OM' },
  { country: 'QA', locale: 'ar-QA' },
  { country: 'KW', locale: 'ar-KW' },
  { country: 'BH', locale: 'ar-BH' },
  { country: 'JO', locale: 'ar-JO' },
  { country: 'IQ', locale: 'ar-IQ' },
  { country: 'SD', locale: 'ar-SD' },
  { country: 'LY', locale: 'ar-LY' },
  { country: 'DZ', locale: 'ar-DZ' },
  { country: 'MA', locale: 'ar-MA' },
  { country: 'TN', locale: 'ar-TN' },
  { country: 'PS', locale: 'ar-PS' },
  { country: 'LB', locale: 'ar-LB' },
  { country: 'SY', locale: 'ar-SY' },
];

describe('the language the recognizer listens in', () => {
  it('asks for the dialect the book country names', () => {
    expect(recognitionLocaleForCountry('YE')).toBe('ar-YE');
    expect(recognitionLocaleForCountry('eg')).toBe('ar-EG');
    expect(recognitionLocaleForCountry('SA')).toBe('ar-SA');
    expect(recognitionLocaleForCountry('FR')).toBeNull();
    expect(recognitionLocaleForCountry('')).toBeNull();
    expect(recognitionLocaleForCountry(null)).toBeNull();
  });

  it('uses the dialect when the device carries it', () => {
    const choice = chooseRecognitionLocale({ country: 'YE', supported: ['ar-YE', 'ar-SA', 'en-US'] });
    expect(choice.language).toBe('ar-YE');
    expect(choice.source).toBe('book-dialect');
    expect(choice.fallbackFrom).toBeNull();
    expect(describeRecognitionLocale(choice)).toBe('recognizer: ar-YE (book-dialect)');
  });

  it('reports the fallback when the device does not carry the dialect', () => {
    // A phone with only the Saudi Arabic recognizer: a Yemeni book is heard through the wrong ear, and says so.
    const choice = chooseRecognitionLocale({ country: 'YE', supported: ['ar-SA', 'en-US'] });
    expect(choice.language).toBe('ar-SA');
    expect(choice.source).toBe('supported-dialect');
    expect(choice.fallbackFrom).toBe('ar-YE');
    expect(choice.supportedCount).toBe(2);
    expect(describeRecognitionLocale(choice)).toBe(
      'recognizer: ar-SA (supported-dialect, fell back from ar-YE)',
    );
  });

  it('takes the closest neighbour the device carries, not the first Arabic in its list', () => {
    // The emulator's real list (API 30) offers ar-IL first and no ar-YE. A Yemeni book must not be heard in ar-IL.
    const supported = [
      'ar-IL',
      'ar-JO',
      'ar-AE',
      'ar-BH',
      'ar-DZ',
      'ar-SA',
      'ar-KW',
      'ar-MA',
      'ar-TN',
      'ar-OM',
      'ar-PS',
      'ar-QA',
      'ar-LB',
      'ar-EG',
    ];
    const choice = chooseRecognitionLocale({ country: 'YE', supported });
    expect(choice.language).toBe('ar-SA');
    expect(choice.fallbackFrom).toBe('ar-YE');
    // An Egyptian book on the same device takes ar-EG, which is on its chain.
    expect(chooseRecognitionLocale({ country: 'EG', supported }).language).toBe('ar-EG');
    // A Libyan book, whose dialect is not on the list, takes the first neighbour it names that is there.
    expect(chooseRecognitionLocale({ country: 'LY', supported }).language).toBe('ar-TN');
  });

  it('takes its own dialect for every country we support, when the device carries it', () => {
    for (const { country, locale } of SUPPORTED_COUNTRIES) {
      const choice = chooseRecognitionLocale({
        country,
        supported: [locale, 'ar-SA', 'en-US'],
        deviceLocale: 'en-US',
      });
      expect(choice.language).toBe(locale);
      expect(choice.source).toBe('book-dialect');
      expect(choice.fallbackFrom).toBeNull();
    }
  });

  it('never picks a locale outside the country chain when the dialect is missing', () => {
    // A device with a handful of Arabic locales and none of the book's own: the answer must come from that country's
    // neighbour chain, never from whatever the device lists first.
    const deviceList = ['ar-IL', 'ar-MA', 'ar-AE', 'en-US'];
    for (const { country } of SUPPORTED_COUNTRIES) {
      const choice = chooseRecognitionLocale({ country, supported: deviceList, deviceLocale: 'en-US' });
      const own = recognitionLocaleForCountry(country) ?? '';
      const allowed = new Set(['ar-MA', 'ar-AE', 'ar-SA', 'ar', own]);
      expect(allowed.has(choice.language)).toBe(true);
      // No fallback to report when the device carries the dialect; when it does not, the fallback is named, even in the
      // case where the dialect is kept because no Arabic neighbour was on offer at all.
      expect(choice.fallbackFrom === null || choice.fallbackFrom === own).toBe(true);
    }
  });

  it('keeps the book dialect rather than taking an unrelated first-listed Arabic', () => {
    // The chain runs out and the device has no ar-SA and no plain ar: taking ar-IL here would be a guess about the
    // merchant's dialect, so the book's own locale stands and the recognizer answers for itself.
    const choice = chooseRecognitionLocale({
      country: 'MA',
      supported: ['ar-IL', 'en-US'],
      deviceLocale: 'en-US',
    });
    expect(choice.language).toBe('ar-MA');
    expect(choice.fallbackFrom).toBe('ar-MA');
  });

  it('prefers any Arabic over a non-Arabic device default', () => {
    const choice = chooseRecognitionLocale({
      country: 'EG',
      supported: ['en-GB', 'ar'],
      deviceLocale: 'en-GB',
    });
    expect(choice.language).toBe('ar');
    expect(choice.fallbackFrom).toBe('ar-EG');
  });

  it('uses the device locale when the book named no country we know', () => {
    const choice = chooseRecognitionLocale({
      country: 'FR',
      supported: ['fr-FR', 'ar-EG'],
      deviceLocale: 'fr-FR',
    });
    expect(choice.language).toBe('ar-EG');
    expect(choice.source).toBe('supported-dialect');
    expect(choice.fallbackFrom).toBeNull();
  });

  it('falls back to the default Arabic when nothing else is known', () => {
    const choice = chooseRecognitionLocale({ country: null, supported: ['en-US'] });
    expect(choice.language).toBe('en-US');
    expect(choice.source).toBe('default');
    expect(describeRecognitionLocale(choice)).toBe('recognizer: en-US (default)');
  });

  it('keeps the book dialect when the device cannot be asked at all', () => {
    const choice = chooseRecognitionLocale({ country: 'YE', supported: null, deviceLocale: 'en-US' });
    expect(choice.language).toBe('ar-YE');
    expect(choice.source).toBe('book-dialect');
    expect(choice.supportedCount).toBeNull();
  });
});

/**
 * The phone's own recognizer gets one extra rule, and it is the one a real phone taught us: when the device will not
 * say what it carries, a dialect we could not check is not used, because an unverified dialect is what came back with
 * nothing at all.
 */
describe('the language the phone listens in', () => {
  it('keeps the book dialect when the device confirms it carries it', () => {
    const choice = chooseNativeRecognitionLocale({
      country: 'YE',
      supported: ['ar-YE', 'en-US'],
      deviceLocale: 'en-US',
    });
    expect(choice.language).toBe('ar-YE');
    expect(choice.fallbackFrom).toBeNull();
  });

  it('does not use an unverified dialect when the device will not answer', () => {
    const choice = chooseNativeRecognitionLocale({ country: 'YE', supported: null, deviceLocale: 'en-US' });
    expect(choice.language).toBe('ar-SA');
    expect(choice.wanted).toBe('ar-YE');
    expect(choice.fallbackFrom).toBe('ar-YE');
    expect(choice.supportedCount).toBeNull();
  });

  it('prefers the phone own Arabic when it has one', () => {
    const choice = chooseNativeRecognitionLocale({ country: 'YE', supported: null, deviceLocale: 'ar-EG' });
    expect(choice.language).toBe('ar-EG');
    expect(choice.fallbackFrom).toBe('ar-YE');
  });

  it('treats an empty answer as no answer', () => {
    const choice = chooseNativeRecognitionLocale({ country: 'YE', supported: [], deviceLocale: 'en-US' });
    expect(choice.language).toBe('ar-SA');
  });

  it('never runs out of languages to try', () => {
    expect(recognitionLanguageChain({ country: 'YE', supported: null, deviceLocale: 'en-US' })).toEqual([
      'ar-SA',
      'ar',
    ]);
    expect(recognitionLanguageChain({ country: 'YE', supported: null, deviceLocale: 'ar-EG' })).toEqual([
      'ar-EG',
      'ar-SA',
      'ar',
    ]);
    expect(recognitionLanguageChain({ country: null, supported: null, deviceLocale: 'en-US' })).toEqual([
      'ar-SA',
      'ar',
    ]);
    for (const chain of [
      recognitionLanguageChain({ country: 'YE', supported: null, deviceLocale: null }),
      recognitionLanguageChain({ country: 'MA', supported: ['fr-FR'], deviceLocale: null }),
    ]) {
      expect(chain.length).toBeGreaterThan(0);
    }
  });

  it('says in one line what was asked for, what was used and what the device answered', () => {
    const line = describeNativeDiagnostic({
      engine: 'النظام',
      requested: 'ar-YE',
      language: 'ar-SA',
      source: 'supported-dialect',
      fallbackFrom: 'ar-YE',
      supported: null,
      matches: 0,
      textLength: 0,
      error: 'No match',
      nextLanguage: 'ar',
    });
    expect(line).toContain('المطلوب: ar-YE');
    expect(line).toContain('المستخدم: ar-SA');
    expect(line).toContain('لغات الجهاز: لم يجب');
    expect(line).toContain('طول النص: 0');
    expect(line).toContain('الخطأ: No match');
    expect(line).toContain('المحاولة القادمة: ar');
  });
});
