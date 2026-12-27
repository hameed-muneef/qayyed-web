import { describe, expect, it } from 'vitest';
import { parseArabicVoiceEntry } from './voiceEntry';
import { needsKindConfirmation, voiceWarningsFor } from './voiceGuidance';
import { resolveVoiceCategoryForUI } from './voiceSmart';
import { routeForVoice } from '../features/home/voiceRoute';

describe('real-life spoken Arabic numbers', () => {
  it('reads bare thousand, halves, quarters, hundreds, compounds, and millions', () => {
    expect(parseArabicVoiceEntry('صرفت ألف ريال بنزين').amountText).toBe('1000');
    expect(parseArabicVoiceEntry('صرفت ألف ونص بنزين').amountText).toBe('1500');
    expect(parseArabicVoiceEntry('دفعت ألفين ونص إيجار').amountText).toBe('2500');
    expect(parseArabicVoiceEntry('صرفت ألفين وربع بضاعة').amountText).toBe('2250');
    expect(parseArabicVoiceEntry('دفعت ثلاثة آلاف وخمسمائة إيجار').amountText).toBe('3500');
    expect(parseArabicVoiceEntry('استلمت عشرة آلاف ومئتين مبيعات').amountText).toBe('10200');
    expect(parseArabicVoiceEntry('دفعت خمسة وعشرين ألف إيجار').amountText).toBe('25000');
    expect(parseArabicVoiceEntry('صرفت ثلاثمائة وخمسين بنزين').amountText).toBe('350');
    expect(parseArabicVoiceEntry('صرفت سبعمائة ريال غداء').amountText).toBe('700');
    expect(parseArabicVoiceEntry('صرفت ربع ألف قهوة').amountText).toBe('250');
    expect(parseArabicVoiceEntry('بعت بضاعة بمليون ريال').amountText).toBe('1000000');
    expect(parseArabicVoiceEntry('بعت بضاعة بنص مليون ريال').amountText).toBe('500000');
    expect(parseArabicVoiceEntry('استلمت مليون ونص مبيعات').amountText).toBe('1500000');
    expect(parseArabicVoiceEntry('صرفت عشرة ريال شاي').amountText).toBe('10');
  });

  it('never invents an amount for partial or percentage phrases', () => {
    const partial = parseArabicVoiceEntry('دفعت نص المبلغ لأحمد');
    expect(partial.amountText).toBeNull();
    expect(partial.kind).toBeNull();
    expect(partial.ambiguityReasons).toContain('partial-amount');
    expect(partial.confidence).toBe('low');

    const percent = parseArabicVoiceEntry('دفعت 50% من الفاتورة');
    expect(percent.amountText).toBeNull();
    expect(percent.kind).toBeNull();
    expect(percent.ambiguityReasons).toContain('partial-amount');
  });
});

describe('payment methods, relative dates, and bill payments', () => {
  it('extracts Yemeni, Gulf, and Egyptian payment channels accurately', () => {
    expect(parseArabicVoiceEntry('استلمت 50000 حوالة الكريمي مبيعات').method).toBe('transfer');
    expect(parseArabicVoiceEntry('دفعت 3000 ريال محفظة جوالي مقاضي').method).toBe('wallet');
    expect(parseArabicVoiceEntry('صرفت 1500 فودافون كاش بضاعة').method).toBe('wallet');
    expect(parseArabicVoiceEntry('دفعت 12000 بالبطاقة بنزين').method).toBe('card');
    expect(parseArabicVoiceEntry('استلمت 200000 شيك مبيعات').method).toBe('cheque');
    expect(parseArabicVoiceEntry('صرفت 500 كاش قهوة').method).toBe('cash');
  });

  it('extracts relative dates for yesterday and two days ago', () => {
    expect(parseArabicVoiceEntry('أمس صرفت 500 ريال بنزين').dateOffsetDays).toBe(-1);
    expect(parseArabicVoiceEntry('امبارح استلمت 20000 مبيعات').dateOffsetDays).toBe(-1);
    expect(parseArabicVoiceEntry('قبل أمس دفعت إيجار 50000').dateOffsetDays).toBe(-2);
    expect(parseArabicVoiceEntry('أول أمس سدد أحمد 3000').dateOffsetDays).toBe(-2);
    expect(parseArabicVoiceEntry('اليوم صرفت 500 بنزين').dateOffsetDays).toBe(0);
  });

  it('distinguishes paying a utility/rent bill from settling a personal debt', () => {
    const elec = parseArabicVoiceEntry('سددت فاتورة الكهرباء 5000 ريال');
    expect(elec.kind).toBe('EXPENSE');
    expect(elec.category).toBe('إيجار ومرافق');
    expect(elec.amountText).toBe('5000');

    const rent = parseArabicVoiceEntry('سددت الإيجار 50000');
    expect(rent.kind).toBe('EXPENSE');
    expect(rent.category).toBe('إيجار ومرافق');

    const supplierDebt = parseArabicVoiceEntry('سددت للمورد سالم 50000');
    expect(supplierDebt.kind).toBe('PAYMENT');
    expect(supplierDebt.debtSide).toBe('PAYABLE');
    expect(supplierDebt.partyName).toBe('سالم');
  });
});

describe('known party matching and debt directions', () => {
  it('recognizes existing ledger parties even without a preposition', () => {
    const known = ['أحمد صالح', 'سالم الحميري', 'شركة النور'];

    const paid = parseArabicVoiceEntry('أحمد صالح سدد 15000 ريال', { knownParties: known });
    expect(paid.kind).toBe('PAYMENT');
    expect(paid.debtSide).toBe('RECEIVABLE');
    expect(paid.partyName).toBe('أحمد صالح');
    expect(paid.amountText).toBe('15000');

    const attached = parseArabicVoiceEntry('سددت لسالم الحميري 20000', { knownParties: known });
    expect(attached.kind).toBe('PAYMENT');
    expect(attached.debtSide).toBe('PAYABLE');
    expect(attached.partyName).toBe('سالم الحميري');
  });

  it('distinguishes borrowing from someone (PAYABLE) vs lending to someone (RECEIVABLE)', () => {
    const borrowed = parseArabicVoiceEntry('استلفت من خالد 10000 ريال');
    expect(borrowed.kind).toBe('DEBT');
    expect(borrowed.debtSide).toBe('PAYABLE');
    expect(borrowed.partyName).toBe('خالد');
    expect(borrowed.confidence).toBe('high');

    const lent = parseArabicVoiceEntry('سلفت خالد 10000 ريال', { knownParties: ['خالد'] });
    expect(lent.kind).toBe('DEBT');
    expect(lent.debtSide).toBe('RECEIVABLE');
    expect(lent.partyName).toBe('خالد');
    expect(lent.confidence).toBe('high');
  });

  it('understands «عند احمد 20 الف جنية» and common Arabic ASR & colloquial debt variants', () => {
    const receivableCases = [
      'عند احمد 20 الف جنية',
      'عند أحمد ٢٠ ألف جنيه',
      'عندي احمد 20 الف جنيه',
      'عندى احمد 20 الف جنيه',
      'عنده احمد 20 الف جنيه',
      'احمد عنده 20 الف جنيه',
      'أحمد عليه 20 ألف جنيه',
      'على احمد 20 الف جنيه',
      'علي احمد 20 الف جنيه',
      'مع احمد 20 الف جنيه',
      'احمد معاه 20 الف جنيه',
      'سلفت احمد 20 الف جنيه',
      'اقرضت احمد 20 الف جنيه',
    ];
    for (const sentence of receivableCases) {
      const parsed = parseArabicVoiceEntry(sentence);
      expect(parsed.kind, sentence).toBe('DEBT');
      expect(parsed.debtSide, sentence).toBe('RECEIVABLE');
      expect(parsed.amountText, sentence).toBe('20000');
      expect(parsed.currency, sentence).toBe('EGP');
      expect(parsed.partyName, sentence).toMatch(/^ا|أحمد/);
      expect(needsKindConfirmation(parsed), sentence).toBe(false);
    }

    const payableCases = [
      'لأحمد 20 الف جنيه',
      'عندي لأحمد 20 الف جنيه',
      'لأحمد عندي 20 الف جنيه',
      'احمد له 20 الف جنيه',
    ];
    for (const sentence of payableCases) {
      const parsed = parseArabicVoiceEntry(sentence);
      expect(parsed.kind, sentence).toBe('DEBT');
      expect(parsed.debtSide, sentence).toBe('PAYABLE');
      expect(parsed.amountText, sentence).toBe('20000');
      expect(parsed.currency, sentence).toBe('EGP');
      expect(parsed.partyName, sentence).toMatch(/^ا|أحمد/);
    }

    const paymentCases = [
      'سدد احمد 20 الف جنيه',
      'احمد سدد 20 الف جنيه',
      'احمد دفع 20 الف جنيه',
      'دفع احمد 20 الف جنيه',
    ];
    for (const sentence of paymentCases) {
      const parsed = parseArabicVoiceEntry(sentence);
      expect(parsed.kind, sentence).toBe('PAYMENT');
      expect(parsed.debtSide, sentence).toBe('RECEIVABLE');
      expect(parsed.amountText, sentence).toBe('20000');
      expect(parsed.currency, sentence).toBe('EGP');
      expect(parsed.partyName, sentence).toMatch(/^ا|أحمد/);
    }
  });

  it('reads «عند علي 20 الف جنية» as a debt, and asks on clipped «علي 20000 جنيه» / «أحمد 20000 جنيه»', () => {
    const aliFull = parseArabicVoiceEntry('عند علي 20 الف جنية');
    expect(aliFull.kind).toBe('DEBT');
    expect(aliFull.debtSide).toBe('RECEIVABLE');
    expect(aliFull.partyName).toBe('علي');
    expect(aliFull.amountText).toBe('20000');
    expect(aliFull.currency).toBe('EGP');
    expect(aliFull.confidence).toBe('high');

    // A clipped «<name> <amount>» says who and how much, but not which way the money went. The parser now leaves the
    // kind open instead of opening a debt sheet with a guessed side: a wrong side changes the balance, a question does not.
    const aliClipped = parseArabicVoiceEntry('علي 20000 جنيه');
    expect(aliClipped.kind).toBeNull();
    expect(aliClipped.partyName).toBe('علي');
    expect(aliClipped.amountText).toBe('20000');
    expect(aliClipped.currency).toBe('EGP');
    expect(aliClipped.ambiguityReasons).toContain('missing-kind');
    expect(needsKindConfirmation(aliClipped)).toBe(true);

    const ahmadClipped = parseArabicVoiceEntry('أحمد 20000 جنيه');
    expect(ahmadClipped.kind).toBeNull();
    expect(ahmadClipped.partyName).toBe('أحمد');
    expect(ahmadClipped.amountText).toBe('20000');
    expect(ahmadClipped.currency).toBe('EGP');
    expect(needsKindConfirmation(ahmadClipped)).toBe(true);

    const onMeShadda = parseArabicVoiceEntry('عليّ 20000 جنيه');
    expect(onMeShadda.kind).toBe('DEBT');
    expect(onMeShadda.debtSide).toBe('PAYABLE');
    expect(onMeShadda.partyName).toBeNull();
    expect(onMeShadda.amountText).toBe('20000');
  });
});

describe('mistake prevention and ambiguity guards', () => {
  it('flags conflicting income and expense intents and requires explicit confirmation', () => {
    const conflict = parseArabicVoiceEntry('بعت بضاعة 5000 وصرفت 500 بنزين');
    expect(conflict.ambiguityReasons).toContain('conflicting-intents');
    expect(conflict.ambiguityReasons).toContain('multiple-amounts');
    expect(conflict.detectedAmounts).toEqual(['5000', '500']);
    expect(conflict.confidence).toBe('low');
    expect(needsKindConfirmation(conflict)).toBe(true);
    expect(voiceWarningsFor(conflict).length).toBeGreaterThanOrEqual(2);
  });

  it('detects split/partial multi-amount trade sentences instead of silently dropping the second amount', () => {
    const multi = parseArabicVoiceEntry('بعت لأحمد بـ 5000 ودفع لي 2000');
    expect(multi.detectedAmounts).toEqual(['5000', '2000']);
    expect(multi.ambiguityReasons).toContain('multiple-amounts');
    expect(multi.confidence).toBe('low');
    expect(voiceWarningsFor(multi).some((w) => w.includes('5000') && w.includes('2000'))).toBe(true);
  });

  it('flags directionless debt words so the merchant verifies دين لك vs دين عليك', () => {
    const neutralDebt = parseArabicVoiceEntry('سلفة 5000 ريال');
    expect(neutralDebt.kind).toBe('DEBT');
    expect(neutralDebt.ambiguityReasons).toContain('ambiguous-debt-side');
    expect(neutralDebt.confidence).toBe('medium');
    expect(voiceWarningsFor(neutralDebt).some((w) => w.includes('دين لك'))).toBe(true);
  });

  it('flags spoken financial questions for 1-tap handoff to AskScreen', () => {
    const q = parseArabicVoiceEntry('كم باقي عند أحمد؟');
    expect(q.isQuestion).toBe(true);
    expect(q.kind).toBeNull();
    expect(q.ambiguityReasons).toContain('is-question');
    expect(q.confidence).toBe('low');
  });

  it('routes payment method and date offset cleanly into routeForVoice', () => {
    const parsed = parseArabicVoiceEntry('أمس صرفت ألف ونص حوالة كريمي بنزين');
    const route = routeForVoice(parsed, 'EXPENSE');
    expect(route.sheet).toBe('cashbook');
    if (route.sheet === 'cashbook') {
      expect(route.kind).toBe('EXPENSE');
      expect(route.amountText).toBe('1500');
      expect(route.method).toBe('transfer');
      expect(route.dateOffsetDays).toBe(-1);
    }
  });

  it('recognizes «صرفت 2000 فواتير كهرباء» and maps categories accurately across personal, business, and custom budget lines', () => {
    const elec = parseArabicVoiceEntry('صرفت 2000 فواتير كهرباء');
    expect(elec.kind).toBe('EXPENSE');
    expect(elec.amountText).toBe('2000');
    expect(elec.dateOffsetDays).toBe(0);
    expect(elec.partyName).toBeNull();
    expect(
      resolveVoiceCategoryForUI({
        rawText: elec.rawText,
        parsedCategory: elec.category,
        kind: 'EXPENSE',
        mode: 'personal',
        availableCategories: ['مقاضي', 'فواتير', 'إيجار', 'مواصلات', 'مطاعم', 'صحة', 'ادخار'],
      }),
    ).toBe('فواتير');
    expect(
      resolveVoiceCategoryForUI({
        rawText: elec.rawText,
        parsedCategory: elec.category,
        kind: 'EXPENSE',
        mode: 'business',
        availableCategories: ['بضاعة', 'إيجار المحل', 'رواتب', 'كهرباء ومياه', 'شحن وتوصيل', 'صيانة'],
      }),
    ).toBe('كهرباء ومياه');
    expect(
      resolveVoiceCategoryForUI({
        rawText: elec.rawText,
        parsedCategory: elec.category,
        kind: 'EXPENSE',
        mode: 'personal',
        availableCategories: ['فواتير كهرباء', 'فواتير', 'مقاضي'],
      }),
    ).toBe('فواتير كهرباء');
  });

  it('understands colloquial everyday Arabic expenses, income, and dynamic past dates without false amount conflicts', () => {
    const cases: readonly [string, 'EXPENSE' | 'INCOME', string, string][] = [
      ['لقد صرفت 2000 جنيه في الاكل', 'EXPENSE', '2000', 'أكل وشرب'],
      ['حاسبت على غدا 350 جنيه', 'EXPENSE', '350', 'أكل وشرب'],
      ['جبت فراخ وخضار 450 جنيه', 'EXPENSE', '450', 'بقالة'],
      ['اشتريت بقالة 600 جنيه', 'EXPENSE', '600', 'بقالة'],
      ['جبت مقاضي البيت 1200 جنيه', 'EXPENSE', '1200', 'مقاضي'],
      ['اشتريت ملابس 1500 جنيه', 'EXPENSE', '1500', 'ملابس'],
      ['صرفت 800 جنيه تسوق من المول', 'EXPENSE', '800', 'تسوق'],
      ['دفعت كورس إنجليزي 2000 جنيه', 'EXPENSE', '2000', 'تعليم'],
      ['ركبت أوبر 120 جنيه', 'EXPENSE', '120', 'مواصلات'],
      ['جبت دوا من الصيدلية 250 جنيه', 'EXPENSE', '250', 'صحة'],
      ['شحنت نت 400 جنيه', 'EXPENSE', '400', 'فواتير'],
      ['دفعت 300 فاتورة النور', 'EXPENSE', '300', 'فواتير'],
      ['حطيت ادخار 2000 جنيه', 'EXPENSE', '2000', 'ادخار'],
      ['نزل الراتب 15000 جنيه', 'INCOME', '15000', 'راتب'],
      ['جالي بونص 3000 جنيه', 'INCOME', '3000', 'مكافأة'],
    ];
    for (const [sentence, expectedKind, expectedAmount, expectedPersonalCat] of cases) {
      const parsed = parseArabicVoiceEntry(sentence);
      expect(parsed.kind, sentence).toBe(expectedKind);
      expect(parsed.amountText, sentence).toBe(expectedAmount);
      expect(
        resolveVoiceCategoryForUI({
          rawText: parsed.rawText,
          parsedCategory: parsed.category,
          kind: expectedKind,
          mode: 'personal',
        }),
        sentence,
      ).toBe(expectedPersonalCat);
    }

    const past3Days = parseArabicVoiceEntry('صرفت 2000 فواتير كهرباء من 3 أيام');
    expect(past3Days.kind).toBe('EXPENSE');
    expect(past3Days.amountText).toBe('2000');
    expect(past3Days.detectedAmounts).toEqual(['2000']);
    expect(past3Days.dateOffsetDays).toBe(-3);
    expect(past3Days.ambiguityReasons).not.toContain('multiple-amounts');

    const lastWeek = parseArabicVoiceEntry('دفعت 5000 إيجار الأسبوع الماضي');
    expect(lastWeek.dateOffsetDays).toBe(-7);

    const due10Days = parseArabicVoiceEntry('دين على أحمد 5000 بعد 10 أيام');
    expect(due10Days.kind).toBe('DEBT');
    expect(due10Days.amountText).toBe('5000');
    expect(due10Days.detectedAmounts).toEqual(['5000']);
    expect(due10Days.ambiguityReasons).not.toContain('multiple-amounts');
  });
});
