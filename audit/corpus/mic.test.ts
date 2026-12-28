/**
 * The mic lines, run as a gate.
 *
 * These are the only two sentences in the repository that came out of a recogniser rather than a keyboard. If a change to
 * the lexicon or the reader breaks them, that is the failure that would reach him first and it fails here.
 */
import { describe, expect, it } from 'vitest';
import { parseArabicVoiceEntry } from '../../src/lib/voiceEntry';
import { MIC_LINES } from './mic';

describe('the sentences the recogniser actually produced', () => {
  for (const line of MIC_LINES) {
    it(`${line.text}`, () => {
      const parsed = parseArabicVoiceEntry(line.text);
      const kind = parsed.kind ?? 'ASK';
      expect(kind, 'kind').toBe(line.want);
      expect(parsed.amountText, 'amount').toBe(line.amount);
      expect(parsed.currency, 'currency').toBe(line.currency);
      if (line.party !== undefined) expect(parsed.partyName, 'party').toBe(line.party);
    });
  }
});
