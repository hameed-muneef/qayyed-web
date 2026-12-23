import { expect, test } from '@playwright/test';

/**
 * First run: the question, and the book it creates. This spec deliberately does not use the shared fixture,
 * because it is the one case where the device has no book at all.
 */

test('a fresh install asks which book to create, and the answer opens that book', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.getByTestId('first-run')).toBeVisible();
  await expect(page.getByTestId('first-run')).toContainText('كيف ستستخدم قيّد؟');

  await page.getByTestId('first-run-personal').click();
  await expect(page.getByTestId('first-run')).toHaveCount(0);
  await expect(page.getByTestId('home-screen')).toBeVisible();

  // The personal book was created and is the one open.
  const mode = await page.evaluate(() => {
    const raw = localStorage.getItem('qy.settings.prefs');
    return raw === null ? null : (JSON.parse(raw) as { data: { mode: string } }).data.mode;
  });
  expect(mode).toBe('personal');

  // And it is not asked again.
  await page.reload();
  await expect(page.getByTestId('first-run')).toHaveCount(0);
  await expect(page.getByTestId('home-screen')).toBeVisible();
});
