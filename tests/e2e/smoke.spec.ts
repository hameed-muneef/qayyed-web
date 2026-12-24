import { expect, test } from '@playwright/test';

const NAV = ['الرئيسية', 'الصندوق', 'الميزانيات', 'الديون', 'الإعدادات'];

test('the shell loads in Arabic, right to left, with no page errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await page.goto('/');

  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await expect(page.getByRole('heading', { name: 'الرئيسية' }).first()).toBeVisible();
  // The home route is the book itself: a real screen, not a placeholder that says the module is not built.
  await expect(page.getByTestId('home-screen')).toBeVisible();
  expect(errors).toEqual([]);
});

test('every bottom-nav destination opens its screen', async ({ page }) => {
  await page.goto('/');
  for (const label of NAV) {
    // The bottom nav's own label, not a home card that also leads to the same screen.
    await page.getByRole('link', { name: label, exact: true }).click();
    await expect(page.getByRole('heading', { name: label }).first()).toBeVisible();
  }
});

test('an unknown hash falls back to home instead of a blank screen', async ({ page }) => {
  await page.goto('/#/not-a-route');
  await expect(page.getByRole('heading', { name: 'الرئيسية' }).first()).toBeVisible();
});

test('the theme choice applies at once and survives a reload', async ({ page }) => {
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

test('the backup screen opens with its cards', async ({ page }) => {
  await page.goto('/#/settings/backup');
  await expect(page.getByTestId('backup-screen')).toBeVisible();
  await expect(page.getByTestId('backup-export')).toBeVisible();
});
