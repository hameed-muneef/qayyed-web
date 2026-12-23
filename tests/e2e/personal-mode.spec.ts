import { expect, test, type Page } from './fixtures';

/**
 * The two books. The personal book says its own words for the same screens: the debt, not a customer or a
 * supplier (Strings.kt, object P). Nothing else moves: every feature stays in both books, budgets included.
 */

async function switchTo(page: Page, mode: 'business' | 'personal'): Promise<void> {
  await page.goto('/#/settings');
  await page.getByTestId(`settings-mode-${mode}`).click();
  // A book this device has never opened asks before it is created (MainActivity.kt:491-504), and the switch
  // then reloads the app onto Home, so Settings is opened again before anything is asserted.
  await page.waitForTimeout(250);
  const confirm = page.getByTestId('settings-mode-create');
  if ((await confirm.count()) > 0) await confirm.click();
  await page.waitForTimeout(700);
  await page.goto('/#/settings');
  await expect(page.getByTestId(`settings-mode-${mode}`)).toHaveAttribute('aria-pressed', 'true');
}

test('the business book names the two sides for a customer and a supplier', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.getByTestId('home-screen')).toContainText('أضف أول عميل');

  await page.goto('/#/debts');
  await page.getByRole('tab', { name: 'الأشخاص' }).click();
  await expect(page.getByTestId('debts-filters')).toContainText('العملاء');
  await expect(page.getByTestId('debts-filters')).toContainText('الموردون');
});

test('the personal book names the debt instead, on the same screens', async ({ page }) => {
  await switchTo(page, 'personal');

  await page.goto('/#/');
  await expect(page.getByTestId('home-screen')).toContainText('لا توجد حركات بعد.');
  await expect(page.getByTestId('home-screen')).toContainText('أضف أول شخص');
  await expect(page.getByTestId('home-screen')).not.toContainText('أضف أول عميل');

  await page.goto('/#/debts');
  await page.getByRole('tab', { name: 'الأشخاص' }).click();
  // PeopleScreen.kt:168 filters by the debt: «عليه دين» / «له دين» / «الحساب مصفى».
  await expect(page.getByTestId('debts-filters')).toContainText('عليه دين');
  await expect(page.getByTestId('debts-filters')).toContainText('له دين');
  await expect(page.getByTestId('debts-filters')).toContainText('الحساب مصفى');
  await expect(page.getByTestId('debts-filters')).not.toContainText('الموردون');
});

test('the personal book keeps every tab, budgets included', async ({ page }) => {
  await switchTo(page, 'personal');
  const nav = page.getByRole('navigation');
  await expect(nav).toContainText('الرئيسية');
  await expect(nav).toContainText('الديون');
  await expect(nav).toContainText('الصندوق');
  await expect(nav).toContainText('الميزانيات');
  await page.goto('/#/budgets');
  await expect(page.getByTestId('budgets-screen')).toBeVisible();
});

test('switching back to the business book brings the shop words back', async ({ page }) => {
  await switchTo(page, 'personal');
  await page.goto('/#/');
  await expect(page.getByTestId('home-screen')).toContainText('لا توجد حركات بعد.');

  await switchTo(page, 'business');
  await page.goto('/#/');
  await expect(page.getByTestId('home-screen')).toContainText('أضف أول عميل');
});
