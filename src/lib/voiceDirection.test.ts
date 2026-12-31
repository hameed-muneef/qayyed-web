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
  it('is an expense on that person, not a row with no type', () => {
    const parsed = parseArabicVoiceEntry('دفعت لمحمد 800 ريال');
    expect(parsed.kind).toBe('EXPENSE');
    expect(parsed.partyName).toBe('محمد');
    // Nothing to confirm: the sentence decided it.
    expect(needsKindConfirmation(parsed)).toBe(false);
  });
});
