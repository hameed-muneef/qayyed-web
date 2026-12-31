import { describe, expect, it } from 'vitest';
import { parseArabicVoiceEntry } from './voiceEntry';

/**
 * A guessed name is a word out of the sentence, and a two-letter fragment is a piece of the sentence, not a person.
 *
 * «ليه عندي ٢٠٠٠ جنيه» was carrying «يه» — the tail of «ليه» — as the customer, which preselects the wrong person in the
 * sheet for anyone who opens a sentence that way. A name the book already knows is matched before any guessing, so a
 * short real name still resolves.
 */

describe('«له عندي» and his «ليه عندي»', () => {
  it('is money the merchant owes, and names no one', () => {
    for (const sentence of ['له عندي 2000 جنيه', 'ليه عندي 2000 جنيه', 'لها عندي 500']) {
      const parsed = parseArabicVoiceEntry(sentence);
      expect(parsed.kind, sentence).toBe('DEBT');
      expect(parsed.debtSide, sentence).toBe('PAYABLE');
      expect(parsed.partyName, sentence).toBeNull();
    }
  });

  it('keeps its side whatever order the words come in', () => {
    // His ruling, 31 December: the side comes from the preposition on the person, never from the word order.
    for (const sentence of ['له عندي 500 باقي', 'باقي له عندي 500', 'باقي لها عندي 300']) {
      expect(parseArabicVoiceEntry(sentence).debtSide, sentence).toBe('PAYABLE');
    }
  });

  it('leaves the sentences beside it where they were', () => {
    // A bare «عندي» still decides nothing, and «عليّ … ل<name>» is still payable.
    expect(parseArabicVoiceEntry('عندي 2000 جنيه').kind).toBeNull();
    const owed = parseArabicVoiceEntry('عليّ 2000 لمحمد');
    expect(owed.kind).toBe('DEBT');
    expect(owed.debtSide).toBe('PAYABLE');
  });
});

describe('«ل<name> عندي» — the shape he named himself', () => {
  it('is money the merchant owes that person, with the name read from the sentence', () => {
    // His words, 31 December: «لو قلت لسالم عندي ٣٠٠٠٠ معناه عندي دين لسالم».
    const parsed = parseArabicVoiceEntry('لسالم عندي 30000');
    expect(parsed.kind).toBe('DEBT');
    expect(parsed.debtSide).toBe('PAYABLE');
    expect(parsed.partyName).toBe('سالم');
    expect(parsed.amountText).toBe('30000');
  });

  it('reads the name the book already knows', () => {
    const parsed = parseArabicVoiceEntry('لأحمد عندي 5000 ريال', { knownParties: ['أحمد الحميري'] });
    expect(parsed.kind).toBe('DEBT');
    expect(parsed.debtSide).toBe('PAYABLE');
    expect(parsed.partyName).toBe('أحمد الحميري');
  });
});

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
