import { expect, test } from './fixtures';

// The tab's label and the heading of the screen it opens, which the More tab names differently.
const NAV: [string, string][] = [
  ['الرئيسية', 'الرئيسية'],
  ['الصندوق', 'الصندوق'],
  ['الميزانيات', 'الميزانيات'],
  ['الديون', 'الديون'],
  ['المزيد', 'الإعدادات'],
];

test('the shell loads in Arabic, right to left, with no page errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(String(error)));

  await page.goto('/');

  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  // The home screen's bar names the book, not the page: the page itself is the one the bar points at.
  await expect(page.getByTestId('home-bar-name')).toBeVisible();
  await expect(page.locator('.qy-nav [aria-current="page"]')).toHaveText(/الرئيسية/);
  // The home screen is a real screen now, not a scaffold: it answers with the book's own cards.
  await expect(page.getByTestId('home-screen')).toBeVisible();
  expect(errors).toEqual([]);
});

test('every bottom-nav destination opens its screen', async ({ page }) => {
  await page.goto('/');
  for (const [label, heading] of NAV) {
    // Scoped to the bar: a KPI card may carry the same word as its destination.
    await page.locator('.qy-nav').getByRole('link', { name: label }).click();
    if (label === 'الرئيسية') {
      // Home's bar is the book's name; the tab itself is what says which page is open.
      await expect(page.getByTestId('home-bar-name')).toBeVisible();
      await expect(page.locator('.qy-nav [aria-current="page"]')).toHaveText(new RegExp(label));
      continue;
    }
    await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
  }
});

test('an unknown hash falls back to home instead of a blank screen', async ({ page }) => {
  await page.goto('/#/not-a-route');
  await expect(page.getByTestId('home-screen')).toBeVisible();
});

test('the app is light only: there is no theme to choose', async ({ page }) => {
  await page.goto('/#/settings');
  // The palette is the owner's light one, and the appearance section offers text size alone.
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('button', { name: 'داكن' })).toHaveCount(0);
  await expect(page.getByTestId('settings-font')).toBeVisible();
});

test('the backup screen opens with its cards', async ({ page }) => {
  await page.goto('/#/settings/backup');
  await expect(page.getByTestId('backup-screen')).toBeVisible();
  await expect(page.getByTestId('backup-export')).toBeVisible();
});
