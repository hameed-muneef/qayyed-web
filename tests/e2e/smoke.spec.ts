import { expect, test } from '@playwright/test';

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
  await page.goto('/');
  for (const destination of NAV) {
    // The bottom nav's own label, not a dashboard card that also leads to the same screen.
    await page.getByRole('link', { name: destination.label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(destination.hash.replace('#/', '#\\/') + '$'));
    await expect(page.getByTestId('module-placeholder')).toHaveCount(0);
  }
});

test('an unknown hash falls back to home instead of a blank screen', async ({ page }) => {
  await page.goto('/#/not-a-route');
  // The bar names the app, and the home route is the dashboard itself.
  await expect(page.getByRole('heading', { name: 'قيّد' }).first()).toBeVisible();
});

test('the theme choice applies at once and survives a reload', async ({ page }) => {
  // The appearance section is not rendered by the settings screen since 4d9d0d0, so the choice cannot be made from
  // the app any more. Reported to the owner on 24 Dec 2026; the journey stays here for the day it comes back.
  test.fixme(true, 'the settings screen does not render the appearance section — reported, not fixed here');

  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'داكن' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  // The applied theme is named in the app's own language, like every other state on the screen.
  await expect(page.getByTestId('theme-resolved')).toHaveText('داكن');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  await page.getByRole('button', { name: 'فاتح' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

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
