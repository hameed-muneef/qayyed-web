import { describe, expect, it } from 'vitest';
import { parseArabicVoiceEntry } from '../../lib/voiceEntry';
import { routeForVoice } from './voiceRoute';

const route = (sentence: string) => routeForVoice(parseArabicVoiceEntry(sentence), 'EXPENSE');

describe('where a spoken sentence lands', () => {
  it('opens the cashbook sheet for an expense, with the amount and the category', () => {
    const landed = route('صرفت 500 ريال يمني بنزين');
    expect(landed.sheet).toBe('cashbook');
    if (landed.sheet !== 'cashbook') throw new Error('unreachable');
    expect(landed.kind).toBe('EXPENSE');
    expect(landed.amountText).toBe('500');
    expect(landed.category).toBe('مواصلات');
  });

  it('opens the cashbook sheet for income', () => {
    const landed = route('قبضت من أحمد 15,000 ريال يمني مبيعات');
    expect(landed.sheet).toBe('cashbook');
    if (landed.sheet !== 'cashbook') throw new Error('unreachable');
    expect(landed.kind).toBe('INCOME');
    expect(landed.party).toBe('أحمد');
  });

  it('opens the debt sheet for a debt, on the side the sentence gives', () => {
    const owedToHim = route('دين على أحمد ألفين ريال يمني');
    expect(owedToHim.sheet).toBe('debt');
    if (owedToHim.sheet !== 'debt') throw new Error('unreachable');
    expect(owedToHim.entryType).toBe('DEBT');
    expect(owedToHim.side).toBe('RECEIVABLE');
    expect(owedToHim.party).toBe('أحمد');

    const owedByHim = route('دين عليه 500');
    if (owedByHim.sheet !== 'debt') throw new Error('unreachable');
    expect(owedByHim.side).toBe('PAYABLE');
  });

  it('opens the debt sheet on the payment side for a payment', () => {
    const landed = route('سددت للمورد 500 ريال يمني');
    expect(landed.sheet).toBe('debt');
    if (landed.sheet !== 'debt') throw new Error('unreachable');
    expect(landed.entryType).toBe('PAYMENT');
    expect(landed.side).toBe('PAYABLE');
  });

  it('opens the cashbook sheet with what was heard when the kind is undecided', () => {
    const landed = route('أديت للعميل سالم 5000 ريال يمني');
    expect(landed.sheet).toBe('cashbook');
    if (landed.sheet !== 'cashbook') throw new Error('unreachable');
    // The kind is the sheet's own; only what was heard is filled.
    expect(landed.kind).toBe('EXPENSE');
    expect(landed.amountText).toBe('5000');
    expect(landed.party).toBe('سالم');
  });
});
