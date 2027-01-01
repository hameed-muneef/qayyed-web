import { describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import {
  crossCurrencyGuard,
  debtAcrossCurrencies,
  definiteName,
  paymentAcrossCurrencies,
} from './crossCurrency';

/**
 * The warning the merchant reads before a payment or a new debt lands in a currency the party's balance is not kept in.
 *
 * His own answer («٢»: separate currencies, a warning before saving, no conversion) makes the sentence load-bearing:
 * it has to name both figures, both currencies, and say plainly that the old balance does not move. The last test is the
 * one that keeps it from becoming noise: an entry in a currency the party already holds shows nothing at all.
 */
const EGP_OWED_TO_YOU = { side: 'RECEIVABLE' as const, balance: minor(2_000_000), currency: 'EGP' };

describe('a payment in another currency', () => {
  it('names the debt, the payment, both currencies, and says the debt does not fall', () => {
    const notice = paymentAcrossCurrencies({
      balances: [EGP_OWED_TO_YOU],
      currency: 'YER',
      amountMinor: minor(50_000),
    });
    expect(notice).not.toBeNull();
    expect(notice?.line).toBe(
      'الدين عليه 20,000 جنيه مصري. الدفعة دي 500 ريال يمني، فمش هتنقصه — هتتحسب رصيد بالريال اليمني لوحده.',
    );
    // Nothing is converted: the balances it reports are the ones it was given, in their own currencies.
    expect(notice?.others).toEqual([EGP_OWED_TO_YOU]);
  });

  it('reads the side off the account, so a debt the shop owes is not called a debt owed to it', () => {
    const notice = paymentAcrossCurrencies({
      balances: [{ side: 'PAYABLE', balance: minor(500_000), currency: 'EGP' }],
      currency: 'YER',
      amountMinor: minor(50_000),
    });
    expect(notice?.line.startsWith('الدين اللي له عليك 5,000 جنيه مصري.')).toBe(true);
  });

  it('says nothing when the payment is in a currency the party already holds', () => {
    expect(
      paymentAcrossCurrencies({
        balances: [EGP_OWED_TO_YOU],
        currency: 'EGP',
        amountMinor: minor(50_000),
      }),
    ).toBeNull();
  });

  it('says nothing when the party holds no balance at all', () => {
    expect(paymentAcrossCurrencies({ balances: [], currency: 'YER', amountMinor: minor(50_000) })).toBeNull();
  });

  it('names every currency that stays as it is when the party holds more than one', () => {
    const notice = paymentAcrossCurrencies({
      balances: [EGP_OWED_TO_YOU, { side: 'RECEIVABLE', balance: minor(100_000), currency: 'SAR' }],
      currency: 'YER',
      amountMinor: minor(50_000),
    });
    expect(notice?.line.startsWith('الدين عليه 20,000 جنيه مصري، والدين عليه 1,000 ريال سعودي.')).toBe(true);
  });
});

describe('a new debt in another currency', () => {
  it('says which balance it joins instead of adding to the one already open', () => {
    const notice = debtAcrossCurrencies({
      balances: [EGP_OWED_TO_YOU],
      currency: 'YER',
      amountMinor: minor(500_000),
    });
    expect(notice?.line).toBe(
      'الدين عليه 20,000 جنيه مصري. الدين الجديد ده 5,000 ريال يمني، فمش هيزيده — هيتحسب رصيد بالريال اليمني لوحده.',
    );
  });

  it('says nothing when the new debt is in the currency the party already owes in', () => {
    expect(
      debtAcrossCurrencies({
        balances: [EGP_OWED_TO_YOU],
        currency: 'EGP',
        amountMinor: minor(500_000),
      }),
    ).toBeNull();
  });
});

describe('the currency name in the sentence', () => {
  it('reads as the merchant says it, not as an abbreviation', () => {
    expect(definiteName('YER')).toBe('الريال اليمني');
    expect(definiteName('EGP')).toBe('الجنيه المصري');
    expect(definiteName('USD')).toBe('الدولار الأمريكي');
  });
});

describe('the one decision every surface asks', () => {
  /**
   * The cash sheet, the party's page, the debts screen, the voice sheet and the home form all call this, so a matching
   * currency is silent on every one of them - the line cannot creep in where it does not belong, because there is only
   * one place that decides.
   */
  it('is silent for a matching currency, for a debt and for a payment alike', () => {
    for (const type of ['DEBT', 'PAYMENT'] as const) {
      expect(
        crossCurrencyGuard(type, {
          balances: [EGP_OWED_TO_YOU],
          currency: 'EGP',
          amountMinor: minor(50_000),
        }),
      ).toBeNull();
    }
  });

  it('speaks for a debt and for a payment when the currency differs', () => {
    for (const type of ['DEBT', 'PAYMENT'] as const) {
      const notice = crossCurrencyGuard(type, {
        balances: [EGP_OWED_TO_YOU],
        currency: 'YER',
        amountMinor: minor(50_000),
      });
      expect(notice).not.toBeNull();
      expect(notice?.line).toContain('20,000 جنيه مصري');
      expect(notice?.line).toContain('500 ريال يمني');
    }
  });

  it('names the same balance in both sentences, so the two forms cannot disagree', () => {
    const input = { balances: [EGP_OWED_TO_YOU], currency: 'YER', amountMinor: minor(50_000) } as const;
    const debt = crossCurrencyGuard('DEBT', input);
    const payment = crossCurrencyGuard('PAYMENT', input);
    expect(debt?.line.startsWith('الدين عليه 20,000 جنيه مصري.')).toBe(true);
    expect(payment?.line.startsWith('الدين عليه 20,000 جنيه مصري.')).toBe(true);
    expect(debt?.others).toEqual(payment?.others);
  });
});
