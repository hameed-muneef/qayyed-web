import { expect, test, type Page } from '@playwright/test';
import { pinBookClock } from './clock';

/**
 * A party's two balances, each named for what it is.
 *
 * The ledger reports a balance as positive on its own account, so +20,000 on a payable account is money the shop owes,
 * not money owed to it. The debts list used to read the sign alone and print «لك عنده» over that debt, in the green
 * money-in colour — the opposite of the figure beside it. These assertions pin the word, the colour and the hero on the
 * same seeded party so the two can never drift apart again.
 */

// The seeded rows are dated December 2026, so the clock is pinned inside them.
test.beforeEach(async ({ page }) => {
  await pinBookClock(page);
});

const PARTY = {
  id: 'p1',
  name: 'سالم',
  phone: null,
  isCustomer: true,
  isSupplier: false,
  archivedAt: null,
  createdAt: 1,
};

const BOOK = {
  name: 'بقانة البركة',
  country: 'YE',
  createdAt: 1,
  defaultCurrency: 'YER',
  fxBase: 'YER',
};

function debt(id: string, reference: string, side: 'RECEIVABLE' | 'PAYABLE', amountMinor: number) {
  return {
    id,
    reference,
    type: 'DEBT',
    partyId: 'p1',
    side,
    currency: 'YER',
    amountMinor,
    entryDate: '2026-12-01',
    dueDate: null,
    description: null,
    createdAt: 1,
    reversesEntryId: null,
    correctionOfId: null,
    actor: 'merchant',
    purpose: '',
  };
}

/** One receivable of 1,000 and one payable of 20,000, on the same party. */
async function seedBothSides(page: Page): Promise<void> {
  await page.goto('/#/onboarding');
  await page.evaluate(
    (payload) => {
      const put = (key: string, data: unknown): void =>
        localStorage.setItem(key, JSON.stringify({ v: 1, data }));
      put('qy.settings.business', payload.book);
      put('qy.debts.parties', [payload.party]);
      put('qy.debts.entries', payload.entries);
      put('qy.debts.allocations', []);
      put('qy.debts.counters', { entry: 2 });
    },
    {
      book: BOOK,
      party: PARTY,
      entries: [debt('e1', 'D-000001', 'RECEIVABLE', 100_000), debt('e2', 'D-000002', 'PAYABLE', 2_000_000)],
    },
  );
}

test.describe('a party carrying a debt each way', () => {
  test.use({ viewport: { width: 360, height: 800 } });

  test('names each balance for what it is, and the hero agrees with both', async ({ page }) => {
    await seedBothSides(page);
    await page.goto('/#/debts');

    const row = page.getByTestId('party-row').filter({ hasText: 'سالم' });
    await expect(row).toBeVisible();

    // Receivable: money owed to the shop, in the money-in colour.
    const owedToShop = row.getByTestId('party-balance').filter({ hasText: 'لك عنده' });
    await expect(owedToShop).toHaveCount(1);
    await expect(owedToShop).toContainText('1,000');
    await expect(owedToShop).toHaveClass(/qy-debts__money-in/);

    // Payable: money the shop owes, in the money-out colour — not «لك عنده», which is what the sign alone printed.
    const owedByShop = row.getByTestId('party-balance').filter({ hasText: 'عليك له' });
    await expect(owedByShop).toHaveCount(1);
    await expect(owedByShop).toContainText('20,000');
    await expect(owedByShop).toHaveClass(/qy-debts__money-out/);

    // The hero is the same two figures netted: 1,000 owed to him, 20,000 owed by him, 19,000 short.
    await expect(page.getByTestId('debts-hero-net')).toContainText('19,000');
    await expect(page.getByTestId('debts-net-word')).toHaveText('عجز');
  });

  test('the party screen names them the same way as the list', async ({ page }) => {
    await seedBothSides(page);
    await page.goto('/#/debts');
    await page.getByTestId('party-row').filter({ hasText: 'سالم' }).click();

    const totals = page.getByTestId('party-total');
    await expect(totals).toHaveCount(2);
    await expect(page.getByText('لك عنده', { exact: true })).toHaveCount(1);
    await expect(page.getByText('عليك له', { exact: true })).toHaveCount(1);
  });
});
