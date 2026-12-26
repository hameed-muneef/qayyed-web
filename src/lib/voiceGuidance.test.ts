import { describe, expect, it } from 'vitest';
import { parseArabicVoiceEntry } from './voiceEntry';
import { canQuickConfirmCashVoice } from './voiceGuidance';

describe('canQuickConfirmCashVoice', () => {
  it('approves clear high-confidence expenses and incomes with valid amount and category', () => {
    const expense = parseArabicVoiceEntry('صرفت 2000 جنيه أكل');
    expect(
      canQuickConfirmCashVoice({
        parsed: expense,
        resolvedCategory: 'أكل وشرب',
        hasValidAmount: true,
        hasAnomaly: false,
      }),
    ).toBe(true);

    const income = parseArabicVoiceEntry('قبضت 5000 ريال مبيعات');
    expect(
      canQuickConfirmCashVoice({
        parsed: income,
        resolvedCategory: 'مبيعات',
        hasValidAmount: true,
        hasAnomaly: false,
      }),
    ).toBe(true);
  });

  it('refuses debts and debt payments so they always open the full debt review sheet', () => {
    const debt = parseArabicVoiceEntry('عند أحمد 20 ألف جنيه');
    expect(
      canQuickConfirmCashVoice({
        parsed: debt,
        resolvedCategory: 'دين',
        hasValidAmount: true,
        hasAnomaly: false,
      }),
    ).toBe(false);

    const payment = parseArabicVoiceEntry('سدد أحمد 5000 جنيه');
    expect(
      canQuickConfirmCashVoice({
        parsed: payment,
        resolvedCategory: 'سداد',
        hasValidAmount: true,
        hasAnomaly: false,
      }),
    ).toBe(false);
  });

  it('refuses ambiguous entries, anomalies, missing category, or invalid amounts', () => {
    const ambiguous = parseArabicVoiceEntry('أديت للعميل سالم 5000 ريال يمني');
    expect(
      canQuickConfirmCashVoice({
        parsed: ambiguous,
        resolvedCategory: 'مصروفات عامة',
        hasValidAmount: true,
        hasAnomaly: false,
      }),
    ).toBe(false);

    const clear = parseArabicVoiceEntry('صرفت 2000 جنيه أكل');
    expect(
      canQuickConfirmCashVoice({
        parsed: clear,
        resolvedCategory: 'أكل وشرب',
        hasValidAmount: true,
        hasAnomaly: true,
      }),
    ).toBe(false);

    expect(
      canQuickConfirmCashVoice({
        parsed: clear,
        resolvedCategory: '',
        hasValidAmount: true,
        hasAnomaly: false,
      }),
    ).toBe(false);

    expect(
      canQuickConfirmCashVoice({
        parsed: clear,
        resolvedCategory: 'أكل وشرب',
        hasValidAmount: false,
        hasAnomaly: false,
      }),
    ).toBe(false);
  });
});
