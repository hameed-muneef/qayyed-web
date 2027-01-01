import { expect, test } from '@playwright/test';
import { pinBookClock } from './clock';

/**
 * A collection recorded from the debts screen is placed on the debt as it is saved.
 *
 * The defect this holds shut: the sheet called addEntry and stopped, so the payment landed unallocated - the party
 * balance dropped, the money was visibly in the book, and the merchant had to open the entry and place it himself.
 * This journey never touches an allocation control: it records a debt, collects part of it from the same sheet, and
 * reads the party row and the debt's remaining figure afterwards.
 */

// The seeded rows are dated December 2026, so the clock is pinned inside them.
test.beforeEach(async ({ page }) => {
  await pinBookClock(page);
});

const PARTY = {
  id: 'p1',
  name: 'محمد الصبري',
  phone: null,
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
};

const DEBT = {
  id: 'd1',
  reference: 'D-000003',
  type: 'DEBT',
  partyId: 'p1',
  side: 'RECEIVABLE',
  currency: 'YER',
  amountMinor: 20_000_000,
  entryDate: '2026-12-01',
  dueDate: null,
  description: null,
  createdAt: 1,
  reversesEntryId: null,
  correctionOfId: null,
  actor: 'user',
  purpose: '',
};

async function seedBook(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('/#/onboarding');
  await page.evaluate(
    (seed) => {
      const put = (key: string, data: unknown): void =>
        localStorage.setItem(key, JSON.stringify({ v: 1, data }));
      put('qy.settings.business', {
        name: 'بقانة البركة',
        country: 'YE',
        createdAt: 1,
        defaultCurrency: 'YER',
        fxBase: '',
        registry: '5512',
      });
      put('qy.debts.parties', [seed.party]);
      put('qy.debts.entries', [seed.debt]);
      put('qy.debts.allocations', []);
      put('qy.debts.counters', { entry: 4 });
      put('qy.cashbook.entries', []);
    },
    { party: PARTY, debt: DEBT },
  );
}

test.use({ viewport: { width: 360, height: 760 } });

test('collecting from the debts sheet places the money on the debt without a second step', async ({
  page,
}) => {
  await seedBook(page);
  await page.goto('/#/debts');

  // The party starts at 200,000 owed to him.
  const row = page.getByTestId('party-row').first();
  await expect(row).toContainText('200,000');

  // A collection of 80,000, recorded from the same sheet a debt is recorded from.
  await page.getByTestId('debts-add-debt').click();
  await expect(page.getByTestId('add-debt-form')).toBeVisible();
  await page.getByTestId('add-debt-type-payment').click();
  await page.getByTestId('add-debt-side-receivable').click();
  await page.getByTestId('add-debt-amount').fill('80000');
  await page.getByTestId('add-debt-submit').click();
  await expect(page.getByTestId('debt-saved-receipt-banner')).toBeVisible();

  // The party row reads 120,000: the payment landed on the debt, not beside it.
  await expect(page.getByTestId('party-row').first()).toContainText('120,000');
  await page.screenshot({ path: 'shots/debts-collect-allocated-360.png' });

  // And the debt itself says 120,000 left, which is the figure that proves the allocation.
  await page.getByTestId('party-row').first().locator('.qy-debts__row-hit').click();
  await expect(page.getByTestId('party-view')).toBeVisible();
  const statement = page.getByTestId('statement-table');
  await expect(statement).toContainText('120,000');
});
