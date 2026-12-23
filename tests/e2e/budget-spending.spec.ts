import { expect, test, type Page } from './fixtures';

/**
 * The budgets -> cashbook edge, in both books.
 *
 * A budget's "spent" figure is read from the cashbook of the same book. The two books are isolated in storage,
 * so this is exactly where a wrong key would show up as "not counted": the test types a real expense in the
 * cashbook and then asks the budgets screen for the figure, in the business book and in the personal one.
 */

const BUDGET = {
  id: 'b1',
  name: 'ميزانية الشهر',
  currency: 'YER',
  period: { start: '2026-01-01', end: '2026-12-31' },
  lines: [{ category: 'بقالة', budgetedMinor: 100000, responsible: '', partyId: null }],
};

async function seedBudget(page: Page): Promise<void> {
  await page.addInitScript((budget) => {
    for (const book of ['business', 'personal']) {
      localStorage.setItem(`qy.${book}.budgets.books`, JSON.stringify({ v: 1, data: [budget] }));
    }
  }, BUDGET);
}

async function openBook(page: Page, book: 'business' | 'personal'): Promise<void> {
  await page.goto('/#/settings');
  await page.getByTestId(`settings-mode-${book}`).click();
  await page.waitForTimeout(250);
  const confirm = page.getByTestId('settings-mode-create');
  if ((await confirm.count()) > 0) await confirm.click();
  await page.waitForTimeout(700);
}

test('an expense typed in the cashbook reaches the budget in the business book', async ({ page }) => {
  await seedBudget(page);
  await page.goto('/#/cashbook');
  await page.getByTestId('cashbook-currency').selectOption('YER');
  await page.getByTestId('cashbook-amount').fill('250');
  await page.getByTestId('cashbook-category').fill('بقالة');
  await page.getByTestId('cashbook-kind-expense').click();
  await page.getByTestId('cashbook-save').click();
  await expect(page.getByTestId('cashbook-balance-YER')).toBeVisible();

  await page.goto('/#/budgets');
  await expect(page.getByTestId('spending-unavailable')).toHaveCount(0);
  await expect(page.getByTestId('budget-card').first()).toContainText('250');
  await expect(page.getByTestId('budget-card').first()).toContainText('750');
});

test('an expense typed in the personal book reaches its own budget, not the shop book', async ({ page }) => {
  await seedBudget(page);
  await openBook(page, 'personal');

  await page.goto('/#/cashbook');
  await page.getByTestId('cashbook-currency').selectOption('YER');
  await page.getByTestId('cashbook-amount').fill('300');
  await page.getByTestId('cashbook-category').fill('بقالة');
  await page.getByTestId('cashbook-kind-expense').click();
  await page.getByTestId('cashbook-save').click();

  await page.goto('/#/budgets');
  await expect(page.getByTestId('spending-unavailable')).toHaveCount(0);
  await expect(page.getByTestId('budget-card').first()).toContainText('300');
  await expect(page.getByTestId('budget-card').first()).toContainText('700');
});
