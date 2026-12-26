import { expect, test, type Page } from '@playwright/test';

/**
 * A shop that is already set up. A fresh install now opens the first run, which has its own journey, so the shell
 * and the bottom bar are exercised from a book that has been named.
 */
async function setUpShop(page: Page): Promise<void> {
  await page.addInitScript(() => {
    localStorage.setItem(
      'qy.settings.business',
      JSON.stringify({
        v: 1,
        data: {
          name: 'بقالة النور',
          country: 'EG',
          createdAt: 1,
          defaultCurrency: 'EGP',
          fxBase: '',
          registry: '',
        },
      }),
    );
  });
}

/** The bottom bar's five destinations, in the words the app gives them, and the route each one opens. */
const NAV: readonly { readonly label: string; readonly hash: string }[] = [
  { label: 'الرئيسية', hash: '#/' },
  { label: 'الديون', hash: '#/debts' },
  { label: 'الصندوق', hash: '#/cashbook' },
  { label: 'الميزانية', hash: '#/budgets' },
  { label: 'المزيد', hash: '#/settings' },
];

test('the shell loads in Arabic, right to left, with no page errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await setUpShop(page);
  await page.goto('/');

  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  // The bar names the app, and the home route is the dashboard itself.
  await expect(page.getByRole('heading', { name: 'قيّد' }).first()).toBeVisible();
  // The home route is the book itself: a real screen, not a placeholder that says the module is not built.
  await expect(page.getByTestId('home-screen')).toBeVisible();
  expect(errors).toEqual([]);
});

test('every bottom-nav destination opens its screen', async ({ page }) => {
  await setUpShop(page);
  await page.goto('/');
  for (const destination of NAV) {
    // The bottom nav's own label, not a dashboard card that also leads to the same screen.
    await page.getByRole('link', { name: destination.label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(destination.hash.replace('#/', '#\\/') + '$'));
    await expect(page.getByTestId('module-placeholder')).toHaveCount(0);
  }
});

test('an unknown hash falls back to home instead of a blank screen', async ({ page }) => {
  await setUpShop(page);
  await page.goto('/#/not-a-route');
  // The bar names the app, and the home route is the dashboard itself.
  await expect(page.getByRole('heading', { name: 'قيّد' }).first()).toBeVisible();
});

// A theme choice was dropped by the owner on 24 Dec 2026: the app keeps following the phone's light or dark
// setting on its own, and offers no appearance section, so the journey that asked for the choice is gone.

test('the settings screen opens with its sections', async ({ page }) => {
  await page.goto('/#/settings');
  await expect(page.getByTestId('settings-screen')).toBeVisible();
  await expect(page.getByTestId('settings-business-name')).toBeVisible();
});

test('the backup screen opens with its cards', async ({ page }) => {
  await page.goto('/#/settings/backup');
  await expect(page.getByTestId('backup-screen')).toBeVisible();
  await expect(page.getByTestId('backup-export')).toBeVisible();
});
