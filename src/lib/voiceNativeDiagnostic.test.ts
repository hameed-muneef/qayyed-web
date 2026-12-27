import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The phone's own recognizer, driven through a fake plugin.
 *
 * The report from the real phone was "the recording happened and nothing came of it, with no error anywhere". These
 * tests hold the three places that used to produce exactly that: a device that never answers what it carries, a result
 * that comes back empty, and an error that was swallowed into one generic sentence.
 */
const plugin = {
  checkPermissions: vi.fn(async (): Promise<{ speechRecognition: string }> => ({
    speechRecognition: 'granted',
  })),
  requestPermissions: vi.fn(async (): Promise<{ speechRecognition: string }> => ({
    speechRecognition: 'granted',
  })),
  available: vi.fn(async (): Promise<{ available: boolean }> => ({ available: true })),
  getSupportedLanguages: vi.fn(async (): Promise<{ languages: unknown[] }> => ({
    languages: ['en-US', 'ar-SA'],
  })),
  start: vi.fn(async (): Promise<{ matches?: string[] }> => ({ matches: ['صرفت 500 ريال بنزين'] })),
  stop: vi.fn(async (): Promise<void> => undefined),
};

vi.mock('@capacitor-community/speech-recognition', () => ({ SpeechRecognition: plugin }));

const entry = await import('./voiceEntry');

describe("the phone's recognizer", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    entry.resetRecognitionLanguagesCache();
    entry.clearVoiceLanguageFallback();
    plugin.checkPermissions.mockResolvedValue({ speechRecognition: 'granted' });
    plugin.available.mockResolvedValue({ available: true });
    plugin.getSupportedLanguages.mockResolvedValue({ languages: ['en-US', 'ar-SA'] });
    plugin.start.mockResolvedValue({ matches: ['صرفت 500 ريال بنزين'] });
  });

  it('listens in the dialect the device confirmed, and says so', async () => {
    plugin.getSupportedLanguages.mockResolvedValue({ languages: ['ar-YE', 'en-US'] });
    const result = await entry.startNativeSpeechRecognition({ country: 'YE' });
    expect(result.ok).toBe(true);
    expect(plugin.start).toHaveBeenCalledWith(expect.objectContaining({ language: 'ar-YE' }));
    expect(result.diagnostic).toContain('المطلوب: ar-YE');
    expect(result.diagnostic).toContain('طول النص: 19');
  });

  it('never sends a dialect the device did not confirm, because that is what returned nothing', async () => {
    // Android 13 and newer answer getSupportedLanguages() with nothing at all.
    plugin.getSupportedLanguages.mockRejectedValue(new Error('not supported'));
    const result = await entry.startNativeSpeechRecognition({ country: 'YE' });
    expect(plugin.start).toHaveBeenCalledWith(expect.objectContaining({ language: 'ar-SA' }));
    expect(result.diagnostic).toContain('المطلوب: ar-YE');
    expect(result.diagnostic).toContain('المستخدم: ar-SA');
    expect(result.diagnostic).toContain('لغات الجهاز: لم يجب');
  });

  it('opens the microphone instead of waiting on a device that never answers', async () => {
    // A promise that never settles is the real shape of the bug: the capture waited here before listening at all.
    plugin.getSupportedLanguages.mockImplementation(() => new Promise(() => undefined));
    const result = await entry.startNativeSpeechRecognition({ country: 'YE' });
    expect(plugin.start).toHaveBeenCalled();
    expect(result.ok).toBe(true);
  });

  it('says the transcript was empty, and moves the next attempt to another Arabic', async () => {
    plugin.getSupportedLanguages.mockResolvedValue({ languages: ['ar-YE'] });
    plugin.start.mockResolvedValue({ matches: [] });
    const result = await entry.startNativeSpeechRecognition({ country: 'YE' });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('لم يصل نص');
    expect(result.reason).toContain('ar-SA');
    expect(result.diagnostic).toContain('طول النص: 0');
    expect(entry.pendingVoiceLanguage()).toBe('ar-SA');
    // The next attempt uses the language the failure moved it to, without the merchant doing anything.
    plugin.start.mockResolvedValue({ matches: ['سجل عند محمد 20 ألف جنيه'] });
    const second = await entry.startNativeSpeechRecognition({ country: 'YE' });
    expect(plugin.start).toHaveBeenLastCalledWith(expect.objectContaining({ language: 'ar-SA' }));
    expect(second.ok).toBe(true);
    expect(entry.pendingVoiceLanguage()).toBeNull();
  });

  it('shows the recognizer error in Arabic and keeps the original beside it', async () => {
    plugin.start.mockRejectedValue(new Error('No match'));
    const result = await entry.startNativeSpeechRecognition({ country: 'YE' });
    expect(result.ok).toBe(false);
    expect(result.reason).toContain('لم أسمع كلاماً واضحاً');
    expect(result.diagnostic).toContain('الخطأ: No match');
  });

  it('keeps an unknown error word for word rather than replacing it', async () => {
    plugin.start.mockRejectedValue(new Error('ERROR_LANGUAGE_NOT_SUPPORTED'));
    const result = await entry.startNativeSpeechRecognition({ country: 'YE' });
    expect(result.diagnostic).toContain('الخطأ: ERROR_LANGUAGE_NOT_SUPPORTED');
    expect(result.reason).toContain('ERROR_LANGUAGE_NOT_SUPPORTED');
  });

  it('says the microphone permission was refused, instead of looking idle', async () => {
    plugin.checkPermissions.mockResolvedValue({ speechRecognition: 'denied' });
    plugin.requestPermissions.mockResolvedValue({ speechRecognition: 'denied' });
    const result = await entry.startNativeSpeechRecognition({ country: 'YE' });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe(entry.VOICE_PERMISSION_REFUSED_MESSAGE);
    expect(result.diagnostic).toContain('الخطأ: permission');
    expect(plugin.start).not.toHaveBeenCalled();
  });

  it('says the phone has no recognizer at all', async () => {
    plugin.available.mockResolvedValue({ available: false });
    const result = await entry.startNativeSpeechRecognition({ country: 'YE' });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe(entry.VOICE_NO_SERVICE_MESSAGE);
    expect(plugin.start).not.toHaveBeenCalled();
  });
});
