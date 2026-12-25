import { describe, expect, it } from 'vitest';
import { chooseVoiceEngine, parseArabicVoiceEntry } from './voiceEntry';

describe('which engine the voice button uses', () => {
  const base = { hasKey: false, preferOffline: false, online: true, native: false, browserSupported: false };

  it('lets a saved Groq key win everywhere, as it always did', () => {
    expect(chooseVoiceEngine({ ...base, hasKey: true, native: true, browserSupported: true })).toBe('groq');
    expect(chooseVoiceEngine({ ...base, hasKey: true })).toBe('groq');
  });

  it('uses the phone recognizer inside the Android app, ahead of the browser API', () => {
    expect(chooseVoiceEngine({ ...base, native: true, browserSupported: true })).toBe('native');
  });

  it('keeps the browser API on the web build', () => {
    expect(chooseVoiceEngine({ ...base, browserSupported: true })).toBe('browser');
  });

  it('says there is none rather than pretending', () => {
    expect(chooseVoiceEngine(base)).toBe('none');
    // Offline with a key is still not Groq's to take: the key path needs the network.
    expect(chooseVoiceEngine({ ...base, hasKey: true, online: false, native: true })).toBe('native');
  });
});

describe('the Arabic voice parser', () => {
  it('reads «عليه» as a debt on him, and keeps a name from deciding the direction', () => {
    const owed = parseArabicVoiceEntry('دين عليه 500');
    expect(owed.kind).toBe('DEBT');
    expect(owed.debtSide).toBe('PAYABLE');

    expect(parseArabicVoiceEntry('دين عليّ 500').debtSide).toBe('PAYABLE');
    expect(parseArabicVoiceEntry('دين عليها 500').debtSide).toBe('PAYABLE');
    expect(parseArabicVoiceEntry('دين عليهم 500').debtSide).toBe('PAYABLE');
    // A person called علي is not a direction, and «على أحمد» is money owed to the book.
    expect(parseArabicVoiceEntry('دين على أحمد 500').debtSide).toBe('RECEIVABLE');
  });

  it('multiplies a spoken tens or hundreds word before ألف', () => {
    expect(parseArabicVoiceEntry('دفعت إيجار خمسين ألف').amountText).toBe('50000');
    expect(parseArabicVoiceEntry('دفعت إيجار مئتين ألف').amountText).toBe('200000');
    expect(parseArabicVoiceEntry('دفعت إيجار مية ألف').amountText).toBe('100000');
    expect(parseArabicVoiceEntry('دفعت إيجار مائة ألف').amountText).toBe('100000');
    expect(parseArabicVoiceEntry('دفعت إيجار خمسين').amountText).toBe('50');
    // The forms that already worked keep working.
    expect(parseArabicVoiceEntry('دفعت إيجار 50 ألف').amountText).toBe('50000');
    expect(parseArabicVoiceEntry('دفعت إيجار ألفين').amountText).toBe('2000');
    expect(parseArabicVoiceEntry('دفعت إيجار 15,000').amountText).toBe('15000');
  });

  it('reads a bare «دفعة» as a payment on a debt when the sentence names someone', () => {
    const paid = parseArabicVoiceEntry('دفعة من أحمد 500');
    expect(paid.kind).toBe('PAYMENT');
    expect(paid.debtSide).toBe('RECEIVABLE');
    expect(paid.partyName).toBe('أحمد');

    expect(parseArabicVoiceEntry('دفعنا للعميل سالم 500').kind).toBe('PAYMENT');
    expect(parseArabicVoiceEntry('دفعت دفعة من أحمد 500').kind).toBe('PAYMENT');
    // «دفعت» on its own is still an expense for the cashbook, and a payment with no one named is not a debt row.
    expect(parseArabicVoiceEntry('دفعت إيجار 500').kind).toBe('EXPENSE');
    expect(parseArabicVoiceEntry('دفعة 500').kind).toBeNull();
  });

  it('fills what it can and leaves the kind alone when nothing matches', () => {
    const parsed = parseArabicVoiceEntry('خمسمائة ريال');
    expect(parsed.kind).toBeNull();
    expect(parsed.amountText).toBe('500');
  });
});
