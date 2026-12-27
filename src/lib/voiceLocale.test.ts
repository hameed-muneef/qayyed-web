import { describe, expect, it } from 'vitest';
import {
  chooseRecognitionLocale,
  describeRecognitionLocale,
  recognitionLocaleForCountry,
} from './voiceLocale';

/**
 * The recognizer language is one decision, and the decision that matters most is the one where the device does not carry
 * the book's dialect: the fallback has to be visible, not silent.
 */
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
