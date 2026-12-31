import { describe, expect, it } from 'vitest';
import { parseArabicVoiceEntry } from './voiceEntry';

/**
 * A guessed name is a word out of the sentence, and a two-letter fragment is a piece of the sentence, not a person.
 *
 * «ليه عندي ٢٠٠٠ جنيه» was carrying «يه» — the tail of «ليه» — as the customer, which preselects the wrong person in the
 * sheet for anyone who opens a sentence that way. A name the book already knows is matched before any guessing, so a
 * short real name still resolves.
 */

describe('a guessed name', () => {
  it('is never a two-letter fragment of the sentence', () => {
    const parsed = parseArabicVoiceEntry('ليه عندي 2000 جنيه');
    expect(parsed.partyName).toBeNull();
  });

  it('is still read when it is a real name of three letters or more', () => {
    expect(parseArabicVoiceEntry('سعد 500 باقي عليه').partyName).toBe('سعد');
    expect(parseArabicVoiceEntry('علي 500 باقي عليه').partyName).toBe('علي');
  });
});

describe('a name the book already knows', () => {
  it('resolves even when it is only two letters', () => {
    const parsed = parseArabicVoiceEntry('جو 500 باقي عليه', { knownParties: ['جو'] });
    expect(parsed.partyName).toBe('جو');
  });

  it('resolves the same way for a longer known name', () => {
    const parsed = parseArabicVoiceEntry('أحمد 500 باقي عليه', { knownParties: ['أحمد الحميري'] });
    expect(parsed.partyName).toBe('أحمد الحميري');
  });
});
