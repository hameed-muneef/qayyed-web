import { describe, expect, it } from 'vitest';
import { chooseVoiceEngine, parseArabicVoiceEntry } from './voiceEntry';
import { normalizeSpeech } from './voiceLexicon';

describe('which engine the voice button uses', () => {
  const base = { hasKey: false, preferOffline: false, online: true, native: false, browserSupported: false };

  it('has the phone hear the words even when a key is saved', () => {
    expect(chooseVoiceEngine({ ...base, hasKey: true, native: true, browserSupported: true })).toBe('native');
    expect(chooseVoiceEngine({ ...base, hasKey: true, browserSupported: true })).toBe('browser');
  });

  it('keeps the key for a device with no recognizer of its own', () => {
    expect(chooseVoiceEngine({ ...base, hasKey: true })).toBe('groq');
    expect(chooseVoiceEngine({ ...base, hasKey: true, preferOffline: true })).toBe('none');
  });

  it('says there is none rather than pretending', () => {
    expect(chooseVoiceEngine(base)).toBe('none');
    // Offline with a key is still not Groq's to take: the key path needs the network.
    expect(chooseVoiceEngine({ ...base, hasKey: true, online: false, native: true })).toBe('native');
  });
});

describe('the normaliser', () => {
  it('collapses the ways a word is written and said', () => {
    for (const written of ['أدّى لي', 'ادّى لي', 'أدى لي', 'ادا لي', 'أدَّى لي']) {
      expect(normalizeSpeech(written)).toBe('ادى لي');
    }
    expect(normalizeSpeech('أدّالي 500')).toBe('ادالى 500');
    expect(normalizeSpeech('إيجار ٥٠')).toBe('ايجار ٥٠');
    // «على» (on) stays itself: it is not «علي» (on me).
    expect(normalizeSpeech('دين على أحمد')).toBe('دين على احمد');
  });
});

describe('the lexicon reads one sentence per kind', () => {
  it('مصروف, in فصحى and in the way he speaks', () => {
    const fus7a = parseArabicVoiceEntry('صرفت 500 ريال يمني بنزين');
    expect(fus7a.kind).toBe('EXPENSE');
    expect(fus7a.amountText).toBe('500');
    expect(fus7a.currency).toBe('YER');
    expect(fus7a.category).toBe('مواصلات');

    const yemeni = parseArabicVoiceEntry('شريت مقاضي 3000 ريال');
    expect(yemeni.kind).toBe('EXPENSE');
    expect(yemeni.amountText).toBe('3000');
    expect(yemeni.category).toBe('مقاضي ومنزل');

    expect(parseArabicVoiceEntry('رحت للسوق وصرفت 2000').kind).toBe('EXPENSE');
    expect(parseArabicVoiceEntry('فاتورة الكهرباء 15000').kind).toBe('EXPENSE');
  });

  it('دخل, in فصحى and in the way he speaks', () => {
    const fus7a = parseArabicVoiceEntry('قبضت من أحمد 15,000 ريال يمني مبيعات');
    expect(fus7a.kind).toBe('INCOME');
    expect(fus7a.amountText).toBe('15000');
    expect(fus7a.currency).toBe('YER');
    expect(fus7a.category).toBe('مبيعات');
    expect(fus7a.partyName).toBe('أحمد');

    expect(parseArabicVoiceEntry('بعت بضاعة 4000').kind).toBe('INCOME');
    expect(parseArabicVoiceEntry('حصلت 2500 من العميل سالم').kind).toBe('INCOME');
  });

  it('دين لي and دين عليّ, and a name never decides the direction', () => {
    const owedToHim = parseArabicVoiceEntry('دين على أحمد ألفين ريال يمني');
    expect(owedToHim.kind).toBe('DEBT');
    expect(owedToHim.debtSide).toBe('RECEIVABLE');
    expect(owedToHim.amountText).toBe('2000');
    expect(owedToHim.partyName).toBe('أحمد');

    expect(parseArabicVoiceEntry('باقي له 5000').debtSide).toBe('RECEIVABLE');
    expect(parseArabicVoiceEntry('لي عنده 3000').debtSide).toBe('RECEIVABLE');

    const owedByHim = parseArabicVoiceEntry('دين عليه 500');
    expect(owedByHim.kind).toBe('DEBT');
    expect(owedByHim.debtSide).toBe('PAYABLE');

    expect(parseArabicVoiceEntry('دين عليّ 500').debtSide).toBe('PAYABLE');
    expect(parseArabicVoiceEntry('دين عليها 500').debtSide).toBe('PAYABLE');
    expect(parseArabicVoiceEntry('باقي علي 700').debtSide).toBe('PAYABLE');
    expect(parseArabicVoiceEntry('سلفة 1000').kind).toBe('DEBT');
  });

  it('دفعة and تحصيل', () => {
    const payment = parseArabicVoiceEntry('سددت للمورد 500 ريال يمني');
    expect(payment.kind).toBe('PAYMENT');
    expect(payment.debtSide).toBe('PAYABLE');

    expect(parseArabicVoiceEntry('دفعة من أحمد 500').kind).toBe('PAYMENT');
    expect(parseArabicVoiceEntry('دفعنا للعميل سالم 500').kind).toBe('PAYMENT');
    expect(parseArabicVoiceEntry('دفعت دفعة من أحمد 500').kind).toBe('PAYMENT');
    // «دفعة» with nobody named is not a payment on a debt, and «دفعت» alone is still an expense.
    expect(parseArabicVoiceEntry('دفعة 500').kind).toBeNull();
    expect(parseArabicVoiceEntry('دفعت إيجار 500').kind).toBe('EXPENSE');
    // تحصيل is money coming in, the way the book already reads it.
    expect(parseArabicVoiceEntry('تحصيل 800 من سالم').kind).toBe('INCOME');
  });
});

describe('the أعطى family, in his own dialect', () => {
  it('reads what reaches him as دخل', () => {
    const incoming = [
      'أدّى لي سالم 500',
      'أدى لي 500',
      'أداني 500',
      'عطاني 500',
      'عطى لي 500',
      'أعطاني 500',
      'سلمني 500',
      'ناولني 500',
    ];
    for (const sentence of incoming) {
      const parsed = parseArabicVoiceEntry(sentence);
      expect(parsed.kind, sentence).toBe('INCOME');
      expect(parsed.amountText, sentence).toBe('500');
    }
  });

  it('reads «دفع لي» and «جاب لي» as a collection, not as a sale', () => {
    // «دفع لي ٧٠٠» in a shop is a customer settling: counted as income it inflates the sales and leaves his balance
    // open for ever. The cash is right either way; the debt is only right if it is read as a payment.
    for (const sentence of ['دفع لي 700', 'جاب لي 500']) {
      const parsed = parseArabicVoiceEntry(sentence);
      expect(parsed.kind, sentence).toBe('PAYMENT');
      expect(parsed.debtSide, sentence).toBe('RECEIVABLE');
    }
  });

  it('reads money reaching him on a debt as a payment, not as income', () => {
    expect(parseArabicVoiceEntry('أدّى لي دين 500').kind).toBe('PAYMENT');
    expect(parseArabicVoiceEntry('أدّى لي دين 500').debtSide).toBe('RECEIVABLE');
    expect(parseArabicVoiceEntry('عطاني سداد 500').kind).toBe('PAYMENT');
  });

  it('reads what leaves his hand as a debt when the sentence says دين or سلف', () => {
    expect(parseArabicVoiceEntry('أديت له دين 5000').kind).toBe('DEBT');
    expect(parseArabicVoiceEntry('أديت له دين 5000').debtSide).toBe('RECEIVABLE');
    expect(parseArabicVoiceEntry('عطيت له سلفة 5000').kind).toBe('DEBT');
  });

  it('reads what leaves his hand as مصروف when the sentence names something bought or paid for', () => {
    for (const sentence of ['أديت له فاتورة 500', 'عطيت مقاضي 500', 'سلمته إيجار 500', 'دفعته بنزين 500']) {
      expect(parseArabicVoiceEntry(sentence).kind, sentence).toBe('EXPENSE');
    }
  });

  it('leaves the kind empty when a bare hand-over could be an expense, a debt or a loan', () => {
    // «أديت له 5000 ريال يمني» and nothing else: the amount and the name fill, the kind waits for him to choose.
    const bare = parseArabicVoiceEntry('أديت للعميل سالم 5000 ريال يمني');
    expect(bare.kind).toBeNull();
    expect(bare.amountText).toBe('5000');
    expect(bare.currency).toBe('YER');
    expect(bare.partyName).toBe('سالم');

    expect(parseArabicVoiceEntry('أديت له 500').kind).toBeNull();
    expect(parseArabicVoiceEntry('عطيت 500').kind).toBeNull();
    expect(parseArabicVoiceEntry('سلمته 500').kind).toBeNull();
  });

  it('leaves the kind empty when «جاب» could mean brought rather than paid', () => {
    const parsed = parseArabicVoiceEntry('جاب 500');
    expect(parsed.kind).toBeNull();
    expect(parsed.amountText).toBe('500');
  });

  it('still lets a debt or a payment win over a hand-over verb', () => {
    expect(parseArabicVoiceEntry('أديت له دين 500').kind).toBe('DEBT');
    expect(parseArabicVoiceEntry('سلمته سداد 500').kind).toBe('PAYMENT');
  });
});

describe('the amounts', () => {
  it('multiplies a spoken tens or hundreds word before ألف', () => {
    expect(parseArabicVoiceEntry('دفعت إيجار خمسين ألف').amountText).toBe('50000');
    expect(parseArabicVoiceEntry('دفعت إيجار مئتين ألف').amountText).toBe('200000');
    expect(parseArabicVoiceEntry('دفعت إيجار مية ألف').amountText).toBe('100000');
    expect(parseArabicVoiceEntry('دفعت إيجار خمسمائة ألف').amountText).toBe('500000');
    expect(parseArabicVoiceEntry('دفعت إيجار خمسين').amountText).toBe('50');
    // The forms that already worked keep working.
    expect(parseArabicVoiceEntry('دفعت إيجار 50 ألف').amountText).toBe('50000');
    expect(parseArabicVoiceEntry('دفعت إيجار ألفين').amountText).toBe('2000');
    expect(parseArabicVoiceEntry('دفعت إيجار 15,000').amountText).toBe('15000');
  });

  it('fills what it can and leaves the kind alone when nothing matches', () => {
    const parsed = parseArabicVoiceEntry('خمسمائة ريال');
    expect(parsed.kind).toBeNull();
    expect(parsed.amountText).toBe('500');
    expect(parsed.currency).toBe('YER');
  });

  it('reads the Yemeni currency forms', () => {
    expect(parseArabicVoiceEntry('صرفت 500 ريال يمني').currency).toBe('YER');
    // Arabic-Indic digits are read like any other.
    expect(parseArabicVoiceEntry('صرفت ٥٠٠ ريال').amountText).toBe('500');
    expect(parseArabicVoiceEntry('صرفت 500 ريال').currency).toBe('YER');
    expect(parseArabicVoiceEntry('صرفت 500 ريال سعودي').currency).toBe('SAR');
    expect(parseArabicVoiceEntry('صرفت 500 دولار').currency).toBe('USD');
    expect(parseArabicVoiceEntry('صرفت 500 درهم').currency).toBe('AED');
  });
});
