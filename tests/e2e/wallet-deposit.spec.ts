import { expect, test, type Page } from './fixtures';

/** The prepaid wallet on one person's page: what is held for them, and the deposit that puts money in it. */

async function seed(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const put = (key: string, data: unknown): void => {
      localStorage.setItem(key, JSON.stringify({ v: 1, data }));
    };
    put('qy.business.debts.parties', [
      { id: 'p1', name: 'بقانة البركة', phone: null, isCustomer: true, isSupplier: false, archivedAt: null, createdAt: 1 },
    ]);
    put('qy.business.debts.entries', [
      {
        id: 'e1',
        reference: 'D-000001',
        type: 'DEBT',
        partyId: 'p1',
        side: 'RECEIVABLE',
        currency: 'YER',
        amountMinor: 1000000,
        entryDate: '2026-12-01',
        dueDate: null,
        description: null,
        createdAt: 2,
        reversesEntryId: null,
        correctionOfId: null,
        actor: 'owner',
        purpose: '',
      },
    ]);
    put('qy.business.debts.allocations', []);
    put('qy.business.debts.audit', []);
    put('qy.business.budgets.books', []);
    put('qy.business.cashbook.entries', []);
    put('qy.business.settings.business', {
      name: 'بقانة البركة',
      country: 'YE',
      createdAt: 1,
      defaultCurrency: 'YER',
      fxBase: 'YER',
    });
    put('qy.settings.prefs', { mode: 'business', fontScale: 1, reminder: { enabled: true, time: '08:00' }, pin: null });
  });
}

test('a deposit into the wallet is held for the person, and the debt takes what it needs', async ({ page }) => {
  await seed(page);
  await page.goto('/#/debts');
  await page.getByText('بقانة البركة').first().click();
  await page.waitForTimeout(400);

  const wallet = page.getByTestId('party-wallet');
  await expect(wallet).toBeVisible();
  await expect(wallet).toContainText('رصيد المحفظة');

  await page.getByTestId('wallet-amount').fill('15000');
  await page.getByTestId('wallet-deposit').click();
  await page.waitForTimeout(600);

  // 15,000 against a 10,000 debt: the debt takes what it needs and the 5,000 left over stays in the wallet.
  await expect(page.getByTestId('party-wallet')).toContainText('5,000');
  await page.screenshot({ path: '/tmp/party-wallet.png' });
});

test('a deposit bigger than the debt leaves the rest in the wallet', async ({ page }) => {
  await seed(page);
  await page.goto('/#/debts');
  await page.getByText('بقانة البركة').first().click();
  await page.waitForTimeout(400);

  await page.getByTestId('wallet-amount').fill('20000');
  await page.getByTestId('wallet-deposit').click();
  await page.waitForTimeout(600);

  // 200,000 minor against a 100,000 minor debt: the debt is settled and 100,000 stays held for the person.
  await expect(page.getByTestId('party-wallet')).toContainText('10,000');
});
