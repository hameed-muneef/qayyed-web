import { describe, expect, it } from 'vitest';
import { parseArabicVoiceEntry } from './voiceEntry';

/**
 * Whether the sentence named a day. The card prints the day whenever the answer is false, so a sentence that said
 * nothing about a date cannot land on today with no cue.
 */
describe('whether the sentence named a day', () => {
  it('is false when no day was said', () => {
    for (const text of ['صرفت 500 بنزين', 'بعت بضاعة 2000', 'دفع لي سالم 1500']) {
      expect(parseArabicVoiceEntry(text).dateWasSaid).toBe(false);
    }
  });

  it('is true when a day was said, today included', () => {
    const cases: readonly { text: string; offset: number }[] = [
      { text: 'صرفت 500 بنزين اليوم', offset: 0 },
      { text: 'صرفت 500 بنزين أمس', offset: -1 },
      { text: 'صرفت 500 بنزين أول أمس', offset: -2 },
      { text: 'صرفت 500 بنزين قبل يومين', offset: -2 },
      { text: 'صرفت 500 بنزين الأسبوع الماضي', offset: -7 },
      { text: 'صرفت 500 بنزين الشهر الماضي', offset: -30 },
    ];
    for (const c of cases) {
      const parsed = parseArabicVoiceEntry(c.text);
      expect(parsed.dateWasSaid).toBe(true);
      expect(parsed.dateOffsetDays).toBe(c.offset);
    }
  });
});
