import { describe, expect, it } from 'vitest';
import { allAmountsLabel, currencyLabel, currencyName, statementReference } from './format';
import { balanceDirection, directionOf } from './format';

describe('the statement reference', () => {
  it('gives one statement one number, and another period another', () => {
    const first = statementReference('p1', 'من 01/12/2026 إلى 31/12/2026', '2026-12-23');
    expect(first).toBe(statementReference('p1', 'من 01/12/2026 إلى 31/12/2026', '2026-12-23'));
    expect(first.startsWith('S-2026-')).toBe(true);
    expect(first).toMatch(/^S-\d{4}-\d{6}$/);

    expect(statementReference('p2', 'من 01/12/2026 إلى 31/12/2026', '2026-12-23')).not.toBe(first);
    expect(statementReference('p1', 'كل الفترة', '2026-12-23')).not.toBe(first);
    expect(statementReference('p1', 'من 01/12/2026 إلى 31/12/2026', '2027-01-02').startsWith('S-2027-')).toBe(
      true,
    );
  });
});

describe('the currency, named twice in two ways', () => {
  it('keeps the short form for a row and the whole name for a sheet', () => {
    expect(currencyLabel('YER')).toBe('ر.ي');
    expect(currencyName('YER')).toBe('ريال يمني');
    expect(currencyName('ZZZ')).toBe('ZZZ');
  });

  it('states the currency once, in the header, in the whole name', () => {
    expect(allAmountsLabel('YER')).toBe('جميع المبالغ بـريال يمني');
    expect(allAmountsLabel('USD')).toBe('جميع المبالغ بـدولار أمريكي');
  });
});

describe('which way a balance points', () => {
  it('names the direction from the figure, not from the account', () => {
    // Positive is money owed to the shop, negative is money the shop owes, zero is settled. The same rule holds on a
    // receivable account with an advance on it, which is where the side-based caption used to print the opposite.
    expect(balanceDirection(20000)).toBe('owedToYou');
    expect(balanceDirection(-500)).toBe('owedByYou');
    expect(balanceDirection(0)).toBe('settled');
  });
});

describe('which way an account points, from the account and its figure', () => {
  it('reads a payable balance as money the shop owes, not money owed to it', () => {
    // The ledger reports a balance as positive on its own account: +20,000 payable is a debt the shop owes.
    expect(directionOf('PAYABLE', 20000)).toBe('owedByYou');
    expect(directionOf('RECEIVABLE', 20000)).toBe('owedToYou');
    // And an advance on a receivable account is money the shop owes back, whatever the side says.
    expect(directionOf('RECEIVABLE', -500)).toBe('owedByYou');
    expect(directionOf('PAYABLE', -500)).toBe('owedToYou');
    expect(directionOf('PAYABLE', 0)).toBe('settled');
    expect(directionOf('RECEIVABLE', 0)).toBe('settled');
  });

  it('is the opposite of the sign-only reading on a payable account, which is why the row printed the wrong word', () => {
    expect(directionOf('PAYABLE', 20000)).not.toBe(balanceDirection(20000));
  });
});
