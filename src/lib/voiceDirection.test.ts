import { describe, expect, it } from 'vitest';
import { needsKindConfirmation } from './voiceGuidance';
import { parseArabicVoiceEntry } from './voiceEntry';

/**
 * Who owes whom, and what a payment is.
 *
 * «باقي عليه» says a remainder is outstanding; the sentence's own marker says on which side of the book it sits. And a
 * payment verb with a person and an amount is money the merchant spent, not a row he has to come back and type.
 */

describe('«باقي عليه» and the side it sits on', () => {
  it('is money the merchant owes when the sentence names a supplier', () => {
    const parsed = parseArabicVoiceEntry('للمورد 5000 باقي عليه');
    expect(parsed.kind).toBe('DEBT');
    expect(parsed.debtSide).toBe('PAYABLE');
  });

  it('is money a customer owes when the sentence names a customer', () => {
    const parsed = parseArabicVoiceEntry('للعميل 5000 باقي عليه');
    expect(parsed.kind).toBe('DEBT');
    expect(parsed.debtSide).toBe('RECEIVABLE');
  });

  it('is money a customer owes when the sentence names the person instead of a role', () => {
    const parsed = parseArabicVoiceEntry('محمد 5000 باقي عليه');
    expect(parsed.kind).toBe('DEBT');
    expect(parsed.debtSide).toBe('RECEIVABLE');
  });
});

describe('a payment to a person', () => {
  it('asks for the type instead of guessing, and reads the person and the amount', () => {
    // «دفعت لمحمد ٨٠٠» is money spent at his shop or a settlement of what the merchant owes him, and the merchant chose
    // the question over a guess. What must not happen is a row saved with no type at all.
    const parsed = parseArabicVoiceEntry('دفعت لمحمد 800 ريال');
    expect(parsed.kind).toBeNull();
    expect(parsed.partyName).toBe('محمد');
    expect(needsKindConfirmation(parsed)).toBe(true);
  });
});
